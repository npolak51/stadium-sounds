// Volume leveling: measures how loud each clip is (just the part between its start and end)
// and turns it up or down at playback so every clip comes out at about the same loudness.
//
// Loudness is measured the way broadcast and streaming services do it (ITU-R BS.1770 / LUFS):
// K-weighting filters, 400 ms blocks, and gating so silence doesn't drag the number down.
// Results are kept on this device, keyed by file + clip times, so changing a clip's start or
// end simply measures that clip again.
import { useSyncExternalStore } from 'react'
import { getAudioBlob } from './audioStorage'
import { decodeAudio } from './waveform'
import { setLevelProvider, isPlaybackActive } from './audioService'
import { getGame } from './gameSettings'
import type { AudioAssignment } from '../types'

/** Every clip is brought to about this loudness (the common streaming level). */
export const TARGET_LUFS = -14
/** Most a clip is ever turned up or down, in dB */
const MAX_BOOST_DB = 10
const MAX_CUT_DB = 12
/** Boosts never push a clip's loudest moment past this (dB below full scale), so nothing distorts */
const PEAK_CEILING_DB = -1

const STORE_KEY = 'stadium-sounds-loudness'

interface Measurement {
  /** Integrated loudness of the clip, LUFS */
  lufs: number
  /** Loudest sample in the clip, dB full scale */
  peakDb: number
}

const measurements: Record<string, Measurement> = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, Measurement>
  } catch {
    return {}
  }
})()

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(measurements))
  } catch {
    /* storage full or private mode: measurements just won't survive a reload */
  }
}

export function clipKey(filePath: string, startTime: number, endTime: number): string {
  return `${filePath}|${startTime.toFixed(1)}|${endTime.toFixed(1)}`
}

/** The adjustment for a clip in dB (positive = louder), or null if it hasn't been measured yet. */
export function levelAdjustmentDb(filePath: string, startTime: number, endTime: number): number | null {
  const m = measurements[clipKey(filePath, startTime, endTime)]
  if (!m) return null
  if (m.lufs <= -69) return 0 // silence: leave it alone
  let db = Math.max(-MAX_CUT_DB, Math.min(MAX_BOOST_DB, TARGET_LUFS - m.lufs))
  db = Math.min(db, PEAK_CEILING_DB - m.peakDb)
  return Math.round(db * 10) / 10
}

function linearGainFor(filePath: string, startTime: number, endTime: number): number {
  if (!getGame().leveling) return 1
  const db = levelAdjustmentDb(filePath, startTime, endTime)
  return db == null ? 1 : Math.pow(10, db / 20)
}

// The audio engine asks this for every clip it plays or previews
setLevelProvider(linearGainFor)

/* ---------- Measuring ---------- */

function renderOffline(ctx: OfflineAudioContext): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    ctx.oncomplete = e => resolve(e.renderedBuffer)
    const p = ctx.startRendering() as Promise<AudioBuffer> | undefined
    if (p && typeof p.then === 'function') p.then(resolve, reject)
  })
}

