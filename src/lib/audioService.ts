import type { AudioAssignment } from '../types'
import { getAudioBlob } from './audioStorage'

/** In-memory cache for pre-loaded blobs. Avoids async load on play(), which breaks iOS user-gesture requirement. */
const blobCache = new Map<string, Blob>()

/** Clear the blob cache (e.g. when user clears all audio files). */
export function clearBlobCache(): void {
  blobCache.clear()
}

/** Pre-load blobs for given paths. Call when Game view mounts so play() can use cache synchronously on tap.
 * Returns true when all paths are cached (required for iPad - play() must run sync within user gesture). */
export async function preloadBlobs(paths: string[]): Promise<void> {
  const unique = [...new Set(paths)].filter(Boolean)
  await Promise.all(
    unique.map(async (path) => {
      if (blobCache.has(path)) return
      const blob = await getAudioBlob(path)
      if (blob) blobCache.set(path, blob)
    })
  )
}

/** Check if a path is already in the blob cache (for sync play on iOS). */
export function isBlobCached(path: string): boolean {
  return blobCache.has(path)
}

function getBlobForPlay(path: string): Blob | null {
  return blobCache.get(path) ?? null
}

let audioContext: AudioContext | null = null
let currentMediaSource: MediaElementAudioSourceNode | null = null
let currentGainNode: GainNode | null = null
let currentAudio: HTMLAudioElement | null = null
let currentAssignment: AudioAssignment | null = null
let progressInterval: ReturnType<typeof setInterval> | null = null
let stopFadeInterval: ReturnType<typeof setInterval> | null = null
let fadeInInterval: ReturnType<typeof setInterval> | null = null
let fadeOutInterval: ReturnType<typeof setInterval> | null = null
let globalVolume = 1

/** Duck: temporarily lowers whatever is playing (e.g. while the PA announcer talks). */
const DUCK_LEVEL = 0.2
let duckFactor = 1
let duckTarget = 1
let duckInterval: ReturnType<typeof setInterval> | null = null

/** Bumped on every new play/preview, so event handlers of replaced audio elements do nothing. */
let playToken = 0

/**
 * Volume leveling: a per-clip gain (linear) so every clip plays at about the same loudness.
 * The leveling module registers the provider; 1 = unchanged.
 */
let clipGain = 1
type LevelProvider = (filePath: string, startTime: number, endTime: number) => number
let levelProvider: LevelProvider | null = null

export function setLevelProvider(fn: LevelProvider | null): void {
  levelProvider = fn
}

function levelFor(filePath: string, startTime: number, endTime: number): number {
  try {
    const g = levelProvider ? levelProvider(filePath, startTime, endTime) : 1
    return Number.isFinite(g) && g > 0 ? g : 1
  } catch {
    return 1
  }
}

/** True while something is actually playing (used to pause background work). */
export function isPlaybackActive(): boolean {
  return currentAudio != null && !currentAudio.paused
}

function targetGain(): number {
  return globalVolume * duckFactor * clipGain
}

function resetDuck(): void {
  if (duckInterval) {
    clearInterval(duckInterval)
    duckInterval = null
  }
  duckFactor = 1
  duckTarget = 1
}

/** Fired once when playback reaches assignment end naturally (ended / segment end); not STOP. */
let onNaturalPlaybackEnd: ((assignment: AudioAssignment) => void) | null = null

/** Next seek position (seconds in file) for sound effects with `soundEffectSegmentResume`. */
const segmentResumeCursorById = new Map<string, number>()
/** Set when segment playback is ending at endTime (including fade-out to end); snapshot uses startTime instead of currentTime. */
let segmentResumeEndPendingForId: string | null = null

function isSegmentResumeAssignment(a: AudioAssignment | null): boolean {
  return (
    a != null &&
    a.purpose === 'Sound Effect' &&
    a.soundEffectSegmentResume === true
  )
}

function resolveSegmentResumeStartTime(a: AudioAssignment): number {
  const raw = segmentResumeCursorById.get(a.id)
  let t = raw !== undefined ? raw : a.startTime
  t = Math.max(a.startTime, Math.min(t, a.endTime))
  if (t >= a.endTime - 1e-3) {
    return a.startTime
  }
  return t
}

