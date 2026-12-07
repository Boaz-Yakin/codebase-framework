/**
 * tests/framework.test.mjs
 * Zero-dependency regression tests for framework validation, sync, and initializer scripts.
 * Run with: node --test tests/framework.test.mjs
 */

import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { validateArchitecture } from '../scripts/validate-arch.mjs'
import { syncDocs } from '../scripts/sync-docs.mjs'
import { syncAgentRules, checkAgentRulesSync } from '../scripts/sync-agent-rules.mjs'
import { initProject } from '../scripts/init-project.mjs'
import { checkDangerousCommand, extractCommandFromInput } from '../scripts/hook-guard.mjs'
import { runStopHook } from '../scripts/hook-stop.mjs'
import { StepExecutor } from '../scripts/execute.mjs'

const tempDirs = []

function makeTempWorkspace(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codebase-fw-test-'))
  tempDirs.push(dir)
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, content, 'utf8')
  }
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('validate-arch.mjs', () => {
  it('skips cleanly when src/ does not exist', () => {
    const dir = makeTempWorkspace()
    const res = validateArchitecture(dir)
    assert.equal(res.skipped, true)
    assert.equal(res.errors.length, 0)
  })

  it('RULE 1: catches external API calls (including template literals) in Client Components only', () => {
    const dir = makeTempWorkspace({
      'src/components/BadClient.tsx': `
'use client'
export async function load() {
  await fetch('https://api.example.com/v1')
  await fetch(\`https://api.example.com/v2\`)
  await axios.get('https://api.example.com/v3')
  const client = axios.create({ baseURL: 'https://api.example.com' })
  return client
}
`,
      'src/components/GoodClient.tsx': `
'use client'
export async function load() {
  // fetch('https://commented-out.example.com')
  return fetch('/api/items')
}
`,
      'src/app/page.tsx': `
export default async function Page() {
  await fetch('https://api.example.com/server-ok')
  return null
}
`,
    })

    const res = validateArchitecture(dir)
    assert.equal(res.rules.rule1.length, 4)
    assert.ok(res.rules.rule1.every((line) => line.startsWith('src/components/BadClient.tsx:')))
  })

  it('RULE 2: catches dot, bracket, destructured, and same-line mixed secret env vars in Client Components', () => {
    const dir = makeTempWorkspace({
      'src/components/SecretClient.tsx': `
'use client'
const a = process.env.NEXT_PUBLIC_APP_URL + process.env.DATABASE_URL
const b = process.env['SUPABASE_SERVICE_ROLE_KEY']
const { AUTH_SECRET, NEXT_PUBLIC_SUPABASE_URL } = process.env
const ok = process.env.NODE_ENV
export { a, b, AUTH_SECRET, NEXT_PUBLIC_SUPABASE_URL, ok }
`,
    })

    const res = validateArchitecture(dir)
    assert.equal(res.rules.rule2.length, 3)
    assert.match(res.rules.rule2[0], /\[DATABASE_URL\]/)
    assert.match(res.rules.rule2[1], /\[SUPABASE_SERVICE_ROLE_KEY\]/)
    assert.match(res.rules.rule2[2], /\[AUTH_SECRET\]/)
  })

  it('RULE 3: catches explicit any (including generics) while ignoring strings, comments, tests, and d.ts', () => {
    const dir = makeTempWorkspace({
      'src/lib/bad.ts': `
export function f(x: any) { return x as any }
export const map: Record<string, any> = {}
export const list: Array<any> = []
export const arr: any[] = []
`,
      'src/lib/good.ts': `
// returns: any (comment should be ignored)
export const msg = 'type: any as any Record<string, any>'
export const suppressed: any = 1 // eslint-disable-line
export function safe(x: unknown): string { return String(x) }
`,
      'src/types/global.d.ts': `declare const x: any`,
      'src/lib/bad.test.ts': `const x: any = 1; export { x }`,
    })

    const res = validateArchitecture(dir)
    assert.equal(res.rules.rule3.length, 4)
    assert.ok(res.rules.rule3.every((line) => line.startsWith('src/lib/bad.ts:')))
  })

  it('RULE 4: catches DB access outside services/ and allows services/ plus lib/supabase.ts', () => {
    const dir = makeTempWorkspace({
      'src/app/api/items/route.ts': `
export async function GET() {
  await supabase.from('items').select('*')
  await supabase.rpc('my_fn')
  await supabase.auth.admin.listUsers()
  await prisma.user.findMany()
  await db.select().from('items')
  await knex('items')
}
`,
      'src/services/item.service.ts': `
export async function list() {
  return supabase.from('items').select('*')
}
`,
      'src/lib/supabase.ts': `
export const init = () => new PrismaClient()
`,
      'src/lib/supabase/server.ts': `
export const init = () => supabase.from('ok')
`,
    })

    const res = validateArchitecture(dir)
    assert.equal(res.rules.rule4.length, 6)
    assert.ok(res.rules.rule4.every((line) => line.startsWith('src/app/api/items/route.ts:')))
  })

  it('RULE 5: warns on stray console.log in both .ts and .js production files, ignoring comments and tests', () => {
    const dir = makeTempWorkspace({
      'src/lib/util.ts': `
// console.log('ignored')
export function run() { console.log('ts leak') }
`,
      'src/lib/legacy.js': `
export function runJs() { console.log('js leak') }
`,
      'src/lib/util.test.ts': `console.log('test ok')`,
    })

    const res = validateArchitecture(dir)
    assert.equal(res.errors.length, 0)
    assert.equal(res.rules.rule5.length, 2)
  })
})

