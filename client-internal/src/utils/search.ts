export const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase()

export const matchesSearch = (query: string, ...values: Array<string | null | undefined>) => {
  const normalizedQuery = normalizeSearchText(query.trim())
  return (
    !normalizedQuery ||
    values.some((value) => value != null && normalizeSearchText(value).includes(normalizedQuery))
  )
}