/**
 * Clear saved segment-resume positions. Pass an assignment id to reset one effect; omit to reset all.
 * Call when starting a new game or similar.
 */
export function resetSoundEffectSegmentResume(assignmentId?: string): void {
  if (assignmentId == null) {
    segmentResumeCursorById.clear()
  } else {
    segmentResumeCursorById.delete(assignmentId)
  }
  segmentResumeEndPendingForId = null
  notify()
}

function snapshotSegmentResumeBeforeClear(): void {
  if (!isSegmentResumeAssignment(currentAssignment)) return
  const assignment = currentAssignment!
  const id = assignment.id

  if (segmentResumeEndPendingForId === id) {
    segmentResumeCursorById.set(id, assignment.startTime)
    segmentResumeEndPendingForId = null
    return
  }

  if (!currentAudio) return

  const t = currentAudio.currentTime
  const st = assignment.startTime
  const en = assignment.endTime
  if (t >= en - 1e-3) {
    segmentResumeCursorById.set(id, st)
  } else if (t > st) {
    segmentResumeCursorById.set(id, t)
  }
}

function getOrCreateAudioContext(): AudioContext {
  if (!audioContext) {
    const AC =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) {
      throw new Error('Web Audio API is not available in this browser.')
    }
    audioContext = new AC()
  }
  return audioContext
}

/**
 * Wake the audio system before the first sound is needed. iPads keep web audio switched
 * off until a touch asks for it, which makes the first sound of a session slow. Called on
 * every touch/key press: it does nothing once audio is running, and wakes it again after
 * the iPad slept or the app was in the background.
 */
export function warmUpAudio(): void {
  let ctx: AudioContext
  try {
    ctx = getOrCreateAudioContext()
  } catch {
    return
  }
  if (ctx.state === 'running') return
  void ctx.resume().catch(() => {})
  // iOS also wants a sound started during the touch itself: play one silent sample
  try {
    const silence = ctx.createBuffer(1, 1, ctx.sampleRate)
    const src = ctx.createBufferSource()
    src.buffer = silence
    src.connect(ctx.destination)
    src.start(0)
  } catch {
    /* ignore */
  }
}

async function ensureContextRunning(): Promise<void> {
  const ctx = getOrCreateAudioContext()
  if (ctx.state === 'suspended') {
    await ctx.resume()
  }
}

/** Route element through GainNode so volume works on iOS (HTMLMediaElement.volume is ineffective there). */
function attachPlaybackGraph(audio: HTMLAudioElement, initialGain: number): void {
  disconnectPlaybackGraph()
  const ctx = getOrCreateAudioContext()
  audio.volume = 1
  currentMediaSource = ctx.createMediaElementSource(audio)
  currentGainNode = ctx.createGain()
  currentGainNode.gain.value = initialGain
  currentMediaSource.connect(currentGainNode).connect(ctx.destination)
}

function disconnectPlaybackGraph(): void {
  try {
    currentMediaSource?.disconnect()
  } catch {
    /* ignore */
  }
  try {
    currentGainNode?.disconnect()
  } catch {
    /* ignore */
  }
  currentMediaSource = null
  currentGainNode = null
}

function currentOutputGain(): number {
  return currentGainNode?.gain.value ?? globalVolume
}

/** Volume as the user set it (ignores duck), so the volume slider doesn't jump when ducking. */
function reportedVolume(): number {
  if (!currentGainNode) return globalVolume
  const scale = duckFactor * clipGain
  return scale > 0 ? Math.min(1, currentGainNode.gain.value / scale) : globalVolume
}

export type PlaybackState = {
  isPlaying: boolean
  currentTime: number
  remainingTime: number
  progress: number
  currentAssignment: AudioAssignment | null
  /** 0–1, Web Audio gain (iOS-safe) */
  volume: number
  /** True while Duck is on (music lowered to 20%) */
  ducked: boolean
  /** Full file duration in seconds (for preview scrubber) */
  fullDuration: number
  /** Current position in full file in seconds (for preview scrubber) */
  fullPosition: number
}

type Listener = (state: PlaybackState) => void
const listeners = new Set<Listener>()

