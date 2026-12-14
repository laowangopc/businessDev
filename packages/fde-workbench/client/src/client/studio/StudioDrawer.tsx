import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export interface StudioDrawerProps {
  open: boolean
  title: string
  subtitle?: string
  widthClass?: string
  closeLabel: string
  onClose: () => void
  footer?: ReactNode
  children: ReactNode
}

export function StudioDrawer({
  open,
  title,
  subtitle,
  widthClass = 'max-w-[560px]',
  closeLabel,
  onClose,
  footer,
  children,
}: StudioDrawerProps): ReactNode {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const drawerContent = (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fde-drawer-enter flex h-full w-full ${widthClass} flex-col border-l border-slate-200 bg-white shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold tracking-tight text-slate-900">{title}</h2>
            {subtitle ? (
              <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200/80 bg-slate-50/70 px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent
}
