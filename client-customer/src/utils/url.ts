export const isSafeHttpUrl = (raw?: string | null): boolean => {
  if (!raw || typeof raw !== 'string') return false
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const isSafeInternalLink = (link?: string | null): link is string =>
  typeof link === 'string' &&
  link.startsWith('/') &&
  !link.startsWith('//') &&
  !link.startsWith('/\\')
