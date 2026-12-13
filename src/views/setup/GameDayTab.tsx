import { useRef } from 'react'
import { useAppData } from '../../context/AppDataContext'
import { useGame, updateGame, SCHOOL_COLORS, textOn, type Theme } from '../../lib/gameSettings'
import { useLevelingStatus } from '../../lib/leveling'
import { requestPersistentStorage } from '../../lib/backup'
import { useGameDayChecks, type CheckAction } from '../../lib/gameDay'
import { clearAllAudioFiles } from '../../lib/audioStorage'
import { clearBlobCache, stop } from '../../lib/audioService'
import BackupCard from '../../components/BackupCard'
import { AlertIcon, CheckIcon, MoonIcon, SunIcon } from '../../components/Icons'
import type { TeamType } from '../../types'

const COLOR_NAMES: Record<string, string> = {
  '#2F6FD6': 'Blue',
  '#B3261E': 'Red',
  '#1F7A3A': 'Green',
  '#6B3FA0': 'Purple',
  '#C2410C': 'Orange',
  '#0F766E': 'Teal',
  '#C9A227': 'Gold'
}

function DisplaySection() {
  const { theme, accent, leveling } = useGame()
  const level = useLevelingStatus()
  const themes: { id: Theme; label: string; note: string; icon: React.ReactNode }[] = [
    { id: 'night', label: 'Night', note: 'Dark, for evening games and indoors', icon: <MoonIcon size={20} /> },
    { id: 'day', label: 'Day', note: 'Light and high-contrast, for direct sun', icon: <SunIcon size={20} /> }
  ]
  return (
    <section className="setup-card" aria-labelledby="display-h">
      <div className="setup-card-header">
        <div>
          <h2 id="display-h">Look &amp; sound</h2>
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
            aria-label={`School color: ${COLOR_NAMES[c] ?? c}`}
            className={`swatch ${accent.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
            style={{ background: c, color: textOn(c) }}
            onClick={() => updateGame({ accent: c })}
          >
            {accent.toLowerCase() === c.toLowerCase() && <CheckIcon size={20} />}
          </button>
        ))}
      </div>
      <p className="muted">Used for selected tabs and main buttons. Light colors like gold get dark text so it stays readable.</p>

      <h3 className="setup-sub">Volume leveling</h3>
      <button
        type="button"
        role="switch"
        aria-checked={leveling}
        className={`switch-row ${leveling ? 'on' : ''}`}
        onClick={() => updateGame({ leveling: !leveling })}
      >
        <span className="switch-text">
          <strong>Play every clip at about the same loudness</strong>
          <span className="muted">
            Loud songs are turned down and quiet ones turned up, never enough to distort. Each clip is measured
            between its start and end.
          </span>
        </span>
        <span className="switch" aria-hidden="true">
          <span className="switch-knob" />
        </span>
      </button>
      {leveling && level.total > 0 && (
        <p className="muted level-status" role="status">
          {level.measured < level.total
            ? `Measuring clips… ${level.measured} of ${level.total}. This pauses while anything is playing.`
            : `All ${level.total} clips measured.`}
        </p>
      )}
    </section>
  )
}

/** Setup → Game day: what to check before first pitch, backup, and how the app looks. */
export default function GameDayTab({ team, onGo }: { team: TeamType; onGo: (tab: 'team' | 'sounds') => void }) {
  const checks = useGameDayChecks(team)
  const todo = checks.filter(c => !c.ok).length
  const { assignments, removeAssignment, importConfiguration } = useAppData()
  const jsonInput = useRef<HTMLInputElement>(null)

  const act = (does: CheckAction) => {
    if (does === 'retry-storage') requestPersistentStorage()
    else if (does === 'back-up') document.getElementById('backup')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else onGo(does)
  }

  const eraseAll = async () => {
    if (
      !confirm(
        'Delete every song and sound on this device? Players and lineups stay. This can’t be undone unless you have a backup.'
      )
    )
      return
    stop(true)
    for (const a of assignments) removeAssignment(a)
    clearBlobCache()
    await clearAllAudioFiles()
  }

  return (
    <div className="setup-stack">
      <section className="setup-card" aria-labelledby="check-h">
        <div className="setup-card-header">
          <div>
            <h2 id="check-h">Ready for first pitch?</h2>
            <p className="muted">{todo === 0 ? 'Everything checks out.' : `${todo} thing${todo === 1 ? '' : 's'} to look at`}</p>
          </div>
        </div>
        <ul className="check-list">
          {checks.map(c => (
            <li key={c.id} className={`check-row ${c.info ? 'info' : c.ok ? 'ok' : 'warn'}`}>
              <span className="check-dot" aria-hidden="true">
                {c.info ? 'i' : c.ok ? <CheckIcon size={16} /> : <AlertIcon size={16} />}
              </span>
              <span className="check-text">
                <strong>
                  <span className="sr-only">{c.info ? 'Note: ' : c.ok ? 'Done: ' : 'Needs attention: '}</span>
                  {c.title}
                </strong>
                {c.detail && <span className="check-detail">{c.detail}</span>}
              </span>
              {c.action && (
                <button type="button" className="check-action" onClick={() => act(c.action!.does)}>
                  {c.action.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <BackupCard />

      <DisplaySection />

      <section className="setup-card danger-card" aria-labelledby="danger-h">
        <div className="danger-row">
          <div>
            <h2 id="danger-h" className="danger-title">Older settings file</h2>
            <p className="muted">Load a .json settings file saved by an earlier version (players, sounds and playlists, no songs).</p>
          </div>
          <button type="button" className="btn-secondary" onClick={() => jsonInput.current?.click()}>
            Load .json file…
          </button>
          <input
            ref={jsonInput}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (!confirm('Replace your players, sounds and playlists with the ones in this file? Songs already on this device stay.')) return
              file.text().then(text => {
                try {
                  importConfiguration(text)
                } catch {
                  alert('That file isn’t a Stadium Sounds settings file.')
                }
              })
            }}
          />
        </div>
        <div className="danger-row">
          <div>
            <h2 className="danger-title danger">Delete all songs</h2>
            <p className="muted">Removes every song file and sound from this device. Players and lineups stay. Back up first.</p>
          </div>
          <button type="button" className="btn-danger-outline" onClick={eraseAll}>
            Delete all songs…
          </button>
        </div>
      </section>
    </div>
  )
}
