// "Deleted X · Undo": one short-lived message at a time, shown by <UndoToast />.
import { useSyncExternalStore } from 'react'

export interface UndoOffer {
  id: number
  message: string
  undo: () => void
}

const SHOW_MS = 7000

let current: UndoOffer | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

/** Shows "message · Undo". A newer offer replaces an older one. */
export function offerUndo(message: string, undo: () => void) {
  clearTimeout(timer)
  current = { id: nextId++, message, undo }
  timer = setTimeout(dismissUndo, SHOW_MS)
  emit()
}

export function dismissUndo() {
  clearTimeout(timer)
  if (!current) return
  current = null
  emit()
}

export function runUndo() {
  const offer = current
  dismissUndo()
  offer?.undo()
}

export function useUndoOffer(): UndoOffer | null {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => current
  )
}
