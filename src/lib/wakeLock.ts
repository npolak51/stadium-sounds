// Keeps the screen on while Game mode is showing, so the iPad doesn't dim or lock mid-inning.
// Safari supports this from iOS 16.4, but in Home Screen apps only from iOS 18.4; where it
// doesn't work, Setup → Game day suggests setting Auto-Lock to Never instead.
import { useEffect } from 'react'

export type WakeLockResult = 'on' | 'unsupported' | 'failed'
const KEY = 'stadium-sounds-wake-lock'

/** What happened the last time Game mode tried to keep the screen on (null = not tried yet) */
export function lastWakeLockResult(): WakeLockResult | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'on' || v === 'unsupported' || v === 'failed' ? v : null
  } catch {
    return null
  }
}

function remember(result: WakeLockResult) {
  try {
    localStorage.setItem(KEY, result)
  } catch {
    /* ignore */
  }
}

type Sentinel = { release: () => Promise<void>; addEventListener?: (t: string, f: () => void) => void }

/** Holds a screen wake lock while the calling component is on screen and the app is visible. */
export function useScreenWakeLock() {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock
    if (!wl) {
      remember('unsupported')
      return
    }
    let sentinel: Sentinel | null = null
    let active = true
    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible' || sentinel) return
      try {
        sentinel = await wl.request('screen')
        sentinel.addEventListener?.('release', () => {
          sentinel = null
        })
        remember('on')
        if (!active) void sentinel.release()
      } catch {
        remember('failed')
      }
    }
    // The lock is dropped whenever the app goes to the background; take it again on return
    const onVisible = () => void acquire()
    document.addEventListener('visibilitychange', onVisible)
    void acquire()
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
      void sentinel?.release()
      sentinel = null
    }
  }, [])
}