describe('sync-docs.mjs & sync-agent-rules.mjs', () => {
  it('parses ADR headings, TRD statuses, and task checkboxes accurately without false positives', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# Project: Demo\n',
      'docs/01_PRD.md': `
# PRD-001: Demo
## 1. Problem Statement
Real problem.
## 2. Target Users
Real users.
## 3. Core Features
| F-001 | Auth | Login | P0 |
## 4. Out of Scope
Mobile app.
## 5. Success Metrics
p95 < 300ms.
`,
      'docs/02_ADR.md': `
# ADR
## ADR-001: Next.js
Decision text.
\`\`\`markdown
## ADR-999: Example inside code block must NOT be counted
\`\`\`
`,
      'docs/03_TRD.md': `
# TRD
구현 완료 후 Status를 Done으로 업데이트한다.
## TRD-001: Auth
**Status**: \`Proposed\` | \`In Progress\` | \`Done\`
관련 PRD 기능: F-001
## TRD-002: Dashboard
**Status**: \`In Progress\`
\`\`\`markdown
**Status**: Done
\`\`\`
`,
      'task.md': `
# Tasks
> 안내: 진행중은 \`[/]\`, 완료는 \`[x]\`로 표시합니다.
- [ ] 1.1 [F-001] Auth setup
- [x] 0.1 PRD done
`,
      '.knowledge/README.md': '# KB\n',
      '.knowledge/patterns/api.md': '# API\n',
    })

    syncAgentRules(dir)
    const res = syncDocs(dir, { strict: true })

    assert.equal(res.failed, false)
    assert.equal(res.info.adrCount, 1)
    assert.equal(res.info.trdStatus.template, 1)
    assert.equal(res.info.trdStatus.inProgress, 1)
    assert.equal(res.info.trdStatus.done, 0)
    assert.equal(res.info.tasks.todo, 1)
    assert.equal(res.info.tasks.inProgress, 0)
    assert.equal(res.info.tasks.done, 1)
    assert.equal(res.info.agentRulesInSync, true)
  })

  it('fails when required docs are missing or when AI rule files drift in strict mode', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# Original\n',
      'CLAUDE.md': '# Drifted\n',
      'GEMINI.md': '# Drifted\n',
    })

    const res = syncDocs(dir, { strict: false })
    assert.equal(res.failed, true)
    assert.ok(res.errors.some((e) => e.includes('docs/01_PRD.md')))
    assert.equal(checkAgentRulesSync(dir).inSync, false)
  })
})

