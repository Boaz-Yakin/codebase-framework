#!/usr/bin/env node
/**
 * scripts/validate-arch.mjs
 * Cross-platform architecture rules validation script (Windows / macOS / Linux).
 * Usage: node scripts/validate-arch.mjs [--root <dir>]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx'])
const TS_EXTS = new Set(['.ts', '.tsx'])

/**
 * Strips single-line (//) and block comments while preserving line breaks
 * so reported line numbers remain exact. String literals are preserved by default.
 */
export function stripCommentsPreserveLines(source, { stripStrings = false } = {}) {
  let out = ''
  let i = 0
  const len = source.length

  while (i < len) {
    const ch = source[i]
    const next = source[i + 1]

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2
      while (i < len && source[i] !== '\n') i++
      continue
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n'
        i++
      }
      i += 2
      continue
    }

    // String / template literals
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch
      out += stripStrings ? ' ' : ch
      i++
      while (i < len) {
        const c = source[i]
        if (c === '\\') {
          out += stripStrings ? '  ' : c + (source[i + 1] ?? '')
          i += 2
          continue
        }
        if (c === quote) {
          out += stripStrings ? ' ' : c
          i++
          break
        }
        if (c === '\n') {
          out += '\n'
        } else {
          out += stripStrings ? ' ' : c
        }
        i++
      }
      continue
    }

    out += ch
    i++
  }

  return out
}

function walkFiles(dir, result = []) {
  if (!fs.existsSync(dir)) return result
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') continue
      walkFiles(full, result)
    } else if (entry.isFile()) {
      result.push(full)
    }
  }
  return result
}

function toPosix(p) {
  return p.split(path.sep).join('/')
}

function isTestFile(relPosix) {
  return /(^|\/)__tests__\//.test(relPosix) || /\.(test|spec)\.[jt]sx?$/.test(relPosix)
}

