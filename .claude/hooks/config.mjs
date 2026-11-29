/**
 * 훅 공유 설정 — 상수 + 유틸
 *
 * 모든 훅(branch-guard, pre-tool-use, permission-handler)이 이 파일을 참조한다.
 * 허용 경로, 보호 브랜치, 명령 패턴 등을 한 곳에서 관리한다.
 */

import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, relative, dirname } from 'node:path';

// ============================================================================
// 경로 패턴
// ============================================================================

/** 쓰기 허용 경로 (CC_ROOT 기준 상대경로) */
export const WRITE_ALLOW_PATTERNS = [
  // 워크트리
  /^worktrees\//,
  /^projects\/[^/]+\/worktrees\//,
  /^projects\/[^/]+\/[^/]+\/worktrees\//,
  // CC 워크스페이스 파일 (문서, 설정, 스킬 등)
  // 보호 경로(PROTECTED_CC_PATH)와 확인 경로(CONFIRM_CC_PATH)는 제외
  /^\.claude\/(?!state\/|scripts\/db-|hooks\/|settings(\.local)?\.json$)/,
  /^wiki\//,
  /^ontology\//,
  /^context\//,
  /^\.github\/(?!workflows\/)/,
  /^\.dev\//,
  // 세션/임시 디렉토리
  /^\.lens\//,
  /^\.slack-digest\//,
  // 루트 레벨 설정 파일
  /^[^/]+\.(md|json|yaml|yml)$/,
  /^\.gitignore$/,
  /^\.mcp\.json$/,
];

// ============================================================================
// DB 쓰기 승인 (/db write)
// ============================================================================

/** 승인 기록 파일 (CC_ROOT 기준). .gitignore 대상이며 Edit/Write 로 직접 만들 수 없다 */
export const DB_WRITE_GRANT_FILE = '.claude/state/db-write-grant.json';

/** 승인 유지 시간: 1시간 */
export const DB_WRITE_TTL_MS = 60 * 60 * 1000;

/** 쓰기 MCP 서버의 도구 이름 접두사 (.mcp.json 의 서버 이름 db-write) */
export const DB_WRITE_TOOL_PREFIX = 'mcp__db-write__';

/**
 * 에이전트가 직접 수정할 수 없는 워크스페이스 경로 (CC_ROOT 기준)
 * - .claude/state/      : DB 쓰기 승인 기록
 * - .claude/scripts/db-*: 키체인에서 DB 접속 정보를 읽는 래퍼. 고치면 비밀번호를 빼낼 수 있다
 */
export const PROTECTED_CC_PATH = /^\.claude\/(state\/|scripts\/db-)/;

/**
 * 편집할 때마다 사용자 확인을 받는 경로 (CC_ROOT 기준)
 * - .claude/hooks/, .claude/settings*.json: 안전장치 자체. 에이전트가 스스로 약하게 만들 수 없게 한다
 * - .github/workflows/: CI 에서 실행되는 코드
 */
export const CONFIRM_CC_PATH = /^(\.claude\/(hooks\/|settings(\.local)?\.json$)|\.github\/workflows\/)/;

/**
 * 키체인 비밀 값을 꺼내는 명령 — 에이전트에게는 항상 deny.
 * DB 래퍼(db-mcp.sh)는 MCP 서버 시작 과정에서 실행되므로 이 규칙과 무관하다.
 */
