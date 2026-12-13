import { useEffect, useState } from 'react'
import { previewPlay, subscribe, stop, getAudioDuration, preloadBlobs } from '../lib/audioService'
import { useGame } from '../lib/gameSettings'
import { levelAdjustmentDb, useLevelingStatus } from '../lib/leveling'
import type { AudioAssignment } from '../types'
import WaveformTrimmer from './WaveformTrimmer'
import { CheckIcon, MusicIcon, PlayIcon } from './Icons'

const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`

/** Inline trim editor for one clip: waveform, fades, leveling readout, preview and save. */
export default function ClipEditor({
  assignment,
  onSave,
  onReplace
}: {
  assignment: AudioAssignment
  onSave: (a: AudioAssignment) => void
  onReplace: () => void
}) {
  const [start, setStart] = useState(assignment.startTime)
  const [end, setEnd] = useState(assignment.endTime)
  const [fadeIn, setFadeIn] = useState(assignment.fadeIn)
  const [fadeOut, setFadeOut] = useState(assignment.fadeOut)
  const [fileDuration, setFileDuration] = useState<number | null>(null)
  const [playhead, setPlayhead] = useState<number | null>(null)
  const [previewing, setPreviewing] = useState(false)

  useEffect(() => {
    getAudioDuration(assignment.filePath).then(setFileDuration)
    preloadBlobs([assignment.filePath])
  }, [assignment.filePath])

  useEffect(() => {
    const unsub = subscribe(state => {
      const ours = state.currentAssignment?.filePath === assignment.filePath && state.currentAssignment.id === ''
      setPlayhead(ours ? state.fullPosition : null)
      setPreviewing(ours && state.isPlaying)
    })
    return () => {
      unsub()
    }
  }, [assignment.filePath])

  const dirty =
    start !== assignment.startTime || end !== assignment.endTime || fadeIn !== assignment.fadeIn || fadeOut !== assignment.fadeOut
  const { leveling } = useGame()
  useLevelingStatus() // re-render when a measurement finishes
  const timesChanged = start !== assignment.startTime || end !== assignment.endTime
  const adj = levelAdjustmentDb(assignment.filePath, assignment.startTime, assignment.endTime)
  const levelText = !leveling
    ? 'Volume leveling is off'
    : timesChanged
      ? 'Leveling is measured again after you save'
      : adj == null
        ? 'Measuring loudness…'
        : Math.abs(adj) < 0.5
          ? 'Leveling: no change needed'
          : `Leveling: ${adj > 0 ? '+' : '−'}${Math.abs(adj).toFixed(1)} dB (${adj > 0 ? 'turned up' : 'turned down'})`

  return (
    <div className="clip-editor">
      <div className="clip-editor-top">
        <span className="clip-file">
          <MusicIcon size={16} />
          {assignment.fileName}
          {fileDuration ? <span className="muted"> · {fmt(fileDuration)}</span> : null}
        </span>
        <button type="button" className="btn-secondary btn-small" onClick={onReplace}>
          Replace song
        </button>
      </div>
      <WaveformTrimmer
        filePath={assignment.filePath}
        fileDuration={fileDuration}
        startTime={start}
        endTime={end}
        playhead={playhead}
        onChange={(s, e) => {
          setStart(s)
          setEnd(e)
        }}
      />
      <div className="clip-editor-actions">
        <label className="check">
          <input type="checkbox" checked={fadeIn} onChange={e => setFadeIn(e.target.checked)} /> Fade in
        </label>
        <label className="check">
          <input type="checkbox" checked={fadeOut} onChange={e => setFadeOut(e.target.checked)} /> Fade out
        </label>
        <span className="level-readout">{levelText}</span>
        <span className="spacer" />
        <button
          type="button"
          className="btn-secondary"
          onClick={() => (previewing ? stop(true) : void previewPlay(assignment.filePath, start, end).catch(console.error))}
        >
          {previewing ? 'Stop preview' : (
            <>
              <PlayIcon size={16} /> Preview clip
            </>
          )}
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!dirty}
          onClick={() => onSave({ ...assignment, startTime: start, endTime: end, duration: end - start, fadeIn, fadeOut })}
        >
          <CheckIcon size={16} /> {dirty ? 'Save clip' : 'Saved'}
        </button>
      </div>
    </div>
  )
}
