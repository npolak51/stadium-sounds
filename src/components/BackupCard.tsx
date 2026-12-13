import { useEffect, useRef, useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import {
  useSafetyStatus,
  backupIsDue,
  audioBytes,
  createBackupFile,
  saveBackupFile,
  checkBackupFile,
  restoreBackup,
  formatBytes,
  daysAgo,
  type CheckedBackup
} from '../lib/backup'
import { stop } from '../lib/audioService'
import type { AppConfiguration } from '../types'
import { DownloadIcon, RestoreIcon } from './Icons'
import './BackupCard.css'

type Phase =
  | { kind: 'idle'; note?: string }
  | { kind: 'preparing' }
  | { kind: 'needs-tap'; file: File }
  | { kind: 'checking' }
  | { kind: 'confirm'; backup: CheckedBackup }
  | { kind: 'restoring'; done: number; total: number }
  | { kind: 'error'; message: string }

/** Full backup and restore. */
export default function BackupCard() {
  const { exportConfiguration, assignments } = useAppData()
  const safety = useSafetyStatus()
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [bytes, setBytes] = useState<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    audioBytes().then(setBytes).catch(() => setBytes(null))
  }, [assignments])

  const busy = phase.kind === 'preparing' || phase.kind === 'checking' || phase.kind === 'restoring'

  const finishSave = async (file: File) => {
    const result = await saveBackupFile(file)
    if (result === 'needs-tap') setPhase({ kind: 'needs-tap', file })
    else if (result === 'cancelled') setPhase({ kind: 'idle', note: 'Backup not saved.' })
    else setPhase({ kind: 'idle', note: 'Backup saved. Keep it in Files or iCloud Drive, not just on this iPad.' })
  }

  const backUp = async () => {
    setPhase({ kind: 'preparing' })
    try {
      const config = JSON.parse(exportConfiguration()) as AppConfiguration
      const file = await createBackupFile(config)
      await finishSave(file)
    } catch {
      setPhase({ kind: 'error', message: 'The backup couldn’t be made. Try again.' })
    }
  }

  const pickRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPhase({ kind: 'checking' })
    try {
      setPhase({ kind: 'confirm', backup: await checkBackupFile(file) })
    } catch (err) {
      setPhase({ kind: 'error', message: (err as Error).message })
    }
  }

  const confirmRestore = async (backup: CheckedBackup) => {
    stop()
    setPhase({ kind: 'restoring', done: 0, total: backup.summary.files })
    try {
      await restoreBackup(backup, (done, total) => setPhase({ kind: 'restoring', done, total }))
      window.location.reload()
    } catch {
      setPhase({
        kind: 'error',
        message: 'The restore stopped partway. Choose the backup file again to finish restoring.'
      })
    }
  }

  const lastLine =
    safety.lastBackup == null
      ? 'No backup yet.'
      : `Last backup ${daysAgo(safety.lastBackup)}${backupIsDue(safety) ? ' · time for a new one' : ''}.`

  return (
    <section className="setup-card" id="backup" aria-labelledby="backup-h">
      <div className="setup-card-header">
        <div>
          <h2 id="backup-h">Backup</h2>
          <p className="muted">
            One file with everything: songs, clip times, players, lineups, pads, playlists and settings. Save it to Files
            or iCloud Drive to rebuild this iPad, or set up a new one, in a minute.
          </p>
        </div>
      </div>
      <p className={`backup-last ${backupIsDue(safety) ? 'due' : ''}`}>{lastLine}</p>

      {phase.kind === 'confirm' ? (
        <div className="restore-confirm" role="alertdialog" aria-labelledby="restore-q">
          <p id="restore-q">
            <strong>Replace everything on this device with this backup?</strong>
          </p>
          <p className="muted">
            Made {phase.backup.summary.createdAt.toLocaleString()} · {phase.backup.summary.players} players ·{' '}
            {phase.backup.summary.sounds} sounds · {formatBytes(phase.backup.summary.bytes)}. Songs and settings here now
            will be removed.
          </p>
          <div className="setup-card-actions">
            <button type="button" className="btn-danger" onClick={() => confirmRestore(phase.backup)}>
              Replace everything
            </button>
            <button type="button" className="btn-secondary" onClick={() => setPhase({ kind: 'idle' })}>
              Cancel
            </button>
          </div>
        </div>
      ) : phase.kind === 'needs-tap' ? (
        <div className="setup-card-actions">
          <button type="button" className="btn-primary" onClick={() => finishSave(phase.file)}>
            <DownloadIcon size={18} /> Save backup file
          </button>
          <span className="muted backup-note">Your backup is ready. Tap to choose where to save it.</span>
        </div>
      ) : (
        <div className="setup-card-actions">
          <button type="button" className="btn-primary" onClick={backUp} disabled={busy}>
            <DownloadIcon size={18} />
            {phase.kind === 'preparing'
              ? 'Preparing backup…'
              : `Back up now${bytes ? ` · about ${formatBytes(bytes)}` : ''}`}
          </button>
          <button type="button" className="btn-secondary" onClick={() => fileInput.current?.click()} disabled={busy}>
            <RestoreIcon size={18} /> Restore from backup…
          </button>
          <input ref={fileInput} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={pickRestore} />
        </div>
      )}

      <p className={`backup-note ${phase.kind === 'error' ? 'backup-error' : 'muted'}`} role="status" aria-live="polite">
        {phase.kind === 'restoring'
          ? `Restoring songs… ${phase.done} of ${phase.total}. Keep the app open.`
          : phase.kind === 'checking'
            ? 'Checking backup file…'
            : phase.kind === 'error'
              ? phase.message
              : phase.kind === 'idle'
                ? (phase.note ?? 'On an iPad, choose Save to Files when the share sheet opens.')
                : ''}
      </p>
    </section>
  )
}
