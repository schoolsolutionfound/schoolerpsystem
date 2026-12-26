import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { pdfFileName, toPdfHtml, type PdfDoc } from './pdfDoc';

/** Makes the PDF file and opens the share sheet, where it can be saved. */
export async function downloadPdf(doc: PdfDoc): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html: toPdfHtml(doc) });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Saving files is not available on this device.');
  // Otherwise the file is offered under a random name.
  const named = `${FileSystem.cacheDirectory}${pdfFileName(doc)}`;
  await FileSystem.deleteAsync(named, { idempotent: true });
  await FileSystem.moveAsync({ from: uri, to: named });
  await Sharing.shareAsync(named, { mimeType: 'application/pdf', dialogTitle: doc.title, UTI: 'com.adobe.pdf' });
}
