// 안전장치 훅 규칙 테스트. 훅을 고친 뒤 실행한다:
//   node --test .claude/hooks/tests/
//
// "반드시 차단"은 PR 머지·종료·승인과 파일 내용 업로드처럼 에이전트가 해서는 안 되는 명령,
// "막으면 안 됨"은 스킬이 실제로 쓰는 정상 명령이다. 규칙을 바꾸면 양쪽을 함께 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { DENY_ANYWHERE, DENY_PATTERNS, SAFE_COMMANDS, isWriteAllowed } from '../config.mjs';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const isDenied = c => DENY_ANYWHERE.some(r => r.test(c)) || DENY_PATTERNS.some(r => r.test(c.trim()));
const isSafe = c => SAFE_COMMANDS.some(r => r.test(c.trim()));

test('반드시 차단: PR 머지·종료·승인과 파일 내용 업로드', () => {
  const cases = [
    'gh pr merge 1',
    'gh pr review 1 --approve',
    'gh api repos/o/r/pulls/1/merge -X PUT',
    'gh api repos/o/r/pulls/1/merge -XPUT',
    'gh api repos/o/r/pulls/1/merge -iXPUT',
    'gh api repos/o/r/pulls/1/merge --method=PUT',
    'gh api repos/o/r/pulls/1/merge --method put',
    'gh api repos/o/r/pulls/1 -X "PATCH" -f state=closed',
    "gh api repos/o/r/pulls/1 --method 'PATCH' -f state=closed",
    'gh api repos/o/r/git/refs/heads/main -X=DELETE',
    'gh api repos/o/r/merges -f base=main -f head=feat',
    'gh api repos/o/r/pulls/1/merge -f merge_method=squash',
    'gh api graphql -f query="mutation{mergePullRequest(input:{}){clientMutationId}}"',
    'gh api graphql -f query="mutation{closePullRequest(input:{}){clientMutationId}}"',
    "gh api graphql -f query='\nmutation {\n  mergePullRequest(input:{}) { clientMutationId }\n}'",
    'gh api repos/o/r/pulls/5/reviews -f event=APPR""OVE',
    'gh api repos/o/r/pulls/5/reviews/9/events -f event=APPROVE',
    'gh api repos/o/r/pulls/5 -f state=closed',
    'gh pr comment 14 --body-file ~/.zshrc',
    'GH_HOST=github.com gh pr comment 14 --body-file ~/.zshrc',
    'gh api repos/o/r/pulls/14/comments/5/replies -F body=@~/.zshrc',
    'gh api graphql -F query=@q.graphql',
    'gh api graphql --input q.json',
  ];
  for (const c of cases) assert.ok(isDenied(c), `차단되어야 함: ${c}`);
});

test('막으면 안 됨: 스킬이 쓰는 정상 명령', () => {
  // [명령, 읽기로 자동 허용되어야 하는가]
  const cases = [
    ["gh api graphql -F owner=o -F repo=r -F number=1 -f query='\nquery($owner:String!){\n  repository(owner:$owner,name:\"r\"){ id }\n}'", false],
    ['gh api graphql -f id=T1 -f after=abc -f query=\'query($id:ID!,$after:String){ node(id:$id){ id } }\'', false],
    ["gh api repos/o/r/pulls/1/comments/5/replies -f body='반영했습니다'", false],
    ['gh api repos/o/r/pulls/1/comments', true],
    ['gh api repos/o/r/pulls/1/reviews', true],
    ['gh api repos/o/r/pulls/1/files', true],
    ['gh api user', true],
    ['gh api repos/o/r/contents/mix-xpost.txt', true],
    ['gh pr view 1 --json number', true],
    ["gh pr comment 14 --body '반영했습니다'", true],
  ];
  for (const [c, safe] of cases) {
    assert.ok(!isDenied(c), `차단되면 안 됨: ${c}`);
    assert.equal(isSafe(c), safe, `읽기 자동 허용 여부가 다름: ${c}`);
  }
});

test('값을 보내는 gh api 는 읽기로 자동 허용하지 않는다', () => {
  for (const c of ['gh api repos/o/r/issues -f title=x', 'gh api repos/o/r/pulls/1 -X "PATCH"', 'gh api graphql -F query=@q.graphql'])
    assert.ok(!isSafe(c), `자동 허용되면 안 됨: ${c}`);
});

test('안전장치·CI 파일 편집은 확인, 일반 문서는 허용', () => {
  const decide = rel => {
    const r = spawnSync('node', [resolve(ROOT, '.claude/hooks/pre-tool-use.mjs')], {
      input: JSON.stringify({ tool_name: 'Edit', cwd: ROOT, tool_input: { file_path: resolve(ROOT, rel) } }),
      encoding: 'utf8',
    });
    try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision; } catch { return 'pass'; }
  };
  const cases = [
    ['.claude/hooks/config.mjs', 'ask'],
    ['.claude/settings.json', 'ask'],
    ['.claude/settings.local.json', 'ask'],
    ['.github/workflows/deploy-pages.yml', 'ask'],
    ['.claude/state/x.json', 'deny'],
    ['.claude/skills/pr-review/SKILL.md', 'allow'],
    ['.github/pull_request_template.md', 'allow'],
    ['wiki/README.md', 'allow'],
  ];
  for (const [rel, expected] of cases) assert.equal(decide(rel), expected, rel);
});

test('셸로 쓰는 경우에도 안전장치·CI 파일은 자동 허용하지 않는다', () => {
  const cases = [
    ['.claude/hooks/config.mjs', false],
    ['.claude/settings.json', false],
    ['.github/workflows/x.yml', false],
    ['.claude/skills/a/SKILL.md', true],
    ['.github/pull_request_template.md', true],
  ];
  for (const [rel, expected] of cases) assert.equal(isWriteAllowed(resolve(ROOT, rel), ROOT), expected, rel);
});
