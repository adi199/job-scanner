// PDF / Word → raw text. Runs in the popup (or upload tab): pdf.js and mammoth need a page,
// which the background worker does not have. Everything stays on this computer.
import type { ResumeKind } from './validate';

export async function extractResumeText(kind: ResumeKind, data: ArrayBuffer): Promise<string> {
  return kind === 'pdf' ? extractPdf(data) : extractDocx(data);
}

async function extractPdf(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str;
        if (item.hasEOL) text += '\n';
      }
      pages.push(text);
    }
    return pages.join('\n\n');
  } finally {
    await task.destroy();
  }
}

async function extractDocx(data: ArrayBuffer): Promise<string> {
  const mammoth = await import('mammoth');
  const result = await (mammoth.default ?? mammoth).extractRawText({ arrayBuffer: data });
  return result.value;
}
