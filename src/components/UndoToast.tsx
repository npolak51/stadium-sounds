import { useUndoOffer, runUndo, dismissUndo } from '../lib/undo'
import { PlusIcon } from './Icons'
import './UndoToast.css'

/** The "Deleted X · Undo" message after a delete. Sits at the top so it never covers the playback bar. */
export default function UndoToast() {
  const offer = useUndoOffer()
  return (
    <div className="undo-toast-region" role="status" aria-live="polite">
      {offer && (
        <div className="undo-toast" key={offer.id}>
          <span className="undo-toast-text">{offer.message}</span>
          <button type="button" className="undo-toast-btn" onClick={runUndo}>
            Undo
          </button>
          <button type="button" className="undo-toast-close" onClick={dismissUndo} aria-label="Dismiss">
            <PlusIcon size={18} style={{ transform: 'rotate(45deg)' }} />
          </button>
        </div>
      )}
    </div>
  )
}
