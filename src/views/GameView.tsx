import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react'
import {
  DndContext,
  closestCenter,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useAppData } from '../context/AppDataContext'
import {
  subscribe,
  play,
  stop,
  preloadBlobs,
  togglePlayPause,
  seekTo,
  setVolume,
  resetSoundEffectSegmentResume,
  type PlaybackState
} from '../lib/audioService'
import type { Player, AudioAssignment, SavedPlaylist } from '../types'
import {
  PlayIcon,
  PauseIcon,
  StopIcon,
  PrevIcon,
  NextIcon,
  ShuffleIcon,
  RepeatIcon,
  ListIcon,
  GripIcon,
  ReorderIcon,
  EqualizerIcon
} from '../components/Icons'
import './GameView.css'
import type { SoundEffectCategory, TeamType } from '../types'

const TEAMS: TeamType[] = ['Varsity', 'JV Blue', 'JV Gold']
const SOUND_CATEGORIES: SoundEffectCategory[] = ['Pre/Postgame', 'Offense', 'Defense']

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')

function SortablePlayerRow({
  assignmentId,
  player,
  isActive,
  preloadReady,
  reorderMode,
  onPlay
}: {
  assignmentId: string
  player: Player
  isActive: boolean
  preloadReady: boolean
  reorderMode: boolean
  onPlay: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: assignmentId,
    disabled: !reorderMode
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1
  }
  return (
    <div ref={setNodeRef} style={style} className="player-row">
      {reorderMode && (
        <div
          className="player-drag-handle"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${player.name}`}
        >
          <GripIcon />
        </div>
      )}
      <button
        className={`player-btn ${isActive ? 'active' : ''}`}
        onClick={onPlay}
        disabled={!preloadReady}
        aria-pressed={isActive}
      >
        <PlayerLabel player={player} />
        {isActive && <EqualizerIcon />}
      </button>
    </div>
  )
}

function PlayerLabel({ player }: { player: Player }) {
  return (
    <>
      <span className="player-number" aria-label={`Number ${player.number}`}>
        {player.number || '–'}
      </span>
      <span className="player-name">{player.name || 'Unnamed player'}</span>
    </>
  )
}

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

export default function GameView() {
  const {
    players,
    assignments,
    savedPlaylists,
    loadPlaylist,
    deletePlaylist,
    reorderPlayerMusic
  } = useAppData()

  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null)
  const [currentPlayingPlayerId, setCurrentPlayingPlayerId] = useState<string | null>(null)
  const [currentPlayingPitcherEntranceId, setCurrentPlayingPitcherEntranceId] = useState<string | null>(null)
  const [currentPlayingSoundEffectId, setCurrentPlayingSoundEffectId] = useState<string | null>(null)
  const [currentPlayingPlaylistId, setCurrentPlayingPlaylistId] = useState<string | null>(null)
  // null until the user picks a tab; until then show the first category that has sounds
  const [pickedSoundCategory, setPickedSoundCategory] = useState<SoundEffectCategory | null>(null)
  const [reorderWalkups, setReorderWalkups] = useState(false)
  const [reorderPitchers, setReorderPitchers] = useState(false)
  const [selectedTeam, setSelectedTeam] = useState<TeamType>('Varsity')
  const [selectedPitcherTeam, setSelectedPitcherTeam] = useState<TeamType>('Varsity')
  const [shuffleEnabled, setShuffleEnabled] = useState(false)
  const [repeatMode, setRepeatMode] = useState<'None' | 'All' | 'One'>('None')
  const [currentPlaylistIndex, setCurrentPlaylistIndex] = useState(0)
  const [showLoadPlaylist, setShowLoadPlaylist] = useState(false)
  const [preloadReady, setPreloadReady] = useState(false)
  const [activeDragId, setActiveDragId] = useState<string | null>(null)

  const playerMusic = [...assignments]
    .filter(a => a.purpose === 'Player Music')
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
  const pitcherEntrance = [...assignments]
    .filter(a => a.purpose === 'Pitcher Entrance')
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
  const soundEffects = assignments.filter(a => a.purpose === 'Sound Effect')
  const hasSegmentResumeSoundEffects = soundEffects.some(a => a.soundEffectSegmentResume)
  const playlistItems = [...assignments]
    .filter(a => a.purpose === 'In-Game Playlist')
    .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))

  const soundCountByCategory = (cat: SoundEffectCategory) =>
    soundEffects.filter(a => a.soundEffectCategory === cat).length
  const selectedSoundCategory: SoundEffectCategory =
    pickedSoundCategory ??
    SOUND_CATEGORIES.find(cat => soundCountByCategory(cat) > 0) ??
    'Pre/Postgame'

  const soundEffectsByCategory = soundEffects.filter(
    a => a.soundEffectCategory === selectedSoundCategory
  )

  const teamAssignments = playerMusic.filter(a => {
    const p = players.find(pl => pl.id === a.player)
    return p?.team === selectedTeam
  })
  const playersForTeam = teamAssignments
    .map(a => players.find(p => p.id === a.player)!)
    .filter(Boolean)
  const teamAssignmentIds = teamAssignments.map(a => a.id)

  const pitcherTeamAssignments = pitcherEntrance.filter(a => {
    const p = players.find(pl => pl.id === a.player)
    return p?.team === selectedPitcherTeam
  })
  const pitchersForTeam = pitcherTeamAssignments
    .map(a => players.find(p => p.id === a.player)!)
    .filter(Boolean)
  const pitcherAssignmentIds = pitcherTeamAssignments.map(a => a.id)

  const sensors = useSensors(
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 }
    }),
    useSensor(PointerSensor, { activationConstraint: { distance: 10 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handlePlayerDragStart = useCallback((event: DragStartEvent) => {
    setActiveDragId(event.active.id as string)
  }, [])

  const [activePitcherDragId, setActivePitcherDragId] = useState<string | null>(null)
  const handlePitcherDragStart = useCallback((event: DragStartEvent) => {
    setActivePitcherDragId(event.active.id as string)
  }, [])

  const handlePlayerDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragId(null)
      const { active, over } = event
      if (!over || active.id === over.id) return
      const oldIndex = teamAssignmentIds.indexOf(active.id as string)
      const newIndex = teamAssignmentIds.indexOf(over.id as string)
      if (oldIndex < 0 || newIndex < 0) return
      const newOrder = arrayMove(teamAssignmentIds, oldIndex, newIndex)
      reorderPlayerMusic(newOrder)
    },
    [teamAssignmentIds, reorderPlayerMusic]
  )

  const handlePitcherDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActivePitcherDragId(null)
      const { active, over } = event
      if (!over || active.id === over.id) return
      const oldIndex = pitcherAssignmentIds.indexOf(active.id as string)
      const newIndex = pitcherAssignmentIds.indexOf(over.id as string)
      if (oldIndex < 0 || newIndex < 0) return
      const newOrder = arrayMove(pitcherAssignmentIds, oldIndex, newIndex)
      reorderPlayerMusic(newOrder)
    },
    [pitcherAssignmentIds, reorderPlayerMusic]
  )

  useEffect(() => {
    const unsub = subscribe(setPlaybackState)
    return () => { unsub() }
  }, [])

  useEffect(() => {
    if (!playbackState?.currentAssignment) {
      setCurrentPlayingPlayerId(null)
      setCurrentPlayingPitcherEntranceId(null)
      setCurrentPlayingSoundEffectId(null)
      setCurrentPlayingPlaylistId(null)
    }
  }, [playbackState?.currentAssignment])

  const playablePaths = assignments
    .filter(
      a => a.purpose === 'Player Music' || a.purpose === 'Pitcher Entrance' || a.purpose === 'Sound Effect' || a.purpose === 'In-Game Playlist'
    )
    .map(a => a.filePath)
    .filter(Boolean)

  // Preload audio blobs before enabling play. Required for iPad: play() must run synchronously
  // within user gesture; async blob fetch from IndexedDB breaks the gesture chain.
  useEffect(() => {
    if (playablePaths.length === 0) {
      setPreloadReady(true)
      return
    }
    setPreloadReady(false)
    preloadBlobs(playablePaths).then(() => setPreloadReady(true))
  }, [assignments])

  const [playError, setPlayError] = useState<string | null>(null)

  const playlistSettingsRef = useRef({
    playlistItems,
    shuffleEnabled,
    repeatMode
  })
  playlistSettingsRef.current = { playlistItems, shuffleEnabled, repeatMode }

  const playAssignmentRef = useRef<(a: AudioAssignment) => Promise<void>>(async () => {})

  const handlePlaylistNaturalEnd = useCallback((ended: AudioAssignment) => {
    const { playlistItems: items, shuffleEnabled: shuffle, repeatMode: repeat } =
      playlistSettingsRef.current
    if (ended.purpose !== 'In-Game Playlist') return
    const n = items.length
    if (n === 0) return
    const idx = items.findIndex(x => x.id === ended.id)
    if (idx < 0) return

    if (repeat === 'One') {
      void playAssignmentRef.current(items[idx])
      return
    }

    if (shuffle) {
      if (n <= 1) {
        setCurrentPlaylistIndex(0)
        void playAssignmentRef.current(items[0])
        return
      }
      let nextIdx = Math.floor(Math.random() * (n - 1))
      if (nextIdx >= idx) nextIdx++
      setCurrentPlaylistIndex(nextIdx)
      void playAssignmentRef.current(items[nextIdx])
      return
    }

    let nextIdx = idx + 1
    if (nextIdx >= n) {
      if (repeat === 'All') nextIdx = 0
      else return
    }
    setCurrentPlaylistIndex(nextIdx)
    void playAssignmentRef.current(items[nextIdx])
  }, [])

  const playAssignment = useCallback(async (a: AudioAssignment) => {
    setPlayError(null)
    try {
      await play(
        a,
        a.purpose === 'In-Game Playlist'
          ? { onNaturalEnd: handlePlaylistNaturalEnd }
          : undefined
      )
      if (a.purpose === 'Player Music') {
        setCurrentPlayingPlayerId(a.player ?? null)
        setCurrentPlayingPitcherEntranceId(null)
        setCurrentPlayingSoundEffectId(null)
        setCurrentPlayingPlaylistId(null)
      } else if (a.purpose === 'Pitcher Entrance') {
        setCurrentPlayingPlayerId(null)
        setCurrentPlayingPitcherEntranceId(a.id)
        setCurrentPlayingSoundEffectId(null)
        setCurrentPlayingPlaylistId(null)
      } else if (a.purpose === 'Sound Effect') {
        setCurrentPlayingSoundEffectId(a.id)
        setCurrentPlayingPlayerId(null)
        setCurrentPlayingPitcherEntranceId(null)
        setCurrentPlayingPlaylistId(null)
      } else {
        setCurrentPlayingPlaylistId(a.id)
        setCurrentPlayingPlayerId(null)
        setCurrentPlayingPitcherEntranceId(null)
        setCurrentPlayingSoundEffectId(null)
      }
    } catch (e) {
      console.error(e)
      setPlayError(e instanceof Error ? e.message : 'Playback failed')
    }
  }, [handlePlaylistNaturalEnd])

  useEffect(() => {
    playAssignmentRef.current = playAssignment
  }, [playAssignment])

  const handlePlayPlayer = useCallback(
    (player: Player) => {
      const assignment = playerMusic.find(a => a.player === player.id)
      if (assignment) playAssignment(assignment)
    },
    [playerMusic, playAssignment]
  )

  const handlePlayPitcherEntrance = useCallback(
    (player: Player) => {
      const assignment = pitcherEntrance.find(a => a.player === player.id)
      if (assignment) playAssignment(assignment)
    },
    [pitcherEntrance, playAssignment]
  )

  const handlePlaySoundEffect = useCallback(
    (a: AudioAssignment) => playAssignment(a),
    [playAssignment]
  )

  const handlePlayPlaylistSong = useCallback(
    (index: number) => {
      const item = playlistItems[index]
      if (!item) return
      setCurrentPlaylistIndex(index)
      void playAssignment(item)
    },
    [playlistItems, playAssignment]
  )

  const handleStop = useCallback(() => {
    stop()
  }, [])

  const handleLoadPlaylist = useCallback(async (p: SavedPlaylist) => {
    await loadPlaylist(p)
    setShowLoadPlaylist(false)
  }, [loadPlaylist])

  const isPlaylistMode = playbackState?.currentAssignment?.purpose === 'In-Game Playlist'

  // What the playback bar shows
  const current = playbackState?.currentAssignment ?? null
  const isPlaying = !!playbackState?.isPlaying
  let nowPlayingKind = 'Ready'
  let nowPlayingTitle = 'Nothing playing'
  let nowPlayingSong = '' // file name, shown when the title is a player
  if (current) {
    const p = current.player ? players.find(pl => pl.id === current.player) : undefined
    if (current.purpose === 'Player Music' || current.purpose === 'Pitcher Entrance') {
      nowPlayingKind = current.purpose === 'Player Music' ? 'Walk-up' : 'Pitcher entrance'
      nowPlayingTitle = p ? `#${p.number} ${p.name}` : stripExt(playbackTrackLabel(current))
      if (p) nowPlayingSong = stripExt(playbackTrackLabel(current))
    } else if (current.purpose === 'Sound Effect') {
      nowPlayingKind = 'Sound effect'
      nowPlayingTitle = current.soundEffectName || stripExt(playbackTrackLabel(current))
    } else {
      nowPlayingKind = 'Playlist'
      nowPlayingTitle = stripExt(playbackTrackLabel(current))
    }
  }
  // Reserve exactly as much space under the content as the fixed playback bar
  // takes up, whatever its height at the current screen size and orientation.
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

  return (
    <div className="game-view" ref={gameViewRef}>
      {playError && (
        <div className="play-error-toast" role="alert">
          {playError}
          <button type="button" onClick={() => setPlayError(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {playablePaths.length > 0 && !preloadReady && (
        <div className="preload-overlay" role="status" aria-live="polite">
          Preparing audio…
        </div>
      )}
      <div className={`game-grid ${!preloadReady ? 'preload-pending' : ''}`}>
        {/* Player lineup */}
        <section className="game-section">
          <div className="section-header-row">
            <h2 className="section-title">Walkup Songs</h2>
            {teamAssignmentIds.length > 1 && (
              <button
                type="button"
                className={`reorder-toggle ${reorderWalkups ? 'active' : ''}`}
                onClick={() => setReorderWalkups(r => !r)}
                aria-pressed={reorderWalkups}
              >
                <ReorderIcon size={16} />
                {reorderWalkups ? 'Done' : 'Reorder'}
              </button>
            )}
          </div>
          <div className="sound-category-tabs">
            {TEAMS.map(team => (
              <button
                key={team}
                className={`cat-tab ${selectedTeam === team ? 'active' : ''}`}
                onClick={() => setSelectedTeam(team)}
              >
                {team}
              </button>
            ))}
          </div>
          <div className="player-list">
            {teamAssignmentIds.length > 0 ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handlePlayerDragStart}
                onDragEnd={handlePlayerDragEnd}
              >
                <SortableContext
                  items={teamAssignmentIds}
                  strategy={verticalListSortingStrategy}
                >
                  {teamAssignments.map((assignment, index) => {
                    const player = playersForTeam[index]
                    if (!player) return null
                    const isActive = currentPlayingPlayerId === player.id
                    return (
                      <SortablePlayerRow
                        key={assignment.id}
                        assignmentId={assignment.id}
                        player={player}
                        isActive={isActive}
                        preloadReady={preloadReady}
                        reorderMode={reorderWalkups}
                        onPlay={() => handlePlayPlayer(player)}
                      />
                    )
                  })}
                </SortableContext>
                <DragOverlay dropAnimation={null}>
                  {activeDragId ? (
                    (() => {
                      const idx = teamAssignments.findIndex(a => a.id === activeDragId)
                      const player = idx >= 0 ? playersForTeam[idx] : null
                      if (!player) return null
                      return (
                        <div className="player-row player-row-dragging">
                          <div className="player-drag-handle"><GripIcon /></div>
                          <div className="player-btn">
                            <PlayerLabel player={player} />
                          </div>
                        </div>
                      )
                    })()
                  ) : null}
                </DragOverlay>
              </DndContext>
            ) : (
              <p className="empty-hint">Add players and assign music in Manage</p>
            )}
          </div>
        </section>

        {/* Sound Effects + Pitcher Entrance */}
        <div className="game-section-stack">
          <section className="game-section game-section-half">
            <div className="section-header-row">
              <h2 className="section-title">Sound Effects</h2>
            </div>
            <div className="sound-category-tabs">
              {SOUND_CATEGORIES.map(cat => (
                <button
                  key={cat}
                  className={`cat-tab ${selectedSoundCategory === cat ? 'active' : ''}`}
                  onClick={() => setPickedSoundCategory(cat)}
                  aria-pressed={selectedSoundCategory === cat}
                >
                  {cat}
                  <span className="cat-count">{soundCountByCategory(cat)}</span>
                </button>
              ))}
            </div>
            {hasSegmentResumeSoundEffects && (
              <div className="segment-resume-reset-row">
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => resetSoundEffectSegmentResume()}
                >
                  Reset segment progress (all sound effects with resume)
                </button>
              </div>
            )}
            <div className="sound-effect-grid">
              {soundEffectsByCategory.map(a => {
                const isActive = currentPlayingSoundEffectId === a.id
                return (
                  <button
                    key={a.id}
                    className={`sound-btn ${isActive ? 'active' : ''}`}
                    onClick={() => handlePlaySoundEffect(a)}
                    disabled={!preloadReady}
                    aria-pressed={isActive}
                  >
                    <span className="sound-btn-label">
                      {a.soundEffectName || stripExt(a.fileName)}
                    </span>
                    {isActive && <EqualizerIcon size={16} />}
                  </button>
                )
              })}
              {soundEffectsByCategory.length === 0 && (
                <p className="empty-hint">
                  {soundEffects.length === 0
                    ? 'Add sound effects in Manage → Audio'
                    : `No ${selectedSoundCategory} sounds yet. Add them in Manage → Audio`}
                </p>
              )}
            </div>
          </section>

          <section className="game-section game-section-half">
            <div className="section-header-row">
              <h2 className="section-title">Pitcher Entrance</h2>
              {pitcherAssignmentIds.length > 1 && (
                <button
                  type="button"
                  className={`reorder-toggle ${reorderPitchers ? 'active' : ''}`}
                  onClick={() => setReorderPitchers(r => !r)}
                  aria-pressed={reorderPitchers}
                >
                  <ReorderIcon size={16} />
                  {reorderPitchers ? 'Done' : 'Reorder'}
                </button>
              )}
            </div>
            <div className="sound-category-tabs">
              {TEAMS.map(team => (
                <button
                  key={team}
                  className={`cat-tab ${selectedPitcherTeam === team ? 'active' : ''}`}
                  onClick={() => setSelectedPitcherTeam(team)}
                >
                  {team}
                </button>
              ))}
            </div>
            <div className="player-list">
              {pitcherAssignmentIds.length > 0 ? (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragStart={handlePitcherDragStart}
                  onDragEnd={handlePitcherDragEnd}
                >
                  <SortableContext
                    items={pitcherAssignmentIds}
                    strategy={verticalListSortingStrategy}
                  >
                    {pitcherTeamAssignments.map((assignment, index) => {
                      const player = pitchersForTeam[index]
                      if (!player) return null
                      const isActive = currentPlayingPitcherEntranceId === assignment.id
                      return (
                        <SortablePlayerRow
                          key={assignment.id}
                          assignmentId={assignment.id}
                          player={player}
                          isActive={isActive}
                          preloadReady={preloadReady}
                          reorderMode={reorderPitchers}
                          onPlay={() => handlePlayPitcherEntrance(player)}
                        />
                      )
                    })}
                  </SortableContext>
                  <DragOverlay dropAnimation={null}>
                    {activePitcherDragId ? (
                      (() => {
                        const idx = pitcherTeamAssignments.findIndex(a => a.id === activePitcherDragId)
                        const player = idx >= 0 ? pitchersForTeam[idx] : null
                        if (!player) return null
                        return (
                          <div className="player-row player-row-dragging">
                            <div className="player-drag-handle"><GripIcon /></div>
                            <div className="player-btn">
                              <PlayerLabel player={player} />
                            </div>
                          </div>
                        )
                      })()
                    ) : null}
                  </DragOverlay>
                </DndContext>
              ) : (
                <p className="empty-hint">Assign pitcher entrance music in Manage → Players</p>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* In-game playlist */}
      <section className="playlist-section">
        <div className="playlist-header">
          <h2 className="section-title">In-Game Playlist</h2>
          <div className="playlist-actions">
            <button
              className={`icon-btn ${shuffleEnabled ? 'active' : ''}`}
              onClick={() => setShuffleEnabled(!shuffleEnabled)}
              title={shuffleEnabled ? 'Shuffle on' : 'Shuffle off'}
              aria-label="Shuffle"
              aria-pressed={shuffleEnabled}
            >
              <ShuffleIcon />
            </button>
            <button
              className={`icon-btn ${repeatMode !== 'None' ? 'active' : ''}`}
              onClick={() =>
                setRepeatMode(
                  repeatMode === 'None' ? 'All' : repeatMode === 'All' ? 'One' : 'None'
                )
              }
              title={`Repeat: ${repeatMode === 'None' ? 'off' : repeatMode === 'All' ? 'all' : 'one song'}`}
              aria-label={`Repeat: ${repeatMode === 'None' ? 'off' : repeatMode === 'All' ? 'all' : 'one song'}`}
            >
              <RepeatIcon />
              {repeatMode === 'One' && <span className="icon-btn-badge">1</span>}
            </button>
            <button className="load-playlist-btn" onClick={() => setShowLoadPlaylist(true)}>
              <ListIcon size={18} />
              Load Playlist
            </button>
          </div>
        </div>
        <div className="playlist-tracks">
          {playlistItems.map((item, i) => {
            const isActive = currentPlayingPlaylistId === item.id
            return (
              <button
                key={item.id}
                className={`playlist-track ${isActive ? 'active' : ''}`}
                onClick={() => handlePlayPlaylistSong(i)}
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
            <p className="empty-hint">Add songs in Manage → Audio, or load a saved playlist</p>
          )}
        </div>
      </section>

      {/* Load playlist modal */}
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
                    <button
                      className="btn-primary"
                      onClick={() => handleLoadPlaylist(p)}
                    >
                      Load
                    </button>
                    <button
                      className="btn-danger"
                      onClick={() => deletePlaylist(p)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button className="btn-secondary" onClick={() => setShowLoadPlaylist(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Playback bar - always visible so STOP never moves */}
      <div
        ref={playbackBarRef}
        className={`playback-bar ${current ? 'has-track' : ''} ${isPlaying ? 'is-playing' : ''} ${isPlaylistMode ? 'playlist-mode' : ''}`}
        role="region"
        aria-label="Playback controls"
      >
        <div className="now-playing">
          <div className="now-playing-text">
            <span className="now-playing-label">
              {nowPlayingKind}
              {nowPlayingSong && <span className="now-playing-song"> · {nowPlayingSong}</span>}
            </span>
            <span
              className="now-playing-title"
              aria-live="polite"
              title={playbackTrackLabel(current) || undefined}
            >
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
            className="playback-btn prev-next"
            onClick={() => handlePlayPlaylistSong(Math.max(0, currentPlaylistIndex - 1))}
            disabled={!isPlaylistMode || playlistItems.length <= 1}
            aria-label="Previous song"
          >
            <PrevIcon />
          </button>
          <button
            className="playback-btn play-pause"
            onClick={togglePlayPause}
            disabled={!current}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
          </button>
          <button
            className="playback-btn prev-next"
            onClick={() =>
              handlePlayPlaylistSong(Math.min(playlistItems.length - 1, currentPlaylistIndex + 1))
            }
            disabled={!isPlaylistMode || playlistItems.length <= 1}
            aria-label="Next song"
          >
            <NextIcon />
          </button>
          <button className="playback-btn stop-btn" onClick={handleStop} aria-label="Stop all audio">
            <StopIcon size={18} />
            <span className="stop-label">STOP</span>
          </button>
        </div>
      </div>
    </div>
  )
}
