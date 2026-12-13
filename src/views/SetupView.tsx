import { useEffect, useState } from 'react'
import { useAppData } from '../context/AppDataContext'
import { useGame, updateGame } from '../lib/gameSettings'
import { useSafetyStatus, backupIsDue } from '../lib/backup'
import { useGameDayChecks } from '../lib/gameDay'
import type { TeamType } from '../types'
import TeamTab from './setup/TeamTab'
import SoundsTab from './setup/SoundsTab'
import GameDayTab from './setup/GameDayTab'
import { AlertIcon, ArrowRightIcon, ChecklistIcon, ChevronDownIcon, MusicIcon, UsersIcon } from '../components/Icons'
import './PlaylistsView.css'
import './SetupView.css'

const TEAMS: TeamType[] = ['Varsity', 'JV Blue', 'JV Gold']
type Tab = 'team' | 'sounds' | 'gameday'
export type SetupTab = Tab
export default function SetupView({ onDone, initialTab = 'team' }: { onDone: () => void; initialTab?: Tab }) {
  const game = useGame()
  const [tab, setTab] = useState<Tab>(initialTab)
  const { assignments } = useAppData()
  const safety = useSafetyStatus()
  const checks = useGameDayChecks(game.team)
  const todo = checks.filter(c => !c.ok).length
  const remindBackup = tab !== 'gameday' && assignments.length > 0 && backupIsDue(safety)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  const tabs: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'team', label: 'Team', icon: <UsersIcon size={18} /> },
    { id: 'sounds', label: 'Sounds', icon: <MusicIcon size={18} /> },
    { id: 'gameday', label: 'Game day', icon: <ChecklistIcon size={18} />, badge: todo }
  ]

  return (
    <div className="setup-view mode-page">
      <header className="mode-header">
        <div className="mode-header-text">
          <span className="eyebrow setup-eyebrow">Setup · unlocked</span>
          <label className="team-picker">
            <span className="sr-only">Team</span>
            <select value={game.team} onChange={e => updateGame({ team: e.target.value as TeamType })}>
              {TEAMS.map(t => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <span className="team-picker-face" aria-hidden="true">
              <span className="mode-title">{game.team}</span>
              <ChevronDownIcon size={20} />
            </span>
          </label>
        </div>
        <button type="button" className="btn-primary done-btn" onClick={onDone}>
          Done · Game mode
          <ArrowRightIcon size={18} />
        </button>
      </header>

      {remindBackup && (
        <div className="backup-reminder" role="note">
          <span>
            <AlertIcon size={18} />
            {safety.lastBackup == null
              ? 'Your songs and setup aren’t backed up yet.'
              : 'It’s been a while since your last backup.'}
          </span>
          <button type="button" className="btn-secondary btn-small" onClick={() => setTab('gameday')}>
            Back up
          </button>
        </div>
      )}

      <nav className="setup-tabs" aria-label="Setup sections">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'active' : ''}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.icon}
            <span>{t.label}</span>
            {t.badge ? (
              <span className="tab-badge" aria-label={`${t.badge} to check`}>
                {t.badge}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      <div className="setup-body">
        {tab === 'team' && <TeamTab team={game.team} />}
        {tab === 'sounds' && <SoundsTab />}
        {tab === 'gameday' && <GameDayTab team={game.team} onGo={t => setTab(t)} />}
      </div>
    </div>
  )
}
