// App.css holds the theme and shared controls, so it is imported first:
// each view's own stylesheet loads after it and can refine it.
import './App.css'
import { useState, useEffect } from 'react'
import { AppDataProvider, useAppData } from './context/AppDataContext'
import { PwaUpdateProvider } from './contexts/PwaUpdateContext'
import { UpdateBanner } from './components/UpdateBanner'
import GameView from './views/GameView'
import SetupView, { type SetupTab } from './views/SetupView'
import { preloadBlobs, warmUpAudio } from './lib/audioService'
import { useGame, textOn } from './lib/gameSettings'
import { levelClips } from './lib/leveling'
import { requestPersistentStorage } from './lib/backup'
import UndoToast from './components/UndoToast'

type Mode = 'game' | 'setup'

function PreloadAudio() {
  const { assignments } = useAppData()
  useEffect(() => {
    const paths = assignments.map(a => a.filePath).filter(Boolean)
    if (paths.length) preloadBlobs(paths)
    // Measure loudness of any new or changed clips, in the background
    levelClips(assignments)
  }, [assignments])
  return null
}

/** Wake the audio system on any touch, so the first sound of a session isn't delayed. */
function useWarmAudio() {
  useEffect(() => {
    const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const
    events.forEach(e => document.addEventListener(e, warmUpAudio, { capture: true, passive: true }))
    return () => events.forEach(e => document.removeEventListener(e, warmUpAudio, { capture: true }))
  }, [])
}

/** Applies the day/night theme and school color to the whole page. */
function useTheme() {
  const { theme, accent } = useGame()
  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.setProperty('--school', accent)
    // Light school colors (gold) get dark text, and a deeper shade where the color is used as text
    const light = textOn(accent) !== '#FFFFFF'
    root.style.setProperty('--on-school', light ? '#0A0E13' : '#FFFFFF')
    root.style.setProperty('--school-deep', light ? `color-mix(in srgb, ${accent} 55%, black)` : accent)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'day' ? '#F3F1EC' : '#0A0E13')
  }, [theme, accent])
}

function App() {
  // Game mode is the default: it's what you want on screen when the app opens at the field
  const [mode, setMode] = useState<Mode>('game')
  /** Which Setup tab to open (the welcome screen's Restore button goes straight to Game day) */
  const [setupTab, setSetupTab] = useState<SetupTab>('team')
  useTheme()
  useWarmAudio()

  // Ask the browser to keep this app's songs and settings (Safari never shows a prompt)
  useEffect(() => {
    requestPersistentStorage()
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [mode])

  return (
    <PwaUpdateProvider>
      <AppDataProvider>
        <PreloadAudio />
        <div className="app">
          <UpdateBanner />
          <UndoToast />
          {mode === 'game' ? (
            <GameView
              onUnlock={(tab = 'team') => {
                setSetupTab(tab)
                setMode('setup')
              }}
            />
          ) : (
            <SetupView initialTab={setupTab} onDone={() => setMode('game')} />
          )}
        </div>
      </AppDataProvider>
    </PwaUpdateProvider>
  )
}

export default App
