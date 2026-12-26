import { printHtmlOnWeb } from './pdfShared';
import { pdfFileName, toPdfDefinition, toPdfHtml, type PdfDoc } from './pdfDoc';

/** Scripts the PDF font has no letters for, such as Hindi, Kannada or Urdu. */
const NEEDS_BROWSER_FONTS = /[\u0590-\u1DFF\u2E80-\uD7FF\uF900-\uFFEF]/;

let library: Promise<any> | null = null;

/** Loaded on the first download, so it does not slow down opening the app. */
function loadLibrary(): Promise<any> {
  library ??= Promise.all([import('pdfmake/build/pdfmake.min'), import('pdfmake/build/vfs_fonts')])
    .then(([lib, fonts]) => {
      const pdfMake = lib.default ?? lib;
      pdfMake.addVirtualFileSystem(fonts.default ?? fonts);
      return pdfMake;
    })
    .catch(() => {
      library = null;
      throw new Error('Could not load the PDF maker. Check your internet connection and try again.');
    });
  return library;
}

/** Saves the PDF straight to the browser's downloads. */
export async function downloadPdf(doc: PdfDoc): Promise<void> {
  const definition = toPdfDefinition(doc);
  // The browser can draw these letters; its print window then saves the PDF.
  if (NEEDS_BROWSER_FONTS.test(JSON.stringify(definition))) return printHtmlOnWeb(toPdfHtml(doc));
  const blob: Blob = await (await loadLibrary()).createPdf(definition).getBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = pdfFileName(doc);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
