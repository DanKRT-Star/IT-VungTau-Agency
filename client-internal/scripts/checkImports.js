// Kiểm tra mọi import có khớp ĐÚNG hoa/thường với tên file thật hay không.
// Windows không phân biệt hoa thường nên chạy được trên máy, nhưng Linux (Render, Vercel) thì báo
// "Cannot find module" / lỗi build.
// Dùng được cho cả backend (alias "imports" trong package.json) và frontend (alias "@/" -> src, import không đuôi file).
// Cách chạy (trong thư mục server hoặc client):  node scripts/checkImports.js
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const importsMap = pkg.imports || {}
const hasSrc = fs.existsSync(path.join(root, 'src'))
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.vite'])
const SOURCE_FILE = /\.(js|mjs|cjs|jsx|ts|tsx)$/
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json']

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

// Chuyển specifier thành đường dẫn tuyệt đối (chưa kiểm tra tồn tại); null nếu là package ngoài
const toPath = (spec, fromFile) => {
  if (spec.startsWith('#')) {
    for (const [key, target] of Object.entries(importsMap)) {
      if (!key.endsWith('/*')) continue
      const prefix = key.slice(0, -1)
      if (spec.startsWith(prefix)) {
        return path.join(root, String(target).replace('*', spec.slice(prefix.length)))
      }
    }
    return null
  }
  if (spec.startsWith('@/') && hasSrc) return path.join(root, 'src', spec.slice(2))
  if (spec.startsWith('.')) return path.resolve(path.dirname(fromFile), spec)
  return null
}

// Đi từng đoạn đường dẫn; { exact: true } nếu khớp hoa/thường, hoặc { exact: false, actual } nếu chỉ lệch hoa/thường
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

// Thử các đuôi file và index.* (frontend hay import không ghi đuôi)
const resolveFile = (base) => {
  let inexact = null
  const candidates = [
    ...EXTENSIONS.map((ext) => base + ext),
    ...EXTENSIONS.slice(1).map((ext) => path.join(base, `index${ext}`)),
  ]
  for (const candidate of candidates) {
    const result = lookup(candidate)
    if (!result) continue
    let isFile = false
    try {
      isFile = fs.statSync(path.join(root, result.actual)).isFile()
    } catch {
      isFile = false
    }
    if (!isFile) continue
    if (result.exact) return result
    inexact ??= result
  }
  return inexact
}

const importPattern = /(?:from\s+|import\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm

const problems = []
let checked = 0

for (const file of walk(root)) {
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(importPattern)) {
    const spec = match[1].split('?')[0]
    const target = toPath(spec, file)
    if (!target) continue

    checked += 1
    const result = resolveFile(target)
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