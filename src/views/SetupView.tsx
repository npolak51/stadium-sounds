import { useEffect, useState } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  rectSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useAppData } from '../context/AppDataContext'
import { useGame, updateGame, SCHOOL_COLORS, type Theme } from '../lib/gameSettings'
import { previewPlay, subscribe, stop, getAudioDuration, preloadBlobs } from '../lib/audioService'
import type { AudioAssignment, Player, SoundEffectCategory, TeamType } from '../types'
import WaveformTrimmer from '../components/WaveformTrimmer'
import ChooseAudioModal from '../components/ChooseAudioModal'
import EditAssignmentModal from '../components/EditAssignmentModal'
import ManageView from './ManageView'
import PlaylistsView from './PlaylistsView'
import {
  ArrowRightIcon,
  GripIcon,
  MusicIcon,
  PlayIcon,
  PlusIcon,
  SunIcon,
  MoonIcon,
  CheckIcon,
  ChevronDownIcon
} from '../components/Icons'
import './ManageView.css'
import './PlaylistsView.css'
import './SetupView.css'

const TEAMS: TeamType[] = ['Varsity', 'JV Blue', 'JV Gold']
const PAD_CATEGORIES: SoundEffectCategory[] = ['Offense', 'Defense', 'Pre/Postgame']
type Section = 'lineup' | 'roster' | 'pads' | 'audio' | 'playlists' | 'display'
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'lineup', label: 'Lineup' },
  { id: 'roster', label: 'Roster' },
  { id: 'pads', label: 'Pads' },
  { id: 'audio', label: 'Audio library' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'display', label: 'Display' }
]

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')
const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`

/* ---------- Lineup ---------- */

function ClipEditor({
  assignment,
  onSave,
  onReplace
}: {
  assignment: AudioAssignment
  onSave: (a: AudioAssignment) => void
  onReplace: () => void
}) {
  const [start, setStart] = useState(assignment.startTime)
  const [end, setEnd] = useState(assignment.endTime)
  const [fadeIn, setFadeIn] = useState(assignment.fadeIn)
  const [fadeOut, setFadeOut] = useState(assignment.fadeOut)
  const [fileDuration, setFileDuration] = useState<number | null>(null)
  const [playhead, setPlayhead] = useState<number | null>(null)
  const [previewing, setPreviewing] = useState(false)

  useEffect(() => {
    getAudioDuration(assignment.filePath).then(setFileDuration)
    preloadBlobs([assignment.filePath])
  }, [assignment.filePath])

  useEffect(() => {
    const unsub = subscribe(state => {
      const ours = state.currentAssignment?.filePath === assignment.filePath && state.currentAssignment.id === ''
      setPlayhead(ours ? state.fullPosition : null)
      setPreviewing(ours && state.isPlaying)
    })
    return () => {
      unsub()
    }
  }, [assignment.filePath])

  const dirty =
    start !== assignment.startTime || end !== assignment.endTime || fadeIn !== assignment.fadeIn || fadeOut !== assignment.fadeOut

  return (
    <div className="clip-editor">
      <div className="clip-editor-top">
        <span className="clip-file">
          <MusicIcon size={16} />
          {assignment.fileName}
          {fileDuration ? <span className="muted"> · {fmt(fileDuration)}</span> : null}
        </span>
        <button type="button" className="btn-secondary btn-small" onClick={onReplace}>
          Replace song
        </button>
      </div>
      <WaveformTrimmer
        filePath={assignment.filePath}
        fileDuration={fileDuration}
        startTime={start}
        endTime={end}
        playhead={playhead}
        onChange={(s, e) => {
          setStart(s)
          setEnd(e)
        }}
      />
      <div className="clip-editor-actions">
        <label className="check">
          <input type="checkbox" checked={fadeIn} onChange={e => setFadeIn(e.target.checked)} /> Fade in
        </label>
        <label className="check">
          <input type="checkbox" checked={fadeOut} onChange={e => setFadeOut(e.target.checked)} /> Fade out
        </label>
        <span className="spacer" />
        <button
          type="button"
          className="btn-secondary"
          onClick={() => (previewing ? stop(true) : void previewPlay(assignment.filePath, start, end).catch(console.error))}
        >
          {previewing ? 'Stop preview' : (
            <>
              <PlayIcon size={16} /> Preview clip
            </>
          )}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!dirty}
          onClick={() => onSave({ ...assignment, startTime: start, endTime: end, duration: end - start, fadeIn, fadeOut })}
        >
          <CheckIcon size={16} /> {dirty ? 'Save clip' : 'Saved'}
        </button>
      </div>
    </div>
  )
}

function LineupRow({
  index,
  assignment,
  player,
  open,
  onToggle,
  children
}: {
  index: number
  assignment: AudioAssignment
  player: Player | undefined
  open: boolean
  onToggle: () => void
  children?: React.ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: assignment.id })
  return (
    <li
      ref={setNodeRef}
      className={`lineup-row ${open ? 'open' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="lineup-row-main">
        <span className="lineup-handle" {...attributes} {...listeners} aria-label={`Drag to reorder ${player?.name ?? ''}`}>
          <GripIcon size={18} />
        </span>
        <span className="lineup-order">{index + 1}</span>
        <span className="jersey-badge">{player?.number || '–'}</span>
        <span className="lineup-name">{player?.name || 'Unnamed player'}</span>
        <button type="button" className="song-chip" onClick={onToggle} aria-expanded={open}>
          <MusicIcon size={14} />
          <span className="song-chip-name">{stripExt(assignment.fileName)}</span>
          <span className="muted">{Math.round(assignment.endTime - assignment.startTime)}s</span>
          <ChevronDownIcon size={16} className={open ? 'flip' : ''} />
        </button>
      </div>
      {open && children}
    </li>
  )
}

