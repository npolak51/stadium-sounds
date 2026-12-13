// Keeping a season's setup safe: ask the browser to keep this app's storage, and make a
// full backup (every song plus all settings) that can rebuild this iPad or a new one.
//
// Backup file layout (".stadiumsounds"):
//   line 1: "STADIUMSOUNDS-BACKUP 1"
//   line 2: byte length of the manifest, 12 digits
//   the manifest (UTF-8 JSON): data, settings and a list of files with their sizes
//   each audio file's bytes, back to back, in manifest order
// Audio is never read into memory to make or check a backup: the file is assembled from
// the stored blobs, and a restore copies slices of the chosen file straight into storage.
import { useSyncExternalStore } from 'react'
import { getAllAudioRecords, putAudioRecord, clearAllAudioFiles } from './audioStorage'
import * as db from './db'
import type { AppConfiguration } from '../types'

const MAGIC = 'STADIUMSOUNDS-BACKUP 1\n'
const LEN_DIGITS = 12
const HEADER_BYTES = MAGIC.length + LEN_DIGITS + 1
const FORMAT = 'stadium-sounds-backup'

/** Settings saved on this device outside the databases that a backup carries along. */
const SETTINGS_KEYS = ['stadium-sounds-game', 'stadium-sounds-loudness']
const LAST_BACKUP_KEY = 'stadium-sounds-last-backup'

/** Days after which Setup reminds you to back up again. */
export const BACKUP_REMINDER_DAYS = 14

interface BackupFileEntry {
  path: string
  fileName: string
  hash?: string
  createdAt?: number
  type: string
  size: number
}

interface BackupManifest {
  format: typeof FORMAT
  version: 1
  createdAt: string
  config: AppConfiguration
  settings: Record<string, string>
  files: BackupFileEntry[]
}

/* ---------- status shown in Setup ---------- */

export type StorageProtection = 'checking' | 'protected' | 'not-protected' | 'unsupported'

export interface SafetyStatus {
  protection: StorageProtection
  /** Opened from the Home Screen (not a Safari tab) */
  standalone: boolean
  /** When the last backup was saved, or null if never */
  lastBackup: number | null
}

function readLastBackup(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_BACKUP_KEY))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

let status: SafetyStatus = { protection: 'checking', standalone: detectStandalone(), lastBackup: readLastBackup() }
const listeners = new Set<() => void>()

function setStatus(patch: Partial<SafetyStatus>) {
  status = { ...status, ...patch }
  listeners.forEach(l => l())
}

export function useSafetyStatus(): SafetyStatus {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => status
  )
}

/** True when there is a backup reminder to show (never backed up, or too long ago). */
export function backupIsDue(s: SafetyStatus, now = Date.now()): boolean {
  return s.lastBackup == null || now - s.lastBackup > BACKUP_REMINDER_DAYS * 86_400_000
}

function markBackedUp(at: number) {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, String(at))
  } catch {
    /* ignore */
  }
  setStatus({ lastBackup: at })
}

/**
 * Asks the browser to keep this app's storage instead of clearing it when space runs low or
 * the app goes unused. Safari decides on its own (being a Home Screen app counts in favor),
 * and never shows a prompt. Safe to call any time.
 */
export async function requestPersistentStorage(): Promise<StorageProtection> {
  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined
  if (!storage?.persist || !storage.persisted) {
    setStatus({ protection: 'unsupported' })
    return 'unsupported'
  }
  try {
    let granted = await storage.persisted()
    if (!granted) granted = await storage.persist()
    const protection: StorageProtection = granted ? 'protected' : 'not-protected'
    setStatus({ protection, standalone: detectStandalone() })
    return protection
  } catch {
    setStatus({ protection: 'not-protected' })
    return 'not-protected'
  }
}

/* ---------- making a backup ---------- */

function snapshotSettings(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of SETTINGS_KEYS) {
    try {
      const v = localStorage.getItem(key)
      if (v != null) out[key] = v
    } catch {
      /* ignore */
    }
  }
  return out
}

