export const refId = (ref: unknown): string => {
  if (typeof ref === 'object' && ref !== null && '_id' in ref) {
    return String((ref as { _id: unknown })._id)
  }
  return typeof ref === 'string' ? ref : ''
}