function getState(): PlaybackState {
  if (!currentAudio || !currentAssignment) {
    return {
      isPlaying: false,
      currentTime: 0,
      remainingTime: 0,
      progress: 0,
      currentAssignment: null,
      volume: globalVolume,
      ducked: duckTarget < 1,
      fullDuration: 0,
      fullPosition: 0
    }
  }
  const elapsed = Math.max(0, currentAudio.currentTime - currentAssignment.startTime)
  const total = currentAssignment.endTime - currentAssignment.startTime
  const remaining = Math.max(0, total - elapsed)
  const dur = currentAudio.duration
  const pos = currentAudio.currentTime
  return {
    isPlaying: !currentAudio.paused,
    currentTime: elapsed,
    remainingTime: remaining,
    progress: total > 0 ? Math.min(1, elapsed / total) : 0,
    currentAssignment,
    volume: reportedVolume(),
    ducked: duckTarget < 1,
    fullDuration: Number.isFinite(dur) ? dur : 0,
    fullPosition: Number.isFinite(pos) ? pos : 0
  }
}

function notify() {
  const state = getState()
  listeners.forEach(fn => fn(state))
}

export function subscribe(fn: Listener) {
  listeners.add(fn)
  fn(getState())
  return () => listeners.delete(fn)
}

function clearPlayback() {
  snapshotSegmentResumeBeforeClear()
  if (stopFadeInterval) {
    clearInterval(stopFadeInterval)
    stopFadeInterval = null
  }
  if (fadeInInterval) {
    clearInterval(fadeInInterval)
    fadeInInterval = null
  }
  if (fadeOutInterval) {
    clearInterval(fadeOutInterval)
    fadeOutInterval = null
  }
  if (progressInterval) {
    clearInterval(progressInterval)
    progressInterval = null
  }
  if (currentAudio) {
    currentAudio.pause()
    disconnectPlaybackGraph()
    currentAudio.src = ''
    currentAudio = null
  }
  onNaturalPlaybackEnd = null
  currentAssignment = null
  resetDuck()
  notify()
}

/**
 * Hand the current audio off to a short fade-out of its own, so the next sound can start
 * right away (used when a walk-up interrupts inning-break music). The released audio no
 * longer counts as "current": its end/auto-advance handlers are disabled.
 */
function releaseCurrentWithFade(fadeMs: number): void {
  const audio = currentAudio
  const gain = currentGainNode
  const source = currentMediaSource
  if (!audio) return
  for (const iv of [stopFadeInterval, fadeInInterval, fadeOutInterval, progressInterval]) {
    if (iv) clearInterval(iv)
  }
  stopFadeInterval = fadeInInterval = fadeOutInterval = progressInterval = null
  snapshotSegmentResumeBeforeClear()
  onNaturalPlaybackEnd = null
  currentAudio = null
  currentGainNode = null
  currentMediaSource = null
  currentAssignment = null
  playToken++
  const startGain = gain?.gain.value ?? 0
  const steps = 20
  let step = 0
  const iv = setInterval(() => {
    step++
    if (gain) gain.gain.value = Math.max(0, startGain * (1 - step / steps))
    if (step >= steps) {
      clearInterval(iv)
      audio.pause()
      try { source?.disconnect() } catch { /* ignore */ }
      try { gain?.disconnect() } catch { /* ignore */ }
      audio.src = ''
    }
  }, fadeMs / steps)
}