function isClientComponent(codeWithoutComments) {
  const trimmed = codeWithoutComments.trimStart()
  return /^['"]use client['"]\s*;?/.test(trimmed)
}

function findDisallowedEnvVars(line) {
  const found = []

  // 1) process.env.VAR_NAME
  for (const m of line.matchAll(/\bprocess\.env\.([A-Za-z0-9_]+)\b/g)) {
    const name = m[1]
    if (!name.startsWith('NEXT_PUBLIC_') && name !== 'NODE_ENV') {
      found.push(name)
    }
  }

  // 2) process.env['VAR_NAME'] or process.env["VAR_NAME"] or process.env[`VAR_NAME`]
  for (const m of line.matchAll(/\bprocess\.env\[\s*['"`]([A-Za-z0-9_]+)['"`]\s*\]/g)) {
    const name = m[1]
    if (!name.startsWith('NEXT_PUBLIC_') && name !== 'NODE_ENV') {
      found.push(name)
    }
  }

  // 3) const { VAR_A, VAR_B: alias } = process.env
  for (const m of line.matchAll(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*process\.env\b/g)) {
    const members = m[1].split(',')
    for (const raw of members) {
      const cleaned = raw.trim()
      if (!cleaned) continue
      const keyMatch = cleaned.match(/^([A-Za-z0-9_]+)/)
      if (keyMatch) {
        const name = keyMatch[1]
        if (!name.startsWith('NEXT_PUBLIC_') && name !== 'NODE_ENV') {
          found.push(name)
        }
      }
    }
  }

  return found
}

export function validateArchitecture(rootDir = process.cwd()) {
  const srcDir = path.join(rootDir, 'src')
  if (!fs.existsSync(srcDir)) {
    return {
      skipped: true,
      errors: [],
      warnings: [],
      rules: {
        rule1: [],
        rule2: [],
        rule3: [],
        rule4: [],
        rule5: [],
      },
    }
  }

  const allFiles = walkFiles(srcDir).filter((f) => CODE_EXTS.has(path.extname(f)))

  const rule1 = []
  const rule2 = []
  const rule3 = []
  const rule4 = []
  const rule5 = []

  for (const absPath of allFiles) {
    const relPosix = toPosix(path.relative(rootDir, absPath))
    const ext = path.extname(absPath)
    const raw = fs.readFileSync(absPath, 'utf8')
    const rawLines = raw.split(/\r?\n/)
    const noComments = stripCommentsPreserveLines(raw, { stripStrings: false })
    const noCommentsLines = noComments.split(/\r?\n/)
    const noCommentsNoStrings = stripCommentsPreserveLines(raw, { stripStrings: true })
    const codeOnlyLines = noCommentsNoStrings.split(/\r?\n/)

    const clientFile = isClientComponent(noComments)
    const testFile = isTestFile(relPosix)
    const dtsFile = relPosix.endsWith('.d.ts')

    // RULE 1 & RULE 2: Client Component checks
    if (clientFile) {
      for (let idx = 0; idx < noCommentsLines.length; idx++) {
        const line = noCommentsLines[idx]
        const rawLine = rawLines[idx] ?? ''
        const lineNum = idx + 1

        // RULE 1: External API calls directly in Client Components
        const hasExternalFetch = /\bfetch\(\s*['"`]https?:\/\//.test(line)
        const hasExternalHttpClient =
          /\b(axios|ky|got)\.(get|post|put|patch|delete|head|options)\(\s*['"`]https?:\/\//.test(line)
        const hasAxiosCreate = /\baxios\.create\(/.test(line)
        const hasAxiosDirect = /\baxios\(\s*['"`]https?:\/\//.test(line)

        if (hasExternalFetch || hasExternalHttpClient || hasAxiosCreate || hasAxiosDirect) {
          rule1.push(`${relPosix}:${lineNum} ${rawLine.trim()}`)
        }

        // RULE 2: Secret env vars referenced in Client Components
        const disallowedVars = findDisallowedEnvVars(line)
        if (disallowedVars.length > 0) {
          rule2.push(`${relPosix}:${lineNum} [${disallowedVars.join(', ')}] ${rawLine.trim()}`)
        }
      }
    }

    // RULE 3: Explicit 'any' type in TypeScript production files
    if (TS_EXTS.has(ext) && !testFile && !dtsFile) {
      for (let idx = 0; idx < codeOnlyLines.length; idx++) {
        const line = codeOnlyLines[idx]
        const rawLine = rawLines[idx] ?? ''
        const lineNum = idx + 1

        if (/eslint-disable|@ts-ignore|arch-ignore/.test(rawLine)) continue

        const hasExplicitAny =
          /(:\s*any\b|\bas\s+any\b|<\s*any\s*>|<\s*[^<>]*,\s*any\b|<\s*any\s*,|\bany\[\])/.test(line)

        if (hasExplicitAny) {
          rule3.push(`${relPosix}:${lineNum} ${rawLine.trim()}`)
        }
      }
    }

    // RULE 4: Direct DB access bypassing services/ layer
    const isAllowedDbLocation =
      /(^|\/)services\//.test(relPosix) ||
      /(^|\/)lib\/(supabase|prisma|db|database|drizzle)(\/|\.[jt]sx?$)/.test(relPosix)

    if (!isAllowedDbLocation && !testFile) {
      for (let idx = 0; idx < noCommentsLines.length; idx++) {
        const line = noCommentsLines[idx]
        const rawLine = rawLines[idx] ?? ''
        const lineNum = idx + 1

        const hasSupabase = /\bsupabase\.(from|rpc)\(|\bsupabase\.auth\.admin\b/.test(line)
        const hasPrisma = /\bprisma\.[a-zA-Z_]+\.|\bnew\s+PrismaClient\(/.test(line)
        const hasDrizzle = /\bdb\.(select|insert|update|delete|execute)\(/.test(line)
        const hasKnex = /\bknex\(\s*['"`]/.test(line)

        if (hasSupabase || hasPrisma || hasDrizzle || hasKnex) {
          rule4.push(`${relPosix}:${lineNum} ${rawLine.trim()}`)
        }
      }
    }

    // RULE 5: Stray console.log in production code (Warning)
    if (!testFile && !dtsFile) {
      for (let idx = 0; idx < noCommentsLines.length; idx++) {
        const line = noCommentsLines[idx]
        const rawLine = rawLines[idx] ?? ''
        const lineNum = idx + 1

        if (/\bconsole\.log\(/.test(line)) {
          rule5.push(`${relPosix}:${lineNum} ${rawLine.trim()}`)
        }
      }
    }
  }

  const errors = []
  const warnings = []

  if (rule1.length > 0) errors.push({ rule: 'RULE 1', message: 'Direct external API calls in Client Components', items: rule1 })
  if (rule2.length > 0) errors.push({ rule: 'RULE 2', message: 'Secret env variables referenced in Client Components', items: rule2 })
  if (rule3.length > 0) errors.push({ rule: 'RULE 3', message: "Explicit TypeScript 'any' type usage", items: rule3 })
  if (rule4.length > 0) errors.push({ rule: 'RULE 4', message: 'Direct DB access bypassing services/ layer', items: rule4 })
  if (rule5.length > 0) warnings.push({ rule: 'RULE 5', message: 'Stray console.log statements in production code', items: rule5 })

  return {
    skipped: false,
    errors,
    warnings,
    rules: { rule1, rule2, rule3, rule4, rule5 },
  }
}

function parseArgs(argv) {
  let rootDir = process.cwd()
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i++
    }
  }
  return { rootDir }
}

function runCli() {
  const { rootDir } = parseArgs(process.argv.slice(2))

  console.log('==========================================')
  console.log('  Architecture Rules Validation')
  console.log('==========================================')

  const result = validateArchitecture(rootDir)

  if (result.skipped) {
    console.log("[INFO] 'src' directory does not exist yet. Skipping validation.")
    console.log('==========================================')
    console.log('[PASS] No source code violations detected (fresh project).')
    process.exit(0)
  }

  const printRule = (label, items, severity) => {
    console.log(`\n[${label}]`)
    if (items.length === 0) {
      console.log('  [PASS] No violations found.')
      return
    }
    const tag = severity === 'error' ? '[FAIL]' : '[WARN]'
    console.log(`  ${tag} ${items.length} issue(s) detected:`)
    for (const item of items.slice(0, 15)) {
      console.log(`    ${item}`)
    }
    if (items.length > 15) {
      console.log(`    ... and ${items.length - 15} more`)
    }
  }

  printRule('RULE 1: External API calls in Client Components', result.rules.rule1, 'error')
  printRule('RULE 2: Secret env vars in Client Components', result.rules.rule2, 'error')
  printRule("RULE 3: TypeScript 'any' type usage", result.rules.rule3, 'error')
  printRule('RULE 4: Direct DB access bypassing services/', result.rules.rule4, 'error')
  printRule('RULE 5: Stray console.log statements', result.rules.rule5, 'warn')

  console.log('\n==========================================')
  console.log('  Validation Summary')
  console.log('==========================================')

  if (result.errors.length > 0) {
    console.log(`[ERROR] ${result.errors.length} rule(s) failed. (Must be resolved)`)
  }
  if (result.warnings.length > 0) {
    console.log(`[WARNING] ${result.warnings.length} rule(s) with warnings.`)
  }
  if (result.errors.length === 0 && result.warnings.length === 0) {
    console.log('[SUCCESS] All architecture rules passed!')
  }

  if (result.errors.length > 0) {
    console.log('\nArchitecture validation failed.')
    process.exit(1)
  }

  console.log('\nArchitecture validation completed successfully.')
  process.exit(0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli()
}