describe('init-project.mjs', () => {
  it('safely replaces special chars without BOM, syncs rule files, applies UI preset, and handles .gitkeep cleanly', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# 프로젝트: {프로젝트명}\n작성자: {이름}\n',
      'docs/01_PRD.md': '# PRD: {프로젝트명}\n<!-- 작성일: YYYY-MM-DD | 작성자: {이름} -->\n작성일: {YYYY-MM-DD}\n',
      'docs/02_ADR.md': '# ADR\n결정자: {이름}\n결정일: {YYYY-MM-DD}\n',
      'docs/03_TRD.md': '# TRD\n작성자: {이름}\n',
      'docs/04_UI_GUIDE.md': '# Default UI Guide\n',
      'docs/ui-presets/b2b-saas.md': '# B2B SaaS UI Guide for {프로젝트명}\n',
      'task.md': '# Tasks for {프로젝트명}\n',
      'src/app/page.tsx': 'export default function Page() { return null }\n',
    })

    const res = initProject(dir, {
      projectName: 'Acme / Foo & Bar \\ Baz',
      author: 'Kim & Lee',
      uiPreset: 'b2b-saas',
      today: '2026-12-06',
    })

    assert.equal(res.appliedPreset, 'b2b-saas')

    // Check UTF-8 without BOM and exact replacement
    const agentsBuf = fs.readFileSync(path.join(dir, 'AGENTS.md'))
    assert.notEqual(agentsBuf[0], 0xef, 'Must not contain UTF-8 BOM')
    const agentsText = agentsBuf.toString('utf8')
    assert.ok(agentsText.includes('# 프로젝트: Acme / Foo & Bar \\ Baz'))
    assert.ok(agentsText.includes('작성자: Kim & Lee'))

    // Derived rule files synced automatically
    assert.equal(checkAgentRulesSync(dir).inSync, true)

    // UI preset applied & placeholder substituted
    const uiGuide = fs.readFileSync(path.join(dir, 'docs/04_UI_GUIDE.md'), 'utf8')
    assert.ok(uiGuide.includes('# B2B SaaS UI Guide for Acme / Foo & Bar \\ Baz'))

    // Non-empty existing dir should NOT get .gitkeep; new empty dirs SHOULD get .gitkeep
    assert.equal(fs.existsSync(path.join(dir, 'src/app/.gitkeep')), false)
    assert.equal(fs.existsSync(path.join(dir, 'src/services/.gitkeep')), true)
  })
})

describe('hook-guard.mjs', () => {
  it('blocks destructive shell, git, and SQL variants (case-insensitive)', () => {
    const dangerous = [
      'rm -rf ./src',
      'rm -fr build',
      'rm -r -f dist',
      'git push --force origin main',
      'git push -f origin main',
      'git reset --hard HEAD~1',
      'git clean -fdx',
      'psql -c "drop table users;"',
      'TRUNCATE TABLE audit_logs;',
    ]
    for (const cmd of dangerous) {
      assert.equal(checkDangerousCommand(cmd).blocked, true, `Expected blocked: ${cmd}`)
    }
  })

  it('allows safe development commands and extracts JSON stdin payloads', () => {
    const safe = [
      'npm run test',
      'git status --short',
      'git push origin feat-auth',
      'git push --force-with-lease origin feat-auth',
      'rm temp.log',
    ]
    for (const cmd of safe) {
      assert.equal(checkDangerousCommand(cmd).blocked, false, `Expected allowed: ${cmd}`)
    }
    const extracted = extractCommandFromInput(JSON.stringify({ tool_input: { command: 'rm -rf /tmp/x' } }))
    assert.equal(extracted, 'rm -rf /tmp/x')
  })
})

