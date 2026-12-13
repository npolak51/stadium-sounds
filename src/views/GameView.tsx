import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react'
import { useAppData } from '../context/AppDataContext'
import {
  subscribe,
  play,
  stop,
  preloadBlobs,
  isBlobCached,
  togglePlayPause,
  seekTo,
  setVolume,
  toggleDuck,
  resetSoundEffectSegmentResume,
  type PlaybackState
} from '../lib/audioService'
import { useGame, updateGame, type Half } from '../lib/gameSettings'
import { savedLineup, currentLineup, benchOf, walkupFor, ordinal } from '../lib/lineup'
import type { Player, AudioAssignment, SavedPlaylist, SoundEffectCategory } from '../types'
import {
  PlayIcon,
  PauseIcon,
  ShuffleIcon,
  RepeatIcon,
  ListIcon,
  EqualizerIcon,
  LockIcon,
  CheckIcon,
  ArrowRightIcon,
  BatIcon,
  BallIcon,
  DuckIcon,
  SkipIcon,
  MusicIcon,
  SunIcon,
  MoonIcon,
  ChevronDownIcon,
  AlertIcon,
  GearIcon,
  FlagIcon
} from '../components/Icons'
import type { SetupTab } from './SetupView'
import { useSafetyStatus } from '../lib/backup'
import { useScreenWakeLock } from '../lib/wakeLock'
import './GameView.css'

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function playbackTrackLabel(a: AudioAssignment | null | undefined): string {
  if (!a) return ''
  const name = a.fileName?.trim()
  if (name) return name
  const p = a.filePath
  const i = p.lastIndexOf('/')
  return i >= 0 ? p.slice(i + 1) : p
}

function clipLength(a: AudioAssignment): number {
  return Math.max(0, Math.round(a.endTime - a.startTime))
}

/* ---------- Small pieces ---------- */

/** Before there's a lineup there's nothing to protect: Setup opens with a plain tap */
function OpenSetupButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="unlock-btn open" onClick={onOpen}>
      <GearIcon size={16} />
      <span>Setup</span>
    </button>
  )
}

/** First run: what the app does, three steps, and one obvious way in. */
function Welcome({ onSetUp, onRestore }: { onSetUp: () => void; onRestore: () => void }) {
  const { standalone } = useSafetyStatus()
  const steps = [
    ['Add your team', 'Paste a roster from a text or email, or type names and numbers.'],
    ['Add sounds', 'Pick songs from Files, say what each one is for, and trim it on the waveform.'],
    ['Set the lineup', 'Drag nine (or ten) into the batting order. Everyone else sits on the bench.']
  ]
  return (
    <div className="welcome mode-page">
      <svg className="welcome-mark" width="88" height="88" viewBox="0 0 96 96" fill="none" aria-hidden="true">
        <circle cx="48" cy="48" r="30" stroke="var(--jersey)" strokeWidth="4" />
        <path d="M30 26c7 6 7 38 0 44M66 26c-7 6-7 38 0 44" stroke="var(--jersey)" strokeWidth="3" strokeLinecap="round" />
        <path d="M10 36c-4 8-4 16 0 24M86 36c4 8 4 16 0 24" stroke="var(--primary-strong)" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <div className="welcome-head">
        <span className="eyebrow">Welcome</span>
        <h1 className="welcome-title">Stadium Sounds</h1>
        <p className="welcome-lede">
          Walk-ups, pitcher entrances, crowd pads and inning-break music, all from one screen. Three steps and you’re ready
          for first pitch.
        </p>
      </div>
      <ol className="welcome-steps">
        {steps.map(([title, text], i) => (
          <li key={title}>
            <span className={`welcome-num ${i === 0 ? 'first' : ''}`}>{i + 1}</span>
            <span className="welcome-step-text">
              <strong>{title}</strong>
              <span>{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="welcome-actions">
        <button type="button" className="btn-primary welcome-go" onClick={onSetUp}>
          Set up your team <ArrowRightIcon size={22} />
        </button>
        <button type="button" className="btn-secondary welcome-restore" onClick={onRestore}>
          Restore from a backup file
        </button>
      </div>
      {!standalone && (
        <aside className="welcome-tip">
          <strong>First, add this app to your Home Screen</strong>
          <span>
            In Safari tap Share, then Add to Home Screen, and open it from that icon from now on. It runs full screen and keeps
            your songs from being cleared after a week away.
          </span>
        </aside>
      )}
      <p className="muted welcome-foot">Setup opens with a tap until you have a lineup. After that, hold Locked to change anything mid-game.</p>
    </div>
  )
}

/** Lock button: hold for ~0.8 s to leave Game mode, so a stray tap can't open Setup mid-game. */
function HoldToUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [holding, setHolding] = useState(false)
  const [hint, setHint] = useState(false)
  const timer = useRef<number | null>(null)
  const fired = useRef(false)

  const start = () => {
    if (timer.current) return
    fired.current = false
    setHolding(true)
    timer.current = window.setTimeout(() => {
      fired.current = true
      timer.current = null
      setHolding(false)
      onUnlock()
    }, 800)
  }
  const cancel = () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (holding && !fired.current) {
      setHint(true)
      window.setTimeout(() => setHint(false), 1800)
    }
    setHolding(false)
  }

  return (
    <div className="unlock-wrap">
      <button
        type="button"
        className={`unlock-btn ${holding ? 'holding' : ''}`}
        onPointerDown={start}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault()
            start()
          }
        }}
        onKeyUp={e => {
          if (e.key === 'Enter' || e.key === ' ') cancel()
        }}
        aria-label="Game mode is locked. Press and hold to open Setup"
      >
        <span className="unlock-fill" aria-hidden="true" />
        <LockIcon size={16} />
        <span>Locked</span>
      </button>
      {hint && (
        <span className="unlock-hint" role="status">
          Hold to open Setup
        </span>
      )}
    </div>
  )
}

