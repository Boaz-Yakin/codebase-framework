#!/usr/bin/env node
/**
 * scripts/sync-docs.mjs
 * Cross-platform documentation consistency validation script.
 * Usage: node scripts/sync-docs.mjs [--strict] [--root <dir>]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAgentRulesSync } from './sync-agent-rules.mjs'

/**
 * Removes fenced code blocks (```...```) and HTML comments (<!-- ... -->)
 * so template examples and comments never trigger false positives.
 */
export function stripFencedAndComments(markdown) {
  if (!markdown) return ''
  let text = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  text = text.replace(/^```[\s\S]*?^```[ \t]*$/gm, '')
  text = text.replace(/<!--[\s\S]*?-->/g, '')
  return text
}

export function countPlaceholders(markdown) {
  const stripped = stripFencedAndComments(markdown)
  const matches = stripped.match(/\{[^{}\r\n]{2,}\}/g)
  return matches ? matches.length : 0
}

function walkMarkdownFiles(dir, result = []) {
  if (!fs.existsSync(dir)) return result
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkMarkdownFiles(full, result)
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      result.push(full)
    }
  }
  return result
}

export function syncDocs(rootDir = process.cwd(), { strict = false } = {}) {
  const errors = []
  const warnings = []
  const info = {
    prdFeatures: [],
    prdPlaceholders: 0,
    adrCount: 0,
    adrPlaceholders: 0,
    trdStatus: { proposed: 0, inProgress: 0, done: 0, cancelled: 0, template: 0 },
    tasks: { todo: 0, inProgress: 0, done: 0 },
    knowledgeCount: 0,
    agentRulesInSync: true,
  }

  // -------------------------------------------------------------------
  // CHECK 1: PRD (docs/01_PRD.md)
  // -------------------------------------------------------------------
  const prdPath = path.join(rootDir, 'docs', '01_PRD.md')
  if (!fs.existsSync(prdPath)) {
    errors.push('Missing required PRD file: docs/01_PRD.md')
  } else {
    const prdRaw = fs.readFileSync(prdPath, 'utf8')
    const prdClean = stripFencedAndComments(prdRaw)

    const requiredSections = [
      'Problem Statement',
      'Target Users',
      'Core Features',
      'Out of Scope',
      'Success Metrics',
    ]
    for (const sec of requiredSections) {
      if (!prdClean.includes(sec)) {
        warnings.push(`PRD missing required section: ${sec}`)
      }
    }

    const featSet = new Set(prdClean.match(/\bF-\d{3}\b/g) ?? [])
    info.prdFeatures = [...featSet].sort()

    info.prdPlaceholders = countPlaceholders(prdRaw)
    if (info.prdPlaceholders > 3) {
      warnings.push(`PRD has ${info.prdPlaceholders} unfilled template placeholder(s) to complete.`)
    }
  }

  // -------------------------------------------------------------------
  // CHECK 2: ADR (docs/02_ADR.md)
  // -------------------------------------------------------------------
  const adrPath = path.join(rootDir, 'docs', '02_ADR.md')
  if (!fs.existsSync(adrPath)) {
    errors.push('Missing required ADR file: docs/02_ADR.md')
  } else {
    const adrRaw = fs.readFileSync(adrPath, 'utf8')
    const adrClean = stripFencedAndComments(adrRaw)

    const adrHeadings = adrClean.match(/^##\s+ADR-\d+/gm) ?? []
    info.adrCount = adrHeadings.length
    if (info.adrCount === 0) {
      warnings.push('ADR has no numbered ADR entries (## ADR-001...).')
    }

    info.adrPlaceholders = countPlaceholders(adrRaw)
    if (info.adrPlaceholders > 5) {
      warnings.push(`ADR has ${info.adrPlaceholders} unfilled placeholder(s) — fill in actual decisions.`)
    }
  }

  // -------------------------------------------------------------------
  // CHECK 3: TRD (docs/03_TRD.md)
  // -------------------------------------------------------------------
  const trdPath = path.join(rootDir, 'docs', '03_TRD.md')
  if (!fs.existsSync(trdPath)) {
    errors.push('Missing required TRD file: docs/03_TRD.md')
  } else {
    const trdRaw = fs.readFileSync(trdPath, 'utf8')
    const trdClean = stripFencedAndComments(trdRaw)

    for (const line of trdClean.split('\n')) {
      const m = line.match(/^\*\*Status\*\*:\s*(.+)$/)
      if (!m) continue
      const val = m[1].trim()
      // Choice template like "`Proposed` | `In Progress` | `Done` | `Cancelled`"
      if (val.includes('|')) {
        info.trdStatus.template++
      } else if (/\bProposed\b/i.test(val)) {
        info.trdStatus.proposed++
      } else if (/\bIn Progress\b/i.test(val)) {
        info.trdStatus.inProgress++
      } else if (/\bDone\b/i.test(val)) {
        info.trdStatus.done++
      } else if (/\bCancelled\b/i.test(val)) {
        info.trdStatus.cancelled++
      }
    }

    if (info.trdStatus.inProgress > 3) {
      warnings.push(
        `Too many TRD features in 'In Progress' state simultaneously (${info.trdStatus.inProgress}; recommended WIP <= 3).`
      )
    }

    for (const fid of info.prdFeatures) {
      if (!trdClean.includes(fid)) {
        warnings.push(`PRD feature '${fid}' is not yet referenced in docs/03_TRD.md.`)
      }
    }
  }

  // -------------------------------------------------------------------
  // CHECK 4: task.md
  // -------------------------------------------------------------------
  const taskPath = path.join(rootDir, 'task.md')
  if (!fs.existsSync(taskPath)) {
    warnings.push('task.md is missing — task progress is not being tracked.')
  } else {
    const taskRaw = fs.readFileSync(taskPath, 'utf8')
    const taskClean = stripFencedAndComments(taskRaw)

    for (const line of taskClean.split('\n')) {
      if (/^\s*-\s*\[ \]\s+/.test(line)) info.tasks.todo++
      else if (/^\s*-\s*\[\/\]\s+/.test(line)) info.tasks.inProgress++
      else if (/^\s*-\s*\[[xX]\]\s+/.test(line)) info.tasks.done++
    }

    const missingInTask = info.prdFeatures.filter((fid) => !taskClean.includes(fid))
    if (missingInTask.length > 0) {
      warnings.push(`PRD feature(s) missing in task.md: ${missingInTask.join(', ')}`)
    }
  }

  // -------------------------------------------------------------------
  // CHECK 5: .knowledge/
  // -------------------------------------------------------------------
  const knowledgeDir = path.join(rootDir, '.knowledge')
  const knowledgeFiles = walkMarkdownFiles(knowledgeDir)
  info.knowledgeCount = knowledgeFiles.length
  if (info.knowledgeCount < 2) {
    warnings.push('.knowledge/ base is empty or sparse (< 2 docs). Consider adding patterns/gotchas.')
  }

  // -------------------------------------------------------------------
  // CHECK 6: AI Rule Files Sync (AGENTS.md -> CLAUDE.md, GEMINI.md)
  // -------------------------------------------------------------------
  const rulesSync = checkAgentRulesSync(rootDir)
  info.agentRulesInSync = rulesSync.inSync
  if (rulesSync.missing.length > 0) {
    errors.push(`Missing AI rule file(s): ${rulesSync.missing.join(', ')}`)
  }
  if (rulesSync.drifted.length > 0) {
    warnings.push(
      `AI rule file(s) out of sync with AGENTS.md: ${rulesSync.drifted.join(', ')} (run: node scripts/sync-agent-rules.mjs)`
    )
  }

  const failed = errors.length > 0 || (strict && warnings.length > 0)
  return { failed, errors, warnings, info }
}

function parseArgs(argv) {
  let strict = false
  let rootDir = process.cwd()
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--strict') strict = true
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i++
    }
  }
  return { strict, rootDir }
}