async function measureClip(buffer: AudioBuffer, startTime: number, endTime: number): Promise<Measurement> {
  const sr = buffer.sampleRate
  const from = Math.max(0, Math.floor(startTime * sr))
  const to = Math.min(buffer.length, Math.floor(endTime * sr))
  const length = Math.max(1, to - from)
  const channels = Math.min(2, buffer.numberOfChannels)

  // Sample peak of the clip as it is
  let peak = 0
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = from; i < to; i++) {
      const v = Math.abs(data[i])
      if (v > peak) peak = v
    }
  }

  // K-weighting: a high shelf (+4 dB above ~1.5 kHz) then a low cut (~38 Hz)
  const AC =
    window.OfflineAudioContext ||
    (window as Window & { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
  const ctx = new AC(channels, length, sr)
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const shelf = ctx.createBiquadFilter()
  shelf.type = 'highshelf'
  shelf.frequency.value = 1500
  shelf.gain.value = 4
  const lowCut = ctx.createBiquadFilter()
  lowCut.type = 'highpass'
  lowCut.frequency.value = 38
  lowCut.Q.value = 0.5
  src.connect(shelf)
  shelf.connect(lowCut)
  lowCut.connect(ctx.destination)
  src.start(0, from / sr, length / sr)
  const weighted = await renderOffline(ctx)

  // Mean square of 400 ms blocks, 75 % overlap
  const block = Math.max(1, Math.round(0.4 * sr))
  const step = Math.max(1, Math.round(0.1 * sr))
  const data = Array.from({ length: weighted.numberOfChannels }, (_, c) => weighted.getChannelData(c))
  const powers: number[] = []
  const lastStart = Math.max(0, weighted.length - block)
  for (let s = 0; s <= lastStart; s += step) {
    const end = Math.min(weighted.length, s + block)
    let z = 0
    for (const ch of data) {
      let sum = 0
      for (let i = s; i < end; i++) sum += ch[i] * ch[i]
      z += sum / (end - s)
    }
    powers.push(z)
  }
  const loud = (z: number) => -0.691 + 10 * Math.log10(z)
  const aboveAbs = powers.filter(z => z > 0 && loud(z) > -70)
  let lufs = -70
  if (aboveAbs.length) {
    const relGate = loud(aboveAbs.reduce((a, b) => a + b, 0) / aboveAbs.length) - 10
    const gated = aboveAbs.filter(z => loud(z) > relGate)
    if (gated.length) lufs = loud(gated.reduce((a, b) => a + b, 0) / gated.length)
  }
  return { lufs: Math.round(lufs * 10) / 10, peakDb: peak > 0 ? Math.round(20 * Math.log10(peak) * 10) / 10 : -96 }
}

/* ---------- Background runner ---------- */

interface Status {
  total: number
  measured: number
  running: boolean
}

let status: Status = { total: 0, measured: 0, running: false }
const listeners = new Set<() => void>()
function setStatus(next: Partial<Status>) {
  status = { ...status, ...next }
  listeners.forEach(l => l())
}

export function useLevelingStatus(): Status {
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

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
let latest: AudioAssignment[] = []
let running = false

/**
 * Measure any clips that haven't been measured. Safe to call on every change: one run at a
 * time, and it waits while audio is playing so a game is never interrupted.
 */
export function levelClips(assignments: AudioAssignment[]) {
  latest = assignments
  void run()
}

async function run() {
  if (running) return
  running = true
  try {
    // Loop in case clips change while we work
    for (;;) {
      const clips = latest.filter(a => a.filePath && a.endTime > a.startTime)
      const keys = new Set(clips.map(a => clipKey(a.filePath, a.startTime, a.endTime)))
      // Forget clips that no longer exist
      let pruned = false
      for (const k of Object.keys(measurements)) {
        if (!keys.has(k)) {
          delete measurements[k]
          pruned = true
        }
      }
      if (pruned) save()

      const todo = new Map<string, { start: number; end: number; key: string }[]>()
      for (const a of clips) {
        const key = clipKey(a.filePath, a.startTime, a.endTime)
        if (measurements[key]) continue
        const list = todo.get(a.filePath) ?? []
        if (!list.some(c => c.key === key)) list.push({ start: a.startTime, end: a.endTime, key })
        todo.set(a.filePath, list)
      }
      setStatus({ total: keys.size, measured: keys.size - [...todo.values()].reduce((n, l) => n + l.length, 0) })
      if (todo.size === 0) break
      setStatus({ running: true })

      for (const [filePath, list] of todo) {
        while (isPlaybackActive()) await wait(1000)
        const blob = await getAudioBlob(filePath)
        if (!blob) continue
        let buffer: AudioBuffer | null = null
        try {
          buffer = await decodeAudio(await blob.arrayBuffer())
        } catch {
          // Can't decode this file: mark its clips as "leave alone"
          for (const c of list) measurements[c.key] = { lufs: -70, peakDb: 0 }
          save()
          continue
        }
        for (const c of list) {
          while (isPlaybackActive()) await wait(1000)
          try {
            measurements[c.key] = await measureClip(buffer, c.start, c.end)
          } catch {
            measurements[c.key] = { lufs: -70, peakDb: 0 }
          }
          save()
          setStatus({ measured: status.measured + 1 })
          await wait(0)
        }
        buffer = null
      }
      // Something changed during the run? Go around again; otherwise done.
      const again = latest.some(a => a.filePath && a.endTime > a.startTime && !measurements[clipKey(a.filePath, a.startTime, a.endTime)])
      if (!again) break
    }
  } finally {
    running = false
    setStatus({ running: false })
  }
}
