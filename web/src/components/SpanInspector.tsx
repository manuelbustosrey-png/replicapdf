import { useEffect, useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRight,
  Check,
  Info,
  Save,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import type { AlignMode, FileItem, FitMode, PendingEdit, Span } from '../types'
import { cssFamily } from '../lib/font'
import { Spinner } from './ui'

export interface Selection {
  page: number
  span: Span
}

interface Props {
  file: FileItem
  selected: Selection | null
  pending: PendingEdit[]
  saving: boolean
  onCommit: (page: number, span: Span, text: string, fit: FitMode, align: AlignMode) => void
  onRemove: (key: string) => void
  onClearAll: () => void
  onSave: () => void
  onClose: () => void
}

const fitOptions: Array<{ value: FitMode; label: string; hint: string }> = [
  { value: 'shrink', label: 'Ajustar tamaño', hint: 'Mantiene el margen' },
  { value: 'condense', label: 'Condensar', hint: 'Mantiene la altura' },
  { value: 'none', label: 'Sin ajuste', hint: 'Tamaño original' },
]

export function SpanInspector({
  file,
  selected,
  pending,
  saving,
  onCommit,
  onRemove,
  onClearAll,
  onSave,
  onClose,
}: Props) {
  const [draft, setDraft] = useState('')
  const [fit, setFit] = useState<FitMode>('shrink')
  const [align, setAlign] = useState<AlignMode>('left')

  useEffect(() => {
    if (!selected) return
    const existing = pending.find((p) => p.page === selected.page && p.span === selected.span)
    setDraft(existing?.text ?? selected.span.text)
    setFit(existing?.fit ?? 'shrink')
    setAlign(existing?.align ?? 'left')
  }, [selected, pending])

  return (
    <aside className={`inspector ${selected || pending.length ? 'has-selection' : ''}`}>
      <div className="inspector-head">
        <div>
          <h3>Editor de texto</h3>
          <p>{file.name}</p>
        </div>
        <button className="icon-btn ghost small close-inspector" onClick={onClose} aria-label="Cerrar panel">
          <X size={17} />
        </button>
      </div>

      <div className="inspector-scroll">
        {selected ? (
          <section className="inspector-section selected-block">
            <div className="section-kicker">
              <Type size={14} /> Página {selected.page + 1} · texto seleccionado
            </div>
            <div className="original-text" title={selected.span.text}>
              {selected.span.text}
            </div>
            <div className="font-chips">
              <span>{selected.span.font}</span>
              <span>{selected.span.size.toFixed(1)} pt</span>
              {selected.span.bold ? <span>Negrita</span> : null}
              {selected.span.italic ? <span>Cursiva</span> : null}
              <span className="color-chip">
                <i style={{ background: selected.span.color }} /> {selected.span.color}
              </span>
            </div>
            {!selected.span.editable ? (
              <div className="inline-note warning-note">
                <Info size={15} /> Este texto está girado; se puede ver y seleccionar, pero no editar en esta versión.
              </div>
            ) : null}

            <label className="field-label" htmlFor="new-text">
              Nuevo texto
            </label>
            <textarea
              id="new-text"
              className="text-field"
              value={draft}
              disabled={!selected.span.editable}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault()
                  onCommit(selected.page, selected.span, draft, fit, align)
                }
              }}
              rows={3}
              spellCheck={false}
              style={{ fontFamily: cssFamily(selected.span) }}
            />

            <div className="field-label">Ajuste si el texto es más largo</div>
            <div className="fit-options">
              {fitOptions.map((option) => (
                <button
                  key={option.value}
                  className={`fit-option ${fit === option.value ? 'active' : ''}`}
                  onClick={() => setFit(option.value)}
                >
                  <span className="radio-dot">{fit === option.value ? <Check size={11} /> : null}</span>
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </span>
                </button>
              ))}
            </div>

            <div className="field-label">Alineación</div>
            <div className="segmented">
              {(
                [
                  ['left', AlignLeft, 'Izq.'],
                  ['center', AlignCenter, 'Centro'],
                  ['right', AlignRight, 'Der.'],
                ] as const
              ).map(([value, Icon, label]) => (
                <button
                  key={value}
                  className={align === value ? 'active' : ''}
                  onClick={() => setAlign(value)}
                >
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>

            <div className="inspector-actions">
              <button
                className="btn primary block"
                disabled={!selected.span.editable || draft === selected.span.text}
                onClick={() => onCommit(selected.page, selected.span, draft, fit, align)}
              >
                <Check size={16} /> Guardar cambio
              </button>
              <button
                className="btn ghost block subtle-danger"
                disabled={!selected.span.editable}
                onClick={() => onCommit(selected.page, selected.span, '', fit, align)}
              >
                <Trash2 size={15} /> Eliminar este texto
              </button>
            </div>
          </section>
        ) : (
          <div className="inspector-help">
            <div className="help-icon">
              <Type size={26} />
            </div>
            <h4>Haz clic en cualquier texto</h4>
            <p>
              Solo se sustituyen las letras y números que editas. La fuente, el tamaño, los márgenes,
              las imágenes y el resto del documento quedan como en el original.
            </p>
          </div>
        )}

        <section className="inspector-section pending-block">
          <div className="pending-head">
            <span>Cambios pendientes</span>
            <span className="badge">{pending.length}</span>
            {pending.length ? (
              <button className="link-btn" onClick={onClearAll}>
                Descartar todo
              </button>
            ) : null}
          </div>
          {pending.length === 0 ? (
            <p className="muted small">Todavía no hay cambios. Edita el PDF y aparecerán aquí.</p>
          ) : (
            <div className="pending-list">
              {pending.map((item) => (
                <div className="pending-item" key={item.key}>
                  <div className="pending-item-head">
                    <span>Pág. {item.page + 1}</span>
                    <button className="icon-btn ghost small" onClick={() => onRemove(item.key)} title="Deshacer">
                      <Undo2 size={14} />
                    </button>
                  </div>
                  <div className="pending-diff">
                    <span className="old">{item.span.text}</span>
                    <ArrowRight size={13} />
                    <span className="new">{item.text || '(eliminar)'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="inspector-foot">
        <button className="btn primary block save-all" disabled={!pending.length || saving} onClick={onSave}>
          {saving ? <Spinner size={16} /> : <Save size={16} />}
          {pending.length ? `Guardar ${pending.length} cambio${pending.length > 1 ? 's' : ''}` : 'Sin cambios'}
        </button>
        <p className="save-note">Se crea una versión nueva. El original nunca se sobrescribe.</p>
      </div>
    </aside>
  )
}
