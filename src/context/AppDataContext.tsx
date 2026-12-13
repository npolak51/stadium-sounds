import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  useRef
} from 'react'
import type { ReactNode } from 'react'
import type { Player, AudioAssignment, SavedPlaylist, AppConfiguration, TeamType } from '../types'
import * as db from '../lib/db'
import { offerUndo } from '../lib/undo'
import { getAudioDuration, resetSoundEffectSegmentResume } from '../lib/audioService'

interface AppDataContextValue {
  /** Saved data has finished loading from this device */
  loaded: boolean
  players: Player[]
  assignments: AudioAssignment[]
  savedPlaylists: SavedPlaylist[]
  /** Adds a player and returns their id */
  addPlayer: (name: string, number: string, team: TeamType) => string
  updatePlayer: (player: Player, name: string, number: string, team: TeamType) => void
  /** Deletes a player and their songs; offers Undo for a few seconds. */
  removePlayer: (player: Player) => void
  /** Save a team's lineup: these players bat in this order, everyone else on the team is on the bench. */
  setLineup: (team: TeamType, playerIdsInOrder: string[]) => void
  addAssignment: (assignment: AudioAssignment) => void
  updateAssignment: (assignment: AudioAssignment) => void
  /** Removes a sound. With undoable, shows "Deleted … · Undo" (use for deletes the user asked for). */
  removeAssignment: (assignment: AudioAssignment, options?: { undoable?: boolean }) => void
  reorderPlaylist: (from: number[], to: number) => void
  reorderPlayerMusic: (orderedAssignmentIds: string[]) => void
  reorderPads: (orderedAssignmentIds: string[]) => void
  normalizePlaylistOrder: () => void
  setPlaylistOrder: (assignment: AudioAssignment) => void
  saveCurrentPlaylist: (name: string) => void
  loadPlaylist: (playlist: SavedPlaylist) => Promise<void>
  updatePlaylist: (playlist: SavedPlaylist) => void
  /** Deletes a saved playlist; offers Undo for a few seconds. */
  deletePlaylist: (playlist: SavedPlaylist) => void
  addAssignmentsToPlaylist: (assignments: AudioAssignment[], playlistName: string) => void
  addAssignmentsToCurrentPlaylist: (assignments: AudioAssignment[]) => void
  getReferencedFilePaths: () => Set<string>
  exportConfiguration: () => string
  importConfiguration: (json: string) => void
}

const AppDataContext = createContext<AppDataContextValue | null>(null)

/** Puts an item back where it was (or at the end if the list got shorter). */
function insertAt<T>(list: T[], index: number, item: T): T[] {
  const next = [...list]
  next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, item)
  return next
}

/** Short name for a sound in the "Deleted … · Undo" message */
function soundLabel(a: AudioAssignment, players: Player[]): string {
  const who = players.find(p => p.id === a.player)?.name
  const song = a.fileName.replace(/\.[^/.]+$/, '')
  if (a.purpose === 'Player Music') return who ? `${who}\u2019s walk-up` : `walk-up \u201c${song}\u201d`
  if (a.purpose === 'Pitcher Entrance') return who ? `${who}\u2019s pitcher entrance` : `entrance \u201c${song}\u201d`
  if (a.purpose === 'Sound Effect') return `pad \u201c${a.soundEffectName || song}\u201d`
  return `\u201c${song}\u201d from the playlist`
}

