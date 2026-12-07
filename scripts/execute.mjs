#!/usr/bin/env node
/**
 * scripts/execute.mjs
 * Cross-platform Harness Step Executor — runs phase steps sequentially in fresh
 * agent sessions with self-correction retries, independent verification gates,
 * stdin prompt piping (Windows-safe), JSON corruption recovery, and clean commits.
 *
 * Usage:
 *   node scripts/execute.mjs <phase-dir> [options]
 *   Options:
 *     --push                Push feat-<phase> branch after completion
 *     --agent <name>        Agent CLI: claude (default) | gemini | codex
 *     --max-retries <n>     Max retry attempts per step (default: 3)
 *     --timeout <sec>       Timeout per agent invocation in seconds (default: 1800)
 *     --step <n>            Execute only step number <n>
 *     --inline-docs         Inline all docs/*.md into prompt (default: path references only)
 *     --dry-run             Preview execution plan and prompts without invoking CLI or git
 *     --no-branch           Stay on current branch instead of checking out feat-<phase>
 *     --no-verify           Skip independent post-step verification gate
 *     --root <dir>          Repository root directory (default: cwd)
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { validateArchitecture } from './validate-arch.mjs'

export const AGENT_ADAPTERS = {
  claude: {
    bin: 'claude',
    args: ['-p', '--dangerously-skip-permissions', '--output-format', 'json'],
  },
  gemini: {
    bin: 'gemini',
    args: ['-p', ''],
  },
  codex: {
    bin: 'codex',
    args: ['exec', '-'],
  },
}

export function formatLocalIsoTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const offsetMin = -date.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absOffset = Math.abs(offsetMin)
  const oh = pad(Math.floor(absOffset / 60))
  const om = pad(absOffset % 60)
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${oh}${om}`
  )
}

function defaultRunGit(args, rootDir) {
  const res = spawnSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
  })
  return {
    status: res.status ?? (res.error ? 1 : 0),
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? (res.error ? res.error.message : ''),
  }
}

function defaultRunShell(command, rootDir, timeoutMs = 300_000) {
  const res = spawnSync(command, {
    cwd: rootDir,
    encoding: 'utf8',
    shell: true,
    timeout: timeoutMs,
  })
  const timedOut = res.error?.code === 'ETIMEDOUT'
  return {
    ok: !res.error && res.status === 0,
    exitCode: res.status ?? 1,
    timedOut,
    output: ((res.stdout ?? '') + '\n' + (res.stderr ?? '') + (res.error ? `\n${res.error.message}` : '')).trim(),
  }
}

function defaultInvokeAgent({ agent, prompt, rootDir, timeoutMs }) {
  const adapter = AGENT_ADAPTERS[agent]
  if (!adapter) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: `Unknown agent adapter '${agent}'. Supported: ${Object.keys(AGENT_ADAPTERS).join(', ')}`,
      timedOut: false,
      spawnError: true,
    }
  }

  const res = spawnSync(adapter.bin, adapter.args, {
    cwd: rootDir,
    input: prompt, // Pass prompt via stdin to avoid Windows CLI argv length limits
    encoding: 'utf8',
    timeout: timeoutMs,
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      HARNESS_EXECUTOR: '1', // Prevent duplicate Stop-hook runs inside executor sessions
    },
  })

  const timedOut = res.error?.code === 'ETIMEDOUT'
  const spawnError = Boolean(res.error && !timedOut)
  let stderr = res.stderr ?? ''
  if (timedOut) {
    stderr = `Agent invocation timed out after ${Math.round(timeoutMs / 1000)}s.\n${stderr}`.trim()
  } else if (spawnError) {
    stderr = `Failed to spawn '${adapter.bin}': ${res.error.message}\n${stderr}`.trim()
  }

  return {
    exitCode: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr,
    timedOut,
    spawnError,
  }
}

export class StepExecutor {
  constructor(phaseDirName, options = {}) {
    this.rootDir = path.resolve(options.rootDir ?? process.cwd())
    this.phasesDir = path.join(this.rootDir, 'phases')
    this.phaseDirName = phaseDirName
    this.phaseDir = path.join(this.phasesDir, phaseDirName)
    this.topIndexFile = path.join(this.phasesDir, 'index.json')
    this.indexFile = path.join(this.phaseDir, 'index.json')

    this.autoPush = Boolean(options.autoPush)
    this.agent = options.agent ?? 'claude'
    this.maxRetries = Math.max(1, Number(options.maxRetries ?? 3))
    this.timeoutMs = Math.max(10, Number(options.timeoutSec ?? 1800)) * 1000
    this.onlyStep = options.onlyStep !== undefined && options.onlyStep !== null ? Number(options.onlyStep) : null
    this.inlineDocs = Boolean(options.inlineDocs)
    this.dryRun = Boolean(options.dryRun)
    this.useBranch = options.useBranch !== false
    this.verifyGate = options.verifyGate !== false

    this._invokeAgentFn = options.invokeAgent ?? defaultInvokeAgent
    this._verifyStepFn = options.verifyStep ?? null
    this._runGitFn = options.runGit ?? defaultRunGit
    this._runShellFn = options.runShell ?? defaultRunShell
    this._log = options.logger ?? ((msg) => console.log(msg))

    if (!AGENT_ADAPTERS[this.agent] && !options.invokeAgent) {
      throw new Error(`Unsupported agent '${this.agent}'. Available: ${Object.keys(AGENT_ADAPTERS).join(', ')}`)
    }
    if (!fs.existsSync(this.phaseDir) || !fs.statSync(this.phaseDir).isDirectory()) {
      throw new Error(`Phase directory not found: ${this.phaseDir}`)
    }
    if (!fs.existsSync(this.indexFile)) {
      throw new Error(`Phase index not found: ${this.indexFile}`)
    }

    const idx = this._readJsonSafe(this.indexFile)
    if (!idx || !Array.isArray(idx.steps)) {
      throw new Error(`Invalid phase index.json (missing 'steps' array): ${this.indexFile}`)
    }

    this.project = idx.project ?? 'project'
    this.phaseName = idx.phase ?? phaseDirName
    this.totalSteps = idx.steps.length
  }

  _readJsonSafe(filePath) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  _writeJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.tmp`
    fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    fs.renameSync(tmpPath, filePath)
  }

  _git(...args) {
    return this._runGitFn(args, this.rootDir)
  }

  _checkoutBranch() {
    if (!this.useBranch || this.dryRun) return { ok: true }
    const branch = `feat-${this.phaseName}`

    const current = this._git('rev-parse', '--abbrev-ref', 'HEAD')
    if (current.status !== 0) {
      return { ok: false, error: `Git repository not available: ${current.stderr.trim()}` }
    }
    if (current.stdout.trim() === branch) {
      return { ok: true }
    }

    const exists = this._git('rev-parse', '--verify', branch)
    const co = exists.status === 0 ? this._git('checkout', branch) : this._git('checkout', '-b', branch)
    if (co.status !== 0) {
      return {
        ok: false,
        error: `Failed to checkout branch '${branch}': ${co.stderr.trim()}`,
      }
    }

    this._log(`  Branch: ${branch}`)
    return { ok: true }
  }

  _commitStepSuccess(stepNum, stepName) {
    const indexRel = `phases/${this.phaseDirName}/index.json`
    const topIndexRel = 'phases/index.json'
    const outputRel = `phases/${this.phaseDirName}/step${stepNum}-output.json`

    // 1) Code commit (exclude phase metadata & output logs)
    this._git('add', '-A')
    this._git('reset', 'HEAD', '--', indexRel)
    if (fs.existsSync(this.topIndexFile)) {
      this._git('reset', 'HEAD', '--', topIndexRel)
    }
    if (fs.existsSync(path.join(this.phaseDir, `step${stepNum}-output.json`))) {
      this._git('reset', 'HEAD', '--', outputRel)
    }

    if (this._git('diff', '--cached', '--quiet').status !== 0) {
      const msg = `feat(${this.phaseName}): step ${stepNum} — ${stepName}`
      const res = this._git('commit', '-m', msg)
      if (res.status === 0) {
        this._log(`  Commit: ${msg}`)
      } else {
        this._log(`  WARN: code commit failed: ${res.stderr.trim()}`)
      }
    }

    // 2) Metadata commit (index.json only — never commit verbose step*-output.json logs)
    const metaFiles = [indexRel]
    if (fs.existsSync(this.topIndexFile)) metaFiles.push(topIndexRel)
    this._git('add', '--', ...metaFiles)

    if (this._git('diff', '--cached', '--quiet').status !== 0) {
      const msg = `chore(${this.phaseName}): step ${stepNum} metadata`
      const res = this._git('commit', '-m', msg)
      if (res.status !== 0) {
        this._log(`  WARN: metadata commit failed: ${res.stderr.trim()}`)
      }
    }
  }

  _updateTopIndex(status) {
    if (!fs.existsSync(this.topIndexFile)) return
    const top = this._readJsonSafe(this.topIndexFile)
    if (!top || !Array.isArray(top.phases)) return
    const ts = formatLocalIsoTimestamp()
    const tsKey = { completed: 'completed_at', error: 'failed_at', blocked: 'blocked_at' }[status]
    for (const p of top.phases) {
      if (p.dir === this.phaseDirName) {
        p.status = status
        if (tsKey) p[tsKey] = ts
        break
      }
    }
    this._writeJsonAtomic(this.topIndexFile, top)
  }

  _loadGuardrails() {
    const sections = []

    const agentsPath = path.join(this.rootDir, 'AGENTS.md')
    const claudePath = path.join(this.rootDir, 'CLAUDE.md')
    const rulePath = fs.existsSync(agentsPath) ? agentsPath : fs.existsSync(claudePath) ? claudePath : null
    if (rulePath) {
      const text = fs.readFileSync(rulePath, 'utf8').replace(/^\uFEFF/, '').trim()
      sections.push(`## 프로젝트 규칙 (${path.basename(rulePath)})\n\n${text}`)
    }

    const docsDir = path.join(this.rootDir, 'docs')
    if (fs.existsSync(docsDir) && fs.statSync(docsDir).isDirectory()) {
      const docs = fs
        .readdirSync(docsDir)
        .filter((f) => f.endsWith('.md'))
        .sort()
      if (this.inlineDocs) {
        for (const doc of docs) {
          const text = fs.readFileSync(path.join(docsDir, doc), 'utf8').replace(/^\uFEFF/, '').trim()
          sections.push(`## docs/${doc}\n\n${text}`)
        }
      } else if (docs.length > 0) {
        const docList = docs.map((d) => `- \`docs/${d}\``).join('\n')
        sections.push(
          `## 참고 설계 문서 (필요 시 직접 읽어라 — 토큰 절약 모드)\n\n${docList}\n- \`.knowledge/README.md\` (패턴 및 주의사항)`
        )
      }
    }

    return sections.join('\n\n---\n\n')
  }

  _buildStepContext(index) {
    const lines = index.steps
      .filter((s) => s.status === 'completed' && s.summary)
      .map((s) => `- Step ${s.step} (${s.name}): ${s.summary}`)
    if (lines.length === 0) return ''
    return `## 이전 Step 산출물\n\n${lines.join('\n')}\n\n`
  }

  _buildRetryContext(prevError) {
    if (!prevError) return ''
    const statusOut = this._git('status', '--short').stdout.trim()
    const diffStat = this._git('diff', '--stat').stdout.trim()
    const parts = [
      `## 이전 시도 실패 — 아래 에러와 현재 워킹트리 상태를 확인하고 수정하라`,
      '',
      '### 실패 원인 / 검증 출력',
      '```',
      prevError,
      '```',
    ]
    if (statusOut) {
      parts.push('', '### 현재 git status', '```', statusOut, '```')
    }
    if (diffStat) {
      parts.push('', '### 현재 git diff --stat', '```', diffStat, '```')
    }
    return `${parts.join('\n')}\n\n---\n\n`
  }

  _buildPreamble(guardrails, stepContext, prevError) {
    const retrySection = this._buildRetryContext(prevError)
    const indexRel = `phases/${this.phaseDirName}/index.json`

    return [
      `당신은 ${this.project} 프로젝트의 개발자입니다. 아래 step을 수행하세요.`,
      '',
      guardrails,
      '',
      '---',
      '',
      `${stepContext}${retrySection}## 작업 규칙`,
      '',
      '1. 이전 step에서 작성된 코드와 `.knowledge/` 패턴을 확인하고 일관성을 유지하라.',
      '2. 이 step에 명시된 작업만 수행하라. Out of Scope 기능이나 불필요한 파일을 만들지 마라.',
      '3. 기존 테스트를 깨뜨리지 마라.',
      '4. AC(Acceptance Criteria) 커맨드와 `node scripts/validate-arch.mjs`를 직접 실행해 통과를 확인하라.',
      `5. \`${indexRel}\`의 해당 step status를 업데이트하라 (유효한 JSON 유지):`,
      '   - AC 통과 → `"status": "completed"` + `"summary"` 필드에 산출물 한 줄 요약',
      '   - 수정 불가능한 오류 → `"status": "error"` + `"error_message"` 기록',
      '   - 사용자 개입 필요(API 키, 인증, 수동 설정 등) → `"status": "blocked"` + `"blocked_reason"` 기록 후 즉시 중단',
      '6. **직접 `git commit`을 실행하지 마라.** 오케스트레이터가 독립 검증 게이트 통과 후 자동으로 커밋한다.',
      '',
      '---',
      '',
    ].join('\n')
  }

  _runIndependentVerification(step) {
    if (!this.verifyGate) return { ok: true, errors: [] }
    if (this._verifyStepFn) {
      return this._verifyStepFn(step, this.rootDir)
    }

    const errors = []

    // 1) Architecture rules check
    const arch = validateArchitecture(this.rootDir)
    if (!arch.skipped && arch.errors.length > 0) {
      for (const e of arch.errors) {
        errors.push(`[validate-arch ${e.rule}] ${e.message}\n${e.items.slice(0, 10).join('\n')}`)
      }
    }

    // 2) Explicit step.verify commands (from index.json) OR conditional package.json checks
    if (Array.isArray(step.verify) && step.verify.length > 0) {
      for (const cmd of step.verify) {
        const res = this._runShellFn(cmd, this.rootDir)
        if (!res.ok) {
          const tail = res.output.split(/\r?\n/).slice(-30).join('\n')
          errors.push(`[verify command failed: ${cmd}]\n${tail}`)
          break
        }
      }
    } else {
      const pkgPath = path.join(this.rootDir, 'package.json')
      const nodeModulesPath = path.join(this.rootDir, 'node_modules')
      if (fs.existsSync(pkgPath) && fs.existsSync(nodeModulesPath)) {
        const pkg = this._readJsonSafe(pkgPath)
        const scripts = pkg?.scripts ?? {}
        for (const name of ['type-check', 'test']) {
          if (!scripts[name]) continue
          const res = this._runShellFn(`npm run ${name}`, this.rootDir)
          if (!res.ok) {
            const tail = res.output.split(/\r?\n/).slice(-30).join('\n')
            errors.push(`[npm run ${name} failed]\n${tail}`)
            break
          }
        }
      }
    }

    return { ok: errors.length === 0, errors }
  }

  _checkBlockers() {
    const index = this._readJsonSafe(this.indexFile)
    if (!index) return { ok: false, exitCode: 1, status: 'error', reason: 'Corrupted index.json' }

    const stepsToCheck =
      this.onlyStep !== null ? index.steps.filter((s) => s.step === this.onlyStep) : [...index.steps].reverse()

    for (const s of stepsToCheck) {
      if (s.status === 'error') {
        this._log(`\n  [FAIL] Step ${s.step} (${s.name}) is in error state.`)
        this._log(`  Error: ${s.error_message ?? 'unknown'}`)
        this._log(`  Fix and reset status to 'pending' to retry.`)
        return { ok: false, exitCode: 1, status: 'error', reason: s.error_message ?? 'unknown' }
      }
      if (s.status === 'blocked') {
        this._log(`\n  [BLOCKED] Step ${s.step} (${s.name}) is blocked.`)
        this._log(`  Reason: ${s.blocked_reason ?? 'unknown'}`)
        this._log(`  Resolve and reset status to 'pending' to retry.`)
        return { ok: false, exitCode: 2, status: 'blocked', reason: s.blocked_reason ?? 'unknown' }
      }
      if (this.onlyStep === null && s.status !== 'pending') break
    }
    return { ok: true }
  }

  _executeSingleStep(step, stepOrdinal, guardrails) {
    const stepNum = step.step
    const stepName = step.name
    const stepFile = path.join(this.phaseDir, `step${stepNum}.md`)

    if (!fs.existsSync(stepFile)) {
      throw new Error(`Step specification file not found: ${stepFile}`)
    }

    const stepBody = fs.readFileSync(stepFile, 'utf8').replace(/^\uFEFF/, '')
    let prevError = null

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const indexBefore = this._readJsonSafe(this.indexFile)
      if (!indexBefore) {
        throw new Error(`Corrupted index.json before step ${stepNum}`)
      }
      const backupSnapshot = JSON.parse(JSON.stringify(indexBefore))

      const stepContext = this._buildStepContext(indexBefore)
      const preamble = this._buildPreamble(guardrails, stepContext, prevError)
      const fullPrompt = `${preamble}${stepBody}`

      const label = `Step ${stepOrdinal}/${this.totalSteps} (#${stepNum} ${stepName})${
        attempt > 1 ? ` [retry ${attempt}/${this.maxRetries}]` : ''
      }`

      if (this.dryRun) {
        this._log(`  [DRY-RUN] ${label} (prompt length: ${fullPrompt.length} chars, agent: ${this.agent})`)
        return { status: 'dry-run' }
      }

      this._log(`\n  [RUN] ${label}...`)
      const started = Date.now()
      const invocation = this._invokeAgentFn({
        agent: this.agent,
        prompt: fullPrompt,
        rootDir: this.rootDir,
        timeoutMs: this.timeoutMs,
        step,
        attempt,
      })
      const elapsedSec = Math.round((Date.now() - started) / 1000)

      // Save execution output log (UTF-8, gitignored)
      const outPath = path.join(this.phaseDir, `step${stepNum}-output.json`)
      this._writeJsonAtomic(outPath, {
        step: stepNum,
        name: stepName,
        attempt,
        agent: this.agent,
        exitCode: invocation.exitCode,
        timedOut: Boolean(invocation.timedOut),
        elapsedSec,
        stdout: invocation.stdout ?? '',
        stderr: invocation.stderr ?? '',
      })

      // Recover automatically if agent wrote malformed JSON to index.json
      let indexAfter = this._readJsonSafe(this.indexFile)
      let corruptedJsonError = null
      if (!indexAfter || !Array.isArray(indexAfter.steps)) {
        corruptedJsonError = `Agent corrupted phases/${this.phaseDirName}/index.json (invalid JSON); backup restored.`
        this._writeJsonAtomic(this.indexFile, backupSnapshot)
        indexAfter = backupSnapshot
      }

      const target = indexAfter.steps.find((s) => s.step === stepNum)
      const reportedStatus = corruptedJsonError ? 'error' : target?.status ?? 'pending'
      const ts = formatLocalIsoTimestamp()

      // Handle blocked immediately (requires human intervention)
      if (reportedStatus === 'blocked') {
        target.blocked_at = ts
        this._writeJsonAtomic(this.indexFile, indexAfter)
        this._updateTopIndex('blocked')
        this._log(`  [BLOCKED] Step #${stepNum}: ${stepName} [${elapsedSec}s]`)
        this._log(`    Reason: ${target.blocked_reason ?? 'unspecified'}`)
        return { status: 'blocked', exitCode: 2, reason: target.blocked_reason ?? 'unspecified' }
      }

      // If agent reported completed, run independent verification gate!
      let failureReason = null
      if (reportedStatus === 'completed') {
        const verification = this._runIndependentVerification(step)
        if (verification.ok) {
          target.completed_at = ts
          this._writeJsonAtomic(this.indexFile, indexAfter)
          this._commitStepSuccess(stepNum, stepName)
          this._log(`  [PASS] Step #${stepNum}: ${stepName} [${elapsedSec}s]`)
          return { status: 'completed', exitCode: 0 }
        }
        failureReason = `Independent verification gate failed:\n${verification.errors.join('\n\n')}`
      } else {
        const parts = []
        if (corruptedJsonError) parts.push(corruptedJsonError)
        if (target?.error_message) parts.push(target.error_message)
        if (invocation.timedOut || invocation.spawnError) parts.push(invocation.stderr)
        if (parts.length === 0) {
          parts.push(
            invocation.exitCode !== 0
              ? `Agent exited with code ${invocation.exitCode}: ${(invocation.stderr || '').slice(0, 500)}`
              : `Step did not update status to 'completed' in index.json`
          )
        }
        failureReason = parts.join('\n')
      }

      // Retry or record final failure (DO NOT commit broken code as feat!)
      if (attempt < this.maxRetries) {
        if (target) {
          target.status = 'pending'
          delete target.error_message
        }
        this._writeJsonAtomic(this.indexFile, indexAfter)
        prevError = failureReason
        this._log(`  [RETRY] Step #${stepNum} (${attempt}/${this.maxRetries}) — ${failureReason.split('\n')[0]}`)
      } else {
        if (target) {
          target.status = 'error'
          target.error_message = `[Failed after ${this.maxRetries} attempt(s)] ${failureReason}`
          target.failed_at = ts
        }
        this._writeJsonAtomic(this.indexFile, indexAfter)
        this._updateTopIndex('error')
        this._log(`  [FAIL] Step #${stepNum}: ${stepName} failed after ${this.maxRetries} attempt(s) [${elapsedSec}s]`)
        this._log(`    Error: ${failureReason.split('\n')[0]}`)
        this._log(`    Working tree changes were intentionally left uncommitted for safe inspection/recovery.`)
        return { status: 'error', exitCode: 1, reason: failureReason }
      }
    }

    return { status: 'error', exitCode: 1, reason: 'Unexpected loop exit' }
  }

  _finalize() {
    if (this.dryRun) return { status: 'dry-run', exitCode: 0 }

    const index = this._readJsonSafe(this.indexFile)
    const allCompleted = index?.steps?.every((s) => s.status === 'completed')
    if (allCompleted) {
      index.completed_at = formatLocalIsoTimestamp()
      this._writeJsonAtomic(this.indexFile, index)
      this._updateTopIndex('completed')

      const metaFiles = [`phases/${this.phaseDirName}/index.json`]
      if (fs.existsSync(this.topIndexFile)) metaFiles.push('phases/index.json')
      this._git('add', '--', ...metaFiles)
      if (this._git('diff', '--cached', '--quiet').status !== 0) {
        const msg = `chore(${this.phaseName}): mark phase completed`
        const res = this._git('commit', '-m', msg)
        if (res.status === 0) this._log(`  [OK] ${msg}`)
      }
    }

    if (this.autoPush && allCompleted) {
      const branch = this.useBranch ? `feat-${this.phaseName}` : this._git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim()
      const res = this._git('push', '-u', 'origin', branch)
      if (res.status !== 0) {
        this._log(`\n  [ERROR] git push failed: ${res.stderr.trim()}`)
        return { status: 'error', exitCode: 1, reason: res.stderr.trim() }
      }
      this._log(`  [OK] Pushed to origin/${branch}`)
    }

    this._log(`\n============================================================`)
    this._log(`  Phase '${this.phaseName}' finished!`)
    this._log(`============================================================`)
    return { status: 'completed', exitCode: 0 }
  }

  run() {
    this._log(`\n============================================================`)
    this._log(`  Harness Step Executor (Node.js)`)
    this._log(
      `  Phase: ${this.phaseName} | Steps: ${this.totalSteps} | Agent: ${this.agent} | Retries: ${this.maxRetries}`
    )
    if (this.dryRun) this._log(`  Mode: DRY-RUN (no CLI invocation or git writes)`)
    if (this.autoPush) this._log(`  Auto-push: enabled`)
    this._log(`============================================================`)

    const blocker = this._checkBlockers()
    if (!blocker.ok) return blocker

    const branchCheck = this._checkoutBranch()
    if (!branchCheck.ok) {
      this._log(`  [ERROR] ${branchCheck.error}`)
      return { status: 'error', exitCode: 1, reason: branchCheck.error }
    }

    const guardrails = this._loadGuardrails()

    if (!this.dryRun) {
      const idx = this._readJsonSafe(this.indexFile)
      if (!idx.created_at) {
        idx.created_at = formatLocalIsoTimestamp()
        this._writeJsonAtomic(this.indexFile, idx)
      }
    }

    const executedSteps = []
    while (true) {
      const index = this._readJsonSafe(this.indexFile)
      const pendingIndex = index.steps.findIndex((s) => {
        if (this.onlyStep !== null && s.step !== this.onlyStep) return false
        return s.status === 'pending' && !executedSteps.includes(s.step)
      })

      if (pendingIndex === -1) {
        this._log(this.dryRun ? '\n  Dry-run complete.' : '\n  All targeted pending steps completed!')
        break
      }

      const pending = index.steps[pendingIndex]
      if (!this.dryRun && !pending.started_at) {
        pending.started_at = formatLocalIsoTimestamp()
        this._writeJsonAtomic(this.indexFile, index)
      }

      const res = this._executeSingleStep(pending, pendingIndex + 1, guardrails)
      if (res.status === 'dry-run') {
        executedSteps.push(pending.step)
        continue
      }
      if (res.status !== 'completed') {
        return res
      }
      executedSteps.push(pending.step)
      if (this.onlyStep !== null) break
    }

    return this._finalize()
  }
}

function parseArgs(argv) {
  const opts = {
    phaseDirName: '',
    autoPush: false,
    agent: 'claude',
    maxRetries: 3,
    timeoutSec: 1800,
    onlyStep: null,
    inlineDocs: false,
    dryRun: false,
    useBranch: true,
    verifyGate: true,
    rootDir: process.cwd(),
  }

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--push') opts.autoPush = true
    else if (a === '--agent' && argv[i + 1]) opts.agent = argv[++i]
    else if (a === '--max-retries' && argv[i + 1]) opts.maxRetries = Number(argv[++i])
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutSec = Number(argv[++i])
    else if (a === '--step' && argv[i + 1]) opts.onlyStep = Number(argv[++i])
    else if (a === '--inline-docs') opts.inlineDocs = true
    else if (a === '--dry-run') opts.dryRun = true
    else if (a === '--no-branch') opts.useBranch = false
    else if (a === '--no-verify') opts.verifyGate = false
    else if (a === '--root' && argv[i + 1]) opts.rootDir = path.resolve(argv[++i])
    else if (!a.startsWith('-') && !opts.phaseDirName) opts.phaseDirName = a
  }

  return opts
}

function runCli() {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts.phaseDirName) {
    console.error('Usage: node scripts/execute.mjs <phase-dir> [--push] [--agent claude|gemini|codex] [--dry-run]')
    process.exit(1)
  }

  try {
    const executor = new StepExecutor(opts.phaseDirName, opts)
    const res = executor.run()
    process.exit(res.exitCode ?? 0)
  } catch (err) {
    console.error(`[ERROR] ${err.message}`)
    process.exit(1)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
