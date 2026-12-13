import { useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import type { Player, TeamType } from '../types'
import Sheet from './Sheet'
import { MusicIcon, PlusIcon, TrashIcon } from './Icons'

const TEAMS: TeamType[] = ['Varsity', 'JV Blue', 'JV Gold']
const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')
const secs = (a: { startTime: number; endTime: number }) => `${Math.round(a.endTime - a.startTime)}s`

/**
 * Everything about one player in one place: name, number, team, walk-up and pitcher entrance.
 * With no player it adds a new one to the given team.
 */
export default function PlayerSheet({
  player,
  team,
  onClose,
  onAdded,
  onChooseSong
}: {
  player: Player | null
  team: TeamType
  onClose: () => void
  /** A new player was added: show their sheet so songs can be added right away */
  onAdded: (playerId: string) => void
  /** Pick or change this player's walk-up or pitcher entrance song */
  onChooseSong: (playerId: string, purpose: 'Player Music' | 'Pitcher Entrance') => void
}) {
  const { assignments, addPlayer, updatePlayer, removePlayer, removeAssignment } = useAppData()
  const [name, setName] = useState(player?.name ?? '')
  const [number, setNumber] = useState(player?.number ?? '')
  const [playerTeam, setPlayerTeam] = useState<TeamType>(player?.team ?? team)

  const isNew = !player
  const dirty = isNew
    ? name.trim() !== '' || number.trim() !== ''
    : name !== player.name || number !== player.number || playerTeam !== player.team
  const walkup = player && assignments.find(a => a.purpose === 'Player Music' && a.player === player.id)
  const entrance = player && assignments.find(a => a.purpose === 'Pitcher Entrance' && a.player === player.id)

  const save = () => {
    if (isNew) {
      onAdded(addPlayer(name.trim(), number.trim(), playerTeam))
      return
    }
    if (dirty) updatePlayer(player, name.trim(), number.trim(), playerTeam)
    onClose()
  }

  const title = isNew ? 'Add player' : `${player.number ? `#${player.number} ` : ''}${player.name || 'Player'}`

  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary grow" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary grow"
            onClick={save}
            disabled={isNew ? !name.trim() && !number.trim() : !dirty}
          >
            {isNew ? 'Add player' : dirty ? 'Save changes' : 'Saved'}
          </button>
        </>
      }
    >
      <form
        className="sheet-fields"
        onSubmit={e => {
          e.preventDefault()
          if (isNew ? name.trim() || number.trim() : dirty) save()
        }}
      >
        <label className="narrow">
          <span className="sheet-label">Number</span>
          <input
            className="input"
            inputMode="numeric"
            value={number}
            onChange={e => setNumber(e.target.value)}
            maxLength={3}
            autoComplete="off"
          />
        </label>
        <label>
          <span className="sheet-label">Name</span>
          <input className="input" value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
        </label>
        <label>
          <span className="sheet-label">Team</span>
          <select className="input" value={playerTeam} onChange={e => setPlayerTeam(e.target.value as TeamType)}>
            {TEAMS.map(t => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <button type="submit" hidden />
      </form>

      {player && playerTeam !== player.team && (
        <p className="muted">Moving to {playerTeam} takes {player.name || 'this player'} out of the {player.team} lineup.</p>
      )}

      {isNew ? (
        <p className="muted">New players start on the bench. You can add their walk-up song next.</p>
      ) : (
        <>
          {(['Player Music', 'Pitcher Entrance'] as const).map(purpose => {
            const a = purpose === 'Player Music' ? walkup : entrance
            const label = purpose === 'Player Music' ? 'Walk-up' : 'Pitcher entrance'
            return (
              <div key={purpose}>
                <span className="sheet-label">{label}</span>
                <div className="sheet-sound-row">
                  <span className="sound-name">
                    {a ? (
                      <>
                        <MusicIcon size={16} />
                        {stripExt(a.fileName)}
                        <span className="muted">· {secs(a)}</span>
                      </>
                    ) : (
                      <span className="muted">
                        {purpose === 'Player Music' ? 'No walk-up song' : 'None · only needed if they pitch'}
                      </span>
                    )}
                  </span>
                  <button type="button" className="btn-secondary btn-small" onClick={() => onChooseSong(player.id, purpose)}>
                    {a ? 'Change or trim' : (
                      <>
                        <PlusIcon size={14} /> Add
                      </>
                    )}
                  </button>
                  {a && (
                    <button
                      type="button"
                      className="btn-icon-danger"
                      onClick={() => removeAssignment(a, { undoable: true })}
                      aria-label={`Remove ${label.toLowerCase()}`}
                    >
                      <TrashIcon size={18} />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
          <button
            type="button"
            className="btn-danger-outline sheet-danger"
            onClick={() => {
              removePlayer(player)
              onClose()
            }}
          >
            <TrashIcon size={16} /> Delete player
          </button>
        </>
      )}
    </Sheet>
  )
}
