#!/usr/bin/env node
/**
 * DB 쓰기 승인 관리 — /db 스킬이 호출한다.
 *
 *   node .claude/scripts/db-write-grant.mjs grant --reason "<사유>"   1시간짜리 승인 기록 생성
 *   node .claude/scripts/db-write-grant.mjs status                    승인 상태와 남은 시간
 *   node .claude/scripts/db-write-grant.mjs revoke                    승인 즉시 회수
 *
 * grant 는 branch-guard 훅이 허용 목록과 무관하게 사용자 확인을 받게 한다.
 * 쓰기 MCP 도구(mcp__db-write__*)는 pre-tool-use 훅이 이 기록의 만료 시각을 매번 확인한다.
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  resolveCCRoot, gitExec, activeDbWriteGrant, DB_WRITE_GRANT_FILE, DB_WRITE_TTL_MS,
} from '../hooks/config.mjs';

const ccRoot = resolveCCRoot(process.cwd());
const file = resolve(ccRoot, DB_WRITE_GRANT_FILE);
const [command, ...rest] = process.argv.slice(2);

function remaining(grant) {
  const min = Math.ceil((Date.parse(grant.expiresAt) - Date.now()) / 60000);
  const until = new Date(grant.expiresAt).toLocaleString('ko-KR', { hour12: false });
  return `${until} 까지 (약 ${min}분 남음)`;
}

switch (command) {
  case 'grant': {
    const i = rest.indexOf('--reason');
    const reason = i >= 0 ? rest.slice(i + 1).join(' ').trim() : '';
    if (!reason) {
      console.error('사유가 필요합니다: grant --reason "<사유>"');
      process.exit(1);
    }
    const now = new Date();
    const grant = {
      grantedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + DB_WRITE_TTL_MS).toISOString(),
      grantedBy: gitExec(ccRoot, 'config user.email') || 'unknown',
      reason,
    };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(grant, null, 2) + '\n');
    console.log(`DB 쓰기 승인: ${remaining(grant)}`);
    break;
  }
  case 'status': {
    const grant = activeDbWriteGrant(ccRoot);
    console.log(grant ? `DB 쓰기 가능: ${remaining(grant)} / 사유: ${grant.reason}` : 'DB 쓰기 불가 (읽기 전용)');
    break;
  }
  case 'revoke': {
    rmSync(file, { force: true });
    console.log('DB 쓰기 승인을 회수했습니다. 이제 읽기 전용입니다.');
    break;
  }
  default:
    console.error('사용법: db-write-grant.mjs grant --reason "<사유>" | status | revoke');
    process.exit(1);
}
