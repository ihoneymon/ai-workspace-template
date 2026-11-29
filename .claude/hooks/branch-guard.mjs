#!/usr/bin/env node
/**
 * PreToolUse Hook — deny 가드
 *
 * 단일 책임: 절대 허용하면 안 되는 명령을 deny.
 * settings.allow보다 선행하므로, 어떤 allow 규칙이 있어도 우회 불가.
 *
 * deny 대상:
 * - 보호 브랜치(main/master/develop)에서의 직접 commit/merge
 * - 보호 브랜치로의 push (HEAD:main, +main, :main 삭제, --all/--mirror, 현재 브랜치가 보호 브랜치인 인자 없는 push)
 * - GitHub 수정 작업 (pr merge/close/comment, issue close/comment, api POST)
 * - 서브셸/인터프리터 내부에서의 금지 명령 (DENY_ANYWHERE)
 *
 * ask 대상 (settings.allow에 걸려도 사용자 확인):
 * - DB 쓰기 승인 생성(db-write-grant.mjs grant)과 .claude/state/ 를 건드리는 명령
 * - 비밀 정보 경로(~/.ssh, .env, *.pem 등)를 건드리는 명령
 */

import {
  readStdin, resolveExecDir, resolveCCRoot, gitExec, matchesAny, gitSubcommand, touchesSecret,
  PROTECTED_BRANCHES, DENY_PATTERNS, DENY_ANYWHERE, DB_WRITE_GRANT_COMMAND, KEYCHAIN_SECRET_COMMAND, deny, ask, passThrough,
} from './config.mjs';

/** push 대상 중 보호 브랜치가 있으면 그 이름을 돌려준다 */
function protectedPushTarget(rest, execDir) {
  const tokens = rest.split(/\s+/).filter(Boolean);
  if (tokens.some(t => t === '--all' || t === '--mirror')) return '모든 브랜치';
  const positional = tokens.filter(t => !t.startsWith('-'));
  const refspecs = positional.slice(1); // 첫 번째는 remote
  if (refspecs.length === 0) {
    const current = gitExec(execDir, 'symbolic-ref --short HEAD');
    return PROTECTED_BRANCHES.test(current) ? current : null;
  }
  for (const spec of refspecs) {
    const dst = (spec.includes(':') ? spec.split(':').pop() : spec)
      .replace(/^\+/, '')
      .replace(/^refs\/heads\//, '');
    const name = dst === 'HEAD' ? gitExec(execDir, 'symbolic-ref --short HEAD') : dst;
    if (PROTECTED_BRANCHES.test(name)) return name;
  }
  return null;
}

async function main() {
  const input = await readStdin();

  let data;
  try { data = JSON.parse(input); } catch { passThrough(); return; }

  const command = data?.tool_input?.command;
  if (typeof command !== 'string' || !command.trim()) { passThrough(); return; }

  const cwd = data.cwd || process.cwd();
  const execDir = resolveExecDir(command.trim(), cwd);

  // 단순 명령: DENY_PATTERNS (^ 앵커)
  if (matchesAny(command.trim(), DENY_PATTERNS)) {
    deny('이 작업은 허용되지 않습니다. PR 머지는 직접 수행하세요.');
  }

  // 전체 문자열 검사: 서브셸, 인터프리터 내부 포함 (앵커 없음)
  if (DENY_ANYWHERE.some(p => p.test(command))) {
    deny('이 작업은 허용되지 않습니다. PR 머지는 직접 수행하세요.');
  }

  const git = gitSubcommand(command);

  // 보호 브랜치 직접 commit
  if (git?.name === 'commit') {
    if (gitExec(execDir, 'remote')) {
      const branch = gitExec(execDir, 'symbolic-ref --short HEAD');
      if (PROTECTED_BRANCHES.test(branch)) {
        deny(`${branch} 브랜치에서는 커밋할 수 없습니다. 작업 브랜치를 먼저 생성하세요.`);
      }
    }
  }

  // 보호 브랜치 직접 merge
  if (git?.name === 'merge') {
    if (gitExec(execDir, 'remote')) {
      const branch = gitExec(execDir, 'symbolic-ref --short HEAD');
      if (PROTECTED_BRANCHES.test(branch)) {
        deny(`${branch} 브랜치에서 merge할 수 없습니다. PR을 생성하세요.`);
      }
    }
  }

  // 보호 브랜치로 push
  if (git?.name === 'push') {
    const target = protectedPushTarget(git.rest, execDir);
    if (target) {
      deny(`${target}(으)로 push할 수 없습니다. 작업 브랜치를 push하고 PR을 생성하세요.`);
    }
  }

  // 키체인 비밀 값 조회 → 차단 (DB 비밀번호 등이 대화에 노출된다)
  if (KEYCHAIN_SECRET_COMMAND.test(command)) {
    deny('키체인의 비밀 값을 조회하는 명령은 실행할 수 없습니다. 등록 여부는 bash .claude/scripts/db-keychain.sh check 로 확인하세요.');
  }

  // DB 쓰기 승인 생성·승인 기록 조작 → 사용자 확인
  if (DB_WRITE_GRANT_COMMAND.test(command)) {
    ask('DB 쓰기 승인(1시간)을 만들거나 승인 기록을 건드리는 명령입니다. 대상 DB 와 사유를 확인하고 승인하세요.');
  }

  // 비밀 정보 경로 → 사용자 확인
  if (touchesSecret(command, cwd, resolveCCRoot(cwd))) {
    ask('비밀 정보 경로(~/.ssh, .env, 키 파일 등)를 다루는 명령입니다. 내용이 에이전트에 노출될 수 있으니 확인하세요.');
  }

  passThrough();
}

main();