/** The big "Play walk-up" / "Play pitcher entrance" button, with its own progress fill. */
function BigPlayButton({
  label,
  assignment,
  isActive,
  playbackState,
  disabled,
  onPlay
}: {
  label: string
  assignment: AudioAssignment | undefined
  isActive: boolean
  playbackState: PlaybackState | null
  disabled: boolean
  onPlay: () => void
}) {
  if (!assignment) {
    return (
      <button type="button" className="big-play" disabled>
        No song assigned yet
      </button>
    )
  }
  if (isActive && playbackState) {
    const playing = playbackState.isPlaying
    const total = playbackState.currentTime + playbackState.remainingTime
    return (
      <button
        type="button"
        className="big-play is-active"
        onClick={togglePlayPause}
        aria-pressed="true"
        style={{ '--fill': `${Math.round(playbackState.progress * 1000) / 10}%` } as CSSProperties}
      >
        <span className="big-play-fill" aria-hidden="true" />
        <span className="big-play-content">
          {playing ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
          {playing ? `Playing ${label}` : 'Paused · tap to resume'}
          <span className="big-play-meta">
            {formatTime(playbackState.currentTime)} / {formatTime(total)}
          </span>
        </span>
      </button>
    )
  }
  return (
    <button type="button" className="big-play" onClick={onPlay} disabled={disabled}>
      <span className="big-play-content">
        <PlayIcon size={30} />
        Play {label}
        <span className="big-play-meta">{clipLength(assignment)}s</span>
      </span>
    </button>
  )
}

function PlayerName({ player }: { player: Player | undefined }) {
  if (!player) return <span className="muted">—</span>
  return (
    <span className="mini-player">
      <span className="display-num mini-num">{player.number || '–'}</span>
      <span className="mini-name">{player.name || 'Unnamed player'}</span>
    </span>
  )
}

/**
 * Tap does one thing, press-and-hold (~0.55 s) another. Used on jersey numbers in the
 * batting order: tap jumps to that batter, hold opens the substitution sheet.
 * Keyboard: Enter/Space = tap, Shift+Enter or the context-menu key = hold.
 */
function useTapOrHold(onTap: () => void, onHold: () => void) {
  const timer = useRef<number | null>(null)
  const held = useRef(false)
  const clear = () => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }
  return {
    onPointerDown: () => {
      held.current = false
      clear()
      timer.current = window.setTimeout(() => {
        held.current = true
        timer.current = null
        if (navigator.vibrate) navigator.vibrate(15)
        onHold()
      }, 550)
    },
    onPointerUp: () => {
      const wasTimed = timer.current != null
      clear()
      if (wasTimed && !held.current) onTap()
    },
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.key === 'Enter' && e.shiftKey)) {
        e.preventDefault()
        onHold()
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onTap()
      }
    }
  }
}

function OrderDot({
  label,
  number,
  state,
  onTap,
  onHold
}: {
  label: string
  number: string
  state: 'current' | 'done' | 'upcoming'
  onTap: () => void
  onHold: () => void
}) {
  const handlers = useTapOrHold(onTap, onHold)
  return (
    <button
      type="button"
      className={`order-dot ${state}`}
      aria-label={`${label}. Tap to jump here, press and hold to substitute`}
      aria-current={state === 'current' ? 'true' : undefined}
      {...handlers}
    >
      {number}
    </button>
  )
}

/** On deck / In the hole card: tap makes this player the batter, hold opens the sub sheet. */
function DeckCard({
  label,
  player,
  onTap,
  onHold
}: {
  label: string
  player: Player | undefined
  onTap: () => void
  onHold: () => void
}) {
  const handlers = useTapOrHold(onTap, onHold)
  if (!player) {
    return (
      <div className="deck-card">
        <span className="label-caps">{label}</span>
        <PlayerName player={undefined} />
      </div>
    )
  }
  return (
    <button
      type="button"
      className="deck-card as-button"
      aria-label={`${label}: #${player.number} ${player.name}. Tap to bring up to bat, press and hold to substitute`}
      {...handlers}
    >
      <span className="label-caps">{label}</span>
      <PlayerName player={player} />
    </button>
  )
}

function HeroNumber({ number, onHold }: { number: string; onHold: () => void }) {
  const handlers = useTapOrHold(() => {}, onHold)
  return (
    <button type="button" className="display-num hero-num" aria-label={`Number ${number}. Press and hold to substitute`} {...handlers}>
      {number}
    </button>
  )
}

/** Bottom sheet: pick a bench player to replace the batter in this lineup spot. */
function SubstituteSheet({
  outgoing,
  spot,
  bench,
  songFor,
  onPick,
  onClose
}: {
  outgoing: Player
  spot: number
  bench: Player[]
  songFor: (id: string) => string | null
  onPick: (playerId: string) => void
  onClose: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <section
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sub-title"
        onClick={e => e.stopPropagation()}
      >
        <span className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-header">
          <div>
            <span className="label-caps">Substitute · batting {ordinal(spot + 1)}</span>
            <h2 id="sub-title" className="sheet-title">
              Who replaces <span className="display-num">{outgoing.number || '–'}</span> {outgoing.name || 'this batter'}?
            </h2>
          </div>
          <button ref={cancelRef} type="button" className="btn-secondary sheet-cancel" onClick={onClose}>
            Cancel
          </button>
        </div>
        <span className="label-caps">Bench · {bench.length}</span>
        {bench.length > 0 ? (
          <div className="sheet-list">
            {bench.map(p => {
              const song = songFor(p.id)
              return (
                <button key={p.id} type="button" className="sheet-player" onClick={() => onPick(p.id)}>
                  <span className="jersey-tile">{p.number || '–'}</span>
                  <span className="sheet-player-text">
                    <span className="sheet-player-name">{p.name || 'Unnamed player'}</span>
                    <span className={song ? 'sheet-player-song' : 'sheet-player-song muted'}>
                      {song ? `Walk-up · ${song}` : 'No walk-up song yet'}
                    </span>
                  </span>
                  <span className="sheet-sub-in">
                    Sub in
                    <ArrowRightIcon size={18} />
                  </span>
                </button>
              )
            })}
          </div>
        ) : (
          <p className="empty-hint">Nobody is on the bench. Add players in Setup → Team.</p>
        )}
        <p className="sheet-note">
          The new player bats {ordinal(spot + 1)}. {outgoing.name || 'This batter'} moves to the bench. Substitutions reset when
          the next game starts.
        </p>
      </section>
    </div>
  )
}

