// Game-day settings and in-game progress, saved on this device (localStorage) so a
// reload mid-game comes back to the same half-inning, batter and pitcher.
import { useSyncExternalStore } from 'react'
import type { TeamType } from '../types'
import type { LineupSize } from './lineup'

export type Theme = 'night' | 'day'
/** Which part of the game Game mode is showing (stored as `half` for older saved settings) */
export type Half = 'prepost' | 'batting' | 'fielding'

export interface GameState {
  team: TeamType
  theme: Theme
  /** School color, used for selected tabs and main buttons */
  accent: string
  half: Half
  /** 9 batters, or 10 with a DH / extra hitter */
  lineupSize: Record<TeamType, LineupSize>
  /** Index into each team's batting order */
  batterIndex: Record<TeamType, number>
  /** This game's lineup after substitutions (player ids). Not set = the saved lineup. */
  subs: Partial<Record<TeamType, string[]>>
  /** Local date (YYYY-MM-DD) of the current game; a new day starts a new game */
  gameDay: string
  /** Volume leveling: play every clip at about the same loudness */
  leveling: boolean
  /** Move to the next batter by itself when a walk-up ends or is faded out */
  autoAdvance: boolean
}

export const SCHOOL_COLORS = ['#2F6FD6', '#B3261E', '#1F7A3A', '#6B3FA0', '#C2410C', '#0F766E', '#C9A227']

const KEY = 'stadium-sounds-game'

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const DEFAULTS: GameState = {
  team: 'Varsity',
  theme: 'night',
  accent: SCHOOL_COLORS[0],
  half: 'batting',
  lineupSize: { Varsity: 9, 'JV Blue': 9, 'JV Gold': 9 },
  batterIndex: { Varsity: 0, 'JV Blue': 0, 'JV Gold': 0 },
  subs: {},
  gameDay: today(),
  leveling: true,
  autoAdvance: false
}

/** What a new game resets: substitutions, leadoff batter, batting first. Settings stay. */
const NEW_GAME: Pick<GameState, 'subs' | 'batterIndex' | 'half'> = {
  subs: {},
  batterIndex: { Varsity: 0, 'JV Blue': 0, 'JV Gold': 0 },
  half: 'batting'
}

function load(): GameState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULTS
    const parsed = JSON.parse(raw) as Partial<GameState> & Record<string, unknown>
    // Settings from earlier versions that no longer exist
    delete parsed.opponent
    delete parsed.inning
    delete parsed.pitcherId
    const loaded: GameState = {
      ...DEFAULTS,
      ...parsed,
      lineupSize: { ...DEFAULTS.lineupSize, ...(parsed.lineupSize ?? {}) },
      batterIndex: { ...DEFAULTS.batterIndex, ...(parsed.batterIndex ?? {}) },
      subs: { ...(parsed.subs ?? {}) }
    }
    // First time the app opens on a new day = a new game: substitutions reset
    if (loaded.gameDay !== today()) return { ...loaded, ...NEW_GAME, gameDay: today() }
    return loaded
  } catch {
    return DEFAULTS
  }
}

let state: GameState = load()
const listeners = new Set<() => void>()

export function updateGame(change: Partial<GameState> | ((s: GameState) => Partial<GameState>)) {
  const patch = typeof change === 'function' ? change(state) : change
  state = { ...state, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* private mode or storage full: keep working in memory */
  }
  listeners.forEach(l => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Start a new game: undo substitutions, back to the leadoff batter. */
export function startNewGame() {
  updateGame({ ...NEW_GAME, gameDay: today() })
}

/** Current settings outside React (e.g. in the audio engine). */
export function getGame(): GameState {
  return state
}

export function useGame(): GameState {
  return useSyncExternalStore(subscribe, () => state)
}

/** Black or white text, whichever reads better on the given background color. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#FFFFFF'
  const n = parseInt(m[1], 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  // contrast with white vs. with near-black
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.06) ? '#FFFFFF' : '#0A0E13'
}
