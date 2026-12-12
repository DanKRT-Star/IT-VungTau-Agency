import type { FormEvent, ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { searchSchema } from '../../schemas/forms'

interface ListToolbarProps {
  query: string
  onQueryChange: (value: string) => void
  placeholder: string
  children?: ReactNode
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void
}

export function ListToolbar({
  query,
  onQueryChange,
  placeholder,
  children,
  onSubmit,
}: ListToolbarProps) {
  const { register, handleSubmit, reset } = useForm<{ query: string }>({
    resolver: zodResolver(searchSchema),
    defaultValues: { query },
  })

  return (
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit(() => onSubmit?.(event))(event)
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <label className="grid min-w-56 flex-1 gap-1.5 text-xs font-semibold text-mist-100">
          Tìm kiếm
          <span className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-mist-400"
            />
            <input
              type="search"
              value={query}
              {...register('query', {
                onChange: (event) => {
                  onQueryChange(event.target.value)
                  reset({ query: event.target.value })
                },
              })}
              placeholder={placeholder}
              autoComplete="off"
              className="field h-10 pl-10"
            />
          </span>
        </label>
        {children}
      </form>
  )
}