describe('hook-stop.mjs', () => {
  it('skips cleanly when stop_hook_active is true or HARNESS_EXECUTOR=1', () => {
    const dir = makeTempWorkspace({
      'src/lib/bad.ts': 'export const x: any = 1\n',
    })

    const r1 = runStopHook(dir, { payload: { stop_hook_active: true }, env: {} })
    assert.equal(r1.ok, true)
    assert.equal(r1.skipped, 'stop_hook_active')

    const r2 = runStopHook(dir, { payload: {}, env: { HARNESS_EXECUTOR: '1' } })
    assert.equal(r2.ok, true)
    assert.equal(r2.skipped, 'harness_executor')
  })

  it('fails on architecture violations and runs conditional package.json scripts when installed', () => {
    const dir = makeTempWorkspace({
      'src/lib/bad.ts': 'export const x: any = 1\n',
      'package.json': JSON.stringify({ scripts: { test: 'vitest' } }),
      'node_modules/.keep': '',
    })

    const res = runStopHook(dir, {
      payload: {},
      env: {},
      runScript: (name) => ({ ok: false, output: `${name} failed` }),
    })
    assert.equal(res.ok, false)
    assert.equal(res.failures.length, 2)
    assert.match(res.failures[0], /RULE 3/)
    assert.match(res.failures[1], /npm run test failed/)
  })
})

