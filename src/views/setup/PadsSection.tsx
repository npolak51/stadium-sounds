import { useState } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, rectSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useAppData } from '../../context/AppDataContext'
import type { AudioAssignment, SoundEffectCategory } from '../../types'
import { GripIcon, PlusIcon } from '../../components/Icons'

const PAD_CATEGORIES: SoundEffectCategory[] = ['Offense', 'Defense', 'Pre/Postgame']
const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '')
const kindOf = (c?: SoundEffectCategory) => (c === 'Defense' ? 'defense' : c === 'Pre/Postgame' ? 'pre' : 'offense')
/** Pads over this long are full songs (anthem, 7th-inning stretch) */
const LONG_SECONDS = 30

const padLabel = (a: AudioAssignment) => a.soundEffectName || stripExt(a.fileName)

function padLength(a: AudioAssignment) {
  const s = Math.max(0, a.endTime - a.startTime)
  return `${Math.floor(s / 60)}:${Math.round(s % 60).toString().padStart(2, '0')}`
}

function PadFace({ a }: { a: AudioAssignment }) {
  return (
    <>
      <span className="setup-pad-name">{padLabel(a)}</span>
      <span className="setup-pad-len">{padLength(a)}</span>
    </>
  )
}

function SortablePad({ assignment, onEdit }: { assignment: AudioAssignment; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: assignment.id })
  const long = assignment.endTime - assignment.startTime > LONG_SECONDS
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`setup-pad pad-${kindOf(assignment.soundEffectCategory)} ${long ? 'long' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onEdit}
      {...attributes}
      {...listeners}
      aria-label={`${padLabel(assignment)}, ${padLength(assignment)}. Drag to move, tap to edit`}
    >
      <GripIcon size={14} className="setup-pad-grip" />
      <PadFace a={assignment} />
    </button>
  )
}

/** The pad layout: drag pads into place (Game mode shows them in this order), tap to edit. */
export default function PadsSection({
  query,
  onEdit,
  onAdd
}: {
  /** When searching, matching pads from every set are listed instead */
  query: string
  onEdit: (a: AudioAssignment) => void
  onAdd: (set: SoundEffectCategory) => void
}) {
  const { assignments, reorderPads } = useAppData()
  const [category, setCategory] = useState<SoundEffectCategory>('Offense')

  const allPads = assignments.filter(a => a.purpose === 'Sound Effect')
  const pads = allPads
    .filter(a => a.soundEffectCategory === category)
    .sort((a, b) => (a.padOrder ?? Infinity) - (b.padOrder ?? Infinity) || padLabel(a).localeCompare(padLabel(b)))
  const ids = pads.map(p => p.id)
  const countIn = (c: SoundEffectCategory) => allPads.filter(a => a.soundEffectCategory === c).length
  const q = query.trim().toLowerCase()
  const matches = q ? allPads.filter(a => `${padLabel(a)} ${a.fileName}`.toLowerCase().includes(q)) : []

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  if (q && matches.length === 0) return null

  return (
    <section className="setup-card" aria-labelledby="pads-h">
      <div className="setup-card-header">
        <div>
          <h2 id="pads-h">Pads · {allPads.length}</h2>
          <p className="muted">
            {q ? 'Matching pads' : 'Drag to arrange; Game mode shows them in exactly this order. Tap one to edit it.'}
          </p>
        </div>
        {!q && (
          <div className="seg seg-small" role="group" aria-label="Pad set">
            {PAD_CATEGORIES.map(c => (
              <button key={c} type="button" className={category === c ? 'active' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>
                {c}
                <span className="seg-count">{countIn(c)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {q ? (
        <div className="setup-pad-grid">
          {matches.map(a => (
            <button
              key={a.id}
              type="button"
              className={`setup-pad pad-${kindOf(a.soundEffectCategory)} ${a.endTime - a.startTime > LONG_SECONDS ? 'long' : ''}`}
              onClick={() => onEdit(a)}
            >
              <PadFace a={a} />
            </button>
          ))}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={e => {
            const { active, over } = e
            if (!over || active.id === over.id) return
            reorderPads(arrayMove(ids, ids.indexOf(active.id as string), ids.indexOf(over.id as string)))
          }}
        >
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            <div className="setup-pad-grid">
              {pads.map(p => (
                <SortablePad key={p.id} assignment={p} onEdit={() => onEdit(p)} />
              ))}
              <button type="button" className="setup-pad add-pad" onClick={() => onAdd(category)}>
                <PlusIcon size={16} /> Add pad
              </button>
            </div>
          </SortableContext>
        </DndContext>
      )}
      {!q && (
        <p className="muted pads-when">
          {category === 'Offense'
            ? 'Shown in Game mode when you’re batting.'
            : category === 'Defense'
              ? 'Shown in Game mode when you’re in the field.'
              : 'Shown when Game mode is on Pre/Postgame. A pad with “anthem” in its name gets its own big card there.'}{' '}
          Dashed pads are long (over {LONG_SECONDS} s).
        </p>
      )}
    </section>
  )
}