export const KEYCHAIN_SECRET_COMMAND =
  /(^|[\s;|&(`'"\/])security\s+(-\S+\s+)*(find-(generic|internet)-password|dump-keychain|export)\b/;

/** 승인 기록을 만들거나 건드리는 명령 — 허용 목록과 무관하게 사용자 확인을 받는다 */
export const DB_WRITE_GRANT_COMMAND = /db-write-grant\.mjs\s+grant\b|\.claude\/state\b/;

/** 살아 있는 승인 기록을 돌려준다. 없거나 만료됐으면 null */
export function activeDbWriteGrant(ccRoot, now = Date.now()) {
  try {
    const grant = JSON.parse(readFileSync(resolve(ccRoot, DB_WRITE_GRANT_FILE), 'utf-8'));
    const expiresAt = Date.parse(grant.expiresAt);
    return Number.isFinite(expiresAt) && now < expiresAt ? grant : null;
  } catch {
    return null;
  }
}

// ============================================================================
// 보호 브랜치
// ============================================================================

export const PROTECTED_BRANCHES = /^(develop|main|master)$/;

// ============================================================================
// Bash 명령 패턴
// ============================================================================

/** 환경변수 prefix: VAR=value cmd 또는 env VAR=value cmd */
export const ENV_PREFIX = /^(env\s+)?([a-zA-Z_][a-zA-Z_0-9]*=[^\s]*\s+)+/;

/** 쉘 메타문자 — 있으면 복합 명령이므로 단순 파싱 불가 */
export const DANGEROUS_SHELL_CHARS = /[;&|`$()<>\n\r\t\0\\]/;

/** 명령 치환·프로세스 치환·변수 확장 — 실제로 무엇이 실행되거나 어떤 경로가 될지 정적으로 알 수 없다 */
export const SUBSTITUTION = /`|\$|<\(|>\(/;

/** 비밀 정보 경로 — 내용이 에이전트 맥락으로 들어가면 안 된다 */
export const SECRET_PATH = new RegExp([
  String.raw`(^|[\s/'"=])\.(ssh|aws|gnupg|kube|docker)(/|\s|$|['"])`,
  String.raw`(^|[\s/'"=])\.config/gh(/|\s|$|['"])`,
  String.raw`(^|[\s/'"=])\.(netrc|npmrc|pypirc|git-credentials)(\s|$|['"])`,
  String.raw`(^|[\s/'"=])\.env(\.[\w.-]+)?(\s|$|['"])`,
  String.raw`\.(pem|key|p12|pfx|jks|keystore)(\s|$|['"])`,
  String.raw`\bid_(rsa|ecdsa|ed25519|dsa)\b`,
  String.raw`(^|[\s/'"=])credentials(\.(json|ya?ml|toml|csv))?(\s|$|['"])`,
].join('|'));

/** 자동 허용 패턴 — 경로 검증 없이 어디서든 허용. 읽기 명령 + 비파괴적 쓰기(PR/이슈 생성, git pull) */
export const SAFE_COMMANDS = [
  /^git\s+(-C\s+\S+\s+)?(status|diff|log|branch|show|fetch|rev-parse|show-ref|remote|ls-files|ls-tree|cat-file|describe|tag\s+-l|symbolic-ref|config\s+--get|stash\s+list|pull)\b/,
  /^(ls|cat|head|tail|wc|test|find|grep|sort|diff|pwd|which|command|basename|dirname|realpath|date|file|uuidgen|stat|du|df|id|whoami|lsof|ps)\b/,
  /^sed\s+(?!-i\b)/,
  /^(awk|tr|cut|jq|diffstat|md5|uniq|column)\b/,
  /^cd\s/,
  /^echo\s/,
  /^gh\s+(pr|issue|run|repo)\s+(view|list|checks|diff|status|create|edit|comment)\b/,
  /^gh\s+auth\s+status\b/,
  // gh api 는 값을 보내는 옵션(-f/-F/-X/--field/--raw-field/--input/--method)이 하나도 없고
  // GraphQL 변경 요청(mutation)이 아닐 때만 읽기로 본다. 그 외는 사용자 확인으로 넘긴다
  /^gh\s+api\s+(?![\s\S]*(\s-[a-zA-Z]*[fFX]|--(field|raw-field|input|method)\b|mutation))/,
];

/** 빌드/테스트 */
export const BUILD_TEST = [
  /^\.\/gradlew\s/,
  /^npm\s+(test|run|install|ci|exec|ls|outdated|audit)/,
  /^npx\s/,
  /^bun\s+(test|run|install|add|remove|x|pm)/,
  /^bunx\s/,
  /^yarn\s+(test|run|install|add|remove)/,
  /^pnpm\s+(test|run|install|add|remove|exec)/,
  /^pytest/,
  /^python3?\s+-m\s+pytest/,
  /^tsc(\s|$)/,
  /^eslint\s/,
  /^prettier\s/,
  /^\.\/node_modules\/\.bin\//,
  /^ruff\s/,
];

/** Git 쓰기 (위험하지 않은 것만, push 포함 — 보호 브랜치로의 commit/merge/push는 branch-guard에서 deny) */
export const GIT_WRITE = [
  /^git\s+(-C\s+\S+\s+)?(add|commit|push|checkout|switch|stash|merge|rebase|cherry-pick|reset(?!\s+--hard)|worktree|restore|tag(?!\s+-l))\b/,
];

/** 파일 쓰기 */
export const FILE_WRITE = /^(mkdir|cp|mv|rm|touch|chmod|ln|rsync|tee)\b/;

/** 금지 키워드 — 단일 소스. 앵커 없이 정의하여 어디서든 매칭 가능 */
const DENY_KEYWORDS = [
  /gh\s+pr\s+(merge|close|reopen|review)/,
  /gh\s+issue\s+(close|reopen)/,
  // API 쓰기 메서드. 따옴표·= 로 감싸거나 다른 짧은 옵션과 붙여 써도 잡는다. 여러 줄 명령도 본다
  /gh\s+api\s+[\s\S]*((?:^|\s)-[a-zA-Z]*X|--method)[\s='"]*(POST|PUT|DELETE|PATCH)/i,
  // GraphQL 변경 요청 전부, 그리고 메서드를 생략해도 동작하는 머지 경로
  /gh\s+api\s+[\s\S]*(\bmutation\b|\/merges\b|\/pulls\/[^\s/'"]+\/merge\b)/i,
  // PR 자체(종료·수정)와 리뷰(승인)에 값을 보내는 호출. 스레드 답글(/comments/{id}/replies)은 해당하지 않는다
  /gh\s+api\s+\S*\/pulls\/\d+(?:\/reviews(?:\/\d+(?:\/events)?)?)?['"]?(?=\s|$)[\s\S]*(\s-[a-zA-Z]*[fF]|--(field|raw-field|input)\b)/,
  // 로컬 파일 내용을 읽어 GitHub 로 올리는 옵션
  /gh\s+[\s\S]*(--body-file|--input\b|=@)/,
];

/** 금지 패턴 → 단순 명령 매칭 (^ 앵커 추가). DENY_KEYWORDS에서 자동 생성 */
export const DENY_PATTERNS = DENY_KEYWORDS.map(r =>
  new RegExp('^' + r.source, r.flags)
);

/** 금지 키워드 → 명령 전체 문자열 검색 (서브셸, 인터프리터 내부 포함). DENY_KEYWORDS 그대로 사용 */
export const DENY_ANYWHERE = DENY_KEYWORDS;

/** 위험 패턴 → 사용자 확인 (pass-through) */
export const DANGEROUS = [
  /^git\s+(-C\s+\S+\s+)?reset\s+--hard\b/,
  /^git\s+(-C\s+\S+\s+)?clean\b/,
  /^git\s+(-C\s+\S+\s+)?branch\s+-[dD]\b/,
  /^git\s+(-C\s+\S+\s+)?push\s+.*(-f\b|--force\b)/,
];

// ============================================================================
// 공유 유틸
// ============================================================================

/** CC 프로젝트 루트 반환 (worktree에서도 정확) */
export function resolveCCRoot(cwd) {
  try {
    const gitCommonDir = execSync('git rev-parse --git-common-dir', {
      cwd, encoding: 'utf-8', timeout: 3000,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
    return dirname(resolve(cwd, gitCommonDir));
  } catch {
    return resolve(cwd);
  }
}

/** absPath가 CC 루트 하위인지 */
export function isInsideCC(absPath, ccRoot) {
  return absPath === ccRoot || absPath.startsWith(ccRoot + '/');
}

/** absPath가 worktree 하위인지 */
export function isWriteAllowed(absPath, ccRoot) {
  if (!isInsideCC(absPath, ccRoot)) return false;
  const rel = relative(ccRoot, absPath);
  return WRITE_ALLOW_PATTERNS.some(p => p.test(rel));
}

/** 환경변수 prefix 제거 */
export function stripEnvPrefix(cmd) {
  return cmd.replace(ENV_PREFIX, '');
}

/** 패턴 매칭 (stripEnvPrefix 후) */
export function matchesAny(cmd, patterns) {
  return patterns.some(p => p.test(stripEnvPrefix(cmd.trim())));
}

/** git -C path 또는 cd path && ... 에서 실행 디렉토리 추출 */
export function resolveExecDir(cmd, cwd) {
  const gitC = cmd.match(/\bgit\s+-C\s+(\S+)/);
  if (gitC) return resolve(cwd, gitC[1]);

  // (cd path && ...) 또는 cd path && ... (괄호 유무 모두)
  const cd = cmd.match(/^\(?cd\s+(\S+)\s+&&/);
  if (cd) return resolve(cwd, cd[1]);

  return cwd;
}

/** 분리된 개별 명령에 남은 명령 연결 문자(; | & 개행). FD 리다이렉트(2>&1)는 제외 */
export function hasCommandSeparator(cmd) {
  return /[;|&\n\r]/.test(cmd.replace(/\d*>&\d+/g, ''));
}

/** 비밀 경로를 건드리는 Bash 명령이면 true. 단, 워크트리로 환경 파일을 복사하는 cp/rsync는 제외 */
export function touchesSecret(cmd, cwd, ccRoot) {
  if (!SECRET_PATH.test(cmd)) return false;
  const effective = stripEnvPrefix(cmd.trim());
  if (/^(cp|rsync)\b/.test(effective) && !hasCommandSeparator(effective) && !SUBSTITUTION.test(effective)) {
    const args = effective.split(/\s+/).slice(1).filter(a => !a.startsWith('-'));
    const dest = args.length > 1 ? resolve(resolveExecDir(cmd, cwd), args[args.length - 1]) : null;
    if (dest && isInsideCC(dest, ccRoot) && /(^|\/)worktrees\//.test(relative(ccRoot, dest))) return false;
  }
  return true;
}

/** 파일 쓰기 명령이 바꾸는 모든 경로가 허용 경로인지. rm/mv/touch/mkdir/chmod/tee는 모든 인자, cp/ln/rsync는 마지막 인자 */
export function fileWriteTargetsAllowed(cmd, execDir, ccRoot) {
  const parts = stripEnvPrefix(cmd.trim()).split(/\s+/);
  let args = parts.slice(1).filter(a => !a.startsWith('-'));
  if (parts[0] === 'chmod') args = args.slice(1);
  if (['cp', 'ln', 'rsync'].includes(parts[0])) args = args.slice(-1);
  return args.length > 0 && args.every(a => isWriteAllowed(resolve(execDir, a), ccRoot));
}

/** git 전역 옵션(-C path, -c k=v, --no-pager 등)을 건너뛴 뒤의 하위 명령과 그 뒤 인자 */
export function gitSubcommand(cmd) {
  const m = stripEnvPrefix(cmd.trim()).match(/^git((?:\s+-[cC]\s+\S+|\s+--[\w-]+(?:=\S+)?)*)\s+([\w-]+)(.*)$/);
  return m ? { name: m[2], rest: m[3].trim() } : null;
}

/** 서브셸 (cd path && cmd1 && cmd2) → [cmd1, cmd2] */
export function extractInnerCommands(cmd) {
  const m = cmd.match(/^\(cd\s+\S+\s+&&\s+(.+)\)\s*$/);
  if (!m) return null;
  return m[1].split(/\s*&&\s*/).map(c => c.trim());
}

/** && 체인 (cmd1 && cmd2 && cmd3) → [cmd1, cmd2, cmd3]. 괄호 없는 순수 체인만 */
export function extractChainedCommands(cmd) {
  // &&만 포함하고 위험 메타문자(;|`$() 등)는 없어야 함. > < 는 리다이렉트로 허용
  if (!/&&/.test(cmd)) return null;
  if (/[;|`$()<\n\r\t\0\\]/.test(cmd)) return null;
  return cmd.split(/\s*&&\s*/).map(c => c.trim()).filter(c => c.length > 0);
}

/** for 루프 body 추출: for ...; do cmd1 && cmd2; done → [cmd1, cmd2]
 *  while 은 조건부 자체가 명령이라 body 만 보고 판단할 수 없으므로 다루지 않는다 */
export function extractLoopBody(cmd) {
  const m = cmd.match(/^for\s+[^;]*;\s*do\s+(.+?);\s*done\s*$/);
  if (!m) return null;
  // body 내의 && 구분 명령 추출 ([ -f ... ] 조건문은 안전하므로 제거)
  return m[1].split(/\s*&&\s*/)
    .map(c => c.trim())
    .filter(c => !c.startsWith('[') && !c.startsWith('echo ') && c.length > 0);
}

/** 리다이렉트/파이프 쓰기 감지. FD 리다이렉트(2>&1, >&2)와 /dev/null은 제외 */
export function hasWriteOutput(cmd) {
  // FD redirect (2>&1, >&2)와 /dev/null 제거 후 파일 리다이렉트만 감지
  const cleaned = cmd.replace(/\d*>&\d+/g, '').replace(/\d*>\s*\/dev\/null/g, '');
  return />{1,2}\s*\S+/.test(cleaned) || /\|\s*tee\s/.test(cmd);
}

/** 리다이렉트/tee 대상 경로 추출 */
export function extractWriteTarget(cmd) {
  let m = cmd.match(/\|\s*tee\s+(?:-a\s+)?(\S+)/);
  if (m) return m[1];
  m = cmd.match(/>{1,2}\s*(\S+)\s*$/);
  if (m) return m[1];
  return null;
}

/** git 명령 실행 */
export function gitExec(dir, args) {
  try {
    return execSync(`git -C "${dir}" ${args}`, {
      encoding: 'utf-8', timeout: 3000,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch { return ''; }
}

/** stdin 읽기 */
export async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data;
}

// ============================================================================
// 응답 헬퍼
// ============================================================================

/** PreToolUse deny */
export function deny(reason) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

/** PreToolUse allow */
export function allow(reason) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

/** PreToolUse ask — settings.allow에 걸리더라도 사용자 확인을 받게 한다 */
export function ask(reason) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

/** PreToolUse pass-through */
export function passThrough() {
  process.exit(0);
}

/** PermissionRequest allow */
export function permAllow(reason) {
  console.log(JSON.stringify({
    continue: true,
    hookSpecificOutput: {
      hookEventName: 'PermissionRequest',
      decision: { behavior: 'allow', reason },
    },
  }));
  process.exit(0);
}

/** PermissionRequest pass-through */
export function permPassThrough() {
  console.log(JSON.stringify({ continue: true }));
  process.exit(0);
}
