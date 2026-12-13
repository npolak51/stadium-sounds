import { useEffect, useRef, useState } from 'react'
import { useAppData } from '../../context/AppDataContext'
import { useGame } from '../../lib/gameSettings'
import { savedLineup, benchOf, walkupFor } from '../../lib/lineup'
import { levelAdjustmentDb, useLevelingStatus } from '../../lib/leveling'
import { previewPlay, stop, subscribe, clearBlobCache } from '../../lib/audioService'
import { deleteAudioFile, getAllAudioRecords, storeAudioFile } from '../../lib/audioStorage'
import { formatBytes } from '../../lib/backup'
import type { AudioAssignment, SavedPlaylist } from '../../types'
import SoundSheet, { type SoundSheetStart } from '../../components/SoundSheet'
import Sheet from '../../components/Sheet'
import PadsSection from './PadsSection'
import PlaylistsView from '../PlaylistsView'
import { MusicIcon, PlayIcon, PlusIcon, SearchIcon, StopIcon, TrashIcon } from '../../components/Icons'
import './SoundsTab.css'

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')
const mmss = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`
const range = (a: AudioAssignment) => `${mmss(a.startTime)} – ${mmss(a.endTime)}`
const totalTime = (list: AudioAssignment[]) => {
  const s = list.reduce((sum, a) => sum + Math.max(0, a.endTime - a.startTime), 0)
  const h = Math.floor(s / 3600)
  const m = Math.round((s % 3600) / 60)
  return h ? `${h} hr ${m} min` : `${m} min`
}
const AUDIO_EXT = ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'mp4']

function levelText(a: AudioAssignment) {
  const adj = levelAdjustmentDb(a.filePath, a.startTime, a.endTime)
  if (adj == null || Math.abs(adj) < 0.5) return ''
  return `${adj > 0 ? '+' : '−'}${Math.abs(adj).toFixed(1)} dB`
}

/** Which song (if any) is previewing right now */
function usePreviewing() {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    const unsub = subscribe(s => setId(s.isPlaying && s.currentAssignment?.id === '' ? s.currentAssignment.filePath + '|' + s.currentAssignment.startTime : null))
    return () => {
      unsub()
    }
  }, [])
  return id
}

function PreviewButton({ a, previewing }: { a: AudioAssignment; previewing: string | null }) {
  const on = previewing === a.filePath + '|' + a.startTime
  return (
    <button
      type="button"
      className="row-preview"
      onClick={e => {
        e.stopPropagation()
        if (on) stop(true)
        else void previewPlay(a.filePath, a.startTime, a.endTime).catch(console.error)
      }}
      aria-label={on ? 'Stop preview' : `Preview ${stripExt(a.fileName)}`}
    >
      {on ? <StopIcon size={16} /> : <PlayIcon size={16} />}
    </button>
  )
}

/** Setup → Sounds: every sound, grouped by what it's for, plus the one "Add sound" flow. */
export default function SoundsTab() {
  const { players, assignments, savedPlaylists, loadPlaylist, saveCurrentPlaylist, removeAssignment } = useAppData()
  const { team, lineupSize } = useGame()
  const [query, setQuery] = useState('')
  const [sheet, setSheet] = useState<SoundSheetStart | null>(null)
  const [manageLists, setManageLists] = useState(false)
  const [showAllBreak, setShowAllBreak] = useState(false)
  const [files, setFiles] = useState<{ path: string; fileName: string; size: number }[] | null>(null)
  const [reviewFiles, setReviewFiles] = useState(false)
  const [filesNote, setFilesNote] = useState('')
  const filesInput = useRef<HTMLInputElement>(null)
  const previewing = usePreviewing()
  useLevelingStatus() // re-render as loudness measurements finish

  const refreshFiles = () =>
    getAllAudioRecords().then(r => setFiles(r.map(f => ({ path: f.path, fileName: f.fileName, size: f.blob.size }))))
  useEffect(() => {
    refreshFiles()
  }, [assignments, savedPlaylists])

  const q = query.trim().toLowerCase()
  const has = (...parts: (string | undefined)[]) => !q || parts.join(' ').toLowerCase().includes(q)

  /* Walk-ups: this team's lineup in batting order, then the bench */
  const lineup = savedLineup(players, assignments, team, lineupSize[team])
  const ordered = [...lineup, ...benchOf(players, team, lineup).map(p => p.id)]
    .map(id => players.find(p => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p)
  const walkRows = ordered
    .map(p => ({ p, a: walkupFor(assignments, p.id) }))
    .filter(({ p, a }) => has(p.name, p.number, a?.fileName))
  const missingWalkups = ordered.filter(p => !walkupFor(assignments, p.id)).length

  /* Pitcher entrances for this team */
  const entrances = assignments
    .filter(a => a.purpose === 'Pitcher Entrance')
    .map(a => ({ a, p: players.find(p => p.id === a.player) }))
    .filter(({ p }) => p?.team === team)
    .sort((x, y) => (parseInt(x.p?.number ?? '', 10) || 999) - (parseInt(y.p?.number ?? '', 10) || 999))
    .filter(({ a, p }) => has(p?.name, p?.number, a.fileName))

  /* Inning break: the list that plays at breaks */
  const breakList = assignments
    .filter(a => a.purpose === 'In-Game Playlist')
    .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))
  const breakShown = breakList.filter(a => has(a.fileName))
  const breakVisible = q || showAllBreak ? breakShown : breakShown.slice(0, 6)

  /* Song files */
  const used = new Set([...assignments.map(a => a.filePath), ...savedPlaylists.flatMap(p => p.assignments.map(a => a.filePath))])
  const unused = (files ?? []).filter(f => !used.has(f.path))
  const totalBytes = (files ?? []).reduce((s, f) => s + f.size, 0)

  const importSongs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!list.length) return
    let added = 0
    let dupes = 0
    for (let i = 0; i < list.length; i++) {
      const f = list[i]
      const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
      if (!AUDIO_EXT.includes(ext) && !f.type.startsWith('audio/')) continue
      setFilesNote(`Adding songs… ${i + 1} of ${list.length}`)
      const { stored } = await storeAudioFile(`${crypto.randomUUID()}_${f.name}`, f, f.name)
      if (stored) added++
      else dupes++
    }
    setFilesNote(
      `Added ${added} song${added === 1 ? '' : 's'}${dupes ? ` · ${dupes} already here` : ''}. Use Add sound to give them a job.`
    )
    refreshFiles()
  }

  const deleteFile = async (path: string, name: string) => {
    if (!confirm(`Delete “${stripExt(name)}” from this device? Nothing uses it right now. This can’t be undone.`)) return
    await deleteAudioFile(path)
    clearBlobCache()
    refreshFiles()
  }

  const applyList = async (p: SavedPlaylist) => {
    await loadPlaylist(p)
  }

  const nothingFound =
    q && walkRows.length === 0 && entrances.length === 0 && breakShown.length === 0 &&
    !assignments.some(a => a.purpose === 'Sound Effect' && `${a.soundEffectName ?? ''} ${a.fileName}`.toLowerCase().includes(q))

  return (
    <div className="setup-stack">
      <div className="sounds-toolbar">
        <label className="song-search">
          <SearchIcon size={18} />
          <span className="sr-only">Search sounds</span>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search songs, players, pads" />
        </label>
        <button type="button" className="btn-primary add-sound-btn" onClick={() => setSheet({})}>
          <PlusIcon size={18} /> Add sound
        </button>
      </div>

      {nothingFound && <p className="empty-hint">Nothing matches “{query}”.</p>}

      {(walkRows.length > 0 || !q) && (
        <section className="setup-card" aria-labelledby="walk-h">
          <div className="setup-card-header">
            <div>
              <h2 id="walk-h">Walk-ups · {ordered.length - missingWalkups}</h2>
              <p className="muted">
                {team} in batting order, then the bench
                {missingWalkups > 0 && <strong className="needs"> · {missingWalkups} without one</strong>}
              </p>
            </div>
          </div>
          {walkRows.length > 0 ? (
            <ul className="sound-rows">
              {walkRows.map(({ p, a }) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="sound-row"
                    onClick={() => setSheet(a ? { assignment: a } : { purpose: 'Player Music', playerId: p.id })}
                  >
                    <span className="jersey-badge">{p.number || '–'}</span>
                    <span className="sound-who">{p.name || 'Unnamed'}</span>
                    {a ? (
                      <>
                        <span className="sound-song">{stripExt(a.fileName)}</span>
                        <span className="sound-meta">{range(a)}</span>
                        <span className="sound-level">{levelText(a)}</span>
                      </>
                    ) : (
                      <span className="sound-song add">
                        <PlusIcon size={14} /> Add walk-up
                      </span>
                    )}
                  </button>
                  {a && <PreviewButton a={a} previewing={previewing} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-hint">No {team} players yet. Add them on the Team tab.</p>
          )}
        </section>
      )}

      {(entrances.length > 0 || !q) && (
        <section className="setup-card" aria-labelledby="pitch-h">
          <div className="setup-card-header">
            <div>
              <h2 id="pitch-h">Pitcher entrances · {entrances.length}</h2>
              <p className="muted">Everyone here shows in the Fielding grid, in the lineup or not.</p>
            </div>
          </div>
          <div className="entrance-grid">
            {entrances.map(({ a, p }) => (
              <button key={a.id} type="button" className="entrance-tile" onClick={() => setSheet({ assignment: a })}>
                <span className="entrance-who">
                  <span className="chip-num">{p?.number || '–'}</span> {p?.name || 'Unnamed'}
                </span>
                <span className="entrance-song">
                  {stripExt(a.fileName)} · {mmss(a.endTime - a.startTime)}
                </span>
              </button>
            ))}
            {!q && (
              <button type="button" className="entrance-tile add" onClick={() => setSheet({ purpose: 'Pitcher Entrance' })}>
                <PlusIcon size={16} /> Add entrance
              </button>
            )}
          </div>
        </section>
      )}

      <PadsSection query={query} onEdit={a => setSheet({ assignment: a })} onAdd={set => setSheet({ purpose: 'Sound Effect', padSet: set })} />

      {(breakShown.length > 0 || !q) && (
        <section className="setup-card" aria-labelledby="break-h">
          <div className="setup-card-header">
            <div>
              <h2 id="break-h">Inning break</h2>
              <p className="muted">
                {breakList.length
                  ? `${breakList.length} song${breakList.length === 1 ? '' : 's'} · ${totalTime(breakList)} · shuffles in Game mode`
                  : 'Songs that play between innings. Add songs, or use a saved playlist.'}
              </p>
            </div>
            {!q && (
              <div className="setup-card-actions">
                <button type="button" className="btn-secondary" onClick={() => setSheet({ purpose: 'In-Game Playlist' })}>
                  <PlusIcon size={16} /> Add song
                </button>
              </div>
            )}
          </div>
          {breakVisible.length > 0 && (
            <ul className="sound-rows">
              {breakVisible.map((a, i) => (
                <li key={a.id}>
                  <button type="button" className="sound-row" onClick={() => setSheet({ assignment: a })}>
                    <span className="break-num">{i + 1}</span>
                    <span className="sound-song">{stripExt(a.fileName)}</span>
                    <span className="sound-meta">{mmss(a.endTime - a.startTime)}</span>
                    <span className="sound-level">{levelText(a)}</span>
                  </button>
                  <PreviewButton a={a} previewing={previewing} />
                  <button
                    type="button"
                    className="row-remove"
                    onClick={() => removeAssignment(a, { undoable: true })}
                    aria-label={`Remove ${stripExt(a.fileName)} from the inning break`}
                  >
                    <TrashIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!q && breakShown.length > 6 && (
            <button type="button" className="btn-link show-more" onClick={() => setShowAllBreak(s => !s)}>
              {showAllBreak ? 'Show fewer' : `Show all ${breakShown.length} songs`}
            </button>
          )}

          {!q && (
            <>
              <h3 className="setup-sub">Saved playlists</h3>
              {savedPlaylists.length > 0 ? (
                <div className="playlist-cards">
                  {savedPlaylists.map(p => (
                    <div key={p.id} className="playlist-card">
                      <span className="playlist-card-text">
                        <strong>{p.name}</strong>
                        <span className="muted">
                          {p.assignments.length} songs · {totalTime(p.assignments)}
                        </span>
                      </span>
                      <button type="button" className="btn-secondary btn-small" onClick={() => applyList(p)}>
                        Use at breaks
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">None yet. Save the list above to switch back to it later.</p>
              )}
              <div className="setup-card-actions">
                {breakList.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      const name = prompt('Name for this playlist', `${team} mix`)?.trim()
                      if (name) saveCurrentPlaylist(name)
                    }}
                  >
                    Save this list as a playlist
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={() => setManageLists(true)}>
                  Build or edit playlists
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {!q && (
        <section className="setup-card" aria-labelledby="files-h">
          <div className="setup-card-header">
            <div>
              <h2 id="files-h">Song files</h2>
              <p className="muted">
                {files == null
                  ? 'Checking…'
                  : `${files.length} song${files.length === 1 ? '' : 's'} on this device · ${formatBytes(totalBytes)}${unused.length ? ` · ${unused.length} not used by anything` : ''}`}
              </p>
            </div>
            <div className="setup-card-actions">
              <button type="button" className="btn-secondary" onClick={() => filesInput.current?.click()}>
                <MusicIcon size={16} /> Add songs from Files
              </button>
              {unused.length > 0 && (
                <button type="button" className="btn-secondary" aria-expanded={reviewFiles} onClick={() => setReviewFiles(r => !r)}>
                  {reviewFiles ? 'Hide unused' : 'Review unused'}
                </button>
              )}
            </div>
          </div>
          <input
            ref={filesInput}
            type="file"
            multiple
            accept="audio/*,.mp3,.m4a,.wav,.aac,.flac,.ogg"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={importSongs}
          />
          {filesNote && (
            <p className="muted" role="status">
              {filesNote}
            </p>
          )}
          {reviewFiles && unused.length > 0 && (
            <ul className="sound-rows">
              {unused.map(f => (
                <li key={f.path}>
                  <span className="sound-row static">
                    <span className="sound-song">{stripExt(f.fileName)}</span>
                    <span className="sound-meta">{formatBytes(f.size)}</span>
                  </span>
                  <button type="button" className="row-remove" onClick={() => deleteFile(f.path, f.fileName)} aria-label={`Delete ${stripExt(f.fileName)} from this device`}>
                    <TrashIcon size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {sheet && <SoundSheet key={JSON.stringify(sheet)} start={sheet} onClose={() => setSheet(null)} />}

      {manageLists && (
        <Sheet title="Playlists" onClose={() => setManageLists(false)} wide>
          <PlaylistsView />
        </Sheet>
      )}
    </div>
  )
}
