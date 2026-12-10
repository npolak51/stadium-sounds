// Game-day settings and in-game progress, saved on this device (localStorage) so a
// reload mid-game comes back to the same half-inning, batter and pitcher.
import { useSyncExternalStore } from 'react'
import type { TeamType } from '../types'

export type Theme = 'night' | 'day'
export type Half = 'batting' | 'fielding'

export interface GameState {
  team: TeamType
  opponent: string
  theme: Theme
  /** School color, used for selected tabs and main buttons */
  accent: string
  half: Half
  inning: number
  /** Index into each team's batting order */
  batterIndex: Record<TeamType, number>
  /** Pitcher Entrance assignment id of the pitcher on the mound, per team */
  pitcherId: Partial<Record<TeamType, string>>
}

export const SCHOOL_COLORS = ['#2F6FD6', '#B3261E', '#1F7A3A', '#6B3FA0', '#C2410C', '#0F766E']

const KEY = 'stadium-sounds-game'

const DEFAULTS: GameState = {
  team: 'Varsity',
  opponent: '',
  theme: 'night',
  accent: SCHOOL_COLORS[0],
  half: 'batting',
  inning: 1,
  batterIndex: { Varsity: 0, 'JV Blue': 0, 'JV Gold': 0 },
  pitcherId: {}
}

function load(): GameState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULTS
    const parsed = JSON.parse(raw) as Partial<GameState>
    return {
      ...DEFAULTS,
      ...parsed,
      batterIndex: { ...DEFAULTS.batterIndex, ...(parsed.batterIndex ?? {}) },
      pitcherId: { ...(parsed.pitcherId ?? {}) }
    }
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
