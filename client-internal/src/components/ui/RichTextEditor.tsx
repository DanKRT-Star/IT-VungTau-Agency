import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { toEditorHtml } from '../../utils/richText'
import '../../richText.css'

interface Props {
  // HTML (hoặc văn bản thuần của thẻ cũ). Chỉ dùng làm nội dung ban đầu: đổi `key` để nạp lại
  value: string
  onChange?: (html: string) => void
  editable?: boolean
  placeholder?: string
  // Chiều cao tối thiểu của vùng soạn thảo, ví dụ '14rem'
  minHeight?: string
}

interface ToolButtonProps {
  title: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}

function ToolButton({ title, active = false, disabled = false, onClick, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      // Giữ nguyên vùng chọn trong editor khi bấm nút
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`min-w-7 rounded-md px-1.5 py-1 text-xs transition disabled:cursor-default disabled:opacity-40 ${
        active ? 'bg-success/20 font-semibold text-success' : 'text-fg-soft hover:bg-hover'
      }`}
    >
      {children}
    </button>
  )
}

const Divider = () => <span className="mx-0.5 h-4 w-px bg-hover" aria-hidden="true" />

function Toolbar({ editor }: { editor: Editor }) {
  const setLink = () => {
    const previous = editor.getAttributes('link').href as string | undefined
    const input = window.prompt('Địa chỉ liên kết (để trống để gỡ liên kết)', previous ?? 'https://')
    if (input === null) return
    const url = input.trim()
    if (!url || url === 'https://') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    const href = /^(https?:\/\/|mailto:)/i.test(url) ? url : `https://${url}`
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }

  const inTable = editor.isActive('table')

  return (
    <div
      className="flex flex-wrap items-center gap-0.5 border-b border-line bg-subtle/80 px-1.5 py-1"
      role="toolbar"
      aria-label="Định dạng văn bản"
    >
      <ToolButton
        title="Hoàn tác"
        disabled={!editor.can().undo()}
        onClick={() => editor.chain().focus().undo().run()}
      >
        ↶
      </ToolButton>
      <ToolButton
        title="Làm lại"
        disabled={!editor.can().redo()}
        onClick={() => editor.chain().focus().redo().run()}
      >
        ↷
      </ToolButton>
      <Divider />
      <ToolButton
        title="Tiêu đề lớn (H2)"
        active={editor.isActive('heading', { level: 2 })}
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        H2
      </ToolButton>
      <ToolButton
        title="Tiêu đề nhỏ (H3)"
        active={editor.isActive('heading', { level: 3 })}
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
      >
        H3
      </ToolButton>
      <Divider />
      <ToolButton
        title="In đậm (Ctrl+B)"
        active={editor.isActive('bold')}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <span className="font-bold">B</span>
      </ToolButton>
      <ToolButton
        title="In nghiêng (Ctrl+I)"
        active={editor.isActive('italic')}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <span className="italic">I</span>
      </ToolButton>
      <ToolButton
        title="Gạch chân (Ctrl+U)"
        active={editor.isActive('underline')}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <span className="underline">U</span>
      </ToolButton>
      <ToolButton
        title="Gạch ngang"
        active={editor.isActive('strike')}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      >
        <span className="line-through">S</span>
      </ToolButton>
      <Divider />
      <ToolButton
        title="Danh sách gạch đầu dòng"
        active={editor.isActive('bulletList')}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        • Danh sách
      </ToolButton>
      <ToolButton
        title="Danh sách đánh số"
        active={editor.isActive('orderedList')}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        1. Số
      </ToolButton>
      <ToolButton
        title="Danh sách việc cần làm"
        active={editor.isActive('taskList')}
        onClick={() => editor.chain().focus().toggleTaskList().run()}
      >
        ☑ Việc
      </ToolButton>
      <Divider />
      <ToolButton
        title="Trích dẫn"
        active={editor.isActive('blockquote')}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        ❝
      </ToolButton>
      <ToolButton
        title="Khối mã"
        active={editor.isActive('codeBlock')}
        onClick={() => editor.chain().focus().toggleCodeBlock().run()}
      >
        {'</>'}
      </ToolButton>
      <ToolButton
        title="Đường kẻ ngang"
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
      >
        ―
      </ToolButton>
      <ToolButton title="Chèn liên kết" active={editor.isActive('link')} onClick={setLink}>
        Link
      </ToolButton>
      <Divider />
      <ToolButton
        title="Chèn bảng 3x3"
        disabled={inTable}
        onClick={() =>
          editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
        }
      >
        Bảng
      </ToolButton>
      {inTable && (
        <>
          <ToolButton title="Thêm hàng bên dưới" onClick={() => editor.chain().focus().addRowAfter().run()}>
            +Hàng
          </ToolButton>
          <ToolButton title="Thêm cột bên phải" onClick={() => editor.chain().focus().addColumnAfter().run()}>
            +Cột
          </ToolButton>
          <ToolButton title="Xóa hàng" onClick={() => editor.chain().focus().deleteRow().run()}>
            −Hàng
          </ToolButton>
          <ToolButton title="Xóa cột" onClick={() => editor.chain().focus().deleteColumn().run()}>
            −Cột
          </ToolButton>
          <ToolButton title="Xóa bảng" onClick={() => editor.chain().focus().deleteTable().run()}>
            Xóa bảng
          </ToolButton>
        </>
      )}
    </div>
  )
}

export function RichTextEditor({
  value,
  onChange,
  editable = true,
  placeholder = 'Nhập nội dung...',
  minHeight,
}: Props) {
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      Link.configure({
        openOnClick: !editable,
        autolink: true,
        HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
      }),
      Placeholder.configure({ placeholder }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
    ],
    content: toEditorHtml(value),
    editable,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { 'aria-label': 'Nội dung mô tả', role: 'textbox', 'aria-multiline': 'true' },
    },
    onUpdate: ({ editor: current }) => {
      // Nội dung trống -> chuỗi rỗng để backend không lưu <p></p>
      onChangeRef.current?.(current.isEmpty ? '' : current.getHTML())
    },
  })

  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])

  if (!editor) return null

  return (
    <div
      className={`rich-text overflow-hidden rounded-xl border border-line bg-subtle/60 ${
        editable ? 'focus-within:border-success/60' : ''
      }`}
      style={minHeight ? ({ '--rt-min': minHeight } as CSSProperties) : undefined}
    >
      {editable && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  )
}