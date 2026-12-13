import { useEffect, useId, useRef, type ReactNode } from 'react'
import { PlusIcon } from './Icons'
import './Sheet.css'

/** Open sheets, newest last: Escape closes only the top one */
const openSheets: string[] = []

/**
 * A panel that slides up from the bottom (centered on wide screens) for editing one thing.
 * Escape or tapping outside closes it; focus moves into it and back out again.
 */
export default function Sheet({
  title,
  onClose,
  children,
  footer,
  wide = false
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    const first = panel?.querySelector<HTMLElement>('input, select, textarea, button:not(.ui-sheet-close)')
    ;(first ?? panel)?.focus({ preventScroll: true })
    openSheets.push(titleId)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openSheets[openSheets.length - 1] === titleId) closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      openSheets.splice(openSheets.indexOf(titleId), 1)
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      before?.focus?.({ preventScroll: true })
    }
  }, [titleId])

  return (
    <div className="ui-sheet-overlay" onClick={onClose}>
      <div
        ref={panelRef}
        className={`ui-sheet ${wide ? 'ui-sheet-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
      >
        <span className="ui-sheet-grabber" aria-hidden="true" />
        <div className="ui-sheet-head">
          <h2 id={titleId} className="ui-sheet-title">
            {title}
          </h2>
          <button type="button" className="ui-sheet-close" onClick={onClose} aria-label="Close">
            <PlusIcon size={20} style={{ transform: 'rotate(45deg)' }} />
          </button>
        </div>
        <div className="ui-sheet-body">{children}</div>
        {footer && <div className="ui-sheet-foot">{footer}</div>}
      </div>
    </div>
  )
}
