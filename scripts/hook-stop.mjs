#!/usr/bin/env node
/**
 * scripts/hook-stop.mjs
 * Cross-platform Stop verification hook for Claude Code.
 * Prevents infinite stop-hook loops (stop_hook_active) and duplicate runs under execute.mjs (HARNESS_EXECUTOR=1).
 * Runs validate-arch.mjs + conditional package.json checks (type-check, lint, test).
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { validateArchitecture } from './validate-arch.mjs'

function defaultRunScript(scriptName, rootDir) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const res = spawnSync(npmCmd, ['run', scriptName], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 180_000,
    shell: process.platform === 'win32',
  })
  return {
    ok: res.status === 0 && !res.error,
    output: ((res.stdout ?? '') + '\n' + (res.stderr ?? '')).trim(),
  }
}

export function runStopHook(
  rootDir = process.cwd(),
  { payload = {}, env = process.env, runScript = defaultRunScript } = {}
) {
  // 1) Re-entry guard: prevent infinite Stop-hook token burn
  if (payload?.stop_hook_active === true) {
    return { ok: true, skipped: 'stop_hook_active', failures: [] }
  }

  // 2) Duplicate execution guard: execute.mjs runs its own independent verification gate
  if (env?.HARNESS_EXECUTOR === '1') {
    return { ok: true, skipped: 'harness_executor', failures: [] }
  }

  const failures = []

  // 3) Fast in-process architecture validation
  const arch = validateArchitecture(rootDir)
  if (!arch.skipped && arch.errors.length > 0) {
    for (const err of arch.errors) {
      failures.push(`[${err.rule}] ${err.message}\n${err.items.slice(0, 5).join('\n')}`)
    }
  }

  // 4) Conditional package.json checks (only when package.json AND node_modules exist)
  const pkgPath = path.join(rootDir, 'package.json')
  const nodeModulesPath = path.join(rootDir, 'node_modules')
  if (fs.existsSync(pkgPath) && fs.existsSync(nodeModulesPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
      const scripts = pkg?.scripts ?? {}
      for (const name of ['type-check', 'lint', 'test']) {
        if (!scripts[name]) continue
        const res = runScript(name, rootDir)
        if (!res.ok) {
          const tail = res.output.split(/\r?\n/).slice(-20).join('\n')
          failures.push(`[npm run ${name} failed]\n${tail}`)
          break // Stop at first failing project script to keep feedback concise
        }
      }
    } catch (err) {
      failures.push(`[package.json parse error] ${err.message}`)
    }
  }

  return { ok: failures.length === 0, skipped: null, failures }
}

function readStdinPayload() {
  try {
    if (process.stdin.isTTY) return {}
    const raw = fs.readFileSync(0, 'utf8').trim()
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function runCli() {
  const payload = readStdinPayload()
  const result = runStopHook(process.cwd(), { payload })

  if (!result.ok) {
    console.error('[STOP HOOK] Verification failed. Fix the issues below before finishing:')
    for (const f of result.failures) {
      console.error('\n' + f)
    }
    process.exit(2)
  }

  process.exit(0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
