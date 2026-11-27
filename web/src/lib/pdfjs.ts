import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

const base = import.meta.env.BASE_URL || '/'
const asset = (path: string) => `${base}${path}`.replace(/\/{2,}/g, '/')

export const PDF_ASSETS = {
  cMapUrl: asset('pdfjs/cmaps/'),
  standardFontDataUrl: asset('pdfjs/standard_fonts/'),
  wasmUrl: asset('pdfjs/wasm/'),
}

export function loadPdf(url: string) {
  return pdfjsLib.getDocument({
    url,
    cMapUrl: PDF_ASSETS.cMapUrl,
    cMapPacked: true,
    standardFontDataUrl: PDF_ASSETS.standardFontDataUrl,
    wasmUrl: PDF_ASSETS.wasmUrl,
  })
}

export { pdfjsLib }
export type PdfDocument = pdfjsLib.PDFDocumentProxy
export type PdfPageProxy = pdfjsLib.PDFPageProxy
