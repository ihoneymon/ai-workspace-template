#!/usr/bin/env node
/**
 * PreToolUse Hook — 도구 타입 + 경로 기반 허용
 *
 * 단일 책임: 도구 타입(Read/Edit/Write)과 file_path 경로만으로 판단.
 * Bash 명령 내용은 분석하지 않음 (PermissionRequest가 담당).
 */

import { resolve, relative } from 'node:path';
import {
  readStdin, resolveCCRoot, isInsideCC, isWriteAllowed, SECRET_PATH,
  activeDbWriteGrant, DB_WRITE_TOOL_PREFIX, PROTECTED_CC_PATH, CONFIRM_CC_PATH,
  allow, deny, ask, passThrough,
} from './config.mjs';

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit']);

async function main() {
  const input = await readStdin();

  let data;
  try { data = JSON.parse(input); } catch { passThrough(); return; }

  const toolName = data?.tool_name;
  const cwd = data?.cwd || process.cwd();
  const ccRoot = resolveCCRoot(cwd);

  // DB 쓰기 도구 → /db write 승인이 살아 있을 때만 통과 (통과해도 호출마다 사용자 확인은 그대로)
  if (typeof toolName === 'string' && toolName.startsWith(DB_WRITE_TOOL_PREFIX)) {
    if (!activeDbWriteGrant(ccRoot)) {
      deny('DB 쓰기 승인이 없거나 만료됐습니다(유효 1시간). /db write 로 승인을 받은 뒤 다시 시도하세요.');
    }
    passThrough();
    return;
  }

  // 읽기 도구 → 워크스페이스 안이고 비밀 경로가 아니면 allow.
  // 그 외는 pass-through 하여 settings.deny 또는 사용자 확인에 맡긴다
  if (READ_TOOLS.has(toolName)) {
    const toolInput = data?.tool_input ?? {};
    const target = resolve(cwd, toolInput.file_path ?? toolInput.path ?? '.');
    const touched = [target, toolInput.pattern, toolInput.glob].filter(Boolean).join(' ');
    if (isInsideCC(target, ccRoot) && !SECRET_PATH.test(touched)) {
      allow(`${toolName} (워크스페이스 내부 읽기)`);
      return;
    }
    passThrough();
    return;
  }

  // 쓰기 도구 → 경로 기반 판단
  if (WRITE_TOOLS.has(toolName)) {
    const filePath = data?.tool_input?.file_path;
    if (filePath) {
      const absPath = resolve(cwd, filePath);
      // 승인 기록과 DB 래퍼 스크립트는 직접 수정할 수 없다
      if (isInsideCC(absPath, ccRoot) && PROTECTED_CC_PATH.test(relative(ccRoot, absPath))) {
        deny(`.claude/state/ 와 .claude/scripts/db-* 는 직접 수정할 수 없습니다. 바꿔야 하면 사용자가 직접 수정하세요.`);
      }
      // CC 외부 경로 → pass-through (settings.allow 또는 사용자 확인으로 위임)
      if (!isInsideCC(absPath, ccRoot)) {
        passThrough();
        return;
      }
      // 안전장치·CI 설정 → 매번 사용자 확인
      if (CONFIRM_CC_PATH.test(relative(ccRoot, absPath))) {
        ask('안전장치(훅·settings) 또는 CI 설정 파일입니다. 바뀌는 내용을 확인한 뒤 승인하세요.');
        return;
      }
      // CC 내부 허용 경로 → allow
      if (isWriteAllowed(absPath, ccRoot)) {
        allow(`${toolName} (허용 경로)`);
        return;
      }
    }
    deny(`${toolName}은 허용된 경로에서만 사용 가능합니다. projects/*/main/은 읽기 전용입니다.`);
    return;
  }

  // 그 외 (Bash 포함) → pass-through
  passThrough();
}

main();
