// Waveform peaks for the clip trimmer. Decodes a stored audio file once and keeps
// a compact list of loudness peaks (PEAKS_PER_SECOND values per second of audio).
import { getAudioBlob } from './audioStorage'

export const PEAKS_PER_SECOND = 40

export interface Waveform {
  /** Peak amplitude 0–1 for each 1/PEAKS_PER_SECOND of a second */
  peaks: Float32Array
  duration: number
}

const cache = new Map<string, Promise<Waveform | null>>()

/** Decode an audio file's bytes (also used by volume leveling). */
export function decodeAudio(data: ArrayBuffer): Promise<AudioBuffer> {
  const AC =
    window.OfflineAudioContext ||
    (window as Window & { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext
  if (!AC) return Promise.reject(new Error('Web Audio not available'))
  const ctx = new AC(1, 1, 44100)
  return new Promise<AudioBuffer>((resolve, reject) => {
    // Both callback and promise forms, for older Safari
    const result = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined
    if (result && typeof result.then === 'function') result.then(resolve, reject)
  })
}

function computePeaks(buffer: AudioBuffer): Waveform {
  const total = Math.max(1, Math.ceil(buffer.duration * PEAKS_PER_SECOND))
  const peaks = new Float32Array(total)
  const samplesPerPeak = buffer.length / total
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  // Sample a subset of each window: plenty for a picture and much faster on long songs
  const stride = Math.max(1, Math.floor(samplesPerPeak / 64))
  let max = 0
  for (let i = 0; i < total; i++) {
    const from = Math.floor(i * samplesPerPeak)
    const to = Math.min(buffer.length, Math.floor((i + 1) * samplesPerPeak))
    let peak = 0
    for (const data of channels) {
      for (let j = from; j < to; j += stride) {
        const v = Math.abs(data[j])
        if (v > peak) peak = v
      }
    }
    peaks[i] = peak
    if (peak > max) max = peak
  }
  if (max > 0) for (let i = 0; i < total; i++) peaks[i] /= max
  return { peaks, duration: buffer.duration }
}

/** Load (and cache) the waveform for a stored file. Resolves null if it can't be decoded. */
export function getWaveform(filePath: string): Promise<Waveform | null> {
  let p = cache.get(filePath)
  if (!p) {
    p = (async () => {
      const blob = await getAudioBlob(filePath)
      if (!blob) return null
      const buffer = await decodeAudio(await blob.arrayBuffer())
      return computePeaks(buffer)
    })().catch(() => null)
    cache.set(filePath, p)
  }
  return p
}
