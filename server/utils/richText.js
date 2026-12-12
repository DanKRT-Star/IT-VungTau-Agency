import sanitizeHtml from 'sanitize-html'

// Mô tả thẻ là HTML do trình soạn thảo (Tiptap) tạo ra. Luôn làm sạch ở backend trước khi lưu:
// chỉ giữ các thẻ / thuộc tính của trình soạn thảo, bỏ script, style, sự kiện (onclick...) và link nguy hiểm.
const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'hr',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'code',
    'h1', 'h2', 'h3', 'h4',
    'ul', 'ol', 'li', 'blockquote', 'pre',
    'a',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    // Danh sách việc cần làm (task list) của Tiptap
    'label', 'div', 'span', 'input',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    ul: ['data-type'],
    li: ['data-type', 'data-checked'],
    th: ['colspan', 'rowspan', 'data-colwidth'],
    td: ['colspan', 'rowspan', 'data-colwidth'],
    input: ['type', 'checked', 'disabled'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  transformTags: {
    a: (_tagName, attribs) => ({
      tagName: 'a',
      attribs: {
        ...(attribs.href ? { href: attribs.href } : {}),
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
      },
    }),
    // Chỉ cho phép checkbox, luôn bị vô hiệu hóa
    input: (_tagName, attribs) => ({
      tagName: 'input',
      attribs: {
        type: 'checkbox',
        disabled: 'disabled',
        ...(attribs.checked !== undefined ? { checked: 'checked' } : {}),
      },
    }),
  },
}

const stripAll = (html) => sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })

// Trả về HTML đã làm sạch; chuỗi rỗng nếu nội dung không có gì (vd. chỉ có <p></p>)
export const sanitizeDescription = (input) => {
  const clean = sanitizeHtml(String(input ?? ''), SANITIZE_OPTIONS).trim()
  const hasContent = /<(table|hr|input)\b/i.test(clean) || stripAll(clean).trim() !== ''
  return hasContent ? clean : ''
}