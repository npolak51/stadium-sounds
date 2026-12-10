import { useEffect, useRef, useState, useCallback } from 'react'
import { getWaveform, PEAKS_PER_SECOND, type Waveform } from '../lib/waveform'
import './WaveformTrimmer.css'

const MIN_CLIP = 0.5 // seconds

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

interface View {
  start: number
  length: number
}

/** The zoomed window: about 3× the clip, at least 10 s, centred on the clip. */
function viewFor(start: number, end: number, duration: number): View {
  const clip = Math.max(MIN_CLIP, end - start)
  const length = Math.min(duration, Math.max(10, clip * 3))
  const viewStart = Math.max(0, Math.min(duration - length, start - (length - clip) / 2))
  return { start: viewStart, length }
}

function cssVar(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback
}

function drawBars(
  canvas: HTMLCanvasElement,
  wave: Waveform,
  from: number,
  length: number,
  clipStart: number,
  clipEnd: number,
  barWidth: number,
  gap: number
) {
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (!w || !h) return
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, w, h)
  const inColor = cssVar(canvas, '--success', '#34d27b')
  const outColor = cssVar(canvas, '--border-strong', '#3a4757')
  const step = barWidth + gap
  const bars = Math.floor(w / step)
  for (let i = 0; i < bars; i++) {
    const t0 = from + (i / bars) * length
    const t1 = from + ((i + 1) / bars) * length
    const p0 = Math.floor(t0 * PEAKS_PER_SECOND)
    const p1 = Math.max(p0 + 1, Math.ceil(t1 * PEAKS_PER_SECOND))
    let peak = 0
    for (let p = p0; p < p1 && p < wave.peaks.length; p++) peak = Math.max(peak, wave.peaks[p])
    const bh = Math.max(2, peak * (h - 6))
    const mid = (t0 + t1) / 2
    ctx.fillStyle = mid >= clipStart && mid <= clipEnd ? inColor : outColor
    ctx.beginPath()
    const x = i * step
    const y = (h - bh) / 2
    if (ctx.roundRect) ctx.roundRect(x, y, barWidth, bh, Math.min(1.5, barWidth / 2))
    else ctx.rect(x, y, barWidth, bh)
    ctx.fill()
  }
}

interface WaveformTrimmerProps {
  filePath: string
  /** Full length of the file in seconds (null while unknown) */
  fileDuration: number | null
  startTime: number
  endTime: number
  /** Position in the file while previewing, else null */
  playhead: number | null
  onChange: (start: number, end: number) => void
}

type DragKind = 'start' | 'end' | 'move'

