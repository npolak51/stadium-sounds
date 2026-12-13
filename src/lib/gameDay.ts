// The "Ready for first pitch?" checklist in Setup → Game day, and the count shown on its tab.
import { useEffect, useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import { getAllAudioPaths } from './audioStorage'
import { useSafetyStatus, backupIsDue, daysAgo, BACKUP_REMINDER_DAYS } from './backup'
import { walkupFor } from './lineup'
import { lastWakeLockResult } from './wakeLock'
import type { TeamType } from '../types'

export type CheckAction = 'retry-storage' | 'back-up' | 'team' | 'sounds'

export interface GameDayCheck {
  id: string
  ok: boolean
  title: string
  detail: string
  action?: { label: string; does: CheckAction }
  /** Worth knowing, but not counted as something to fix */
  info?: boolean
}

/** Paths of song files stored on this device (refreshed when sounds change). */
function useStoredPaths(): Set<string> | null {
  const { assignments } = useAppData()
  const [paths, setPaths] = useState<Set<string> | null>(null)
  useEffect(() => {
    let live = true
    getAllAudioPaths()
      .then(p => live && setPaths(new Set(p)))
      .catch(() => live && setPaths(null))
    return () => {
      live = false
    }
  }, [assignments])
  return paths
}

export function useGameDayChecks(team: TeamType): GameDayCheck[] {
  const { players, assignments } = useAppData()
  const safety = useSafetyStatus()
  const stored = useStoredPaths()

  const checks: GameDayCheck[] = []

  checks.push(
    safety.standalone
      ? { id: 'home', ok: true, title: 'Opened from the Home Screen', detail: 'Runs full screen with its own storage, separate from Safari.' }
      : {
          id: 'home',
          ok: false,
          title: 'Open this app from your Home Screen',
          detail: 'In Safari tap Share, then Add to Home Screen, and use that icon from now on. In a Safari tab, songs can be cleared after a week without a visit.'
        }
  )

  checks.push(
    safety.protection === 'protected'
      ? { id: 'storage', ok: true, title: 'Songs protected from clean-up', detail: 'This device agreed to keep the app’s songs and settings.' }
      : safety.protection === 'checking'
        ? { id: 'storage', ok: true, title: 'Checking storage protection…', detail: '' }
        : safety.protection === 'unsupported'
          ? { id: 'storage', ok: false, title: 'Storage can’t be protected here', detail: 'This browser can’t promise to keep songs. Keep a recent backup.' }
          : {
              id: 'storage',
              ok: false,
              title: 'Storage not protected yet',
              detail: 'The browser decides this. Opening from the Home Screen helps; keep a recent backup either way.',
              action: { label: 'Ask again', does: 'retry-storage' }
            }
  )

  const sounds = assignments.filter(a => a.filePath)
  if (sounds.length > 0 && stored) {
    const missing = sounds.filter(a => !stored.has(a.filePath)).length
    checks.push(
      missing === 0
        ? { id: 'load', ok: true, title: `All ${sounds.length} sounds are on this device`, detail: 'Every clip can play without a connection.' }
        : {
            id: 'load',
            ok: false,
            title: `${missing} of ${sounds.length} sounds are missing their song`,
            detail: 'Their song files aren’t on this device. Restore a backup, or pick the songs again in Sounds.',
            action: { label: 'Open Sounds', does: 'sounds' }
          }
    )
  }

  const wake = lastWakeLockResult()
  if (wake === 'on') {
    checks.push({ id: 'awake', ok: true, title: 'Screen stays awake in Game mode', detail: 'The iPad won’t dim or lock during the game.' })
  } else if (wake) {
    checks.push({
      id: 'awake',
      ok: true,
      info: true,
      title: 'Set Auto-Lock to Never on game day',
      detail: 'This iPad can’t keep the screen on by itself here. Settings › Display & Brightness › Auto-Lock › Never, then set it back after the game.'
    })
  }

  if (safety.lastBackup == null) {
    checks.push({
      id: 'backup',
      ok: false,
      title: 'No backup yet',
      detail: 'One file with every song and setting, saved to Files or iCloud Drive.',
      action: { label: 'Back up', does: 'back-up' }
    })
  } else if (backupIsDue(safety)) {
    checks.push({
      id: 'backup',
      ok: false,
      title: `Backup is ${daysAgo(safety.lastBackup)}`,
      detail: `Back up at least every ${BACKUP_REMINDER_DAYS} days, and after big changes.`,
      action: { label: 'Back up', does: 'back-up' }
    })
  } else {
    checks.push({ id: 'backup', ok: true, title: 'Backup is recent', detail: `Last backup ${daysAgo(safety.lastBackup)}.` })
  }

  const teamPlayers = players.filter(p => p.team === team)
  const noWalkup = teamPlayers.filter(p => !walkupFor(assignments, p.id))
  if (teamPlayers.length > 0) {
    checks.push(
      noWalkup.length === 0
        ? { id: 'walkups', ok: true, title: `Every ${team} player has a walk-up`, detail: `${teamPlayers.length} players.` }
        : {
            id: 'walkups',
            ok: false,
            title: `${noWalkup.length} ${team} player${noWalkup.length === 1 ? ' has' : 's have'} no walk-up`,
            detail: noWalkup
              .slice(0, 4)
              .map(p => `${p.number ? `#${p.number} ` : ''}${p.name || 'Unnamed'}`)
              .join(', ') + (noWalkup.length > 4 ? ` and ${noWalkup.length - 4} more` : ''),
            action: { label: 'Open Team', does: 'team' }
          }
    )
  }

  const sounds2 = assignments.filter(a => a.filePath)
  if (sounds2.length > 0) {
    const clean = sounds2.filter(a => a.clean).length
    checks.push({
      id: 'clean',
      ok: true,
      info: clean < sounds2.length,
      title: clean === sounds2.length ? 'Every song is marked clean' : `${clean} of ${sounds2.length} sounds marked clean`,
      detail:
        clean === sounds2.length
          ? 'All checked for language and content.'
          : 'After checking a song’s lyrics, tick “This is a clean version” in its edit window (Sounds tab).',
      action: clean < sounds2.length ? { label: 'Open Sounds', does: 'sounds' } : undefined
    })
  }

  return checks
}
