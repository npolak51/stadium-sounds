import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react'
import { useAppData } from '../context/AppDataContext'
import {
  subscribe,
  play,
  stop,
  preloadBlobs,
  togglePlayPause,
  seekTo,
  setVolume,
  toggleDuck,
  resetSoundEffectSegmentResume,
  type PlaybackState
} from '../lib/audioService'
import { useGame, updateGame, type Half } from '../lib/gameSettings'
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
  MinusIcon,
  PlusIcon,
  MusicIcon,
  SunIcon,
  MoonIcon,
  ChevronDownIcon
} from '../components/Icons'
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

const PAD_KIND: Record<SoundEffectCategory, string> = {
  Offense: 'offense',
  Defense: 'defense',
  'Pre/Postgame': 'pre'
}

/* ---------- Game mode ---------- */

export default function GameView({ onUnlock }: { onUnlock: () => void }) {
  const { players, assignments, savedPlaylists, loadPlaylist, deletePlaylist } = useAppData()
  const game = useGame()
  const { team, half, inning } = game

  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null)
  const [currentPlayingPlayerId, setCurrentPlayingPlayerId] = useState<string | null>(null)
  const [currentPlayingPitcherEntranceId, setCurrentPlayingPitcherEntranceId] = useState<string | null>(null)
  const [currentPlayingSoundEffectId, setCurrentPlayingSoundEffectId] = useState<string | null>(null)
  const [currentPlayingPlaylistId, setCurrentPlayingPlaylistId] = useState<string | null>(null)
  // Pads follow the half-inning (Offense / Defense) unless Pre/Postgame is picked
  const [showPrePost, setShowPrePost] = useState(false)
  const [shuffleEnabled, setShuffleEnabled] = useState(true)
  const [repeatMode, setRepeatMode] = useState<'None' | 'All' | 'One'>('All')
  const [showSongs, setShowSongs] = useState(false)
  const [showLoadPlaylist, setShowLoadPlaylist] = useState(false)
  const [preloadReady, setPreloadReady] = useState(false)
  const [playError, setPlayError] = useState<string | null>(null)

  const teamOf = (a: AudioAssignment) => players.find(p => p.id === a.player)?.team
  const playerOf = (a: AudioAssignment | undefined) =>
    a ? players.find(p => p.id === a.player) : undefined

  // Batting order = this team's walk-up songs, in their saved order
  const battingOrder = assignments
    .filter(a => a.purpose === 'Player Music' && teamOf(a) === team)
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
  const pitchers = assignments
    .filter(a => a.purpose === 'Pitcher Entrance' && teamOf(a) === team)
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
  const soundEffects = assignments.filter(a => a.purpose === 'Sound Effect')
  const hasSegmentResumeSoundEffects = soundEffects.some(a => a.soundEffectSegmentResume)
  const playlistItems = assignments
    .filter(a => a.purpose === 'In-Game Playlist')
    .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))

  const n = battingOrder.length
  const batterIdx = n ? Math.min(game.batterIndex[team] ?? 0, n - 1) : 0
  const atBat = battingOrder[batterIdx]
  const onDeck = n > 1 ? battingOrder[(batterIdx + 1) % n] : undefined
  const inHole = n > 2 ? battingOrder[(batterIdx + 2) % n] : undefined
  const setBatter = (i: number) =>
    updateGame(s => ({ batterIndex: { ...s.batterIndex, [team]: ((i % n) + n) % n } }))

  const pitcher = pitchers.find(p => p.id === game.pitcherId[team]) ?? pitchers[0]
  const setPitcher = (id: string) => updateGame(s => ({ pitcherId: { ...s.pitcherId, [team]: id } }))

  const halfCategory: SoundEffectCategory = half === 'batting' ? 'Offense' : 'Defense'
  const padCategory: SoundEffectCategory = showPrePost ? 'Pre/Postgame' : halfCategory
  const countIn = (cat: SoundEffectCategory) =>
    soundEffects.filter(a => a.soundEffectCategory === cat).length
  const pads = soundEffects
    .filter(a => a.soundEffectCategory === padCategory)
    .sort(
      (a, b) =>
        (a.padOrder ?? Infinity) - (b.padOrder ?? Infinity) ||
        (a.soundEffectName || a.fileName).localeCompare(b.soundEffectName || b.fileName)
    )

  const setHalf = (h: Half) => {
    setShowPrePost(false)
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

  const playablePaths = assignments.map(a => a.filePath).filter(Boolean)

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
  const atBatPlayer = playerOf(atBat)
  const pitcherPlayer = playerOf(pitcher)

  return (
    <div className="game-view mode-page" ref={gameViewRef}>
      <header className="mode-header">
        <div className="mode-header-text">
          <span className="eyebrow">
            {team}
            {game.opponent.trim() ? ` · vs. ${game.opponent.trim()}` : ''}
          </span>
          <h1 className="mode-title">Stadium Sounds</h1>
        </div>
        <div className="mode-header-actions">
          <span className={`ready-chip ${preloadReady ? 'is-ready' : ''}`} role="status">
            {preloadReady ? <CheckIcon size={14} /> : <span className="ready-spinner" aria-hidden="true" />}
            {preloadReady
              ? `${playablePaths.length ? `All ${new Set(playablePaths).size}` : 'No'} sounds ready`
              : 'Loading sounds…'}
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
          <HoldToUnlock onUnlock={onUnlock} />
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

      <div className="half-toggle" role="group" aria-label="Half inning">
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
          We're in the field
        </button>
        <div className="inning-stepper">
          <button
            type="button"
            onClick={() => updateGame({ inning: Math.max(1, inning - 1) })}
            aria-label="Previous inning"
            disabled={inning <= 1}
          >
            <MinusIcon size={16} />
          </button>
          <span className="inning-label" aria-live="polite">
            Inn {inning}
          </span>
          <button type="button" onClick={() => updateGame({ inning: inning + 1 })} aria-label="Next inning">
            <PlusIcon size={16} />
          </button>
        </div>
      </div>

      {half === 'batting' ? (
        <section className="hero-card" aria-label="Now batting">
          {atBat ? (
            <>
              <div className="hero-top">
                <span className="display-num hero-num">{atBatPlayer?.number || '–'}</span>
                <div className="hero-text">
                  <span className="label-caps">
                    Now batting · {batterIdx + 1} of {n}
                  </span>
                  <span className="hero-name">{atBatPlayer?.name || 'Unnamed player'}</span>
                  <span className="hero-song">
                    <MusicIcon size={16} />
                    {stripExt(atBat.fileName)} · {formatTime(atBat.startTime)} – {formatTime(atBat.endTime)}
                  </span>
                </div>
              </div>
              <BigPlayButton
                label="walk-up"
                assignment={atBat}
                isActive={currentPlayingPlayerId === atBat.player}
                playbackState={playbackState}
                disabled={!preloadReady}
                onPlay={() => void playAssignment(atBat)}
              />
              <div className="on-deck-row">
                <div className="deck-card">
                  <span className="label-caps">On deck</span>
                  <PlayerName player={playerOf(onDeck)} />
                </div>
                <div className="deck-card">
                  <span className="label-caps">In the hole</span>
                  <PlayerName player={playerOf(inHole)} />
                </div>
                <button
                  type="button"
                  className="next-batter"
                  onClick={() => setBatter(batterIdx + 1)}
                  disabled={n < 2}
                >
                  Next batter
                  <ArrowRightIcon size={18} />
                </button>
              </div>
              <div className="order-strip" role="group" aria-label="Batting order: tap a number to jump to that batter">
                {battingOrder.map((a, i) => {
                  const p = playerOf(a)
                  const state = i === batterIdx ? 'current' : i < batterIdx ? 'done' : 'upcoming'
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={`order-dot ${state}`}
                      onClick={() => setBatter(i)}
                      aria-label={`${i + 1}. #${p?.number ?? ''} ${p?.name ?? ''}`}
                      aria-current={i === batterIdx ? 'true' : undefined}
                    >
                      {p?.number || i + 1}
                    </button>
                  )
                })}
                <span className="order-hint">Tap a number to jump</span>
              </div>
            </>
          ) : (
            <p className="empty-hint">
              No batting order for {team} yet. Unlock Setup and add walk-up songs in Lineup.
            </p>
          )}
        </section>
      ) : (
        <section className="hero-card" aria-label="On the mound">
          {pitcher ? (
            <>
              <div className="hero-top">
                <span className="display-num hero-num">{pitcherPlayer?.number || '–'}</span>
                <div className="hero-text">
                  <span className="label-caps">On the mound</span>
                  <span className="hero-name">{pitcherPlayer?.name || 'Unnamed player'}</span>
                  <span className="hero-song">
                    <MusicIcon size={16} />
                    Entrance · {stripExt(pitcher.fileName)} · {clipLength(pitcher)}s
                  </span>
                </div>
              </div>
              <BigPlayButton
                label="pitcher entrance"
                assignment={pitcher}
                isActive={currentPlayingPitcherEntranceId === pitcher.id}
                playbackState={playbackState}
                disabled={!preloadReady}
                onPlay={() => void playAssignment(pitcher)}
              />
              {pitchers.length > 1 && (
                <div className="pitching-change">
                  <span className="label-caps">Pitching change</span>
                  <div className="pitching-change-options">
                    {pitchers
                      .filter(p => p.id !== pitcher.id)
                      .map(p => (
                        <button key={p.id} type="button" className="deck-card as-button" onClick={() => setPitcher(p.id)}>
                          <PlayerName player={playerOf(p)} />
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="empty-hint">
              No pitcher entrances for {team} yet. Unlock Setup and add them in Roster.
            </p>
          )}
          {atBat && (
            <p className="next-up-note">
              <BatIcon size={18} />
              <span>
                Next time up, you lead off with <PlayerName player={atBatPlayer} />.
              </span>
            </p>
          )}
        </section>
      )}

      <section className="pads-section" aria-label="Sound pads">
        <div className="pads-header">
          <div className="pad-tabs" role="group" aria-label="Pad set">
            <button
              type="button"
              className={!showPrePost ? 'active' : ''}
              aria-pressed={!showPrePost}
              onClick={() => setShowPrePost(false)}
            >
              {halfCategory}
              <span className="pad-tab-count">{countIn(halfCategory)}</span>
            </button>
            <button
              type="button"
              className={showPrePost ? 'active' : ''}
              aria-pressed={showPrePost}
              onClick={() => setShowPrePost(true)}
            >
              Pre/Postgame
              <span className="pad-tab-count">{countIn('Pre/Postgame')}</span>
            </button>
          </div>
          <span className="pads-hint">
            {showPrePost
              ? 'Pre/Postgame pads'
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
              <button
                key={a.id}
                type="button"
                className={`pad pad-${PAD_KIND[padCategory]} ${isActive ? 'active' : ''}`}
                onClick={() => void playAssignment(a)}
                disabled={!preloadReady}
                aria-pressed={isActive}
              >
                {isActive && (
                  <svg className="pad-ring" width="26" height="26" viewBox="0 0 36 36" aria-hidden="true">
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
                <span className="pad-label">{a.soundEffectName || stripExt(a.fileName)}</span>
              </button>
            )
          })}
          {pads.length === 0 && (
            <p className="empty-hint">No {padCategory} sounds yet. Unlock Setup and add them in Audio library.</p>
          )}
        </div>
      </section>

      <section className="break-section" aria-label="Inning break music">
        <div className="break-row">
          {isPlaylistMode ? (
            <div className="break-now">
              <EqualizerIcon />
              <span className="break-now-text">
                <span className="label-caps">Inning break</span>
                <span className="break-now-title">{stripExt(playbackTrackLabel(current))}</span>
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
              Inning break music
              <span className="break-sub">
                {playlistItems.length
                  ? `· ${shuffleEnabled ? 'shuffles, ' : ''}fades out at next walk-up`
                  : '· no songs loaded'}
              </span>
            </button>
          )}
          <button
            type="button"
            className="icon-square"
            onClick={() => setShowSongs(v => !v)}
            aria-expanded={showSongs}
            aria-label="Show playlist songs and options"
          >
            <ChevronDownIcon size={20} className={showSongs ? 'flip' : ''} />
          </button>
        </div>
        {showSongs && (
          <div className="songs-panel">
            <div className="songs-actions">
              <button
                type="button"
                className={`icon-btn ${shuffleEnabled ? 'active' : ''}`}
                onClick={() => setShuffleEnabled(v => !v)}
                aria-label="Shuffle"
                aria-pressed={shuffleEnabled}
                title={shuffleEnabled ? 'Shuffle on' : 'Shuffle off'}
              >
                <ShuffleIcon />
              </button>
              <button
                type="button"
                className={`icon-btn ${repeatMode !== 'None' ? 'active' : ''}`}
                onClick={() => setRepeatMode(repeatMode === 'None' ? 'All' : repeatMode === 'All' ? 'One' : 'None')}
                aria-label={`Repeat: ${repeatMode === 'None' ? 'off' : repeatMode === 'All' ? 'all' : 'one song'}`}
              >
                <RepeatIcon />
                {repeatMode === 'One' && <span className="icon-btn-badge">1</span>}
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
                <p className="empty-hint">Load a saved playlist, or add songs in Setup → Audio library.</p>
              )}
            </div>
          </div>
        )}
      </section>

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