/** Pads longer than this are full songs (anthem, 7th-inning stretch): they need a hold to start */
const LONG_PAD_SECONDS = 30
const HOLD_MS = 600

function ProgressRing({ progress, size = 26 }: { progress: number; size?: number }) {
  return (
    <svg className="pad-ring" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <circle
        cx="18"
        cy="18"
        r="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${(progress * 94.25).toFixed(1)} 94.25`}
        transform="rotate(-90 18 18)"
      />
    </svg>
  )
}

/**
 * Press-and-hold to start a long song (~0.6 s), so a stray tap can't start the anthem.
 * The sound starts when the finger lifts: iPad only lets audio start from a touch, not a timer.
 */
function useHoldToPlay(onPlay: () => void, disabled: boolean, isActive: boolean) {
  const [holding, setHolding] = useState(false)
  const [armed, setArmed] = useState(false)
  const [hint, setHint] = useState(false)
  const timer = useRef<number | null>(null)
  const hintTimer = useRef<number | null>(null)
  const reset = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
    setArmed(false)
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      if (hintTimer.current) clearTimeout(hintTimer.current)
    },
    []
  )
  const handlers = {
    onPointerDown: () => {
      if (disabled) return
      reset()
      setHolding(true)
      timer.current = window.setTimeout(() => {
        timer.current = null
        setArmed(true)
        if (navigator.vibrate) navigator.vibrate(15)
      }, HOLD_MS)
    },
    onPointerUp: () => {
      if (disabled) return
      if (armed) onPlay()
      else if (!isActive) {
        setHint(true)
        if (hintTimer.current) clearTimeout(hintTimer.current)
        hintTimer.current = window.setTimeout(() => setHint(false), 1600)
      }
      reset()
    },
    onPointerLeave: reset,
    onPointerCancel: reset,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onPlay()
      }
    }
  }
  return { holding, armed, hint, handlers }
}

const lengthOf = (a: AudioAssignment) => {
  const s = Math.max(0, a.endTime - a.startTime)
  return `${Math.floor(s / 60)}:${Math.round(s % 60).toString().padStart(2, '0')}`
}

/** One sound pad. Short pads play on a tap; long ones (full songs) need a hold. */
function Pad({
  assignment,
  kind,
  isActive,
  progress,
  disabled,
  onPlay
}: {
  assignment: AudioAssignment
  kind: string
  isActive: boolean
  progress: number
  disabled: boolean
  onPlay: () => void
}) {
  const long = assignment.endTime - assignment.startTime > LONG_PAD_SECONDS
  const { holding, armed, hint, handlers } = useHoldToPlay(onPlay, disabled, isActive)
  const name = assignment.soundEffectName || stripExt(assignment.fileName)
  const length = lengthOf(assignment)
  return (
    <button
      type="button"
      className={`pad pad-${kind} ${long ? 'long' : ''} ${isActive ? 'active' : ''} ${holding ? 'holding' : ''} ${armed ? 'armed' : ''}`}
      onClick={long ? undefined : onPlay}
      {...(long ? handlers : {})}
      disabled={disabled}
      aria-pressed={isActive}
      aria-label={`${name}, ${length}${long ? '. Long song: press and hold to start' : ''}`}
    >
      {long && <span className="pad-hold-fill" aria-hidden="true" />}
      {isActive && <ProgressRing progress={progress} />}
      <span className="pad-label">{name}</span>
      <span className="pad-len">{hint ? 'Hold to start' : armed ? 'Release to play' : long ? `${length} · hold` : length}</span>
    </button>
  )
}

/** Pre/Postgame: the anthem gets its own big card, always started with a hold */
function CeremonyCard({
  assignment,
  isActive,
  playbackState,
  disabled,
  onPlay
}: {
  assignment: AudioAssignment
  isActive: boolean
  playbackState: PlaybackState | null
  disabled: boolean
  onPlay: () => void
}) {
  const { holding, armed, hint, handlers } = useHoldToPlay(onPlay, disabled, isActive)
  const name = assignment.soundEffectName || stripExt(assignment.fileName)
  return (
    <section className="ceremony-card" aria-label={name}>
      <div className="ceremony-text">
        <span className="label-caps">Ceremony</span>
        <h2 className="ceremony-name">{name}</h2>
        <span className="ceremony-meta">
          {isActive && playbackState
            ? `Playing · ${formatTime(playbackState.currentTime)} / ${formatTime(playbackState.currentTime + playbackState.remainingTime)}`
            : `${lengthOf(assignment)} · full song · hold to start so a stray tap can’t`}
        </span>
      </div>
      {isActive ? (
        <span className="ceremony-playing" role="status">
          <EqualizerIcon /> Playing
        </span>
      ) : (
        <button
          type="button"
          className={`ceremony-play ${holding ? 'holding' : ''} ${armed ? 'armed' : ''}`}
          disabled={disabled}
          aria-label={`Press and hold to play ${name}`}
          {...handlers}
        >
          <span className="pad-hold-fill" aria-hidden="true" />
          <PlayIcon size={22} />
          <span>{hint ? 'Press and hold' : armed ? 'Release to play' : 'Hold to play'}</span>
        </button>
      )}
    </section>
  )
}

const PAD_KIND: Record<SoundEffectCategory, string> = {
  Offense: 'offense',
  Defense: 'defense',
  'Pre/Postgame': 'pre'
}

