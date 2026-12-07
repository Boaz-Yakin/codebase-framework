#!/usr/bin/env node
/**
 * scripts/init-project.mjs
 * Cross-platform project initializer (UTF-8 without BOM, safe string replacement).
 * Usage:
 *   node scripts/init-project.mjs --name "MyProject" --author "Alex" [--ui-preset amazon-commerce|b2b-saas|minimal]
 */

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { fileURLToPath } from 'node:url'
import { syncAgentRules } from './sync-agent-rules.mjs'

const TARGET_FILES = [
  'AGENTS.md',
  'docs/01_PRD.md',
  'docs/02_ADR.md',
  'docs/03_TRD.md',
  'docs/04_UI_GUIDE.md',
  'task.md',
]

const SCAFFOLD_DIRS = [
  'src/app',
  'src/components/ui',
  'src/components/features',
  'src/types',
  'src/lib',
  'src/services',
  'src/hooks',
  'src/constants',
]

export const AVAILABLE_UI_PRESETS = ['amazon-commerce', 'b2b-saas', 'minimal']

function formatToday(date = new Date()) {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function initProject(
  rootDir = process.cwd(),
  { projectName, author = '', uiPreset = '', today = formatToday() } = {}
) {
  if (!projectName || !projectName.trim()) {
    throw new Error('Project name is required.')
  }

  const cleanName = projectName.trim()
  const cleanAuthor = author.trim()
  const updatedFiles = []
  const createdDirs = []
  const skippedDirs = []

  // 1) Optional UI preset application before placeholder replacement
  let appliedPreset = null
  if (uiPreset) {
    if (!AVAILABLE_UI_PRESETS.includes(uiPreset)) {
      throw new Error(
        `Unknown UI preset '${uiPreset}'. Available: ${AVAILABLE_UI_PRESETS.join(', ')}`
      )
    }
    const presetPath = path.join(rootDir, 'docs', 'ui-presets', `${uiPreset}.md`)
    const uiGuidePath = path.join(rootDir, 'docs', '04_UI_GUIDE.md')
    if (fs.existsSync(presetPath)) {
      const presetContent = fs.readFileSync(presetPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
      fs.writeFileSync(uiGuidePath, presetContent, 'utf8')
      appliedPreset = uiPreset
    }
  }

  // 2) Replace template placeholders safely (no sed special-char issues, no BOM, LF line endings)
  for (const rel of TARGET_FILES) {
    const absPath = path.join(rootDir, rel)
    if (!fs.existsSync(absPath)) continue

    let content = fs.readFileSync(absPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
    content = content.replaceAll('{프로젝트명}', cleanName)
    if (cleanAuthor) {
      content = content.replaceAll('{이름}', cleanAuthor)
    }
    content = content.replaceAll('{YYYY-MM-DD}', today)
    content = content.replace('작성일: YYYY-MM-DD', `작성일: ${today}`)

    fs.writeFileSync(absPath, content, 'utf8')
    updatedFiles.push(rel)
  }

  // 3) Re-sync CLAUDE.md and GEMINI.md from updated AGENTS.md
  if (fs.existsSync(path.join(rootDir, 'AGENTS.md'))) {
    const { updated } = syncAgentRules(rootDir)
    updatedFiles.push(...updated)
  }

  // 4) Scaffold standard directory structure (create .gitkeep only in newly created / empty dirs)
  for (const relDir of SCAFFOLD_DIRS) {
    const absDir = path.join(rootDir, relDir)
    if (!fs.existsSync(absDir)) {
      fs.mkdirSync(absDir, { recursive: true })
      fs.writeFileSync(path.join(absDir, '.gitkeep'), '', 'utf8')
      createdDirs.push(relDir)
    } else {
      const entries = fs.readdirSync(absDir)
      if (entries.length === 0) {
        fs.writeFileSync(path.join(absDir, '.gitkeep'), '', 'utf8')
      }
      skippedDirs.push(relDir)
    }
  }

  return {
    projectName: cleanName,
    author: cleanAuthor,
    today,
    appliedPreset,
    updatedFiles,
    createdDirs,
    skippedDirs,
  }
}

function parseArgs(argv) {
  const opts = {
    projectName: '',
    author: '',
    uiPreset: '',
    rootDir: process.cwd(),
    nonInteractive: false,
  }
  const positional = []

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if ((arg === '--name' || arg === '-n') && argv[i + 1]) {
      opts.projectName = argv[++i]
    } else if ((arg === '--author' || arg === '-a') && argv[i + 1]) {
      opts.author = argv[++i]
    } else if ((arg === '--ui-preset' || arg === '--preset') && argv[i + 1]) {
      opts.uiPreset = argv[++i]
    } else if (arg === '--root' && argv[i + 1]) {
      opts.rootDir = path.resolve(argv[++i])
    } else if (arg === '--non-interactive') {
      opts.nonInteractive = true
    } else if (!arg.startsWith('-')) {
      positional.push(arg)
    }
  }

  if (!opts.projectName && positional[0]) opts.projectName = positional[0]
  if (!opts.author && positional[1]) opts.author = positional[1]
  if (!opts.uiPreset && positional[2]) opts.uiPreset = positional[2]

  return opts
}

async function runCli() {
  const opts = parseArgs(process.argv.slice(2))

  console.log('==========================================')
  console.log('  Project Initializer (Custom Harness)')
  console.log('==========================================')

  if (!opts.nonInteractive && (!opts.projectName || !opts.author)) {
    const rl = readline.createInterface({ input, output })
    try {
      if (!opts.projectName) {
        opts.projectName = await rl.question('Enter Project Name (e.g., InventoryHub): ')
      }
      if (!opts.author) {
        opts.author = await rl.question('Enter Author Name (e.g., Alex): ')
      }
    } finally {
      rl.close()
    }
  }

  if (!opts.projectName || !opts.projectName.trim()) {
    console.error('[ERROR] Project Name is required.')
    process.exit(1)
  }

  const res = initProject(opts.rootDir, opts)

  console.log('\n[1/2] Replaced template placeholders:')
  console.log(`  - Project Name: ${res.projectName}`)
  console.log(`  - Author:       ${res.author || '(unchanged)'}`)
  console.log(`  - Date:         ${res.today}`)
  if (res.appliedPreset) {
    console.log(`  - UI Preset:    ${res.appliedPreset}`)
  }
  for (const f of res.updatedFiles) {
    console.log(`  [OK] Updated ${f}`)
  }

  console.log('\n[2/2] Scaffolded standard directory structure:')
  for (const d of res.createdDirs) console.log(`  [CREATE] ${d}`)
  for (const d of res.skippedDirs) console.log(`  [SKIP]   ${d} already exists`)

  console.log('\n==========================================')
  console.log('  Project Initialized Successfully!')
  console.log('==========================================')
  console.log('Next steps:')
  console.log('  1. Review docs/01_PRD.md to specify your MVP features.')
  console.log('  2. Review docs/02_ADR.md for technical decisions.')
  console.log('  3. Run: node scripts/sync-docs.mjs')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(`[ERROR] ${err.message}`)
    process.exit(1)
  })
}