export default function WaveformTrimmer({
  filePath,
  fileDuration,
  startTime,
  endTime,
  playhead,
  onChange
}: WaveformTrimmerProps) {
  const [wave, setWave] = useState<Waveform | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const detailRef = useRef<HTMLDivElement>(null)
  const detailCanvas = useRef<HTMLCanvasElement>(null)
  const overviewCanvas = useRef<HTMLCanvasElement>(null)
  // While dragging, the zoomed window stays put so the handles don't slide away from your finger
  const [frozenView, setFrozenView] = useState<View | null>(null)
  const drag = useRef<{ kind: DragKind; grabOffset: number; pointerId: number } | null>(null)
  const [size, setSize] = useState(0)

  useEffect(() => {
    let alive = true
    getWaveform(filePath).then(w => {
      if (!alive) return
      setWave(w)
      setStatus(w ? 'ready' : 'failed')
    })
    return () => {
      alive = false
    }
  }, [filePath])

  const duration = Math.max(fileDuration ?? 0, wave?.duration ?? 0, endTime, 1)
  const view = frozenView ?? viewFor(startTime, endTime, duration)

  // Redraw on any change, and when the box resizes (rotation, modal width)
  useEffect(() => {
    const el = detailRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setSize(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!wave) return
    if (detailCanvas.current) drawBars(detailCanvas.current, wave, view.start, view.length, startTime, endTime, 3, 2)
    if (overviewCanvas.current) drawBars(overviewCanvas.current, wave, 0, duration, startTime, endTime, 2, 1)
  }, [wave, view.start, view.length, startTime, endTime, duration, size])

  const xToTime = useCallback(
    (clientX: number, v: View) => {
      const rect = detailRef.current!.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      return v.start + ratio * v.length
    },
    []
  )

  const commit = (s: number, e: number) => {
    const start = Math.max(0, Math.min(s, duration - MIN_CLIP))
    const end = Math.max(start + MIN_CLIP, Math.min(e, duration))
    onChange(Math.round(start * 10) / 10, Math.round(end * 10) / 10)
  }

  const pct = (t: number) => `${((t - view.start) / view.length) * 100}%`

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!detailRef.current) return
    const v = viewFor(startTime, endTime, duration)
    const t = xToTime(e.clientX, v)
    const rect = detailRef.current.getBoundingClientRect()
    const pxPerSec = rect.width / v.length
    const near = (time: number) => Math.abs(t - time) * pxPerSec <= 22
    let kind: DragKind
    if (near(startTime) && (!near(endTime) || t < (startTime + endTime) / 2)) kind = 'start'
    else if (near(endTime)) kind = 'end'
    else if (t > startTime && t < endTime) kind = 'move'
    else {
      // Tap outside the clip: move the clip so it starts there, keeping its length
      const len = endTime - startTime
      commit(t, t + len)
      return
    }
    setFrozenView(v)
    drag.current = { kind, grabOffset: t - startTime, pointerId: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId || !frozenView) return
    const t = xToTime(e.clientX, frozenView)
    if (d.kind === 'start') commit(Math.min(t, endTime - MIN_CLIP), endTime)
    else if (d.kind === 'end') commit(startTime, Math.max(t, startTime + MIN_CLIP))
    else {
      const len = endTime - startTime
      const s = Math.max(0, Math.min(t - d.grabOffset, duration - len))
      commit(s, s + len)
    }
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    setFrozenView(null)
  }

  const onOverviewPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointermove' && e.buttons === 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * duration
    const len = endTime - startTime
    const s = Math.max(0, Math.min(t - len / 2, duration - len))
    commit(s, s + len)
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
  }

  const keyAdjust = (which: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const delta = (e.shiftKey ? 1 : 0.1) * (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0)
    if (!delta) return
    e.preventDefault()
    if (which === 'start') commit(Math.min(startTime + delta, endTime - MIN_CLIP), endTime)
    else commit(startTime, Math.max(endTime + delta, startTime + MIN_CLIP))
  }

  const showPlayhead = playhead != null && playhead >= view.start && playhead <= view.start + view.length

  return (
    <div className="wave-trimmer">
      <div
        ref={detailRef}
        className={`wave-detail ${status !== 'ready' ? 'is-empty' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <canvas ref={detailCanvas} className="wave-canvas" aria-hidden="true" />
        {status !== 'ready' && (
          <span className="wave-status">{status === 'loading' ? 'Loading waveform…' : 'Waveform unavailable — use the times below'}</span>
        )}
        <span className="wave-region" style={{ left: pct(startTime), width: `${((endTime - startTime) / view.length) * 100}%` }} aria-hidden="true" />
        <span
          className="wave-handle"
          style={{ left: pct(startTime) }}
          role="slider"
          tabIndex={0}
          aria-label="Clip start"
          aria-valuemin={0}
          aria-valuemax={Math.round(endTime * 10) / 10}
          aria-valuenow={Math.round(startTime * 10) / 10}
          aria-valuetext={fmt(startTime)}
          onKeyDown={keyAdjust('start')}
        />
        <span
          className="wave-handle"
          style={{ left: pct(endTime) }}
          role="slider"
          tabIndex={0}
          aria-label="Clip end"
          aria-valuemin={Math.round(startTime * 10) / 10}
          aria-valuemax={Math.round(duration * 10) / 10}
          aria-valuenow={Math.round(endTime * 10) / 10}
          aria-valuetext={fmt(endTime)}
          onKeyDown={keyAdjust('end')}
        />
        {showPlayhead && <span className="wave-playhead" style={{ left: pct(playhead!) }} aria-hidden="true" />}
      </div>
      <div className="wave-overview" onPointerDown={onOverviewPointer} onPointerMove={onOverviewPointer} aria-hidden="true">
        <canvas ref={overviewCanvas} className="wave-canvas" />
        <span className="wave-overview-window" style={{ left: `${(view.start / duration) * 100}%`, width: `${(view.length / duration) * 100}%` }} />
      </div>
      <div className="wave-readout">
        <span>
          Start <strong>{fmt(startTime)}</strong>
        </span>
        <span>
          End <strong>{fmt(endTime)}</strong>
        </span>
        <span>
          Length <strong>{(endTime - startTime).toFixed(1)}s</strong>
        </span>
        <span className="wave-tip">Drag the handles or the clip · tap the strip below to jump</span>
      </div>
    </div>
  )
}
