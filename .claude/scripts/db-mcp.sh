#!/usr/bin/env bash
# DB MCP 서버 실행 래퍼 (.mcp.json 의 db-read, db-write 가 호출한다)
#
#   bash .claude/scripts/db-mcp.sh read|write
#
# 접속 정보와 계정을 macOS 키체인에서 읽어 이 프로세스의 환경 변수로만 넘기고 toolbox 를 실행한다.
# 셸 설정(~/.zshrc)에 export 하지 않으므로 Claude 의 Bash 환경에는 값이 들어가지 않는다.
#
# 키체인 항목: service = ai-workspace.db.<프로필>, account = 아래 FIELDS 의 키
# 프로필은 DB_PROFILE 환경 변수로 고르고, 없으면 default 를 쓴다.
# 등록은 db-keychain.sh set 으로 사용자가 직접 한다.
#
# 키체인이 없는 환경(Linux 등)에서는 같은 이름의 환경 변수(DB_HOST 등)가 이미 있으면 그 값을 쓴다.
# 값은 어떤 경우에도 출력하지 않는다.

set -euo pipefail

MODE="${1:-}"
case "$MODE" in
  read|write) ;;
  *) echo "사용법: db-mcp.sh read|write" >&2; exit 2 ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_DIR="$(cd "$SCRIPT_DIR/../mcp/db" && pwd)"
PROFILE="${DB_PROFILE:-default}"
SERVICE="ai-workspace.db.${PROFILE}"

# 키체인 account → 환경 변수 이름
COMMON_FIELDS="engine:DB_ENGINE host:DB_HOST port:DB_PORT name:DB_NAME"
if [ "$MODE" = read ]; then
  CRED_FIELDS="ro_user:DB_RO_USER ro_password:DB_RO_PASSWORD"
else
  CRED_FIELDS="rw_user:DB_RW_USER rw_password:DB_RW_PASSWORD"
fi

has_keychain() { command -v security >/dev/null 2>&1; }

missing=()
for pair in $COMMON_FIELDS $CRED_FIELDS; do
  account="${pair%%:*}"
  var="${pair##*:}"
  value=""
  if has_keychain; then
    value="$(security find-generic-password -s "$SERVICE" -a "$account" -w 2>/dev/null || true)"
  fi
  if [ -z "$value" ]; then
    value="${!var:-}"
  fi
  if [ -z "$value" ]; then
    missing+=("$account")
    continue
  fi
  export "$var=$value"
done

if [ ${#missing[@]} -gt 0 ]; then
  {
    echo "db-mcp: '$SERVICE' 에 없는 항목: ${missing[*]}"
    echo "db-mcp: 터미널에서 'bash .claude/scripts/db-keychain.sh set $PROFILE' 로 등록하세요."
    echo "db-mcp: 키체인이 잠겨 있으면(SSH 세션 등) 'security unlock-keychain' 후 다시 시도하세요."
  } >&2
  exit 1
fi

case "$DB_ENGINE" in
  postgres|mysql) ;;
  *) echo "db-mcp: engine 은 postgres 또는 mysql 이어야 합니다." >&2; exit 1 ;;
esac

if ! command -v toolbox >/dev/null 2>&1; then
  echo "db-mcp: toolbox 가 없습니다. 'brew install mcp-toolbox' 로 설치하세요." >&2
  exit 1
fi

exec toolbox --stdio --disable-version-check --disable-reload \
  --config "$CONFIG_DIR/${DB_ENGINE}-${MODE}.yaml"
