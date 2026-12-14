import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  BarChart3,
  Bot,
  Check,
  LayoutList,
  Pin,
  Search,
  User,
  X,
} from 'lucide-react'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  icon?: ReactNode
}

export function Button({
  variant = 'outline',
  size = 'md',
  icon,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps): ReactNode {
  return (
    <button
      type={type}
      className={clsx(
        'dsh-prim-btn',
        variant === 'primary' && 'dsh-prim-btn--primary',
        variant === 'outline' && 'dsh-prim-btn--outline',
        variant === 'ghost' && 'dsh-prim-btn--ghost',
        variant === 'danger' && 'dsh-prim-btn--outline',
        size === 'sm' && 'dsh-prim-btn--sm',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: ReactNode
}

export function Input({ icon, className, ...rest }: InputProps): ReactNode {
  return (
    <span className={clsx('dsh-prim-input-wrap', className)}>
      {icon ? <span className="dsh-prim-input-icon" aria-hidden="true">{icon}</span> : null}
      <input
        className={clsx('dsh-prim-input', Boolean(icon) && 'dsh-prim-input--with-icon')}
        {...rest}
      />
    </span>
  )
}

export interface ModalProps {
  open: boolean
  title: string
  description?: string
  headless?: boolean
  closeLabel?: string
  onClose: () => void
  footer?: ReactNode
  className?: string
  children: ReactNode
}

export function Modal({
  open,
  title,
  description,
  headless = false,
  closeLabel = '关闭',
  onClose,
  footer,
  className,
  children,
}: ModalProps): ReactNode {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="dsh-prim-modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx('dsh-prim-modal', className)}
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        {headless ? null : (
          <div className="dsh-prim-modal-head">
            <div>
              <h2 className="dsh-prim-modal-title">{title}</h2>
              {description ? (
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: '12.5px',
                    color: 'var(--dsw-alias-label-secondary, #475569)',
                    lineHeight: 1.5,
                  }}
                >
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="dsh-prim-modal-close"
              aria-label={closeLabel}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <div className="dsh-prim-modal-body">{children}</div>
        {footer ? <div className="dsh-prim-modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

interface IconProps {
  size?: number
  className?: string
}

export function IconPinFillRegular({ size = 16, className }: IconProps): ReactNode {
  return <Pin size={size} className={className} fill="currentColor" />
}

export function IconPinOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <Pin size={size} className={className} />
}

export function IconSearchOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <Search size={size} className={className} />
}

export function IconCloseOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <X size={size} className={className} />
}

export function IconUserOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <User size={size} className={className} />
}

export function IconCheckOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <Check size={size} className={className} />
}

export function IconAgentPresetOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <Bot size={size} className={className} />
}

export function IconDataOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <BarChart3 size={size} className={className} />
}

export function IconFlatListOutlineRegular({ size = 16, className }: IconProps): ReactNode {
  return <LayoutList size={size} className={className} />
}
