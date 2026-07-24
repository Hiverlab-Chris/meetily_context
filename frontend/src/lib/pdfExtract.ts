// pdfjs-dist touches browser-only APIs (DOMMatrix) at module-evaluation time,
// which breaks Next.js static export/prerendering in Node. Import lazily so
// it only ever loads in the browser, when a PDF is actually being parsed.
export async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist');

  // Bundled locally under public/ (copied from pdfjs-dist/build) so the worker
  // loads same-origin instead of from a CDN — required by the app's CSP.
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

  const pageTexts: string[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ');
    pageTexts.push(text);
  }

  return pageTexts.join('\n\n').trim();
}
