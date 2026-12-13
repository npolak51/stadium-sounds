import { useState } from 'react'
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
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useAppData } from '../../context/AppDataContext'
import { useGame, updateGame, startNewGame } from '../../lib/gameSettings'
import { savedLineup, currentLineup, benchOf, walkupFor, type LineupSize } from '../../lib/lineup'
import type { AudioAssignment, Player, TeamType } from '../../types'
import ClipEditor from '../../components/ClipEditor'
import SoundSheet from '../../components/SoundSheet'
import PlayerSheet from '../../components/PlayerSheet'
import Sheet from '../../components/Sheet'
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon, GripIcon, MusicIcon, PlusIcon, SwapIcon } from '../../components/Icons'

const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')

type SongPick = { playerId: string; purpose: 'Player Music' | 'Pitcher Entrance' }

/** "P": this player has a pitcher entrance, so they're in the Fielding grid */
function PitcherMark({ show }: { show: boolean }) {
  if (!show) return <span className="pitch-mark" aria-hidden="true" />
  return (
    <span className="pitch-mark on" title="Has a pitcher entrance">
      P<span className="sr-only"> · has a pitcher entrance</span>
    </span>
  )
}

function WalkupChip({
  walkup,
  open,
  onToggle,
  onAdd
}: {
  walkup: AudioAssignment | undefined
  open?: boolean
  onToggle?: () => void
  onAdd: () => void
}) {
  if (!walkup) {
    return (
      <button type="button" className="song-chip song-chip-empty" onClick={onAdd}>
        <PlusIcon size={14} />
        Add walk-up
      </button>
    )
  }
  return (
    <button type="button" className="song-chip" onClick={onToggle} aria-expanded={onToggle ? open : undefined}>
      <MusicIcon size={14} />
      <span className="song-chip-name">{stripExt(walkup.fileName)}</span>
      <span className="muted">{Math.round(walkup.endTime - walkup.startTime)}s</span>
      {onToggle && <ChevronDownIcon size={16} className={open ? 'flip' : ''} />}
    </button>
  )
}

