#!/usr/bin/env node
/**
 * scripts/sync-agent-rules.mjs
 * Keeps CLAUDE.md and GEMINI.md synchronized from AGENTS.md (Single Source of Truth).
 * Usage:
 *   node scripts/sync-agent-rules.mjs            # Regenerate CLAUDE.md and GEMINI.md
 *   node scripts/sync-agent-rules.mjs --check    # Verify files are in sync (exit 1 on drift)
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SSOT_FILE = 'AGENTS.md'
export const DERIVED_FILES = ['CLAUDE.md', 'GEMINI.md']
const GENERATED_BANNER =
  '<!-- AUTO-GENERATED FROM AGENTS.md — DO NOT EDIT DIRECTLY. Run: node scripts/sync-agent-rules.mjs -->'

function normalizeLf(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

export function buildDerivedContent(ssotContent) {
  const clean = normalizeLf(ssotContent).trimEnd()
  return `${GENERATED_BANNER}\n\n${clean}\n`
}

export function checkAgentRulesSync(rootDir = process.cwd()) {
  const ssotPath = path.join(rootDir, SSOT_FILE)
  if (!fs.existsSync(ssotPath)) {
    return { inSync: false, missing: [SSOT_FILE], drifted: [] }
  }

  const expected = buildDerivedContent(fs.readFileSync(ssotPath, 'utf8'))
  const missing = []
  const drifted = []

  for (const file of DERIVED_FILES) {
    const filePath = path.join(rootDir, file)
    if (!fs.existsSync(filePath)) {
      missing.push(file)
      continue
    }
    const actual = normalizeLf(fs.readFileSync(filePath, 'utf8'))
    if (actual !== expected) {
      drifted.push(file)
    }
  }

  return {
    inSync: missing.length === 0 && drifted.length === 0,
    missing,
    drifted,
  }
}

export function syncAgentRules(rootDir = process.cwd()) {
  const ssotPath = path.join(rootDir, SSOT_FILE)
  if (!fs.existsSync(ssotPath)) {
    throw new Error(`SSOT file not found: ${ssotPath}`)
  }

  const ssotRaw = normalizeLf(fs.readFileSync(ssotPath, 'utf8'))
  // Ensure SSOT itself is saved cleanly as LF without BOM
  fs.writeFileSync(ssotPath, `${ssotRaw.trimEnd()}\n`, 'utf8')

  const derivedContent = buildDerivedContent(ssotRaw)
  const updated = []

  for (const file of DERIVED_FILES) {
    const filePath = path.join(rootDir, file)
    fs.writeFileSync(filePath, derivedContent, 'utf8')
    updated.push(file)
  }

  return { updated }
}

function parseArgs(argv) {
  let check = false
  let rootDir = process.cwd()
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') check = true
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i++
    }
  }
  return { check, rootDir }
}

function runCli() {
  const { check, rootDir } = parseArgs(process.argv.slice(2))

  if (check) {
    const status = checkAgentRulesSync(rootDir)
    if (status.inSync) {
      console.log('[PASS] AGENTS.md, CLAUDE.md, and GEMINI.md are synchronized.')
      process.exit(0)
    }
    if (status.missing.length > 0) {
      console.error(`[FAIL] Missing agent rule file(s): ${status.missing.join(', ')}`)
    }
    if (status.drifted.length > 0) {
      console.error(`[FAIL] Out-of-sync agent rule file(s): ${status.drifted.join(', ')}`)
      console.error('       Run: node scripts/sync-agent-rules.mjs')
    }
    process.exit(1)
  }

  const { updated } = syncAgentRules(rootDir)
  console.log(`[OK] Synchronized from ${SSOT_FILE}: ${updated.join(', ')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
