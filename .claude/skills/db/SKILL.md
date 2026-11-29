---
name: db
disable-model-invocation: true
description: |
  googleapis/mcp-toolbox 기반 DB MCP 를 관리하는 스킬.
  기본은 읽기 전용(db-read)이고, 사용자 승인을 받아 1시간 동안만 쓰기(db-write)를 연다.
argument-hint: "[status | setup | write <사유> | revoke]"
allowed-tools:
  - "Bash(node .claude/scripts/db-write-grant.mjs status)"
  - "Bash(node .claude/scripts/db-write-grant.mjs revoke)"
  - "Bash(which toolbox)"
  - "Bash(toolbox --version)"
  - "Bash(test *)"
  - "Bash(cp .mcp.json.example .mcp.json)"
  - Read
  - AskUserQuestion
---

# db

DB 는 [MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox)(`toolbox`)로 연결한다.
MCP 서버를 두 개 둔다.

| 서버 | 계정 | 쓸 수 있는 때 |
|------|------|---------------|
| `db-read` | `DB_RO_USER` (SELECT 권한만) | 항상. 승인 불필요 |
| `db-write` | `DB_RW_USER` (필요한 테이블에만 최소 권한) | `/db write` 승인 후 **1시간**. 호출마다 사용자 확인 |

## 안전장치 (훅이 강제한다)

- `mcp__db-write__*` 도구는 `pre-tool-use` 훅이 승인 기록(`.claude/state/db-write-grant.json`)의 만료 시각을 **호출마다** 확인한다. 기록이 없거나 1시간이 지났으면 deny 한다.
- 승인 기록은 `node .claude/scripts/db-write-grant.mjs grant` 로만 만든다. 이 명령은 `branch-guard` 훅이 허용 목록과 무관하게 **사용자 확인**을 받게 한다.
- `.claude/state/` 는 Edit/Write·리다이렉트·`cp` 등으로 직접 만들 수 없다.
- `db-read` 는 읽기 전용 계정이 1차 방어선이다. 세션 읽기 전용 설정(Postgres `default_transaction_read_only`, MySQL `transaction_read_only`)은 2차 방어선이다.
- 이 훅은 Claude Code 에서만 동작한다. Codex·Cursor 등은 `db-write` 서버를 쓰지 않는다(`AGENTS.md`).

## 실행 절차

### `/db` 또는 `/db status`

1. `node .claude/scripts/db-write-grant.mjs status` 를 실행해 결과를 그대로 알린다.
2. `.mcp.json` 이 없으면 `/db setup` 을 안내한다.

### `/db setup`

1. `which toolbox` 로 설치를 확인한다. 없으면 사용자에게 `! brew install mcp-toolbox` 를 직접 실행하도록 안내한다. 대신 설치하지 않는다.
2. `.mcp.json` 이 없으면 `cp .mcp.json.example .mcp.json` 으로 만든다. 이미 있으면 덮어쓰지 않고, `.mcp.json.example` 의 `db-read`·`db-write` 항목을 직접 합치도록 안내한다.
3. 아래 환경 변수를 셸 설정(예: `~/.zshrc`, `direnv` 의 `.envrc`)에 넣도록 안내한다. 값은 대화에 붙여 넣지 말라고 알린다. 비밀번호를 파일에 직접 쓰지 않는다.

   | 변수 | 설명 |
   |------|------|
   | `DB_ENGINE` | `postgres` 또는 `mysql`. 필수 (`.mcp.json` 의 설정 파일 경로에 쓰인다) |
   | `DB_HOST`, `DB_PORT`, `DB_NAME` | 접속 정보. `DB_PORT` 는 필수 |
   | `DB_RO_USER`, `DB_RO_PASSWORD` | 읽기 전용 계정 |
   | `DB_RW_USER`, `DB_RW_PASSWORD` | 쓰기 계정. 없으면 `db-write` 서버는 시작에 실패하고 읽기만 쓴다 |

4. 환경 변수를 넣은 뒤 Claude Code 를 다시 시작하거나 `/mcp` 로 서버 상태를 확인하라고 안내한다.

### `/db write <사유>`

1. 사유가 없으면 무엇을 왜 바꾸려는지 묻는다(열린 질문, 텍스트로 묻고 기다린다).
2. AskUserQuestion 으로 확인한다. 질문에 대상 DB(`DB_NAME`, 환경), 사유, 유효 시간(1시간)을 적는다.
   - 선택지: "승인 (1시간)" / "취소"
   - 빈 응답이나 "취소"면 승인하지 않고 끝낸다.
3. 승인되면 `node .claude/scripts/db-write-grant.mjs grant --reason "<사유>"` 를 실행한다. 훅이 한 번 더 사용자 확인을 요청한다.
4. 만료 시각을 알리고, 쓰기 쿼리는 실행 전에 SQL 전문과 영향 범위(대상 테이블, 예상 행 수)를 먼저 보여 주겠다고 알린다.

### `/db revoke`

1. `node .claude/scripts/db-write-grant.mjs revoke` 를 실행한다.

## 쓰기 쿼리를 실행할 때

- 먼저 `db-read` 로 대상 행을 SELECT 해 영향 범위를 확인하고 보여 준다.
- `UPDATE`·`DELETE` 에는 반드시 `WHERE` 를 둔다. 조건 없는 변경, `DROP`·`TRUNCATE`·권한 변경은 하지 않는다. 사용자가 요구해도 한 번 더 확인한다.
- 실행 결과(변경 행 수)를 보고한다. 승인 시간이 끝나면 다시 `/db write` 로 받아야 한다고 알린다.