function LineupRow({
  index,
  player,
  walkup,
  pitcher,
  open,
  onToggle,
  onAddSong,
  onEdit,
  onBench,
  children
}: {
  index: number
  player: Player
  walkup: AudioAssignment | undefined
  pitcher: boolean
  open: boolean
  onToggle: () => void
  onAddSong: () => void
  onEdit: () => void
  onBench: () => void
  children?: React.ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: player.id })
  return (
    <li
      ref={setNodeRef}
      className={`lineup-row ${open ? 'open' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="lineup-row-main">
        <span className="lineup-handle" {...attributes} {...listeners} aria-label={`Drag to reorder ${player.name}`}>
          <GripIcon size={18} />
        </span>
        <span className="lineup-order">{index + 1}</span>
        <button type="button" className="player-btn" onClick={onEdit} aria-label={`Edit ${player.name || 'player'}`}>
          <span className="jersey-badge">{player.number || '–'}</span>
          <span className="lineup-name">{player.name || 'Unnamed player'}</span>
        </button>
        <WalkupChip walkup={walkup} open={open} onToggle={onToggle} onAdd={onAddSong} />
        <PitcherMark show={pitcher} />
        <button type="button" className="bench-btn" onClick={onBench} aria-label={`Move ${player.name || 'player'} to the bench`}>
          <ArrowDownIcon size={14} />
          <span className="bench-btn-label">Bench</span>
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

/** Setup → Team: one team's players, its batting order and its bench. */
export default function TeamTab({ team }: { team: TeamType }) {
  const { players, assignments, updateAssignment, addPlayer, setLineup } = useAppData()
  const game = useGame()
  const size = game.lineupSize[team]
  const [openId, setOpenId] = useState<string | null>(null)
  const [songPick, setSongPick] = useState<SongPick | null>(null)
  const [swapFor, setSwapFor] = useState<Player | null>(null)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [newGameNote, setNewGameNote] = useState(false)
  /** Player shown in the player sheet; 'new' adds one */
  const [sheetFor, setSheetFor] = useState<string | 'new' | null>(null)

  const lineup = savedLineup(players, assignments, team, size)
  const bench = benchOf(players, team, lineup)
  const inGame = currentLineup(lineup, game.subs[team], players, team)
  const subsActive = inGame.some((id, i) => id !== lineup[i])
  const byId = (id: string) => players.find(p => p.id === id)
  const teamPlayers = players.filter(p => p.team === team)
  const hasEntrance = (id: string) => assignments.some(a => a.purpose === 'Pitcher Entrance' && a.player === id)
  const withWalkup = teamPlayers.filter(p => walkupFor(assignments, p.id)).length
  const missing = teamPlayers.length - withWalkup

  // Saving a lineup change here replaces this game's substitutions for the team
  const save = (ids: string[]) => {
    setLineup(team, ids)
    if (game.subs[team]) updateGame(s => ({ subs: { ...s.subs, [team]: undefined } }))
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = lineup.indexOf(active.id as string)
    const to = lineup.indexOf(over.id as string)
    if (from < 0 || to < 0) return
    save(arrayMove(lineup, from, to))
  }

  const setSize = (next: LineupSize) => {
    updateGame(s => ({ lineupSize: { ...s.lineupSize, [team]: next } }))
    if (lineup.length > next) save(lineup.slice(0, next))
  }

  const parsed = parseRoster(pasteText)
  const sheetPlayer = sheetFor && sheetFor !== 'new' ? byId(sheetFor) : null

  return (
    <div className="setup-stack">
      <div className="team-summary">
        <span className="team-summary-text">
          {teamPlayers.length === 0 ? (
            `No ${team} players yet`
          ) : (
            <>
              {teamPlayers.length} player{teamPlayers.length === 1 ? '' : 's'} · {withWalkup} with walk-ups
              {missing > 0 && <strong className="needs"> · {missing} need{missing === 1 ? 's' : ''} one</strong>}
            </>
          )}
        </span>
        <button type="button" className="btn-secondary" onClick={() => setPasteOpen(true)}>
          Paste roster
        </button>
        <button type="button" className="btn-primary" onClick={() => setSheetFor('new')}>
          <PlusIcon size={16} /> Add player
        </button>
      </div>

      <div className="new-game-bar">
        <div className="new-game-text">
          {subsActive ? (
            <>
              <strong>Substitutions are in effect for this game.</strong>
              <span className="muted">They reset automatically when the app opens on a new day, or now:</span>
            </>
          ) : (
            <span className="muted">Substitutions made in Game mode reset automatically when the app opens on a new day.</span>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            startNewGame()
            setNewGameNote(true)
            window.setTimeout(() => setNewGameNote(false), 2500)
          }}
        >
          Start new game
        </button>
        {newGameNote && (
          <span className="new-game-done" role="status">
            <CheckIcon size={16} /> Lineup reset · leadoff is up
          </span>
        )}
      </div>

      <section className="setup-card" aria-labelledby="lineup-h">
        <div className="setup-card-header">
          <div>
            <h2 id="lineup-h">
              Lineup · {lineup.length}
              {lineup.length < size ? ` of ${size}` : ''}
            </h2>
            <p className="muted">Drag to reorder · tap a name to edit the player · tap a song to trim it</p>
          </div>
          <div className="seg seg-small" role="group" aria-label="Lineup size">
            <button type="button" className={size === 9 ? 'active' : ''} aria-pressed={size === 9} onClick={() => setSize(9)}>
              9 batters
            </button>
            <button type="button" className={size === 10 ? 'active' : ''} aria-pressed={size === 10} onClick={() => setSize(10)}>
              10 · DH
            </button>
          </div>
        </div>

        {lineup.length > 0 ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={lineup} strategy={verticalListSortingStrategy}>
              <ol className="lineup-list">
                {lineup.map((id, i) => {
                  const p = byId(id)
                  if (!p) return null
                  const w = walkupFor(assignments, id)
                  return (
                    <LineupRow
                      key={id}
                      index={i}
                      player={p}
                      walkup={w}
                      pitcher={hasEntrance(id)}
                      open={!!w && openId === id}
                      onToggle={() => setOpenId(openId === id ? null : id)}
                      onAddSong={() => setSongPick({ playerId: id, purpose: 'Player Music' })}
                      onEdit={() => setSheetFor(id)}
                      onBench={() => save(lineup.filter(x => x !== id))}
                    >
                      {w && (
                        <ClipEditor
                          key={`${w.id}-${w.filePath}`}
                          assignment={w}
                          onSave={updateAssignment}
                          onReplace={() => setSongPick({ playerId: id, purpose: 'Player Music' })}
                        />
                      )}
                    </LineupRow>
                  )
                })}
              </ol>
            </SortableContext>
          </DndContext>
        ) : (
          <p className="empty-hint">
            {teamPlayers.length === 0
              ? `Add ${team} players with Add player or Paste roster, then put nine of them in the lineup.`
              : `Nobody in the ${team} lineup yet. Add players from the bench below.`}
          </p>
        )}
        {lineup.length < size && bench.length > 0 && (
          <p className="muted lineup-open">
            {size - lineup.length} open spot{size - lineup.length === 1 ? '' : 's'} · add players from the bench
          </p>
        )}
      </section>

      <section className="setup-card bench-card" aria-labelledby="bench-h">
        <div className="setup-card-header">
          <div>
            <h2 id="bench-h">Bench · {bench.length}</h2>
            <p className="muted">
              {lineup.length < size ? 'Sorted by number · add a player to the lineup, or swap one in' : 'Sorted by number · swap a player in for a starter'}
            </p>
          </div>
        </div>
        {bench.length > 0 ? (
          <ul className="bench-list">
            {bench.map(p => (
              <li key={p.id}>
                <button type="button" className="player-btn" onClick={() => setSheetFor(p.id)} aria-label={`Edit ${p.name || 'player'}`}>
                  <span className="jersey-badge">{p.number || '–'}</span>
                  <span className="lineup-name">{p.name || 'Unnamed player'}</span>
                </button>
                <WalkupChip
                  walkup={walkupFor(assignments, p.id)}
                  onToggle={() => setSongPick({ playerId: p.id, purpose: 'Player Music' })}
                  onAdd={() => setSongPick({ playerId: p.id, purpose: 'Player Music' })}
                />
                <PitcherMark show={hasEntrance(p.id)} />
                {lineup.length < size ? (
                  <button
                    type="button"
                    className="bench-btn"
                    onClick={() => save([...lineup, p.id])}
                    aria-label={`Add ${p.name || 'player'} to the lineup`}
                  >
                    <ArrowUpIcon size={14} />
                    <span className="bench-btn-label">Lineup</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bench-btn"
                    onClick={() => setSwapFor(p)}
                    aria-label={`Swap ${p.name || 'player'} in for a starter`}
                  >
                    <SwapIcon size={14} />
                    <span className="bench-btn-label">Swap in</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-hint">
            {teamPlayers.length === 0 ? 'Players you add start here.' : `Everyone on ${team} is in the lineup.`}
          </p>
        )}
      </section>

      <p className="muted pitch-note">
        <span className="pitch-mark on" aria-hidden="true">
          P
        </span>
        Has a pitcher entrance, so they show in the Fielding grid whether or not they’re in the lineup.
      </p>

      {sheetFor && (
        <PlayerSheet
          key={sheetFor}
          player={sheetPlayer ?? null}
          team={team}
          onClose={() => setSheetFor(null)}
          onAdded={id => setSheetFor(id)}
          onChooseSong={(playerId, purpose) => setSongPick({ playerId, purpose })}
        />
      )}

      {swapFor && (
        <Sheet title={`Swap in #${swapFor.number} ${swapFor.name}`} onClose={() => setSwapFor(null)}>
          <p className="muted">Pick who comes out. They move to the bench and {swapFor.name || 'the new player'} takes that spot.</p>
          <div className="swap-list">
            {lineup.map((id, i) => {
              const p = byId(id)
              return (
                <button
                  key={id}
                  type="button"
                  className="swap-option"
                  onClick={() => {
                    const next = [...lineup]
                    next[i] = swapFor.id
                    save(next)
                    setSwapFor(null)
                  }}
                >
                  <span className="lineup-order">{i + 1}</span>
                  <span className="jersey-badge">{p?.number || '–'}</span>
                  <span className="lineup-name">{p?.name || 'Unnamed player'}</span>
                </button>
              )
            })}
          </div>
        </Sheet>
      )}

      {songPick && (
        <SoundSheet
          start={(() => {
            const existing = assignments.find(a => a.purpose === songPick.purpose && a.player === songPick.playerId)
            return existing ? { assignment: existing } : { purpose: songPick.purpose, playerId: songPick.playerId }
          })()}
          onClose={() => setSongPick(null)}
        />
      )}

      {pasteOpen && (
        <Sheet
          title={`Paste roster · ${team}`}
          onClose={() => setPasteOpen(false)}
          footer={
            <>
              <button type="button" className="btn-secondary grow" onClick={() => setPasteOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary grow"
                disabled={parsed.length === 0}
                onClick={() => {
                  parsed.forEach(p => addPlayer(p.name, p.number, team))
                  setPasteText('')
                  setPasteOpen(false)
                }}
              >
                {parsed.length > 0 ? `Add ${parsed.length} player${parsed.length === 1 ? '' : 's'}` : 'Add players'}
              </button>
            </>
          }
        >
          <label>
            <span className="sheet-label">One player per line, like “12 Tyler Okafor”</span>
            <textarea
              className="input roster-textarea"
              rows={9}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              placeholder={'2 Marcus Bell\n7 Diego Ramirez\n12 Tyler Okafor'}
            />
          </label>
          <p className="muted">New players go on the {team} bench.</p>
        </Sheet>
      )}
    </div>
  )
}
