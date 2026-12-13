import { useEffect, useRef, useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import {
  useSafetyStatus,
  requestPersistentStorage,
  backupIsDue,
  audioBytes,
  createBackupFile,
  saveBackupFile,
  checkBackupFile,
  restoreBackup,
  formatBytes,
  daysAgo,
  BACKUP_REMINDER_DAYS,
  type CheckedBackup
} from '../lib/backup'
import { stop } from '../lib/audioService'
import type { AppConfiguration } from '../types'
import { AlertIcon, CheckIcon, DownloadIcon, RestoreIcon } from './Icons'
import './BackupCard.css'

type Phase =
  | { kind: 'idle'; note?: string }
  | { kind: 'preparing' }
  | { kind: 'needs-tap'; file: File }
  | { kind: 'checking' }
  | { kind: 'confirm'; backup: CheckedBackup }
  | { kind: 'restoring'; done: number; total: number }
  | { kind: 'error'; message: string }

function StatusRow({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <li className={`safety-row ${ok ? 'ok' : 'warn'}`}>
      <span className="safety-dot" aria-hidden="true">
        {ok ? <CheckIcon size={16} /> : <AlertIcon size={16} />}
      </span>
      <span className="safety-text">
        <strong>
          <span className="sr-only">{ok ? 'Done: ' : 'Needs attention: '}</span>
          {title}
        </strong>
        <span className="muted">{detail}</span>
      </span>
    </li>
  )
}

/** Storage protection, Home Screen status, and full backup / restore. */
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

  const due = backupIsDue(safety)
  const backupDetail =
    safety.lastBackup == null
      ? 'One file with every song, clip time, player, lineup, pad, playlist and setting.'
      : due
        ? `Last backup ${daysAgo(safety.lastBackup)}. Back up again after any changes.`
        : `Last backup ${daysAgo(safety.lastBackup)}.`

  return (
    <section className="setup-card" aria-labelledby="backup-h">
      <div className="setup-card-header">
        <div>
          <h2 id="backup-h">Keep your setup safe</h2>
          <p className="muted">Your songs live only on this device until you back them up.</p>
        </div>
      </div>

      <ul className="safety-list">
        <StatusRow
          ok={safety.standalone}
          title={safety.standalone ? 'Opened from the Home Screen' : 'Open this app from your Home Screen'}
          detail={
            safety.standalone
              ? 'It runs full screen with its own storage.'
              : 'In Safari tap Share, then Add to Home Screen, and use that icon from now on. In a Safari tab, songs can be cleared after a week without a visit.'
          }
        />
        <StatusRow
          ok={safety.protection === 'protected'}
          title={
            safety.protection === 'protected'
              ? 'Storage protected'
              : safety.protection === 'checking'
                ? 'Checking storage protection…'
                : 'Storage not protected yet'
          }
          detail={
            safety.protection === 'protected'
              ? 'This device agreed to keep the app’s songs and settings.'
              : safety.protection === 'unsupported'
                ? 'This browser can’t promise to keep storage. Keep a recent backup.'
                : 'The browser decides this. Opening from the Home Screen helps; keep a recent backup either way.'
          }
        />
        <StatusRow
          ok={!due}
          title={safety.lastBackup == null ? 'No backup yet' : due ? `Backup is over ${BACKUP_REMINDER_DAYS} days old` : 'Backup is recent'}
          detail={backupDetail}
        />
      </ul>
      {safety.protection === 'not-protected' && (
        <button type="button" className="btn-link safety-retry" onClick={() => requestPersistentStorage()}>
          Ask again to protect storage
        </button>
      )}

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