describe('execute.mjs (StepExecutor)', () => {
  function createGitMock() {
    const calls = []
    const runGit = (args) => {
      calls.push(args.join(' '))
      if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { status: 0, stdout: 'feat-0-mvp\n', stderr: '' }
      if (args[0] === 'diff' && args[1] === '--cached') return { status: 1, stdout: '', stderr: '' }
      return { status: 0, stdout: '', stderr: '' }
    }
    return { calls, runGit }
  }

  it('rejects false LLM completion via independent validate-arch gate, retries with error feedback, then succeeds', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# Rules\n',
      'phases/index.json': JSON.stringify({ phases: [{ dir: '0-mvp', status: 'pending' }] }),
      'phases/0-mvp/index.json': JSON.stringify({
        project: 'Demo',
        phase: '0-mvp',
        steps: [{ step: 0, name: 'core-types', status: 'pending' }],
      }),
      'phases/0-mvp/step0.md': '# Step 0\nCreate types.\n',
    })

    const { calls, runGit } = createGitMock()
    const seenPrompts = []

    const executor = new StepExecutor('0-mvp', {
      rootDir: dir,
      runGit,
      logger: () => {},
      invokeAgent: ({ prompt, attempt }) => {
        seenPrompts.push(prompt)
        const srcFile = path.join(dir, 'src/types/core.ts')
        fs.mkdirSync(path.dirname(srcFile), { recursive: true })
        if (attempt === 1) {
          // Violates RULE 3 ('any') even though agent marks completed!
          fs.writeFileSync(srcFile, 'export type Bad = any\nexport const v: any = 1\n', 'utf8')
        } else {
          fs.writeFileSync(srcFile, 'export type Good = { id: string }\n', 'utf8')
        }
        const idxPath = path.join(dir, 'phases/0-mvp/index.json')
        const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'))
        idx.steps[0].status = 'completed'
        idx.steps[0].summary = 'Added core types'
        fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2), 'utf8')
        return { exitCode: 0, stdout: 'ok', stderr: '' }
      },
    })

    const res = executor.run()
    assert.equal(res.exitCode, 0)
    assert.equal(seenPrompts.length, 2)
    assert.match(seenPrompts[1], /Independent verification gate failed/)
    assert.match(seenPrompts[1], /RULE 3/)
    assert.ok(calls.some((c) => c.startsWith('commit -m feat(0-mvp): step 0')))
    assert.ok(calls.some((c) => c.startsWith('commit -m chore(0-mvp): step 0 metadata')))

    const top = JSON.parse(fs.readFileSync(path.join(dir, 'phases/index.json'), 'utf8'))
    assert.equal(top.phases[0].status, 'completed')
  })

  it('recovers automatically when agent writes corrupted JSON to index.json', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# Rules\n',
      'phases/0-mvp/index.json': JSON.stringify({
        project: 'Demo',
        phase: '0-mvp',
        steps: [{ step: 1, name: 'init', status: 'pending' }],
      }),
      'phases/0-mvp/step1.md': '# Step 1\n',
    })

    const { runGit } = createGitMock()
    const executor = new StepExecutor('0-mvp', {
      rootDir: dir,
      runGit,
      logger: () => {},
      invokeAgent: ({ attempt }) => {
        const idxPath = path.join(dir, 'phases/0-mvp/index.json')
        if (attempt === 1) {
          fs.writeFileSync(idxPath, '{ invalid json', 'utf8')
        } else {
          const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'))
          idx.steps[0].status = 'completed'
          idx.steps[0].summary = 'Recovered cleanly'
          fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2), 'utf8')
        }
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    })

    const res = executor.run()
    assert.equal(res.exitCode, 0)
  })

  it('leaves broken code uncommitted on max-retry failure and exits 2 immediately on blocked', () => {
    const dirFail = makeTempWorkspace({
      'AGENTS.md': '# Rules\n',
      'phases/index.json': JSON.stringify({ phases: [{ dir: '0-mvp', status: 'pending' }] }),
      'phases/0-mvp/index.json': JSON.stringify({
        project: 'Demo',
        phase: '0-mvp',
        steps: [{ step: 0, name: 'fail-step', status: 'pending' }],
      }),
      'phases/0-mvp/step0.md': '# Step 0\n',
    })

    const { calls: failGitCalls, runGit: failRunGit } = createGitMock()
    const failExec = new StepExecutor('0-mvp', {
      rootDir: dirFail,
      maxRetries: 2,
      runGit: failRunGit,
      logger: () => {},
      invokeAgent: () => ({ exitCode: 1, stdout: '', stderr: 'timed out', timedOut: true }),
    })

    const failRes = failExec.run()
    assert.equal(failRes.exitCode, 1)
    assert.equal(failGitCalls.some((c) => c.startsWith('commit ')), false, 'Must NOT commit broken code on failure')

    const dirBlocked = makeTempWorkspace({
      'AGENTS.md': '# Rules\n',
      'phases/index.json': JSON.stringify({ phases: [{ dir: '0-mvp', status: 'pending' }] }),
      'phases/0-mvp/index.json': JSON.stringify({
        project: 'Demo',
        phase: '0-mvp',
        steps: [{ step: 0, name: 'need-key', status: 'pending' }],
      }),
      'phases/0-mvp/step0.md': '# Step 0\n',
    })

    let blockedAttempts = 0
    const { runGit: blockedRunGit } = createGitMock()
    const blockedExec = new StepExecutor('0-mvp', {
      rootDir: dirBlocked,
      runGit: blockedRunGit,
      logger: () => {},
      invokeAgent: () => {
        blockedAttempts++
        const idxPath = path.join(dirBlocked, 'phases/0-mvp/index.json')
        const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'))
        idx.steps[0].status = 'blocked'
        idx.steps[0].blocked_reason = 'Missing STRIPE_SECRET_KEY'
        fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2), 'utf8')
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    })

    const blockedRes = blockedExec.run()
    assert.equal(blockedRes.exitCode, 2)
    assert.equal(blockedAttempts, 1)
  })

  it('supports --dry-run without invoking agent CLI or git', () => {
    const dir = makeTempWorkspace({
      'AGENTS.md': '# Rules\n',
      'phases/0-mvp/index.json': JSON.stringify({
        project: 'Demo',
        phase: '0-mvp',
        steps: [{ step: 0, name: 'setup', status: 'pending' }],
      }),
      'phases/0-mvp/step0.md': '# Step 0\n',
    })

    let invoked = false
    const exec = new StepExecutor('0-mvp', {
      rootDir: dir,
      dryRun: true,
      logger: () => {},
      invokeAgent: () => {
        invoked = true
        return { exitCode: 0, stdout: '', stderr: '' }
      },
    })

    const res = exec.run()
    assert.equal(res.exitCode, 0)
    assert.equal(res.status, 'dry-run')
    assert.equal(invoked, false)
  })
})