export async function play(
  assignment: AudioAssignment,
  options?: { onNaturalEnd?: (assignment: AudioAssignment) => void }
): Promise<void> {
  // A walk-up or pitcher entrance fades out inning-break (playlist) music instead of cutting it.
  const isHandoff =
    currentAudio != null &&
    !currentAudio.paused &&
    currentAssignment?.purpose === 'In-Game Playlist' &&
    (assignment.purpose === 'Player Music' || assignment.purpose === 'Pitcher Entrance')
  if (isHandoff) {
    releaseCurrentWithFade(1000)
  } else {
    stop(true)
  }
  resetDuck()
  clipGain = levelFor(assignment.filePath, assignment.startTime, assignment.endTime)
  const token = ++playToken
  onNaturalPlaybackEnd = options?.onNaturalEnd ?? null
  let blob = getBlobForPlay(assignment.filePath)
  if (!blob) {
    blob = await getAudioBlob(assignment.filePath) ?? null
    if (blob) blobCache.set(assignment.filePath, blob)
  }
  if (!blob) {
    throw new Error(`Audio file not found: ${assignment.fileName}`)
  }
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  currentAssignment = assignment

  audio.currentTime = isSegmentResumeAssignment(assignment)
    ? resolveSegmentResumeStartTime(assignment)
    : assignment.startTime
  attachPlaybackGraph(audio, assignment.fadeIn ? 0 : targetGain())

  if (assignment.fadeIn) {
    const fadeSteps = 25
    const fadeDuration = 1200
    const stepInterval = fadeDuration / fadeSteps
    let step = 0
    fadeInInterval = setInterval(() => {
      step++
      if (currentGainNode) {
        currentGainNode.gain.value = Math.min(targetGain(), (step / fadeSteps) * targetGain())
      }
      if (step >= fadeSteps && fadeInInterval) {
        clearInterval(fadeInInterval)
        fadeInInterval = null
      }
    }, stepInterval)
  }

  let naturalCompletionHandled = false
  const handleEnd = () => {
    if (token !== playToken) return
    if (naturalCompletionHandled) return
    naturalCompletionHandled = true
    const snapshot = currentAssignment
    const naturalCb = onNaturalPlaybackEnd
    onNaturalPlaybackEnd = null
    clearPlayback()
    URL.revokeObjectURL(url)
    if (naturalCb && snapshot) {
      naturalCb(snapshot)
    }
  }

  audio.addEventListener('ended', handleEnd)

  const startFadeOut = () => {
    if (fadeOutInterval || !assignment.fadeOut || !currentGainNode) return
    const startVolume = currentGainNode.gain.value
    const fadeSteps = 25
    const fadeDuration = 1200
    const stepInterval = fadeDuration / fadeSteps
    const volumeStep = startVolume / fadeSteps
    let step = 0
    fadeOutInterval = setInterval(() => {
      step++
      if (currentGainNode) {
        currentGainNode.gain.value = Math.max(0, startVolume - volumeStep * step)
      }
      if (step >= fadeSteps && fadeOutInterval) {
        clearInterval(fadeOutInterval)
        fadeOutInterval = null
        audio.pause()
        handleEnd()
      }
    }, stepInterval)
  }

  audio.addEventListener('timeupdate', () => {
    if (token !== playToken) return
    const timeUntilEnd = assignment.endTime - audio.currentTime
    if (assignment.fadeOut && timeUntilEnd <= 1.2 && !fadeOutInterval) {
      if (isSegmentResumeAssignment(assignment)) {
        segmentResumeEndPendingForId = assignment.id
      }
      startFadeOut()
    } else if (!assignment.fadeOut && audio.currentTime >= assignment.endTime) {
      if (isSegmentResumeAssignment(assignment)) {
        segmentResumeEndPendingForId = assignment.id
      }
      audio.pause()
      handleEnd()
    }
  })

  try {
    await ensureContextRunning()
    await audio.play()
  } catch {
    if (token === playToken) clearPlayback()
    throw new Error(
      'Playback was blocked. On iPad/iPhone, tap the item again to play, or ensure audio is unlocked.'
    )
  }
  progressInterval = setInterval(notify, 100)
  notify()
}

export function pause() {
  if (currentAudio) {
    currentAudio.pause()
    if (progressInterval) {
      clearInterval(progressInterval)
      progressInterval = null
    }
    notify()
  }
}

export function resume() {
  if (!currentAudio) return
  void (async () => {
    try {
      await ensureContextRunning()
      await currentAudio!.play()
      progressInterval = setInterval(notify, 100)
      notify()
    } catch {
      notify()
    }
  })()
}

export function togglePlayPause() {
  if (!currentAudio) return
  if (currentAudio.paused) {
    resume()
  } else {
    pause()
  }
}

export function setVolume(level: number) {
  globalVolume = Math.max(0, Math.min(1, level))
  if (currentGainNode) {
    currentGainNode.gain.value = targetGain()
  }
  notify()
}

