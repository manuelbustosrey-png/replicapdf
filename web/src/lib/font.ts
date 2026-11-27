import type { Span } from '../types'

export function cssFamily(span: Pick<Span, 'mono' | 'serif'>): string {
  if (span.mono) return '"Cascadia Mono", "Consolas", "Courier New", monospace'
  if (span.serif) return 'Georgia, "Times New Roman", "Noto Serif", serif'
  return '"Segoe UI", Arial, Helvetica, sans-serif'
}

export function cssFont(span: Span, size: number): string {
  return `${span.italic ? 'italic ' : ''}${span.bold ? '700' : '400'} ${size}px ${cssFamily(span)}`
}

let ctx: CanvasRenderingContext2D | null = null

export function measureText(text: string, span: Span, size: number): number {
  if (!ctx) {
    const canvas = document.createElement('canvas')
    ctx = canvas.getContext('2d')
  }
  if (!ctx) return text.length * size * 0.52
  ctx.font = cssFont(span, size)
  return ctx.measureText(text).width
}

export interface PreviewMetrics {
  fontSize: number
  scaleX: number
  overflow: boolean
}

export function previewMetrics(
  span: Span,
  text: string,
  fit: 'shrink' | 'condense' | 'none',
): PreviewMetrics {
  const boxWidth = Math.max(1, span.bbox[2] - span.bbox[0])
  const measured = measureText(text, span, span.size)
  if (!text || measured <= boxWidth * 1.01) {
    return { fontSize: span.size, scaleX: 1, overflow: false }
  }
  const ratio = boxWidth / measured
  if (fit === 'condense') {
    return { fontSize: span.size, scaleX: Math.max(0.45, ratio), overflow: ratio < 0.45 }
  }
  if (fit === 'shrink') {
    return { fontSize: Math.max(span.size * 0.5, span.size * ratio), scaleX: 1, overflow: ratio < 0.5 }
  }
  return { fontSize: span.size, scaleX: 1, overflow: true }
}

export function fileGlyph(kind: string): string {
  switch (kind) {
    case 'pdf':
      return 'PDF'
    case 'image':
      return 'IMG'
    case 'text':
      return 'TXT'
    case 'video':
      return 'VID'
    case 'audio':
      return 'AUD'
    case 'document':
      return 'DOC'
    case 'sheet':
      return 'XLS'
    case 'slides':
      return 'PPT'
    case 'archive':
      return 'ZIP'
    default:
      return 'FILE'
  }
}