function generateId() {
  return crypto.randomUUID()
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [players, setPlayers] = useState<Player[]>([])
  const [assignments, setAssignments] = useState<AudioAssignment[]>([])
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([])
  const initRef = useRef(false)
  const [loaded, setLoaded] = useState(false)
  /** Set once saved data has loaded: until then the empty starting state must not be saved over it */
  const loadedRef = useRef(false)
  // Latest data, so a delete can remember exactly what it removed (for Undo)
  const latest = useRef({ players, assignments, savedPlaylists })
  useEffect(() => {
    latest.current = { players, assignments, savedPlaylists }
  }, [players, assignments, savedPlaylists])

  const loadData = useCallback(async () => {
    const [p, a, pl] = await Promise.all([
      db.getAllPlayers(),
      db.getAllAssignments(),
      db.getAllPlaylists()
    ])
    const playersData = p.map(pr => ({ ...pr, team: pr.team ?? 'Varsity' }))
    const playerMap = new Map(playersData.map(pr => [pr.id, pr]))
    // Ensure Player Music and Pitcher Entrance assignments have playerOrder (migration for existing data)
    const teamOrderCount = new Map<string, number>()
    const assignmentsData = a.map(assignment => {
      const isPlayerAssignment = assignment.purpose === 'Player Music' || assignment.purpose === 'Pitcher Entrance'
      if (isPlayerAssignment && assignment.playerOrder == null && assignment.player) {
        const team = playerMap.get(assignment.player)?.team ?? 'Varsity'
        const order = teamOrderCount.get(team) ?? 0
        teamOrderCount.set(team, order + 1)
        return { ...assignment, playerOrder: order }
      }
      return assignment
    })
    setPlayers(playersData)
    setAssignments(assignmentsData)
    setSavedPlaylists(pl)
    loadedRef.current = true
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (initRef.current) return
    initRef.current = true
    loadData()
  }, [loadData])

  const persist = useCallback(async () => {
    await Promise.all([
      db.savePlayers(players),
      db.saveAssignments(assignments),
      db.savePlaylists(savedPlaylists)
    ])
  }, [players, assignments, savedPlaylists])

  useEffect(() => {
    // Saves every change once loaded, including deleting the last player or sound
    if (loadedRef.current) persist()
  }, [players, assignments, savedPlaylists, persist])

  const addPlayer = useCallback((name: string, number: string, team: TeamType = 'Varsity') => {
    const id = generateId()
    setPlayers(prev => [...prev, { id, name, number, team }])
    return id
  }, [])

  const updatePlayer = useCallback((player: Player, name: string, number: string, team: TeamType) => {
    setPlayers(prev =>
      prev.map(p => {
        if (p.id !== player.id) return p
        const next = { ...p, name, number, team }
        // Moving to another team takes the player out of this team's lineup
        if (team !== p.team) delete next.lineupSlot
        return next
      })
    )
  }, [])

  const setLineup = useCallback((team: TeamType, playerIdsInOrder: string[]) => {
    const slot = new Map(playerIdsInOrder.map((id, i) => [id, i]))
    setPlayers(prev =>
      prev.map(p => {
        if (p.team !== team) return p
        const s = slot.get(p.id)
        if (s === p.lineupSlot) return p
        const next = { ...p }
        if (s === undefined) delete next.lineupSlot
        else next.lineupSlot = s
        return next
      })
    )
  }, [])

  const removePlayer = useCallback((player: Player) => {
    const index = latest.current.players.findIndex(p => p.id === player.id)
    const theirSounds = latest.current.assignments.filter(a => a.player === player.id)
    setPlayers(prev => prev.filter(p => p.id !== player.id))
    setAssignments(prev =>
      prev.filter(a => !a.player || a.player !== player.id)
    )
    const label = [player.number && `#${player.number}`, player.name || 'player'].filter(Boolean).join(' ')
    offerUndo(`Deleted ${label}`, () => {
      setPlayers(prev => (prev.some(p => p.id === player.id) ? prev : insertAt(prev, index, player)))
      setAssignments(prev => [...prev, ...theirSounds.filter(a => !prev.some(x => x.id === a.id))])
    })
  }, [])

  const addAssignment = useCallback((assignment: AudioAssignment) => {
    setAssignments(prev => {
      let next = assignment
      const isPlayerMusic = assignment.purpose === 'Player Music' || assignment.purpose === 'Pitcher Entrance'
      if (isPlayerMusic && assignment.player) {
        const player = players.find(p => p.id === assignment.player)
        const team = player?.team ?? 'Varsity'
        const maxOrder = prev
          .filter(a => (a.purpose === 'Player Music' || a.purpose === 'Pitcher Entrance') && (players.find(p => p.id === a.player)?.team ?? 'Varsity') === team)
          .reduce((m, a) => Math.max(m, a.playerOrder ?? -1), -1)
        next = { ...assignment, playerOrder: maxOrder + 1 }
      }
      return [...prev, next]
    })
  }, [players])

  const updateAssignment = useCallback((assignment: AudioAssignment) => {
    setAssignments(prev =>
      prev.map(a => (a.id === assignment.id ? assignment : a))
    )
  }, [])

  const removeAssignment = useCallback((assignment: AudioAssignment, options?: { undoable?: boolean }) => {
    const index = latest.current.assignments.findIndex(a => a.id === assignment.id)
    resetSoundEffectSegmentResume(assignment.id)
    setAssignments(prev => prev.filter(a => a.id !== assignment.id))
    if (options?.undoable) {
      offerUndo(`Deleted ${soundLabel(assignment, latest.current.players)}`, () => {
        setAssignments(prev => (prev.some(a => a.id === assignment.id) ? prev : insertAt(prev, index, assignment)))
      })
    }
  }, [])

  const reorderPlaylist = useCallback((from: number[], to: number) => {
    setAssignments(prev => {
      const playlistItems = prev
        .filter(a => a.purpose === 'In-Game Playlist')
        .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))
      const [removed] = playlistItems.splice(from[0], 1)
      playlistItems.splice(to, 0, removed)
      const orderMap = new Map(playlistItems.map((item, i) => [item.id, i]))
      return prev.map(a => {
        const order = orderMap.get(a.id)
        return order !== undefined ? { ...a, playlistOrder: order } : a
      })
    })
  }, [])

  const reorderPlayerMusic = useCallback((orderedAssignmentIds: string[]) => {
    if (orderedAssignmentIds.length === 0) return
    setAssignments(prev => {
      const orderMap = new Map(orderedAssignmentIds.map((id, i) => [id, i]))
      return prev.map(a => {
        const order = orderMap.get(a.id)
        return order !== undefined ? { ...a, playerOrder: order } : a
      })
    })
  }, [])

  const reorderPads = useCallback((orderedAssignmentIds: string[]) => {
    if (orderedAssignmentIds.length === 0) return
    setAssignments(prev => {
      const orderMap = new Map(orderedAssignmentIds.map((id, i) => [id, i]))
      return prev.map(a => {
        const order = orderMap.get(a.id)
        return order !== undefined ? { ...a, padOrder: order } : a
      })
    })
  }, [])

  const normalizePlaylistOrder = useCallback(() => {
    setAssignments(prev => {
      const playlistItems = prev
        .filter(a => a.purpose === 'In-Game Playlist')
        .sort((a, b) => (a.playlistOrder ?? Infinity) - (b.playlistOrder ?? Infinity))
      const orderMap = new Map(playlistItems.map((item, i) => [item.id, i]))
      return prev.map(a => {
        const order = orderMap.get(a.id)
        return order !== undefined ? { ...a, playlistOrder: order } : a
      })
    })
  }, [])

  const setPlaylistOrder = useCallback((assignment: AudioAssignment) => {
    if (assignment.purpose !== 'In-Game Playlist') return
    setAssignments(prev => {
      const maxOrder = prev
        .filter(a => a.purpose === 'In-Game Playlist' && a.playlistOrder != null)
        .reduce((m, a) => Math.max(m, a.playlistOrder ?? 0), -1)
      return prev.map(a =>
        a.id === assignment.id ? { ...a, playlistOrder: maxOrder + 1 } : a
      )
    })
  }, [])

  const saveCurrentPlaylist = useCallback((name: string) => {
    const playlistItems = [...assignments]
      .filter(a => a.purpose === 'In-Game Playlist')
      .sort((a, b) => (a.playlistOrder ?? 0) - (b.playlistOrder ?? 0))
    const playlist: SavedPlaylist = {
      id: generateId(),
      name,
      assignments: playlistItems,
      createdAt: new Date().toISOString()
    }
    setSavedPlaylists(prev => [...prev, playlist])
  }, [assignments])

  const loadPlaylist = useCallback(async (playlist: SavedPlaylist) => {
    const withFullDuration = await Promise.all(
      playlist.assignments.map(async (a, i) => {
        const fileDuration = await getAudioDuration(a.filePath)
        const duration = Math.max(1, fileDuration ?? a.duration ?? 1)
        return {
          ...a,
          id: generateId(),
          playlistOrder: i,
          startTime: 0,
          endTime: duration,
          duration
        }
      })
    )
    setAssignments(prev => {
      const nonPlaylist = prev.filter(a => a.purpose !== 'In-Game Playlist')
      return [...nonPlaylist, ...withFullDuration]
    })
  }, [])

  const updatePlaylist = useCallback((playlist: SavedPlaylist) => {
    setSavedPlaylists(prev =>
      prev.map(p => (p.id === playlist.id ? playlist : p))
    )
  }, [])

  const deletePlaylist = useCallback((playlist: SavedPlaylist) => {
    const index = latest.current.savedPlaylists.findIndex(p => p.id === playlist.id)
    setSavedPlaylists(prev => prev.filter(p => p.id !== playlist.id))
    offerUndo(`Deleted playlist \u201c${playlist.name}\u201d`, () => {
      setSavedPlaylists(prev => (prev.some(p => p.id === playlist.id) ? prev : insertAt(prev, index, playlist)))
    })
  }, [])

  const addAssignmentsToPlaylist = useCallback(
    (newAssignments: AudioAssignment[], playlistName: string) => {
      const existing = savedPlaylists.find(p => p.name === playlistName)
      const maxOrder = existing
        ? Math.max(-1, ...existing.assignments.map(a => a.playlistOrder ?? 0))
        : -1
      const withOrder = newAssignments.map((a, i) => ({
        ...a,
        id: generateId(),
        playlistOrder: maxOrder + 1 + i
      }))
      if (existing) {
        setSavedPlaylists(prev =>
          prev.map(p =>
            p.name === playlistName
              ? { ...p, assignments: [...p.assignments, ...withOrder] }
              : p
          )
        )
      } else {
        setSavedPlaylists(prev => [
          ...prev,
          {
            id: generateId(),
            name: playlistName,
            assignments: withOrder,
            createdAt: new Date().toISOString()
          }
        ])
      }
    },
    [savedPlaylists]
  )

  const addAssignmentsToCurrentPlaylist = useCallback((newAssignments: AudioAssignment[]) => {
    setAssignments(prev => {
      const maxOrder = prev
        .filter(a => a.purpose === 'In-Game Playlist' && a.playlistOrder != null)
        .reduce((m, a) => Math.max(m, a.playlistOrder ?? 0), -1)
      const withOrder = newAssignments.map((a, i) => ({
        ...a,
        id: generateId(),
        purpose: 'In-Game Playlist' as const,
        playlistOrder: maxOrder + 1 + i
      }))
      return [...prev, ...withOrder]
    })
  }, [])

  const getReferencedFilePaths = useCallback(() => {
    return new Set(assignments.map(a => a.filePath))
  }, [assignments])

  const exportConfiguration = useCallback(() => {
    const config: AppConfiguration = {
      players,
      assignments,
      savedPlaylists,
      exportedAt: new Date().toISOString(),
      version: '1.1'
    }
    return JSON.stringify(config, null, 2)
  }, [players, assignments, savedPlaylists])

  const importConfiguration = useCallback((json: string) => {
    resetSoundEffectSegmentResume()
    const config: AppConfiguration = JSON.parse(json)
    const playersData = config.players.map(p => ({ ...p, id: p.id || generateId() }))
    const playerMap = new Map(playersData.map(pr => [pr.id, pr]))
    const teamOrderCount = new Map<string, number>()
    const assignmentsData = config.assignments.map(a => {
      const assignment = { ...a, id: a.id || generateId() }
      const isPlayerAssignment = assignment.purpose === 'Player Music' || assignment.purpose === 'Pitcher Entrance'
      if (isPlayerAssignment && assignment.playerOrder == null && assignment.player) {
        const team = playerMap.get(assignment.player)?.team ?? 'Varsity'
        const order = teamOrderCount.get(team) ?? 0
        teamOrderCount.set(team, order + 1)
        return { ...assignment, playerOrder: order }
      }
      return assignment
    })
    setPlayers(playersData)
    setAssignments(assignmentsData)
    setSavedPlaylists(
      config.savedPlaylists.map(p => ({
        ...p,
        id: p.id || generateId(),
        assignments: p.assignments.map(a => ({ ...a, id: a.id || generateId() }))
      }))
    )
  }, [])

  const value: AppDataContextValue = {
    loaded,
    players,
    assignments,
    savedPlaylists,
    addPlayer,
    updatePlayer,
    removePlayer,
    setLineup,
    addAssignment,
    updateAssignment,
    removeAssignment,
    reorderPlaylist,
    reorderPlayerMusic,
    reorderPads,
    normalizePlaylistOrder,
    setPlaylistOrder,
    saveCurrentPlaylist,
    loadPlaylist,
    updatePlaylist,
    deletePlaylist,
    addAssignmentsToPlaylist,
    addAssignmentsToCurrentPlaylist,
    getReferencedFilePaths,
    exportConfiguration,
    importConfiguration
  }

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  )
}

export function useAppData() {
  const ctx = useContext(AppDataContext)
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider')
  return ctx
}
