# AGENTS.md

Claude Code 외의 AI 에이전트(Codex, Cursor 등)가 이 워크스페이스에서 작업할 때 따르는 운영 규칙입니다.

## 기본 응답

- 한국어로 응답한다.
- 코드 주석과 커밋 메시지도 한국어를 기본으로 하되, 식별자는 프로젝트 관례를 따른다.
- 변경 전에는 현재 저장소와 브랜치를 확인하고, 사용자 변경사항을 되돌리지 않는다.

## 지식 탐색 순서

도메인, 정책, 기능, 코드 변경과 관련된 요청은 바로 코드를 뒤지기 전에
`CLAUDE.md`의 "3계층 지식 구조 > 탐색 순서"를 따라 ontology → wiki → 코드 순으로 확인한다.

탐색 중 ontology/wiki에 없는 도메인 지식을 발견하면 후보로 제안한다. 사용자 승인 없이 ontology/wiki를 임의로 보강하지 않는다.

## 워크스페이스 구조

- `ontology/`: 개념, 관계, 코드 위치를 담는 YAML 지식 계층이다.
- `wiki/`: 비즈니스 정책, 의사결정, 플로우를 담는 Markdown 문서 계층이다.
- `projects/`: 실제 코드 저장소들이 위치한다. 이 디렉토리는 워크스페이스 저장소의 커밋 대상이 아니다.

`projects/{repo}/`는 격리 구조로 운영한다.

```text
projects/{repo}/
├── main/       # 기본 브랜치 checkout, 읽기 전용
└── worktrees/  # 기능별 작업 브랜치
```

## 코드 수정 규칙

- `projects/*/main/`은 읽기 전용으로 취급한다.
- 프로젝트 코드는 반드시 `projects/{repo}/worktrees/{name}/` 아래에서 수정한다.
- 워크트리가 없으면 아래 명령으로 생성한다. 상세 절차는 `.claude/skills/worktree/SKILL.md`를 참고한다.
  ```bash
  # GIT_ROOT: projects/{repo}/main 의 git 루트
  git -C ${GIT_ROOT} worktree add ../worktrees/<dir-name> -b <branch-name>
  # dir-name = branch-name의 '/' → '-' 치환
  # 생성 후 워크스페이스 루트의 .claude/hooks를 심볼릭 링크로 연결한다
  ```
- 워크스페이스 파일(`AGENTS.md`, `CLAUDE.md`, `.claude/`, `wiki/`, `ontology/` 등)을 수정할 때는 먼저 `git branch --show-current`를 확인한다.
- 워크스페이스 저장소가 `main`이면 작업 브랜치를 만든 뒤 수정한다.
- `projects/` 하위 파일을 워크스페이스 저장소에 커밋하지 않는다.

## 커밋 메시지 형식

slash command(`/commit`)를 실행할 수 없는 에이전트는 아래 형식으로 직접 커밋한다.

```
[ISSUE-KEY] 제목 (40자 이내, 이슈 키 없으면 생략)

- 변경사항 1
- 변경사항 2
```

- 제목과 본문 사이에 빈 줄을 둔다.
- 본문은 `-` bullet으로 구체적 변경사항을 나열한다.
- 한국어로 작성한다. 식별자(클래스명, 메서드명 등)는 그대로 유지한다.
- `Co-Authored-By` 라인은 추가하지 않는다.
- 커밋 전 `git status`로 민감 파일(`.env*`, `*.key`, `*.pem`)이 포함되지 않았는지 확인한다.

## Git 및 PR 안전 규칙

- PR 생성까지만 수행한다. PR merge는 수행하지 않는다.
- `gh pr merge`, `gh pr close`, `gh issue close`는 실행하지 않는다.
- `git push --force` 또는 `git push -f`는 실행하지 않는다.
- `git reset --hard`, `git clean`, 강제 브랜치 삭제는 사용자가 명시적으로 요청한 경우에만 실행한다.
- 커밋이나 push 전에 현재 저장소가 워크스페이스인지 프로젝트 repo인지 확인한다.
- 보호 브랜치(`main`, `master`, `develop`)에서 직접 커밋하지 않는다.

## DB 접근 규칙

