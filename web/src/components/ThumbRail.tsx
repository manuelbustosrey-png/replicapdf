import { useEffect, useRef, useState } from 'react'
import type { PageInfo } from '../types'
import type { PdfDocument } from '../lib/pdfjs'

function Thumb({
  doc,
  page,
  active,
  onSelect,
}: {
  doc: PdfDocument
  page: PageInfo
  active: boolean
  onSelect: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const width = 78

  useEffect(() => {
    let activeRender = true
    let renderTask: { cancel: () => void } | null = null
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || ready) return
        observer.disconnect()
        void (async () => {
          try {
            const pdfPage = await doc.getPage(page.index + 1)
            if (!activeRender || !ref.current) return
            const viewport = pdfPage.getViewport({ scale: width / page.width })
            const dpr = Math.min(2, window.devicePixelRatio || 1)
            ref.current.width = Math.floor(viewport.width * dpr)
            ref.current.height = Math.floor(viewport.height * dpr)
            ref.current.style.width = `${viewport.width}px`
            ref.current.style.height = `${viewport.height}px`
            renderTask = pdfPage.render({
              canvas: ref.current,
              viewport,
              transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
            }) as unknown as { cancel: () => void }
            await (renderTask as any).promise
            if (activeRender) setReady(true)
          } catch {
            /* ignore thumbnail errors */
          }
        })()
      },
      { rootMargin: '250px' },
    )
    if (ref.current) observer.observe(ref.current)
    return () => {
      activeRender = false
      observer.disconnect()
      try {
        renderTask?.cancel()
      } catch {
        /* ignore */
      }
    }
  }, [doc, page.index, page.width, ready])

  return (
    <button className={`thumb ${active ? 'active' : ''}`} onClick={onSelect} title={`Página ${page.label}`}>
      <canvas ref={ref} className={ready ? 'ready' : ''} />
      <span>{page.label}</span>
    </button>
  )
}

export function ThumbRail({
  doc,
  pages,
  current,
  onSelect,
}: {
  doc: PdfDocument
  pages: PageInfo[]
  current: number
  onSelect: (index: number) => void
}) {
  return (
    <aside className="thumb-rail" aria-label="Páginas">
      {pages.map((page) => (
        <Thumb
          key={page.index}
          doc={doc}
          page={page}
          active={page.index === current}
          onSelect={() => onSelect(page.index)}
        />
      ))}
    </aside>
  )
}