function parseRoster(text: string): { name: string; number: string }[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      // "12 Tyler Okafor", "#12 Tyler Okafor", "Tyler Okafor 12", "Tyler Okafor, 12"
      const lead = /^#?(\d{1,3})[\s,.-]+(.+)$/.exec(line)
      if (lead) return { number: lead[1], name: lead[2].trim() }
      const trail = /^(.+?)[\s,#-]+(\d{1,3})$/.exec(line)
      if (trail) return { number: trail[2], name: trail[1].trim() }
      return { number: '', name: line }
    })
}

function LineupSection({ team }: { team: TeamType }) {
  const { players, assignments, updateAssignment, addAssignment, removeAssignment, reorderPlayerMusic, addPlayer } =
    useAppData()
  const [openId, setOpenId] = useState<string | null>(null)
  const [choosingFor, setChoosingFor] = useState<string | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')

  const teamPlayers = players.filter(p => p.team === team)
  const order = assignments
    .filter(a => a.purpose === 'Player Music' && teamPlayers.some(p => p.id === a.player))
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
  const withoutSong = teamPlayers.filter(p => !order.some(a => a.player === p.id))
  const ids = order.map(a => a.id)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = ids.indexOf(active.id as string)
    const to = ids.indexOf(over.id as string)
    if (from < 0 || to < 0) return
    reorderPlayerMusic(arrayMove(ids, from, to))
  }

  const handleSaveChosen = (assignment: AudioAssignment) => {
    const existing = assignments.find(a => a.purpose === assignment.purpose && a.player === assignment.player)
    if (existing && existing.id === assignment.id) updateAssignment(assignment)
    else {
      if (existing) removeAssignment(existing)
      addAssignment(assignment)
    }
    setChoosingFor(null)
  }

  const parsed = parseRoster(pasteText)

  return (
    <section className="setup-card" aria-labelledby="lineup-h">
      <div className="setup-card-header">
        <div>
          <h2 id="lineup-h">Batting order</h2>
          <p className="muted">
            {order.length} batters · drag to reorder · tap a song to trim its clip
          </p>
        </div>
        <div className="setup-card-actions">
          <button type="button" className="btn-secondary" onClick={() => updateGame(s => ({ batterIndex: { ...s.batterIndex, [team]: 0 } }))}>
            Back to leadoff
          </button>
          <button type="button" className="btn-secondary" onClick={() => setPasteOpen(true)}>
            Paste roster
          </button>
        </div>
      </div>

      {order.length > 0 ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol className="lineup-list">
              {order.map((a, i) => (
                <LineupRow
                  key={a.id}
                  index={i}
                  assignment={a}
                  player={players.find(p => p.id === a.player)}
                  open={openId === a.id}
                  onToggle={() => setOpenId(openId === a.id ? null : a.id)}
                >
                  <ClipEditor
                    key={`${a.id}-${a.filePath}`}
                    assignment={a}
                    onSave={updateAssignment}
                    onReplace={() => setChoosingFor(a.player ?? null)}
                  />
                </LineupRow>
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="empty-hint">No walk-up songs for {team} yet. Add players in Roster, then give them songs here.</p>
      )}

      {withoutSong.length > 0 && (
        <div className="no-song">
          <h3>No walk-up yet</h3>
          <ul className="no-song-list">
            {withoutSong.map(p => (
              <li key={p.id}>
                <span className="jersey-badge">{p.number || '–'}</span>
                <span className="lineup-name">{p.name || 'Unnamed player'}</span>
                <button type="button" className="btn-secondary btn-small" onClick={() => setChoosingFor(p.id)}>
                  <PlusIcon size={14} /> Add song
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {choosingFor && (
        <ChooseAudioModal
          playerId={choosingFor}
          purpose="Player Music"
          initialAssignment={assignments.find(a => a.purpose === 'Player Music' && a.player === choosingFor)}
          onSave={handleSaveChosen}
          onClose={() => setChoosingFor(null)}
        />
      )}

      {pasteOpen && (
        <div className="modal-overlay" onClick={() => setPasteOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3>Paste roster · {team}</h3>
            <label className="field-label" htmlFor="roster-paste">
              One player per line, like “12 Tyler Okafor”
            </label>
            <textarea
              id="roster-paste"
              className="input roster-textarea"
              rows={8}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder={'2 Marcus Bell\n7 Diego Ramirez\n12 Tyler Okafor'}
            />
            {parsed.length > 0 && (
              <p className="muted">
                Adds {parsed.length} player{parsed.length === 1 ? '' : 's'} to {team}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={parsed.length === 0}
                onClick={() => {
                  parsed.forEach(p => addPlayer(p.name, p.number, team))
                  setPasteText('')
                  setPasteOpen(false)
                }}
              >
                Add players
              </button>
              <button type="button" className="btn-secondary" onClick={() => setPasteOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

/* ---------- Pads ---------- */

function SortablePad({ assignment, kind, onEdit }: { assignment: AudioAssignment; kind: string; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: assignment.id })
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`setup-pad pad-${kind} ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onEdit}
      {...attributes}
      {...listeners}
      aria-label={`${assignment.soundEffectName || stripExt(assignment.fileName)}. Drag to move, tap to edit`}
    >
      <GripIcon size={14} className="setup-pad-grip" />
      <span>{assignment.soundEffectName || stripExt(assignment.fileName)}</span>
    </button>
  )
}

function PadsSection() {
  const { assignments, reorderPads, updateAssignment } = useAppData()
  const [category, setCategory] = useState<SoundEffectCategory>('Offense')
  const [editing, setEditing] = useState<AudioAssignment | null>(null)
  const kind = category === 'Offense' ? 'offense' : category === 'Defense' ? 'defense' : 'pre'

  const pads = assignments
    .filter(a => a.purpose === 'Sound Effect' && a.soundEffectCategory === category)
    .sort(
      (a, b) =>
        (a.padOrder ?? Infinity) - (b.padOrder ?? Infinity) ||
        (a.soundEffectName || a.fileName).localeCompare(b.soundEffectName || b.fileName)
    )
  const ids = pads.map(p => p.id)
  const countIn = (c: SoundEffectCategory) =>
    assignments.filter(a => a.purpose === 'Sound Effect' && a.soundEffectCategory === c).length

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  return (
    <section className="setup-card" aria-labelledby="pads-h">
      <div className="setup-card-header">
        <div>
          <h2 id="pads-h">Pad layout</h2>
          <p className="muted">Drag pads into place. They stay put during games. Tap one to rename, trim or change its set.</p>
        </div>
      </div>
      <div className="seg" role="group" aria-label="Pad set">
        {PAD_CATEGORIES.map(c => (
          <button key={c} type="button" className={category === c ? 'active' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>
            {c}
            <span className="seg-count">{countIn(c)}</span>
          </button>
        ))}
      </div>
      <p className="muted pads-when">
        {category === 'Offense'
          ? 'Shown in Game mode when you’re batting.'
          : category === 'Defense'
            ? 'Shown in Game mode when you’re in the field.'
            : 'Shown in Game mode under the Pre/Postgame tab.'}
      </p>
      {pads.length > 0 ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={e => {
            const { active, over } = e
            if (!over || active.id === over.id) return
            reorderPads(arrayMove(ids, ids.indexOf(active.id as string), ids.indexOf(over.id as string)))
          }}
        >
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <div className="setup-pad-grid">
              {pads.map(p => (
                <SortablePad key={p.id} assignment={p} kind={kind} onEdit={() => setEditing(p)} />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <p className="empty-hint">No {category} sounds yet. Add them in Audio library (purpose: Sound Effect).</p>
      )}
      {editing && (
        <EditAssignmentModal assignment={editing} onSave={updateAssignment} onClose={() => setEditing(null)} />
      )}
    </section>
  )
}

/* ---------- Display ---------- */

function DisplaySection() {
  const { theme, accent } = useGame()
  const themes: { id: Theme; label: string; note: string; icon: React.ReactNode }[] = [
    { id: 'night', label: 'Night', note: 'Dark, for evening games and indoors', icon: <MoonIcon size={20} /> },
    { id: 'day', label: 'Day', note: 'Light and high-contrast, for direct sun', icon: <SunIcon size={20} /> }
  ]
  return (
    <section className="setup-card" aria-labelledby="display-h">
      <div className="setup-card-header">
        <div>
          <h2 id="display-h">Display</h2>
          <p className="muted">You can also switch day/night from the sun/moon button in Game mode.</p>
        </div>
      </div>
      <h3 className="setup-sub">Theme</h3>
      <div className="theme-options" role="radiogroup" aria-label="Theme">
        {themes.map(t => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={theme === t.id}
            className={`theme-option ${theme === t.id ? 'active' : ''}`}
            onClick={() => updateGame({ theme: t.id })}
          >
            {t.icon}
            <span>
              <strong>{t.label}</strong>
              <span className="muted">{t.note}</span>
            </span>
          </button>
        ))}
      </div>
      <h3 className="setup-sub">School color</h3>
      <div className="swatches" role="radiogroup" aria-label="School color">
        {SCHOOL_COLORS.map(c => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={accent.toLowerCase() === c.toLowerCase()}
            aria-label={`School color ${c}`}
            className={`swatch ${accent.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
            style={{ background: c }}
            onClick={() => updateGame({ accent: c })}
          >
            {accent.toLowerCase() === c.toLowerCase() && <CheckIcon size={20} />}
          </button>
        ))}
      </div>
      <p className="muted">Used for selected tabs and main buttons. Every color here keeps white text readable.</p>
    </section>
  )
}

/* ---------- Setup mode ---------- */

export default function SetupView({ onDone }: { onDone: () => void }) {
  const game = useGame()
  const [section, setSection] = useState<Section>('lineup')

  return (
    <div className="setup-view mode-page">
      <header className="mode-header">
        <div className="mode-header-text">
          <span className="eyebrow setup-eyebrow">Setup mode · unlocked</span>
          <h1 className="mode-title">Lineup &amp; sounds</h1>
        </div>
        <button type="button" className="btn-primary done-btn" onClick={onDone}>
          Done · Game mode
          <ArrowRightIcon size={18} />
        </button>
      </header>

      <div className="game-day-row">
        <div className="seg" role="group" aria-label="Team for today's game">
          {TEAMS.map(t => (
            <button key={t} type="button" className={game.team === t ? 'active' : ''} aria-pressed={game.team === t} onClick={() => updateGame({ team: t })}>
              {t}
            </button>
          ))}
        </div>
        <label className="opponent-field">
          <span className="muted">Today’s opponent</span>
          <input
            className="input"
            value={game.opponent}
            onChange={e => updateGame({ opponent: e.target.value })}
            placeholder="e.g. Lincoln"
          />
        </label>
      </div>

      <nav className="setup-tabs" aria-label="Setup sections">
        {SECTIONS.map(s => (
          <button
            key={s.id}
            type="button"
            className={section === s.id ? 'active' : ''}
            aria-current={section === s.id ? 'page' : undefined}
            onClick={() => setSection(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <div className="setup-body">
        {section === 'lineup' && <LineupSection team={game.team} />}
        {section === 'roster' && <ManageView section="players" />}
        {section === 'pads' && <PadsSection />}
        {section === 'audio' && <ManageView section="audio" />}
        {section === 'playlists' && <PlaylistsView />}
        {section === 'display' && <DisplaySection />}
      </div>
    </div>
  )
}
