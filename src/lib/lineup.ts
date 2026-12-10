// The batting lineup: saved per team in Setup (Player.lineupSlot), plus any substitutions
// made during the current game (kept in game state and cleared when a new game starts).
import type { AudioAssignment, Player, TeamType } from '../types'

export type LineupSize = 9 | 10

/** The saved lineup for a team, as player ids in batting order. */
export function savedLineup(
  players: Player[],
  assignments: AudioAssignment[],
  team: TeamType,
  size: LineupSize
): string[] {
  const teamPlayers = players.filter(p => p.team === team)
  const slotted = teamPlayers
    .filter(p => p.lineupSlot != null)
    .sort((a, b) => (a.lineupSlot ?? 0) - (b.lineupSlot ?? 0))
  if (slotted.length) return slotted.slice(0, size).map(p => p.id)

  // Never set up yet: start from the walk-up song order, as earlier versions did
  const ids = new Set(teamPlayers.map(p => p.id))
  const order: string[] = []
  assignments
    .filter(a => a.purpose === 'Player Music' && a.player && ids.has(a.player))
    .sort((a, b) => (a.playerOrder ?? 0) - (b.playerOrder ?? 0))
    .forEach(a => {
      if (!order.includes(a.player!)) order.push(a.player!)
    })
  return order.slice(0, size)
}

/**
 * The lineup in use right now: the in-game version if substitutions were made and it still
 * matches the team's players, else the saved one.
 */
export function currentLineup(saved: string[], inGame: string[] | undefined, players: Player[], team: TeamType): string[] {
  if (!inGame || inGame.length === 0) return saved
  const valid = new Set(players.filter(p => p.team === team).map(p => p.id))
  if (inGame.some(id => !valid.has(id))) return saved
  return inGame
}

/** Everyone on the team who isn't in the given lineup, by jersey number. */
export function benchOf(players: Player[], team: TeamType, lineup: string[]): Player[] {
  const inLineup = new Set(lineup)
  return players
    .filter(p => p.team === team && !inLineup.has(p.id))
    .sort((a, b) => (parseInt(a.number) || 999) - (parseInt(b.number) || 999) || a.name.localeCompare(b.name))
}

export function walkupFor(assignments: AudioAssignment[], playerId: string | undefined): AudioAssignment | undefined {
  if (!playerId) return undefined
  return assignments.find(a => a.purpose === 'Player Music' && a.player === playerId)
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}
