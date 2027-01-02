// Mô tả thẻ lưu dưới dạng HTML (do trình soạn thảo tạo ra, backend đã làm sạch).
// Thẻ cũ được tạo trước khi có trình soạn thảo là văn bản thuần: chuyển sang HTML để hiển thị.

const HTML_START = /^\s*<(p|h[1-6]|ul|ol|blockquote|pre|table|hr|div)[\s>/]/i

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const toEditorHtml = (value: string | null | undefined): string => {
  if (!value) return ''
  if (HTML_START.test(value)) return value
  return value
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('')
}