#!/usr/bin/env node
/**
 * scripts/hook-guard.mjs
 * Cross-platform PreToolUse (Bash) safety guardrail hook for Claude Code.
 * Blocks destructive commands with exit code 2 (official Claude Code blocking code).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DANGEROUS_PATTERNS = [
  {
    name: 'Recursive force delete (rm)',
    regex: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|(?:-[rRfF]|--recursive|--force)\s+(?:-[rRfF]|--recursive|--force))\b/i,
  },
  {
    name: 'PowerShell recursive force delete on root/parent',
    regex: /\b(?:Remove-Item|ri|del|rd)\b[^\n]*-Recurse[^\n]*-Force[^\n]*(?:[\\/]\s*$|\.\.)/i,
  },
  {
    name: 'Git force push (--force / -f)',
    regex: /\bgit\s+push\b[^\n]*(?:\s--force(?:\s|$)|\s-f(?:\s|$))/i,
  },
  {
    name: 'Git hard reset (git reset --hard)',
    regex: /\bgit\s+reset\s+--hard\b/i,
  },
  {
    name: 'Git force clean (git clean -f)',
    regex: /\bgit\s+clean\s+-[a-zA-Z]*f[a-zA-Z]*\b/i,
  },
  {
    name: 'Destructive SQL (DROP TABLE / DROP DATABASE / TRUNCATE TABLE)',
    regex: /\b(?:DROP\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE)\b/i,
  },
  {
    name: 'Raw disk / filesystem wipe (mkfs / dd)',
    regex: /\b(?:mkfs\.[a-z0-9]+|dd\s+if=\/dev\/)/i,
  },
]

export function checkDangerousCommand(command) {
  if (!command || typeof command !== 'string') {
    return { blocked: false, reason: null }
  }
  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.regex.test(command)) {
      return { blocked: true, reason: rule.name }
    }
  }
  return { blocked: false, reason: null }
}

export function extractCommandFromInput(rawInput, env = process.env) {
  const trimmed = (rawInput ?? '').trim()
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed?.tool_input?.command === 'string') return parsed.tool_input.command
      if (typeof parsed?.command === 'string') return parsed.command
    } catch {
      return trimmed
    }
  }
  const envInput = env.CLAUDE_TOOL_INPUT ?? ''
  if (envInput.trim()) {
    try {
      const parsed = JSON.parse(envInput)
      if (typeof parsed?.command === 'string') return parsed.command
    } catch {
      return envInput
    }
  }
  return ''
}

function readStdinSync() {
  try {
    if (process.stdin.isTTY) return ''
    return fs.readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function runCli() {
  const rawStdin = readStdinSync()
  const command = extractCommandFromInput(rawStdin)
  const check = checkDangerousCommand(command)

  if (check.blocked) {
    console.error(`[BLOCKED] Dangerous command detected (${check.reason}):`)
    console.error(`  ${command.slice(0, 200)}`)
    console.error('  Ask the user for explicit manual execution if this action is truly intended.')
    process.exit(2)
  }

  process.exit(0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
