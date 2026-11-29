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
  - "Bash(bash .claude/scripts/db-keychain.sh check *)"
  - "Bash(bash .claude/scripts/db-keychain.sh check)"
  - Read
  - AskUserQuestion
---

# db

DB 는 [MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox)(`toolbox`)로 연결한다.
MCP 서버를 두 개 둔다.

| 서버 | 계정 | 쓸 수 있는 때 |
|------|------|---------------|
| `db-read` | `ro_user` (SELECT 권한만) | 항상. 승인 불필요 |
| `db-write` | `rw_user` (필요한 테이블에만 최소 권한) | `/db write` 승인 후 **1시간**. 호출마다 사용자 확인 |

두 서버 모두 `.claude/scripts/db-mcp.sh` 래퍼로 실행한다. 래퍼가 macOS 키체인에서 접속 정보(engine, host, port, name)와 계정·비밀번호를 읽어 toolbox 프로세스에만 넘긴다. 값은 셸 설정 파일, `.mcp.json`, 대화 어디에도 남지 않는다.

| 키체인 service | account |
|----------------|---------|
| `ai-workspace.db.<프로필>` (기본 `default`, `DB_PROFILE` 로 변경) | `engine`, `host`, `port`, `name`, `ro_user`, `ro_password`, `rw_user`, `rw_password` |

## 안전장치 (훅이 강제한다)

- `mcp__db-write__*` 도구는 `pre-tool-use` 훅이 승인 기록(`.claude/state/db-write-grant.json`)의 만료 시각을 **호출마다** 확인한다. 기록이 없거나 1시간이 지났으면 deny 한다.
- 승인 기록은 `node .claude/scripts/db-write-grant.mjs grant` 로만 만든다. 이 명령은 `branch-guard` 훅이 허용 목록과 무관하게 **사용자 확인**을 받게 한다.
- `.claude/state/` 는 Edit/Write·리다이렉트·`cp` 등으로 직접 만들 수 없다.
- `db-read` 는 읽기 전용 계정이 1차 방어선이다. 세션 읽기 전용 설정(Postgres `default_transaction_read_only`, MySQL `transaction_read_only`)은 2차 방어선이다.
- 키체인 비밀 값을 꺼내는 `security` 조회 명령은 settings deny 와 `branch-guard` 훅이 막는다. 등록 여부는 `db-keychain.sh check` 로만 확인한다(값은 출력하지 않는다).
- `.claude/scripts/db-*` 는 Edit/Write·리다이렉트로 고칠 수 없다. 래퍼를 고치면 비밀번호를 파일로 빼낼 수 있기 때문이다.
- 이 훅은 Claude Code 에서만 동작한다. Codex·Cursor 등은 `db-write` 서버를 쓰지 않는다(`AGENTS.md`).

## 실행 절차

### `/db` 또는 `/db status`

1. `node .claude/scripts/db-write-grant.mjs status` 를 실행해 결과를 그대로 알린다.
2. `.mcp.json` 이 없으면 `/db setup` 을 안내한다.

### `/db setup`

1. `which toolbox` 로 설치를 확인한다. 없으면 사용자에게 `! brew install mcp-toolbox` 를 직접 실행하도록 안내한다. 대신 설치하지 않는다.
2. `.mcp.json` 이 없으면 `cp .mcp.json.example .mcp.json` 으로 만든다. 이미 있으면 덮어쓰지 않고, `.mcp.json.example` 의 `db-read`·`db-write` 항목을 직접 합치도록 안내한다.
3. 접속 정보는 **사용자가 별도 터미널에서 직접** 키체인에 등록하도록 안내한다. Claude 대화창(`!` 포함)에서 실행하지 않는다. 비밀번호가 대화 기록에 남을 수 있고, 대화형 입력도 동작하지 않는다.

   ```bash
   bash .claude/scripts/db-keychain.sh set            # 프로필 default
   bash .claude/scripts/db-keychain.sh set staging    # 다른 프로필 (DB_PROFILE=staging 으로 선택)
   ```

   - engine, host, port, name, ro_user, rw_user 를 묻고, ro_password·rw_password 는 화면에 표시하지 않는 입력으로 받는다.
   - 쓰기가 필요 없으면 rw_user·rw_password 를 비워 둔다. 그러면 `db-write` 서버는 시작에 실패하고 읽기만 쓴다.
   - 값을 대화에 붙여 넣지 말라고 알린다. 사용자가 붙여 넣으면 그 값을 다시 출력하거나 파일에 쓰지 않고, 비밀번호를 바꾸도록 권한다.
4. 등록이 끝났다고 하면 `bash .claude/scripts/db-keychain.sh check [프로필]` 로 항목이 모두 있는지 확인한다.
5. Claude Code 를 다시 시작하거나 `/mcp` 로 서버 상태를 확인하라고 안내한다. 처음 읽을 때 macOS 가 키체인 접근 허용 창을 띄우면 "항상 허용"을 고르게 한다. SSH 세션처럼 키체인이 잠겨 있으면 `security unlock-keychain` 이 필요하다.
6. macOS 가 아닌 환경은 키체인 대신 `DB_ENGINE`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_RO_USER`, `DB_RO_PASSWORD`(쓰기는 `DB_RW_USER`, `DB_RW_PASSWORD`) 환경 변수를 쓴다. 래퍼는 키체인에 없는 항목을 같은 이름의 환경 변수에서 찾는다.

### `/db write <사유>`

1. 사유가 없으면 무엇을 왜 바꾸려는지 묻는다(열린 질문, 텍스트로 묻고 기다린다).
2. AskUserQuestion 으로 확인한다. 질문에 대상 DB(프로필, 환경), 사유, 유효 시간(1시간)을 적는다.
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