- DB 는 `.mcp.json` 의 `db-read` 서버(읽기 전용 계정)로만 조회한다.
- DB 접속 정보는 macOS 키체인(`ai-workspace.db.<프로필>`)에 있다. 키체인 값을 조회하는 명령(`security find-generic-password` 등)을 실행하지 않고, `.claude/scripts/db-*` 를 수정하지 않는다.
- `db-write` 서버는 쓰지 않는다. 쓰기 1시간 승인과 만료를 확인하는 훅은 Claude Code 에서만 동작하기 때문이다. 데이터 변경이 필요하면 사용자에게 Claude Code 의 `/db write` 를 쓰도록 안내한다.
- `.claude/state/` 의 승인 기록을 만들거나 고치지 않는다.

## Claude 구성 참고 방식

이 저장소에는 Claude Code용 설정이 포함되어 있다.

- `CLAUDE.md`: 워크스페이스 개요와 핵심 운영 원칙
- `.claude/rules/`: 세부 규칙
- `.claude/skills/`: Claude slash command용 절차 문서
- `.claude/hooks/`: Claude Code 권한 및 안전장치

이 문서를 따르는 에이전트는 Claude slash command나 hook을 자동 실행하지 않는다. 다만 필요한 경우 `.claude/skills/*/SKILL.md`와 `.claude/rules/*.md`를 절차 문서로 읽고, 각자 실행 가능한 명령과 파일 수정으로 옮겨 수행한다.
하위 문서에 "slash command를 사용하라" 또는 "git 명령어를 직접 실행하지 말라"는 표현이 있으면, 비-Claude 에이전트는 해당 스킬 문서의 사전 확인·안전 규칙·검증 절차를 수동으로 수행한다.

## 역할별 작업 방식

- 코드 리뷰는 에이전트가 직접 수행한다. 리뷰 요청을 받으면 버그, 회귀 위험, 누락된 테스트, 유지보수 리스크를 우선순위로 보고한다.
- PR 코드 리뷰를 관점별(정확성·설계·테스트·성능)로 나눠 볼 때는 `.claude/agents/code-reviewer.md`를 참고한다. `/pr-review --deep`이 이 에이전트를 관점마다 실행한다.
- `qa-manager`는 코드 리뷰어가 아니라 프로젝트 품질 관리자 역할로 참고한다. 릴리스 준비도, 테스트 전략, 품질 게이트, 결함 추적, 운영 리스크를 다룬다. `/pr-review --deep`에서는 요구사항 충족 검토를 맡는다.
- 요구사항/PRD는 `.claude/agents/product-owner.md`를 참고한다.
- 기술 설계는 `.claude/agents/architect.md`를 참고한다.
- 설계 비판은 `.claude/agents/design-critic.md`를 참고한다.
- 보안/정책 감사는 `.claude/agents/security-auditor.md`를 참고한다.
- 조사/원인 분석은 `.claude/agents/researcher.md`를 참고한다.
- 정체 상황 우회는 `.claude/agents/hacker.md`를 참고한다.
- 복잡도 축소는 `.claude/agents/simplifier.md`를 참고한다.
- UI/UX 검토는 `.claude/agents/designer.md`를 참고한다.

## 작업 검증

- 코드 변경 후에는 해당 프로젝트의 빌드 도구와 테스트 규칙을 확인한 뒤 가능한 범위에서 검증한다.
- Java/Kotlin 프로젝트는 `build.gradle`, `build.gradle.kts`, `gradlew`를 우선 확인한다. lint 는 `./gradlew tasks --all` 에 `spotlessApply`(Java) 또는 `ktlintFormat`(Kotlin)이 있을 때만 실행한다. `pom.xml` 만 있는 Maven 프로젝트는 지원하지 않으므로 빌드·테스트 명령을 사용자에게 확인한다.
- Node.js 프로젝트는 `package.json`의 scripts와 lockfile을 확인한다. `bun.lock` 또는 `bun.lockb`가 있고 `bun`이 설치되어 있으면 `bun`을 우선 사용하고, 아니면 `npm`/`pnpm`/`yarn` 중 lockfile에 맞는 도구를 사용한다.
- 검증이 실패하면 같은 명령을 재시도하지 말고 실패 원인을 먼저 분석한 뒤 수정한다.
- 검증을 실행하지 못했으면 이유를 최종 응답에 명확히 적는다.