function runCli() {
  const { strict, rootDir } = parseArgs(process.argv.slice(2))

  console.log('==========================================')
  console.log(`  Documentation Consistency Validation${strict ? ' (STRICT)' : ''}`)
  console.log('==========================================')

  const result = syncDocs(rootDir, { strict })
  const { info, errors, warnings } = result

  console.log(`\n[CHECK 1] PRD (docs/01_PRD.md)`)
  console.log(`  [INFO] Extracted PRD Features: ${info.prdFeatures.length > 0 ? info.prdFeatures.join(', ') : '(none)'}`)
  console.log(`  [INFO] Unfilled placeholders: ${info.prdPlaceholders}`)

  console.log(`\n[CHECK 2] ADR (docs/02_ADR.md)`)
  console.log(`  [INFO] Numbered ADR entries: ${info.adrCount}`)
  console.log(`  [INFO] Unfilled placeholders: ${info.adrPlaceholders}`)

  console.log(`\n[CHECK 3] TRD (docs/03_TRD.md)`)
  console.log(
    `  [INFO] Proposed: ${info.trdStatus.proposed} | In Progress: ${info.trdStatus.inProgress} | Done: ${info.trdStatus.done} | Cancelled: ${info.trdStatus.cancelled} | Template: ${info.trdStatus.template}`
  )

  console.log(`\n[CHECK 4] task.md`)
  console.log(`  [INFO] Todo: ${info.tasks.todo} | In Progress: ${info.tasks.inProgress} | Done: ${info.tasks.done}`)

  console.log(`\n[CHECK 5] .knowledge/ base`)
  console.log(`  [INFO] Knowledge documents: ${info.knowledgeCount}`)

  console.log(`\n[CHECK 6] AI Rule Files Sync (AGENTS.md -> CLAUDE.md, GEMINI.md)`)
  console.log(`  [${info.agentRulesInSync ? 'PASS' : 'WARN'}] ${info.agentRulesInSync ? 'All rule files synchronized.' : 'Drift detected.'}`)

  console.log('\n==========================================')
  console.log('  Sync Summary')
  console.log('==========================================')

  if (errors.length > 0) {
    console.log(`[ERROR] ${errors.length} error(s):`)
    for (const e of errors) console.log(`  - ${e}`)
  }
  if (warnings.length > 0) {
    console.log(`[NOTICE] ${warnings.length} warning(s):`)
    for (const w of warnings) console.log(`  - ${w}`)
  }
  if (errors.length === 0 && warnings.length === 0) {
    console.log('[SUCCESS] All documents are synchronized and valid!')
  }

  if (result.failed) {
    console.log('\nDocumentation sync validation failed.')
    process.exit(1)
  }

  console.log('\nDocumentation sync validation completed.')
  process.exit(0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
