// Kiểm tra mọi import trong backend có khớp ĐÚNG hoa/thường với tên file thật hay không.
// Windows không phân biệt hoa thường nên chạy được trên máy, nhưng Linux (Render) thì báo lỗi "Cannot find module".
// Cách chạy (trong thư mục server):  node scripts/checkImports.js
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const aliases = pkg.imports || {}
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage'])

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(js|mjs|cjs)$/.test(entry.name)) out.push(full)
  }
  return out
}

const resolveAlias = (spec) => {
  for (const [key, target] of Object.entries(aliases)) {
    if (!key.endsWith('/*')) continue
    const prefix = key.slice(0, -1) // '#utils/'
    if (spec.startsWith(prefix)) {
      return path.join(root, String(target).replace('*', spec.slice(prefix.length)))
    }
  }
  return null
}

// Đi từng đoạn đường dẫn; trả về { exact: true } nếu khớp hoa/thường, hoặc { actual } là đường dẫn đúng nếu chỉ lệch hoa/thường
const lookup = (abs) => {
  const parts = path.relative(root, abs).split(path.sep)
  let current = root
  let exact = true
  for (const part of parts) {
    let names
    try {
      names = fs.readdirSync(current)
    } catch {
      return null
    }
    let found = names.find((name) => name === part)
    if (!found) {
      exact = false
      found = names.find((name) => name.toLowerCase() === part.toLowerCase())
    }
    if (!found) return null
    current = path.join(current, found)
  }
  return { exact, actual: path.relative(root, current) }
}

const importPattern =
  /(?:from\s+|import\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm

const problems = []
let checked = 0

for (const file of walk(root)) {
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(importPattern)) {
    const spec = match[1]
    let target = null
    if (spec.startsWith('#')) target = resolveAlias(spec)
    else if (spec.startsWith('.')) target = path.resolve(path.dirname(file), spec)
    if (!target) continue

    checked += 1
    const result = lookup(target)
    const where = path.relative(root, file)
    if (!result) {
      problems.push(`KHÔNG TÌM THẤY  ${where}  ->  ${spec}`)
    } else if (!result.exact) {
      problems.push(`SAI HOA/THƯỜNG  ${where}  ->  ${spec}  (file thật: ${result.actual})`)
    }
  }
}

if (problems.length === 0) {
  console.log(`OK: ${checked} import đều khớp tên file.`)
} else {
  console.log(problems.join('\n'))
  console.log(`\n${problems.length} vấn đề trên ${checked} import.`)
  process.exit(1)
}