/* ---------- Game mode ---------- */

export default function GameView({ onUnlock }: { onUnlock: (tab?: SetupTab) => void }) {
  const { loaded, players, assignments, savedPlaylists, loadPlaylist, deletePlaylist } = useAppData()
  useScreenWakeLock()
  const game = useGame()
  const { team, half } = game

  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null)
  const [currentPlayingPlayerId, setCurrentPlayingPlayerId] = useState<string | null>(null)
  const [currentPlayingPitcherEntranceId, setCurrentPlayingPitcherEntranceId] = useState<string | null>(null)
  const [currentPlayingSoundEffectId, setCurrentPlayingSoundEffectId] = useState<string | null>(null)
  const [currentPlayingPlaylistId, setCurrentPlayingPlaylistId] = useState<string | null>(null)
  const [shuffleEnabled, setShuffleEnabled] = useState(true)
  const [repeatMode, setRepeatMode] = useState<'None' | 'All' | 'One'>('All')
  const [showSongs, setShowSongs] = useState(false)
  const [showLoadPlaylist, setShowLoadPlaylist] = useState(false)
  const [preloadReady, setPreloadReady] = useState(false)
  const [playError, setPlayError] = useState<string | null>(null)
  /** The current inning break: when it started and how many songs have played */
  const [breakRun, setBreakRun] = useState<{ start: number; songs: number } | null>(null)
  const [clock, setClock] = useState(() => Date.now())

  const teamOf = (a: AudioAssignment) => players.find(p => p.id === a.player)?.team
  const playerOf = (a: AudioAssignment | undefined) =>
    a ? players.find(p => p.id === a.player) : undefined

  // Batting order: the lineup saved in Setup, with this game's substitutions
  const lineup = currentLineup(
    savedLineup(players, assignments, team, game.lineupSize[team]),
    game.subs[team],
    players,
    team
  )
  const playerById = (id: string | undefined) => (id ? players.find(p => p.id === id) : undefined)
  // Every pitcher entrance on the team, lineup or not, by jersey number
  const pitchers = assignments
    .filter(a => a.purpose === 'Pitcher Entrance' && teamOf(a) === team)
    .sort((a, b) => (parseInt(playerOf(a)?.number ?? '') || 999) - (parseInt(playerOf(b)?.number ?? '') || 999))
  const [subSpot, setSubSpot] = useState<number | null>(null)
  const soundEffects = assignments.filter(a => a.purpose === 'Sound Effect')
  const hasSegmentResumeSoundEffects = soundEffects.some(a => a.soundEffectSegmentResume)
  const playlistItems = assignments
    .filter(a => a.purpose === 'In-Game Playlist')
    .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))

  const n = lineup.length
  const batterIdx = n ? Math.min(game.batterIndex[team] ?? 0, n - 1) : 0
  const atBatId = lineup[batterIdx]
  const atBat = walkupFor(assignments, atBatId)
  const onDeckId = n > 1 ? lineup[(batterIdx + 1) % n] : undefined
  const inHoleId = n > 2 ? lineup[(batterIdx + 2) % n] : undefined
  const setBatter = (i: number) =>
    updateGame(s => ({ batterIndex: { ...s.batterIndex, [team]: ((i % n) + n) % n } }))

  const onDeckWalkup = walkupFor(assignments, onDeckId)

  /** Up next: the on-deck batter comes up and their walk-up starts, in one tap */
  const upNext = () => {
    if (n < 2) return
    setBatter(batterIdx + 1)
    if (onDeckWalkup) void playAssignment(onDeckWalkup)
  }

  const substitute = (spot: number, incomingId: string) => {
    const next = [...lineup]
    next[spot] = incomingId
    updateGame(s => ({ subs: { ...s.subs, [team]: next } }))
    setSubSpot(null)
  }

  const padCategory: SoundEffectCategory =
    half === 'prepost' ? 'Pre/Postgame' : half === 'batting' ? 'Offense' : 'Defense'
  /** The anthem gets its own card in Pre/Postgame instead of a pad */
  const isCeremony = (a: AudioAssignment) => /anthem/i.test(a.soundEffectName || a.fileName)
  const inCategory = soundEffects
    .filter(a => a.soundEffectCategory === padCategory)
    .sort(
      (a, b) =>
        (a.padOrder ?? Infinity) - (b.padOrder ?? Infinity) ||
        (a.soundEffectName || a.fileName).localeCompare(b.soundEffectName || b.fileName)
    )
  const ceremonies = half === 'prepost' ? inCategory.filter(isCeremony) : []
  const pads = half === 'prepost' ? inCategory.filter(a => !isCeremony(a)) : inCategory

  const setHalf = (h: Half) => {
    updateGame({ half: h })
  }

  useEffect(() => {
    const unsub = subscribe(setPlaybackState)
    return () => {
      unsub()
    }
  }, [])

  useEffect(() => {
    if (!playbackState?.currentAssignment) {
      setCurrentPlayingPlayerId(null)
      setCurrentPlayingPitcherEntranceId(null)
      setCurrentPlayingSoundEffectId(null)
      setCurrentPlayingPlaylistId(null)
    }
  }, [playbackState?.currentAssignment])

  // The break is over once something else plays, or the music has stayed stopped for a moment
  // (between two break songs there's a brief gap, which mustn't reset the timer)
  const breakPurpose = playbackState?.currentAssignment?.purpose ?? null
  useEffect(() => {
    if (breakPurpose === 'In-Game Playlist') return
    const t = window.setTimeout(() => setBreakRun(null), breakPurpose ? 0 : 2500)
    return () => clearTimeout(t)
  }, [breakPurpose])

  // Break timer ticks once a second, only while break music is going
  useEffect(() => {
    if (!breakRun) return
    const t = window.setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(t)
  }, [breakRun])

  const playablePaths = assignments.map(a => a.filePath).filter(Boolean)

  // Counts sounds (every walk-up, entrance, pad and playlist song), not song files: several
  // sounds can share one file. A sound whose file is missing from this device isn't ready.
  const readyChip = (() => {
    const total = playablePaths.length
    if (total === 0) return { tone: 'is-empty', text: 'No sounds yet' }
    if (!preloadReady) return { tone: 'is-loading', text: 'Loading sounds…' }
    const ready = playablePaths.filter(isBlobCached).length
    if (ready === total) return { tone: 'is-ready', text: `All ${total} sounds ready` }
    return { tone: 'is-missing', text: `${ready} of ${total} sounds ready` }
  })()

  // Preload audio blobs before enabling play. Required for iPad: play() must run synchronously
  // within user gesture; async blob fetch from IndexedDB breaks the gesture chain.
  useEffect(() => {
    if (playablePaths.length === 0) {
      setPreloadReady(true)
      return
    }
    setPreloadReady(false)
    preloadBlobs(playablePaths).then(() => setPreloadReady(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignments])

  const playlistSettingsRef = useRef({ playlistItems, shuffleEnabled, repeatMode })
  useEffect(() => {
    playlistSettingsRef.current = { playlistItems, shuffleEnabled, repeatMode }
  })

  const playAssignmentRef = useRef<(a: AudioAssignment) => Promise<void>>(async () => {})

  const handlePlaylistNaturalEnd = useCallback((ended: AudioAssignment) => {
    const { playlistItems: items, shuffleEnabled: shuffle, repeatMode: repeat } =
      playlistSettingsRef.current
    if (ended.purpose !== 'In-Game Playlist') return
    const count = items.length
    if (count === 0) return
    const idx = items.findIndex(x => x.id === ended.id)
    if (idx < 0) return

    if (repeat === 'One') {
      void playAssignmentRef.current(items[idx])
      return
    }

    if (shuffle) {
      if (count <= 1) {
        void playAssignmentRef.current(items[0])
        return
      }
      let nextIdx = Math.floor(Math.random() * (count - 1))
      if (nextIdx >= idx) nextIdx++
      void playAssignmentRef.current(items[nextIdx])
      return
    }

    let nextIdx = idx + 1
    if (nextIdx >= count) {
      if (repeat === 'All') nextIdx = 0
      else return
    }
    void playAssignmentRef.current(items[nextIdx])
  }, [])

  const playAssignment = useCallback(
    async (a: AudioAssignment) => {
      setPlayError(null)
      try {
        await play(
          a,
          a.purpose === 'In-Game Playlist' ? { onNaturalEnd: handlePlaylistNaturalEnd } : undefined
        )
        setCurrentPlayingPlayerId(a.purpose === 'Player Music' ? (a.player ?? null) : null)
        setCurrentPlayingPitcherEntranceId(a.purpose === 'Pitcher Entrance' ? a.id : null)
        setCurrentPlayingSoundEffectId(a.purpose === 'Sound Effect' ? a.id : null)
        setCurrentPlayingPlaylistId(a.purpose === 'In-Game Playlist' ? a.id : null)
        if (a.purpose === 'In-Game Playlist') {
          const now = Date.now()
          setClock(now)
          setBreakRun(b => (b ? { ...b, songs: b.songs + 1 } : { start: now, songs: 1 }))
        }
      } catch (e) {
        console.error(e)
        setPlayError(e instanceof Error ? e.message : 'Playback failed')
      }
    },
    [handlePlaylistNaturalEnd]
  )

  useEffect(() => {
    playAssignmentRef.current = playAssignment
  }, [playAssignment])

  // Advance after walk-up: when the batter's walk-up ends or is faded out, the next batter
  // comes up. Not when something else interrupts it, and not on pause.
  const lastSound = useRef<AudioAssignment | null>(null)
  const autoRef = useRef({ on: game.autoAdvance, atBatId, batterIdx })
  useEffect(() => {
    autoRef.current = { on: game.autoAdvance, atBatId, batterIdx }
  })
  useEffect(() => {
    const now = playbackState?.currentAssignment ?? null
    const before = lastSound.current
    lastSound.current = now
    const { on, atBatId: batterId, batterIdx: idx } = autoRef.current
    if (on && !now && before?.purpose === 'Player Music' && before.player && before.player === batterId) {
      updateGame(s => ({ batterIndex: { ...s.batterIndex, [team]: n ? (idx + 1) % n : 0 } }))
    }
  }, [playbackState?.currentAssignment, team, n])

  /** Inning break: start the playlist (shuffled by default) */
  const startInningBreak = () => {
    if (playlistItems.length === 0) return
    const i = shuffleEnabled ? Math.floor(Math.random() * playlistItems.length) : 0
    void playAssignment(playlistItems[i])
  }

  const skipSong = () => {
    const cur = playbackState?.currentAssignment
    if (cur?.purpose === 'In-Game Playlist') handlePlaylistNaturalEnd(cur)
  }

  const handleLoadPlaylist = useCallback(
    async (p: SavedPlaylist) => {
      await loadPlaylist(p)
      setShowLoadPlaylist(false)
    },
    [loadPlaylist]
  )

  // What the playback bar shows
  const current = playbackState?.currentAssignment ?? null
  const isPlaying = !!playbackState?.isPlaying
  const isPlaylistMode = current?.purpose === 'In-Game Playlist'
  let nowPlayingKind = 'Ready'
  let nowPlayingTitle = 'Nothing playing'
  let nowPlayingSong = ''
  if (current) {
    const p = current.player ? players.find(pl => pl.id === current.player) : undefined
    if (current.purpose === 'Player Music' || current.purpose === 'Pitcher Entrance') {
      nowPlayingKind = current.purpose === 'Player Music' ? 'Walk-up' : 'Pitcher entrance'
      nowPlayingTitle = p ? `#${p.number} ${p.name}` : stripExt(playbackTrackLabel(current))
      if (p) nowPlayingSong = stripExt(playbackTrackLabel(current))
    } else if (current.purpose === 'Sound Effect') {
      nowPlayingKind = 'Sound pad'
      nowPlayingTitle = current.soundEffectName || stripExt(playbackTrackLabel(current))
    } else {
      nowPlayingKind = 'Inning break'
      nowPlayingTitle = stripExt(playbackTrackLabel(current))
    }
  }

  // Reserve exactly as much space under the content as the fixed playback bar takes up
  const gameViewRef = useRef<HTMLDivElement>(null)
  const playbackBarRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const view = gameViewRef.current
    const bar = playbackBarRef.current
    if (!view || !bar || typeof ResizeObserver === 'undefined') return
    const update = () => {
      view.style.setProperty('--playback-bar-height', `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  const progressPct = `${Math.round((playbackState?.progress ?? 0) * 1000) / 10}%`
  const atBatPlayer = playerById(atBatId)
  const subOutgoing = subSpot != null ? playerById(lineup[subSpot]) : undefined

  if (loaded && players.length === 0 && assignments.length === 0) {
    return <Welcome onSetUp={() => onUnlock('team')} onRestore={() => onUnlock('gameday')} />
  }

  return (
    <div className="game-view mode-page" ref={gameViewRef}>
      <header className="mode-header">
        <div className="mode-header-text">
          <h1 className="mode-title">{team}</h1>
        </div>
        <div className="mode-header-actions">
          <span className={`ready-chip ${readyChip.tone}`} role="status">
            {readyChip.tone === 'is-ready' && <CheckIcon size={14} />}
            {readyChip.tone === 'is-missing' && <AlertIcon size={14} />}
            {readyChip.tone === 'is-loading' && <span className="ready-spinner" aria-hidden="true" />}
            {readyChip.text}
          </span>
          <button
            type="button"
            className="icon-square"
            onClick={() => updateGame({ theme: game.theme === 'day' ? 'night' : 'day' })}
            aria-label={game.theme === 'day' ? 'Switch to night mode' : 'Switch to day mode'}
            title={game.theme === 'day' ? 'Night mode' : 'Day mode (for direct sun)'}
          >
            {game.theme === 'day' ? <MoonIcon size={18} /> : <SunIcon size={18} />}
          </button>
          {lineup.length > 0 ? <HoldToUnlock onUnlock={() => onUnlock()} /> : <OpenSetupButton onOpen={() => onUnlock()} />}
        </div>
      </header>

      {playError && (
        <div className="play-error-toast" role="alert">
          {playError}
          <button type="button" onClick={() => setPlayError(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      <div className="half-toggle" role="group" aria-label="Game phase">
        <button
          type="button"
          className={half === 'prepost' ? 'active' : ''}
          aria-pressed={half === 'prepost'}
          onClick={() => setHalf('prepost')}
        >
          <FlagIcon size={18} />
          Pre/Postgame
        </button>
        <button
          type="button"
          className={half === 'batting' ? 'active' : ''}
          aria-pressed={half === 'batting'}
          onClick={() => setHalf('batting')}
        >
          <BatIcon size={18} />
          We're batting
        </button>
        <button
          type="button"
          className={half === 'fielding' ? 'active' : ''}
          aria-pressed={half === 'fielding'}
          onClick={() => setHalf('fielding')}
        >
          <BallIcon size={18} />
          In the field
        </button>
      </div>

      {half === 'prepost' ? (
        ceremonies.map(a => (
          <CeremonyCard
            key={a.id}
            assignment={a}
            isActive={currentPlayingSoundEffectId === a.id && current?.id === a.id}
            playbackState={playbackState}
            disabled={!preloadReady}
            onPlay={() => void playAssignment(a)}
          />
        ))
      ) : half === 'batting' ? (
        <section className="hero-card" aria-label="Now batting">
          {atBatPlayer ? (
            <>
              <div className="hero-top">
                <HeroNumber number={atBatPlayer.number || '–'} onHold={() => setSubSpot(batterIdx)} />
                <div className="hero-text">
                  <span className="label-caps">
                    Now batting · {ordinal(batterIdx + 1)} of {n}
                  </span>
                  <span className="hero-name">{atBatPlayer.name || 'Unnamed player'}</span>
                  <span className="hero-song">
                    <MusicIcon size={16} />
                    {atBat
                      ? `${stripExt(atBat.fileName)} · ${formatTime(atBat.startTime)} – ${formatTime(atBat.endTime)}`
                      : 'No walk-up song · add one in Setup → Team'}
                  </span>
                </div>
              </div>
              <BigPlayButton
                label="walk-up"
                assignment={atBat}
                isActive={currentPlayingPlayerId === atBatId}
                playbackState={playbackState}
                disabled={!preloadReady}
                onPlay={() => atBat && void playAssignment(atBat)}
              />
              <div className="on-deck-row">
                <div className="on-deck-group">
                  <DeckCard
                    label="On deck"
                    player={playerById(onDeckId)}
                    onTap={() => setBatter(batterIdx + 1)}
                    onHold={() => setSubSpot((batterIdx + 1) % n)}
                  />
                  <button
                    type="button"
                    className="up-next"
                    onClick={upNext}
                    disabled={n < 2 || !preloadReady}
                    aria-label={
                      onDeckWalkup
                        ? `Up next: bring up #${playerById(onDeckId)?.number ?? ''} ${playerById(onDeckId)?.name ?? ''} and play their walk-up`
                        : 'Up next: bring up the next batter'
                    }
                  >
                    <span className="up-next-main">
                      {onDeckWalkup ? <PlayIcon size={18} /> : <ArrowRightIcon size={18} />}
                      Up next
                    </span>
                    <span className="up-next-sub">{onDeckWalkup ? 'advance + play' : 'no walk-up song'}</span>
                  </button>
                </div>
                <DeckCard
                  label="In the hole"
                  player={playerById(inHoleId)}
                  onTap={() => setBatter(batterIdx + 2)}
                  onHold={() => setSubSpot((batterIdx + 2) % n)}
                />
              </div>
              <div className="order-strip" role="group" aria-label="Batting order">
                {lineup.map((id, i) => {
                  const p = playerById(id)
                  return (
                    <OrderDot
                      key={id}
                      label={`${ordinal(i + 1)}: #${p?.number ?? ''} ${p?.name ?? ''}`}
                      number={p?.number || String(i + 1)}
                      state={i === batterIdx ? 'current' : i < batterIdx ? 'done' : 'upcoming'}
                      onTap={() => setBatter(i)}
                      onHold={() => setSubSpot(i)}
                    />
                  )
                })}
                <span className="order-hint">Tap to jump · hold to sub</span>
                <label className="auto-advance">
                  <input
                    type="checkbox"
                    checked={game.autoAdvance}
                    onChange={e => updateGame({ autoAdvance: e.target.checked })}
                  />
                  Advance after walk-up
                </label>
              </div>
            </>
          ) : (
            <p className="empty-hint">
              No lineup for {team} yet. Open Setup → Team and put players in the lineup.
            </p>
          )}
        </section>
      ) : (
        <section className="hero-card" aria-label="Pitcher entrances">
          <div className="pitcher-header">
            <h2 className="pitcher-title">Pitcher entrance</h2>
            <span className="pads-hint">Tap whoever's taking the mound</span>
          </div>
          {pitchers.length > 0 ? (
            <div className="pitcher-grid">
              {pitchers.map(a => {
                const p = playerOf(a)
                const isActive = currentPlayingPitcherEntranceId === a.id && current?.id === a.id
                const progress = isActive ? (playbackState?.progress ?? 0) : 0
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`pitcher-tile ${isActive ? 'active' : ''}`}
                    onClick={() => void playAssignment(a)}
                    disabled={!preloadReady}
                    aria-pressed={isActive}
                    aria-label={`Pitcher entrance for #${p?.number ?? ''} ${p?.name ?? ''}: ${stripExt(a.fileName)}`}
                  >
                    {isActive && (
                      <svg className="pad-ring pitcher-ring" width="28" height="28" viewBox="0 0 36 36" aria-hidden="true">
                        <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
                        <circle
                          cx="18"
                          cy="18"
                          r="15"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeDasharray={`${(progress * 94.25).toFixed(1)} 94.25`}
                          transform="rotate(-90 18 18)"
                        />
                      </svg>
                    )}
                    <span className="pitcher-num">{p?.number || '–'}</span>
                    <span className="pitcher-name">{p?.name || 'Unnamed player'}</span>
                    <span className="pitcher-song">
                      {stripExt(a.fileName)} ·{' '}
                      {isActive && playbackState
                        ? `${formatTime(playbackState.currentTime)} / ${formatTime(playbackState.currentTime + playbackState.remainingTime)}`
                        : `${clipLength(a)}s`}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="empty-hint">
              No pitcher entrance songs for {team} yet. Add them in Setup → Sounds.
            </p>
          )}
        </section>
      )}

      <section className="pads-section" aria-label={half === 'prepost' ? 'Other sounds' : `${padCategory} pads`}>
        <div className="pads-header">
          <h2 className="pads-title">
            {half === 'prepost' ? 'Other sounds' : padCategory}
            <span className="pad-tab-count">{pads.length}</span>
          </h2>
          <span className="pads-hint">
            {half === 'prepost'
              ? 'Pre/Postgame pads from Setup → Sounds'
              : half === 'batting'
                ? 'Defense pads appear when you take the field'
                : 'Offense pads appear when you bat'}
          </span>
        </div>
        {hasSegmentResumeSoundEffects && (
          <button type="button" className="btn-text" onClick={() => resetSoundEffectSegmentResume()}>
            Reset segment progress (all sound effects with resume)
          </button>
        )}
        <div className="pad-grid">
          {pads.map(a => {
            const isActive = currentPlayingSoundEffectId === a.id && current?.id === a.id
            const progress = isActive ? (playbackState?.progress ?? 0) : 0
            return (
              <Pad
                key={a.id}
                assignment={a}
                kind={PAD_KIND[padCategory]}
                isActive={isActive}
                progress={progress}
                disabled={!preloadReady}
                onPlay={() => void playAssignment(a)}
              />
            )
          })}
          {pads.length === 0 && (
            <p className="empty-hint">
              {half === 'prepost'
                ? 'No Pre/Postgame pads yet. Add the anthem, a starting lineup song or a welcome in Setup → Sounds (Pad → Pre/Postgame).'
                : `No ${padCategory} pads yet. Add them in Setup → Sounds.`}
            </p>
          )}
        </div>
      </section>

      <section className="break-section" aria-label={half === 'prepost' ? 'Warm-up music' : 'Inning break music'}>
        <div className="break-row">
          {isPlaylistMode ? (
            <div className="break-now">
              <EqualizerIcon />
              <span className="break-now-text">
                <span className="label-caps">
                  {half === 'prepost' ? 'Warm-up music' : 'Inning break'}
                  {breakRun && (
                    <>
                      {' · '}
                      <span className="break-clock">{formatTime(Math.max(0, (clock - breakRun.start) / 1000))}</span>
                    </>
                  )}
                </span>
                <span className="break-now-title">{stripExt(playbackTrackLabel(current))}</span>
                <span className="break-now-sub">
                  Song {breakRun?.songs ?? 1} · {playlistItems.length} in the list{shuffleEnabled ? ' · shuffled' : ''}
                </span>
              </span>
              <button type="button" className="btn-secondary break-skip" onClick={skipSong}>
                <SkipIcon size={18} />
                Next song
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="break-btn"
              onClick={startInningBreak}
              disabled={!preloadReady || playlistItems.length === 0}
            >
              <ShuffleIcon size={20} />
              {half === 'prepost' ? 'Warm-up music' : 'Inning break music'}
              <span className="break-sub">
                {playlistItems.length
                  ? `· ${shuffleEnabled ? 'shuffles, ' : ''}fades out at next walk-up`
                  : '· no songs loaded'}
              </span>
            </button>
          )}
          <button
            type="button"
            className="songs-toggle"
            onClick={() => setShowSongs(v => !v)}
            aria-expanded={showSongs}
            aria-label="Show playlist songs and options"
          >
            <span>Songs</span>
            <ChevronDownIcon size={18} className={showSongs ? 'flip' : ''} />
          </button>
        </div>
        {showSongs && (
          <div className="songs-panel">
            <div className="songs-actions">
              <button
                type="button"
                className={`labeled-toggle ${shuffleEnabled ? 'active' : ''}`}
                onClick={() => setShuffleEnabled(v => !v)}
                aria-pressed={shuffleEnabled}
              >
                <ShuffleIcon size={18} />
                Shuffle {shuffleEnabled ? 'on' : 'off'}
              </button>
              <button
                type="button"
                className={`labeled-toggle ${repeatMode !== 'None' ? 'active' : ''}`}
                onClick={() => setRepeatMode(repeatMode === 'None' ? 'All' : repeatMode === 'All' ? 'One' : 'None')}
                aria-label={`Repeat: ${repeatMode === 'None' ? 'off' : repeatMode === 'All' ? 'all songs' : 'one song'}. Tap to change`}
              >
                <RepeatIcon size={18} />
                {repeatMode === 'None' ? 'Repeat off' : repeatMode === 'All' ? 'Repeat all' : 'Repeat one'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setShowLoadPlaylist(true)}>
                <ListIcon size={18} />
                Change playlist
              </button>
            </div>
            <div className="playlist-tracks">
              {playlistItems.map((item, i) => {
                const isActive = currentPlayingPlaylistId === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`playlist-track ${isActive ? 'active' : ''}`}
                    onClick={() => void playAssignment(item)}
                    disabled={!preloadReady}
                    aria-pressed={isActive}
                  >
                    <span className="track-num">{i + 1}</span>
                    <span className="track-name">{stripExt(item.fileName)}</span>
                    {isActive && <EqualizerIcon />}
                  </button>
                )
              })}
              {playlistItems.length === 0 && (
                <p className="empty-hint">Load a saved playlist, or add songs in Setup → Sounds.</p>
              )}
            </div>
          </div>
        )}
      </section>

      {subSpot != null && subOutgoing && (
        <SubstituteSheet
          outgoing={subOutgoing}
          spot={subSpot}
          bench={benchOf(players, team, lineup)}
          songFor={id => {
            const w = walkupFor(assignments, id)
            return w ? stripExt(w.fileName) : null
          }}
          onPick={id => substitute(subSpot, id)}
          onClose={() => setSubSpot(null)}
        />
      )}

      {showLoadPlaylist && (
        <div className="modal-overlay" onClick={() => setShowLoadPlaylist(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3>Load Playlist</h3>
            <div className="playlist-list">
              {savedPlaylists.map(p => (
                <div key={p.id} className="playlist-row">
                  <div>
                    <strong>{p.name}</strong>
                    <span className="muted"> ({p.assignments.length} songs)</span>
                  </div>
                  <div className="playlist-row-actions">
                    <button className="btn-primary" onClick={() => handleLoadPlaylist(p)}>
                      Load
                    </button>
                    <button className="btn-danger" onClick={() => deletePlaylist(p)}>
                      Delete
                    </button>
                  </div>
                </div>
              ))}
              {savedPlaylists.length === 0 && <p className="muted">No saved playlists yet.</p>}
            </div>
            <button className="btn-secondary" onClick={() => setShowLoadPlaylist(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Playback bar - always visible so FADE OUT never moves */}
      <div
        ref={playbackBarRef}
        className={`playback-bar ${current ? 'has-track' : ''} ${isPlaying ? 'is-playing' : ''}`}
        role="region"
        aria-label="Playback controls"
      >
        <div className="now-playing">
          <div className="now-playing-text">
            <span className="now-playing-label">
              {nowPlayingKind}
              {nowPlayingSong && <span className="now-playing-song"> · {nowPlayingSong}</span>}
            </span>
            <span className="now-playing-title" aria-live="polite" title={playbackTrackLabel(current) || undefined}>
              {nowPlayingTitle}
            </span>
          </div>
          {isPlaying && <EqualizerIcon />}
        </div>
        <div className="playback-progress">
          <span>{formatTime(playbackState?.currentTime ?? 0)}</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={playbackState?.progress ?? 0}
            onChange={e => seekTo(parseFloat(e.target.value))}
            className="playback-slider"
            style={{ '--progress': progressPct } as CSSProperties}
            disabled={!current}
            aria-label="Playback position"
          />
          <span>-{formatTime(playbackState?.remainingTime ?? 0)}</span>
        </div>
        <label className="playback-volume">
          <span className="playback-volume-label">Vol</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={playbackState?.volume ?? 1}
            onChange={e => setVolume(parseFloat(e.target.value))}
            className="playback-volume-slider"
            style={{ '--progress': `${Math.round((playbackState?.volume ?? 1) * 100)}%` } as CSSProperties}
            aria-label="Volume"
          />
        </label>
        <div className="playback-controls">
          <button
            type="button"
            className={`playback-btn duck-btn ${playbackState?.ducked ? 'active' : ''}`}
            onClick={toggleDuck}
            disabled={!current}
            aria-pressed={!!playbackState?.ducked}
            aria-label="Duck"
            title="Lower the music to 20% while the announcer talks"
          >
            <DuckIcon size={20} />
            <span className="duck-label">Duck</span>
          </button>
          <button
            type="button"
            className="playback-btn play-pause"
            onClick={togglePlayPause}
            disabled={!current}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
          </button>
          <button type="button" className="playback-btn stop-btn" onClick={() => stop()} aria-label="Fade out all audio">
            FADE OUT
          </button>
        </div>
      </div>
    </div>
  )
}
