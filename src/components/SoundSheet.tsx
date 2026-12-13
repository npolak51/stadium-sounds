import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import { getAllStoredFiles, storeAudioFile } from '../lib/audioStorage'
import { getAudioDuration, preloadBlobs, previewPlay, stop, subscribe } from '../lib/audioService'
import { levelAdjustmentDb, useLevelingStatus } from '../lib/leveling'
import { useGame } from '../lib/gameSettings'
import { walkupFor } from '../lib/lineup'
import type { AudioAssignment, PurposeType, SoundEffectCategory } from '../types'
import Sheet from './Sheet'
import WaveformTrimmer from './WaveformTrimmer'
import { MusicIcon, PlayIcon, SearchIcon, StopIcon, TrashIcon } from './Icons'
import './SoundSheet.css'

const PURPOSES: { id: PurposeType; label: string; hint: string }[] = [
  { id: 'Player Music', label: 'Walk-up', hint: 'One player, about 15 s' },
  { id: 'Pitcher Entrance', label: 'Pitcher entrance', hint: 'Full song or a clip' },
  { id: 'Sound Effect', label: 'Pad', hint: 'Offense, defense or pre/postgame' },
  { id: 'In-Game Playlist', label: 'Inning break', hint: 'Adds to the break music' }
]
const PAD_SETS: SoundEffectCategory[] = ['Offense', 'Defense', 'Pre/Postgame']
const AUDIO_EXT = ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'mp4']
const WALKUP_SECONDS = 15

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
const fmtShort = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`

export interface SoundSheetStart {
  /** Edit this sound; leave out to add a new one */
  assignment?: AudioAssignment
  purpose?: PurposeType
  playerId?: string
  padSet?: SoundEffectCategory
}

/**
 * The one place to add or change a sound: pick the song, say what it's for (and who),
 * trim it on the waveform, then save.
 */
export default function SoundSheet({ start, onClose }: { start: SoundSheetStart; onClose: () => void }) {
  const { players, assignments, addAssignment, updateAssignment, removeAssignment, addAssignmentsToCurrentPlaylist, reorderPads } =
    useAppData()
  const { team } = useGame()
  const editing = start.assignment
  const isEdit = !!editing

  const [filePath, setFilePath] = useState(editing?.filePath ?? '')
  const [fileName, setFileName] = useState(editing?.fileName ?? '')
  const [fileDuration, setFileDuration] = useState<number | null>(null)
  const [purpose, setPurpose] = useState<PurposeType | null>(editing?.purpose ?? start.purpose ?? null)
  const [playerId, setPlayerId] = useState<string | undefined>(editing?.player ?? start.playerId)
  const [padName, setPadName] = useState(editing?.soundEffectName ?? '')
  const [padSet, setPadSet] = useState<SoundEffectCategory>(editing?.soundEffectCategory ?? start.padSet ?? 'Offense')
  const [resume, setResume] = useState(!!editing?.soundEffectSegmentResume)
  const [startTime, setStartTime] = useState(editing?.startTime ?? 0)
  const [endTime, setEndTime] = useState(editing?.endTime ?? 0)
  const [fadeIn, setFadeIn] = useState(editing?.fadeIn ?? false)
  const [fadeOut, setFadeOut] = useState(editing?.fadeOut ?? true)
  const [clean, setClean] = useState(editing?.clean ?? false)
  /** Times were set by hand (or come from the sound being edited): don't reset them */
  const [trimmed, setTrimmed] = useState(isEdit)
  const [fineTune, setFineTune] = useState(false)
  const [library, setLibrary] = useState<{ path: string; fileName: string }[] | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(!isEdit)
  const [query, setQuery] = useState('')
  const [importNote, setImportNote] = useState('')
  const [playhead, setPlayhead] = useState<number | null>(null)
  const [previewing, setPreviewing] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useLevelingStatus() // re-render when a loudness measurement finishes

  useEffect(() => {
    getAllStoredFiles().then(setLibrary)
  }, [])

  /** Starting trim for a new song: walk-ups get the first 15 s, everything else the whole song */
  const applyDefaults = (duration: number | null, forPurpose: PurposeType | null) => {
    if (!duration || !forPurpose) return
    setStartTime(0)
    setEndTime(forPurpose === 'Player Music' ? Math.min(WALKUP_SECONDS, duration) : duration)
    setFadeOut(forPurpose !== 'In-Game Playlist') // inning-break songs play out; the next walk-up fades them
  }
  const latest = useRef({ trimmed, purpose })
  useEffect(() => {
    latest.current = { trimmed, purpose }
  })

  // Length of the chosen song (and its starting trim, unless times were already set)
  useEffect(() => {
    if (!filePath) return
    let live = true
    preloadBlobs([filePath])
    getAudioDuration(filePath).then(d => {
      if (!live) return
      setFileDuration(d > 0 ? d : null)
      if (!latest.current.trimmed) applyDefaults(d, latest.current.purpose)
    })
    return () => {
      live = false
    }
  }, [filePath])

  useEffect(() => {
    const unsub = subscribe(state => {
      const preview = state.currentAssignment && state.currentAssignment.id === '' ? state.currentAssignment.filePath : null
      setPreviewing(state.isPlaying ? preview : null)
      setPlayhead(preview && preview === filePath ? state.fullPosition : null)
    })
    return () => {
      unsub()
    }
  }, [filePath])

  // Stop any preview when the sheet closes
  useEffect(() => () => stop(true), [])

  const chooseSong = (path: string, name: string) => {
    stop(true)
    if (path === filePath) {
      setLibraryOpen(false)
      return
    }
    setFilePath(path)
    setFileName(name)
    setFileDuration(null)
    setTrimmed(false)
    setLibraryOpen(false)
    setQuery('')
  }

  const importFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!AUDIO_EXT.includes(ext) && !file.type.startsWith('audio/')) {
      setImportNote('That file isn’t a song this app can play (mp3, m4a, wav, aac…).')
      return
    }
    setImportNote('Adding song…')
    const { stored, path } = await storeAudioFile(`${crypto.randomUUID()}_${file.name}`, file, file.name)
    const files = await getAllStoredFiles()
    setLibrary(files)
    const name = files.find(f => f.path === path)?.fileName ?? file.name
    setImportNote(stored ? '' : 'That song was already on this device, so it’s using the same file.')
    chooseSong(path, name)
  }

  const teamPlayers = useMemo(() => {
    const list = players.filter(p => p.team === team || p.id === playerId)
    const num = (n: string) => (n ? parseInt(n, 10) || 999 : 999)
    return [...list].sort((a, b) => {
      if (purpose === 'Player Music') {
        const am = walkupFor(assignments, a.id) ? 1 : 0
        const bm = walkupFor(assignments, b.id) ? 1 : 0
        if (am !== bm) return am - bm // players without a walk-up first
      }
      return num(a.number) - num(b.number) || a.name.localeCompare(b.name)
    })
  }, [players, team, playerId, purpose, assignments])

  const needsPlayer = purpose === 'Player Music' || purpose === 'Pitcher Entrance'
  const player = players.find(p => p.id === playerId)
  const existingForPlayer =
    needsPlayer && playerId && !isEdit
      ? assignments.find(a => a.purpose === purpose && a.player === playerId)
      : undefined
  const end = endTime > startTime ? endTime : startTime + (fileDuration ?? 15)
  const canSave = !!filePath && !!purpose && (!needsPlayer || !!playerId) && end > startTime

  const timesChanged = !editing || startTime !== editing.startTime || endTime !== editing.endTime || filePath !== editing.filePath
  const adj = !timesChanged && editing ? levelAdjustmentDb(editing.filePath, editing.startTime, editing.endTime) : null
  const levelText = timesChanged
    ? 'Loudness is measured after you save'
    : adj == null
      ? 'Measuring loudness…'
      : Math.abs(adj) < 0.5
        ? 'Leveling: no change needed'
        : `Leveling: ${adj > 0 ? '+' : '−'}${Math.abs(adj).toFixed(1)} dB to match your other sounds`

  const save = () => {
    if (!canSave || !purpose) return
    stop(true)
    const base: AudioAssignment = {
      ...(editing ?? {}),
      id: editing?.id ?? crypto.randomUUID(),
      fileName,
      filePath,
      purpose,
      startTime,
      endTime: end,
      duration: end - startTime,
      fadeIn,
      fadeOut,
      clean: clean || undefined
    }
    if (needsPlayer) base.player = playerId
    if (purpose === 'Sound Effect') {
      base.soundEffectName = padName.trim() || undefined
      base.soundEffectSegmentResume = resume || undefined
      base.soundEffectCategory = padSet
    }

    if (editing) updateAssignment(base)
    else if (purpose === 'In-Game Playlist') addAssignmentsToCurrentPlaylist([base])
    else {
      if (existingForPlayer) removeAssignment(existingForPlayer)
      addAssignment(base)
    }
    // A new pad (or one moved to another set) goes at the end of that set, as Game mode shows it
    if (purpose === 'Sound Effect' && (!editing || editing.soundEffectCategory !== padSet)) {
      const label = (a: AudioAssignment) => a.soundEffectName || stripExt(a.fileName)
      const others = assignments
        .filter(a => a.purpose === 'Sound Effect' && a.soundEffectCategory === padSet && a.id !== base.id)
        .sort((a, b) => (a.padOrder ?? Infinity) - (b.padOrder ?? Infinity) || label(a).localeCompare(label(b)))
      reorderPads([...others.map(a => a.id), base.id])
    }
    onClose()
  }

  const saveLabel = (() => {
    if (isEdit) return 'Save changes'
    if (purpose === 'Player Music') return player ? `Save as ${player.name || 'their'}’s walk-up` : 'Save walk-up'
    if (purpose === 'Pitcher Entrance') return player ? `Save as ${player.name || 'their'}’s entrance` : 'Save entrance'
    if (purpose === 'Sound Effect') return 'Add pad'
    if (purpose === 'In-Game Playlist') return 'Add to inning break'
    return 'Save'
  })()

  const title = isEdit
    ? editing.purpose === 'Sound Effect'
      ? editing.soundEffectName || stripExt(editing.fileName)
      : editing.purpose === 'Player Music'
        ? `${player?.name || 'Player'}’s walk-up`
        : editing.purpose === 'Pitcher Entrance'
          ? `${player?.name || 'Player'}’s entrance`
          : stripExt(editing.fileName)
    : 'Add sound'

  const shown = (library ?? []).filter(f => !query || f.fileName.toLowerCase().includes(query.toLowerCase()))

  const previewFile = (path: string) => {
    if (previewing === path) stop(true)
    else void previewPlay(path, 0, 15).catch(console.error)
  }

  return (
    <Sheet
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          {isEdit && (
            <button
              type="button"
              className="btn-danger-outline"
              onClick={() => {
                removeAssignment(editing, { undoable: true })
                onClose()
              }}
            >
              <TrashIcon size={16} /> Delete
            </button>
          )}
          <button type="button" className="btn-secondary grow" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary grow-2" onClick={save} disabled={!canSave}>
            {saveLabel}
          </button>
        </>
      }
    >
      {/* 1. The song */}
      <div>
        <span className="sheet-label">Song</span>
        {filePath && !libraryOpen ? (
          <div className="sheet-sound-row">
            <span className="sound-name">
              <MusicIcon size={18} />
              {stripExt(fileName)}
              {fileDuration ? <span className="muted">· {fmtShort(fileDuration)}</span> : null}
            </span>
            <button type="button" className="btn-secondary btn-small" onClick={() => setLibraryOpen(true)}>
              Choose another song
            </button>
          </div>
        ) : (
          <div className="song-picker">
            <div className="song-picker-top">
              <button type="button" className="btn-primary" onClick={() => fileInput.current?.click()}>
                <MusicIcon size={18} /> Pick from Files
              </button>
              <label className="song-search">
                <SearchIcon size={18} />
                <span className="sr-only">Search songs on this device</span>
                <input
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={library?.length ? `Or search ${library.length} songs on this iPad` : 'Search songs'}
                />
              </label>
              {filePath && (
                <button type="button" className="btn-secondary" onClick={() => setLibraryOpen(false)}>
                  Keep current song
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.aac,.flac,.ogg"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={importFiles}
            />
            {library && library.length > 0 && (
              <ul className="song-list" aria-label="Songs on this device">
                {shown.slice(0, 60).map(f => (
                  <li key={f.path} className={f.path === filePath ? 'current' : ''}>
                    <button
                      type="button"
                      className="song-preview"
                      onClick={() => previewFile(f.path)}
                      aria-label={previewing === f.path ? `Stop ${stripExt(f.fileName)}` : `Listen to ${stripExt(f.fileName)}`}
                    >
                      {previewing === f.path ? <StopIcon size={16} /> : <PlayIcon size={16} />}
                    </button>
                    <button type="button" className="song-choose" onClick={() => chooseSong(f.path, f.fileName)}>
                      {stripExt(f.fileName)}
                    </button>
                  </li>
                ))}
                {shown.length === 0 && <li className="muted song-none">No songs match “{query}”.</li>}
              </ul>
            )}
          </div>
        )}
        {importNote && (
          <p className="muted ui-sheet-note" role="status">
            {importNote}
          </p>
        )}
      </div>

      {/* 2. What it's for */}
      {!isEdit && (
        <fieldset className="purpose-set">
          <legend className="sheet-label">What’s it for?</legend>
          <div className="purpose-grid">
            {PURPOSES.map(p => (
              <button
                key={p.id}
                type="button"
                className={`purpose-btn ${purpose === p.id ? 'active' : ''}`}
                aria-pressed={purpose === p.id}
                onClick={() => {
                  setPurpose(p.id)
                  if (!trimmed) applyDefaults(fileDuration, p.id)
                }}
              >
                <strong>{p.label}</strong>
                <span>{p.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {/* 3. Who, or which pad */}
      {needsPlayer && (
        <div>
          <span className="sheet-label">{purpose === 'Player Music' ? 'Whose walk-up?' : 'Whose entrance?'}</span>
          {teamPlayers.length > 0 ? (
            <div className="player-chips" role="group" aria-label="Player">
              {teamPlayers.map(p => {
                const missing = purpose === 'Player Music' && !walkupFor(assignments, p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`player-chip ${playerId === p.id ? 'active' : ''} ${missing ? 'missing' : ''}`}
                    aria-pressed={playerId === p.id}
                    onClick={() => setPlayerId(p.id)}
                    disabled={isEdit && p.id !== playerId}
                  >
                    <span className="chip-num">{p.number || '–'}</span>
                    {p.name || 'Unnamed'}
                    {missing && <span className="chip-note"> · none yet</span>}
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="muted">No {team} players yet. Add them on the Team tab.</p>
          )}
          {existingForPlayer && (
            <p className="muted ui-sheet-note">
              This replaces their current {purpose === 'Player Music' ? 'walk-up' : 'entrance'}, “{stripExt(existingForPlayer.fileName)}”.
            </p>
          )}
        </div>
      )}

      {purpose === 'Sound Effect' && (
        <div className="sheet-fields">
          <label>
            <span className="sheet-label">Pad name</span>
            <input
              className="input"
              value={padName}
              onChange={e => setPadName(e.target.value)}
              placeholder={fileName ? stripExt(fileName) : 'Charge!'}
              maxLength={28}
            />
          </label>
          <div className="pad-set-field">
            <span className="sheet-label">Shows when</span>
            <div className="seg" role="group" aria-label="Pad set">
              {PAD_SETS.map(c => (
                <button key={c} type="button" className={padSet === c ? 'active' : ''} aria-pressed={padSet === c} onClick={() => setPadSet(c)}>
                  {c === 'Offense' ? 'Batting' : c === 'Defense' ? 'Fielding' : 'Pre/Postgame'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Trim */}
      {filePath && purpose && (
        <div className="trim-block">
          <div className="trim-head">
            <span className="sheet-label">Trim</span>
            <span className="trim-times">
              {fmtShort(startTime)} → {fmtShort(end)} <span className="muted">· {Math.round(end - startTime)} s</span>
            </span>
          </div>
          {fileDuration ? (
            <WaveformTrimmer
              filePath={filePath}
              fileDuration={fileDuration}
              startTime={startTime}
              endTime={end}
              playhead={playhead}
              onChange={(s, e) => {
                setStartTime(s)
                setEndTime(e)
                setTrimmed(true)
              }}
            />
          ) : (
            <p className="muted">Reading the song…</p>
          )}
          <div className="trim-actions">
            <button
              type="button"
              className="btn-success"
              onClick={() =>
                previewing === filePath ? stop(true) : void previewPlay(filePath, startTime, end).catch(console.error)
              }
            >
              {previewing === filePath ? (
                <>
                  <StopIcon size={16} /> Stop
                </>
              ) : (
                <>
                  <PlayIcon size={16} /> Preview
                </>
              )}
            </button>
            <button type="button" className="btn-secondary" aria-expanded={fineTune} onClick={() => setFineTune(f => !f)}>
              Fine-tune times
            </button>
            <span className="muted level-note">{levelText}</span>
          </div>
          {fineTune && (
            <div className="fine-tune">
              <label>
                <span className="sheet-label">Start (seconds)</span>
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step={0.1}
                  min={0}
                  max={fileDuration ?? undefined}
                  value={Math.round(startTime * 10) / 10}
                  onChange={e => {
                    const v = Math.max(0, Number(e.target.value) || 0)
                    setStartTime(Math.min(v, end - 0.5))
                    setTrimmed(true)
                  }}
                />
                <span className="muted">{fmt(startTime)}</span>
              </label>
              <label>
                <span className="sheet-label">End (seconds)</span>
                <input
                  className="input"
                  type="number"
                  inputMode="decimal"
                  step={0.1}
                  min={0}
                  max={fileDuration ?? undefined}
                  value={Math.round(end * 10) / 10}
                  onChange={e => {
                    const v = Number(e.target.value) || 0
                    setEndTime(Math.min(Math.max(v, startTime + 0.5), fileDuration ?? v))
                    setTrimmed(true)
                  }}
                />
                <span className="muted">{fmt(end)}</span>
              </label>
            </div>
          )}
          <div className="sheet-checks">
            <label className="check">
              <input type="checkbox" checked={fadeIn} onChange={e => setFadeIn(e.target.checked)} /> Fade in
            </label>
            <label className="check">
              <input type="checkbox" checked={fadeOut} onChange={e => setFadeOut(e.target.checked)} /> Fade out at the end
            </label>
            {purpose === 'Sound Effect' && (
              <label className="check">
                <input type="checkbox" checked={resume} onChange={e => setResume(e.target.checked)} /> Pick up where it
                left off each time
              </label>
            )}
          </div>
        </div>
      )}

      {filePath && purpose && (
        <label className="clean-row">
          <input type="checkbox" checked={clean} onChange={e => setClean(e.target.checked)} />
          <span>
            <strong>This is a clean version</strong>
            <span className="muted">Checked for language and content. Game day shows how many songs are marked.</span>
          </span>
        </label>
      )}
    </Sheet>
  )
}
