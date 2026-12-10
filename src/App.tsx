// App.css holds the theme and shared controls, so it is imported first:
// each view's own stylesheet loads after it and can refine it.
import './App.css'
import { useState, useEffect, type ReactNode } from 'react'
import { AppDataProvider, useAppData } from './context/AppDataContext'
import { PwaUpdateProvider } from './contexts/PwaUpdateContext'
import { UpdateBanner } from './components/UpdateBanner'
import GameView from './views/GameView'
import PlaylistsView from './views/PlaylistsView'
import ManageView from './views/ManageView'
import { preloadBlobs } from './lib/audioService'
import { PlayIcon, ListIcon, GearIcon } from './components/Icons'

type Tab = 'game' | 'playlists' | 'manage'

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'game', label: 'Game', icon: <PlayIcon size={18} /> },
  { id: 'playlists', label: 'Playlists', icon: <ListIcon size={18} /> },
  { id: 'manage', label: 'Manage', icon: <GearIcon size={18} /> }
]

function PreloadAudio() {
  const { assignments } = useAppData()
  useEffect(() => {
    const paths = assignments.map(a => a.filePath).filter(Boolean)
    if (paths.length) preloadBlobs(paths)
  }, [assignments])
  return null
}

function App() {
  const [tab, setTab] = useState<Tab>('game')

  return (
    <PwaUpdateProvider>
      <AppDataProvider>
        <PreloadAudio />
        <div className="app">
          <UpdateBanner />
          <header className="app-header">
            <h1 className="app-title">Stadium Sounds</h1>
            <nav className="app-nav" aria-label="Main">
              {TABS.map(t => (
                <button
                  key={t.id}
                  className={`nav-btn ${tab === t.id ? 'active' : ''}`}
                  onClick={() => setTab(t.id)}
                  aria-current={tab === t.id ? 'page' : undefined}
                >
                  <span className="nav-icon">{t.icon}</span>
                  {t.label}
                </button>
              ))}
            </nav>
          </header>
          <main className="app-main">
            {tab === 'game' && <GameView />}
            {tab === 'playlists' && <PlaylistsView />}
            {tab === 'manage' && <ManageView />}
          </main>
        </div>
      </AppDataProvider>
    </PwaUpdateProvider>
  )
}

export default App