/** Duck on/off: ramps whatever is playing down to 20% (or back) over ~0.3 s. */
export function setDucked(on: boolean) {
  duckTarget = on ? DUCK_LEVEL : 1
  if (duckInterval) clearInterval(duckInterval)
  const from = duckFactor
  const steps = 10
  let step = 0
  duckInterval = setInterval(() => {
    step++
    duckFactor = from + (duckTarget - from) * (step / steps)
    // Don't fight a fade that's already running (STOP, fade-in, end fade-out)
    if (currentGainNode && !stopFadeInterval && !fadeInInterval && !fadeOutInterval) {
      currentGainNode.gain.value = targetGain()
    }
    if (step >= steps && duckInterval) {
      clearInterval(duckInterval)
      duckInterval = null
    }
    notify()
  }, 30)
}

export function toggleDuck() {
  setDucked(duckTarget === 1)
}

export function stop(immediate = false) {
  if (!currentAudio) return
  if (immediate) {
    clearPlayback()
    return
  }
  const startVolume = currentOutputGain()
  const fadeDuration = 1500 // ms — fade to silence, slider tracks gain
  const steps = 30
  const stepInterval = fadeDuration / steps
  const volumeStep = startVolume / steps
  let step = 0
  if (stopFadeInterval) clearInterval(stopFadeInterval)
  stopFadeInterval = setInterval(() => {
    step++
    if (currentGainNode) {
      currentGainNode.gain.value = Math.max(0, startVolume - volumeStep * step)
    }
    notify()
    if (step >= steps) {
      if (stopFadeInterval) clearInterval(stopFadeInterval)
      stopFadeInterval = null
      clearPlayback()
    }
  }, stepInterval)
}

export function seekTo(progress: number) {
  if (!currentAudio || !currentAssignment) return
  const total = currentAssignment.endTime - currentAssignment.startTime
  currentAudio.currentTime = currentAssignment.startTime + progress * total
  if (isSegmentResumeAssignment(currentAssignment)) {
    segmentResumeCursorById.set(currentAssignment.id, currentAudio.currentTime)
  }
  notify()
}

/** Seek to absolute position in the full file (seconds). Used for preview scrubber. */
export function seekToFullPosition(seconds: number) {
  if (!currentAudio) return
  currentAudio.currentTime = Math.max(0, Math.min(seconds, currentAudio.duration || seconds))
  notify()
}

/** Preview audio from a file path, start to end (in seconds). Stops any current playback. */
export async function previewPlay(
  filePath: string,
  startTime: number,
  endTime: number
): Promise<void> {
  stop(true)
  playToken++
  clipGain = levelFor(filePath, startTime, endTime)
  let blob = getBlobForPlay(filePath)
  if (!blob) {
    blob = await getAudioBlob(filePath) ?? null
    if (blob) blobCache.set(filePath, blob)
  }
  if (!blob) throw new Error('Audio file not found')
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  currentAssignment = {
    id: '',
    fileName: '',
    filePath,
    purpose: 'Sound Effect',
    startTime,
    endTime,
    duration: endTime - startTime,
    fadeIn: false,
    fadeOut: false
  }

  audio.currentTime = startTime
  attachPlaybackGraph(audio, targetGain())

  const handleEnd = () => {
    URL.revokeObjectURL(url)
    clearPlayback()
  }

  audio.addEventListener('timeupdate', () => {
    if (audio.currentTime >= endTime) {
      audio.pause()
      handleEnd()
    }
  })

  try {
    await ensureContextRunning()
    await audio.play()
  } catch (e) {
    clearPlayback()
    throw new Error(
      'Preview was blocked. On iPad/iPhone, tap Preview again to play.'
    )
  }
  progressInterval = setInterval(notify, 100)
  notify()
}

/** Get duration of an audio file in seconds */
export async function getAudioDuration(filePath: string): Promise<number> {
  const blob = await getAudioBlob(filePath)
  if (!blob) return 0
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    audio.addEventListener('loadedmetadata', () => {
      resolve(audio.duration)
      URL.revokeObjectURL(url)
    })
    audio.addEventListener('error', () => {
      resolve(0)
      URL.revokeObjectURL(url)
    })
  })
}