function dateStamp(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Total size of all stored audio, in bytes (roughly the size of a backup). */
export async function audioBytes(): Promise<number> {
  const records = await getAllAudioRecords()
  return records.reduce((sum, r) => sum + r.blob.size, 0)
}

/** Builds the backup file. Fast: audio stays where it is until the file is saved. */
export async function createBackupFile(config: AppConfiguration): Promise<File> {
  const records = await getAllAudioRecords()
  const now = new Date()
  const manifest: BackupManifest = {
    format: FORMAT,
    version: 1,
    createdAt: now.toISOString(),
    config,
    settings: snapshotSettings(),
    files: records.map(r => ({
      path: r.path,
      fileName: r.fileName,
      hash: r.hash,
      createdAt: r.createdAt,
      type: r.blob.type,
      size: r.blob.size
    }))
  }
  const json = new TextEncoder().encode(JSON.stringify(manifest))
  const header = MAGIC + String(json.byteLength).padStart(LEN_DIGITS, '0') + '\n'
  const parts: BlobPart[] = [header, json, ...records.map(r => r.blob)]
  return new File(parts, `Stadium Sounds backup ${dateStamp(now)}.stadiumsounds`, {
    type: 'application/octet-stream'
  })
}

export type SaveResult = 'saved' | 'cancelled' | 'needs-tap'

/**
 * Hands the backup to the iPad's share sheet (choose "Save to Files"), or downloads it where
 * sharing files isn't available. 'needs-tap' means the browser wants a fresh tap before it
 * opens the share sheet: call this again from a button press.
 */
export async function saveBackupFile(file: File): Promise<SaveResult> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Stadium Sounds backup' })
      markBackedUp(Date.now())
      return 'saved'
    } catch (err) {
      const name = (err as DOMException)?.name
      if (name === 'AbortError') return 'cancelled'
      if (name === 'NotAllowedError') return 'needs-tap'
      // Anything else: fall back to a download
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  markBackedUp(Date.now())
  return 'saved'
}

/* ---------- restoring ---------- */

export interface BackupSummary {
  createdAt: Date
  players: number
  sounds: number
  files: number
  bytes: number
}

export interface CheckedBackup {
  summary: BackupSummary
  manifest: BackupManifest
  file: Blob
  dataStart: number
}

/** Reads and checks a backup file without changing anything. Throws a readable Error. */
export async function checkBackupFile(file: Blob): Promise<CheckedBackup> {
  const notBackup = new Error('That file isn’t a Stadium Sounds backup.')
  if (file.size < HEADER_BYTES) throw notBackup
  const header = await file.slice(0, HEADER_BYTES).text()
  if (!header.startsWith(MAGIC)) throw notBackup
  const len = Number(header.slice(MAGIC.length, MAGIC.length + LEN_DIGITS))
  if (!Number.isInteger(len) || len <= 0 || HEADER_BYTES + len > file.size) throw notBackup

  let manifest: BackupManifest
  try {
    manifest = JSON.parse(await file.slice(HEADER_BYTES, HEADER_BYTES + len).text())
  } catch {
    throw notBackup
  }
  if (manifest.format !== FORMAT || !manifest.config || !Array.isArray(manifest.files)) throw notBackup
  if (manifest.version > 1) throw new Error('This backup was made by a newer version of Stadium Sounds.')

  const dataStart = HEADER_BYTES + len
  const bytes = manifest.files.reduce((sum, f) => sum + f.size, 0)
  if (dataStart + bytes !== file.size) {
    throw new Error('This backup file is incomplete. It may not have finished saving.')
  }
  return {
    manifest,
    file,
    dataStart,
    summary: {
      createdAt: new Date(manifest.createdAt),
      players: manifest.config.players?.length ?? 0,
      sounds: manifest.config.assignments?.length ?? 0,
      files: manifest.files.length,
      bytes
    }
  }
}

/**
 * Replaces everything on this device with the backup, then reloads the app.
 * Check the file with checkBackupFile first; nothing is erased until that has passed.
 */
export async function restoreBackup(
  checked: CheckedBackup,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const { manifest, file, dataStart } = checked
  const total = manifest.files.length

  await clearAllAudioFiles()
  let offset = dataStart
  for (let i = 0; i < total; i++) {
    const f = manifest.files[i]
    // A slice of the chosen file: copied into storage without loading the song into memory
    const blob = file.slice(offset, offset + f.size, f.type)
    offset += f.size
    await putAudioRecord({ path: f.path, blob, fileName: f.fileName, hash: f.hash, createdAt: f.createdAt })
    onProgress?.(i + 1, total)
  }

  const c = manifest.config
  await db.savePlayers(c.players ?? [])
  await db.saveAssignments(c.assignments ?? [])
  await db.savePlaylists(c.savedPlaylists ?? [])

  for (const key of SETTINGS_KEYS) {
    try {
      if (key in manifest.settings) localStorage.setItem(key, manifest.settings[key])
      else localStorage.removeItem(key)
    } catch {
      /* ignore */
    }
  }
  // This device now matches that backup
  const made = Date.parse(manifest.createdAt)
  markBackedUp(Number.isFinite(made) ? made : Date.now())
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`
  return `${Math.max(1, Math.round(n / 1e3))} KB`
}

export function daysAgo(t: number, now = Date.now()): string {
  const days = Math.floor((now - t) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}
