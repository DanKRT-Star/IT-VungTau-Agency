export const isDomainService = (service?: { code?: string; name?: string } | null): boolean => {
  if (!service) return false
  const code = (service.code || '').trim().toUpperCase()
  const name = (service.name || '').trim().toLowerCase()
  return (
    code === 'DOMAIN' || code.includes('DOMAIN') || name.includes('miền') || name.includes('domain')
  )
}

export const extractDomainTld = (packageName: string): string => {
  const trimmed = packageName.trim()
  const dotMatch = trimmed.match(/(\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)$/)
  if (dotMatch) return dotMatch[1].toLowerCase()
  const cleaned = trimmed.replace(/^tên\s*miền\s*/i, '').trim()
  if (!cleaned) return '.com'
  return cleaned.startsWith('.') ? cleaned.toLowerCase() : `.${cleaned.toLowerCase()}`
}

export const buildPreviewDomainName = (rawBase: string, packageName: string): string => {
  const base = rawBase.trim().replace(/\s+/g, '')
  if (!base) return ''
  return `${base}${extractDomainTld(packageName)}`
}

export const isValidFullDomain = (value: string): boolean =>
  /^(?!-)[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(value.trim())

export const isValidDomainBaseName = (value: string): boolean =>
  /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(value.trim())
