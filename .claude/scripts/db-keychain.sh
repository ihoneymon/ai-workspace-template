#!/usr/bin/env bash
# DB 접속 정보를 macOS 키체인에 등록·확인·삭제한다.
#
#   bash .claude/scripts/db-keychain.sh set    [프로필]   # 사용자가 터미널에서 직접 실행 (대화형)
#   bash .claude/scripts/db-keychain.sh check  [프로필]   # 항목이 있는지만 확인. 값은 출력하지 않는다
#   bash .claude/scripts/db-keychain.sh delete [프로필]
#
# 프로필 기본값은 default. 키체인 service 는 ai-workspace.db.<프로필> 이다.
# 비밀번호는 security 의 입력 프롬프트로 받으므로 셸 히스토리와 프로세스 목록에 남지 않는다.

set -euo pipefail

CMD="${1:-}"
PROFILE="${2:-default}"
SERVICE="ai-workspace.db.${PROFILE}"

if ! [[ "$PROFILE" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "프로필 이름은 영문자, 숫자, '.', '_', '-' 만 쓸 수 있습니다." >&2
  exit 2
fi

if ! command -v security >/dev/null 2>&1; then
  echo "macOS 키체인(security)을 찾을 수 없습니다. 이 환경에서는 DB_HOST 등 환경 변수를 쓰세요." >&2
  exit 1
fi

PLAIN_FIELDS="engine host port name ro_user rw_user"
SECRET_FIELDS="ro_password rw_password"
ALL_FIELDS="engine host port name ro_user ro_password rw_user rw_password"

exists() { security find-generic-password -s "$SERVICE" -a "$1" >/dev/null 2>&1; }

store_plain() {
  security add-generic-password -U -s "$SERVICE" -a "$1" -l "$SERVICE $1" -w "$2" >/dev/null
}

case "$CMD" in
  set)
    if ! [ -t 0 ]; then
      echo "대화형 터미널에서 직접 실행하세요. (Claude 대화창에서 실행하지 않습니다)" >&2
      exit 1
    fi
    echo "키체인 '$SERVICE' 에 DB 접속 정보를 등록합니다. 빈 값으로 Enter 하면 기존 값을 유지합니다."
    echo "rw_user / rw_password 는 쓰기(/db write)가 필요 없으면 비워 두세요."
    for field in $PLAIN_FIELDS; do
      hint=""
      [ "$field" = engine ] && hint=" (postgres | mysql)"
      exists "$field" && hint="$hint [등록됨]"
      read -r -p "$field$hint: " value
      [ -n "$value" ] && store_plain "$field" "$value"
    done
    for field in $SECRET_FIELDS; do
      state="미등록"; exists "$field" && state="등록됨"
      read -r -p "$field [$state] 를 입력할까요? (y/N): " yn
      if [ "$yn" = y ] || [ "$yn" = Y ]; then
        # -w 를 마지막에 값 없이 두면 security 가 입력을 두 번 받는다 (화면에 표시하지 않음)
        security add-generic-password -U -s "$SERVICE" -a "$field" -l "$SERVICE $field" -w
      fi
    done
    "$0" check "$PROFILE"
    ;;
  check)
    for field in $ALL_FIELDS; do
      if exists "$field"; then echo "$field : 등록됨"; else echo "$field : 없음"; fi
    done
    ;;
  delete)
    for field in $ALL_FIELDS; do
      security delete-generic-password -s "$SERVICE" -a "$field" >/dev/null 2>&1 && echo "$field : 삭제" || true
    done
    ;;
  *)
    echo "사용법: db-keychain.sh set|check|delete [프로필]" >&2
    exit 2
    ;;
esac
