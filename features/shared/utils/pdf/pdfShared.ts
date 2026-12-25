import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { useUserStore } from '../../../../store/useUserStore';

/** Escape a value for safe interpolation into report HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Indian-Rupee currency with locale grouping, preserving numeric sign.
 */
export function formatINR(amount: number): string {
  const isNegative = amount < 0;
  const formatted = Math.abs(amount).toLocaleString('en-IN');
  return isNegative ? `-₹${formatted}` : `₹${formatted}`;
}

/**
 * Indian-Rupee currency with fixed 2 decimal places, preserving numeric sign.
 */
export function formatCurrency(amount: number): string {
  const isNegative = amount < 0;
  const formatted = Math.abs(amount).toFixed(2);
  return isNegative ? `-₹${formatted}` : `₹${formatted}`;
}

/** Institution display name from the user store, with fallback. */
export function getInstitutionName(): string {
  const userStore = useUserStore.getState();
  return userStore.institutionName || userStore.schoolName || '—';
}

/** Human-readable generation timestamp for report footers/meta boxes. */
export function formatGeneratedDate(date: Date = new Date()): string {
  return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Common A4 report stylesheet shared by the library / finance-statement /
 * attendance report generators. Report-specific classes (badges, receipt
 * cards, etc.) stay in each generator as extra CSS.
 */
export function baseReportCss(accent = '#10B981'): string {
  return `
    @page { size: A4 portrait; margin: 12mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background-color: #FFFFFF;
      font-size: 11px;
      line-height: 1.4;
      margin: 0;
      padding: 0;
    }
    .header {
      border-bottom: 3px solid ${accent};
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .brand {
      font-size: 18px;
      font-weight: 800;
      color: #111827;
    }
    .title {
      font-size: 14px;
      font-weight: 700;
      color: ${accent};
      margin-top: 4px;
    }
    .meta {
      text-align: right;
      font-size: 10px;
      color: #4B5563;
    }
    .kpi-grid {
      display: flex;
      flex-direction: row;
      gap: 10px;
      margin-bottom: 16px;
      width: 100%;
    }
    .kpi-card {
      flex: 1;
      background: #F9FAFB;
      border: 1px solid #E5E7EB;
      border-radius: 6px;
      padding: 10px 8px;
      text-align: center;
    }
    .kpi-label {
      font-size: 9px;
      text-transform: uppercase;
      font-weight: 700;
      color: #4B5563;
    }
    .kpi-val {
      font-size: 15px;
      font-weight: 800;
      margin-top: 4px;
    }
    .section-title {
      font-size: 13px;
      font-weight: 800;
      color: #111827;
      margin-top: 16px;
      margin-bottom: 8px;
      border-left: 4px solid ${accent};
      padding-left: 8px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      font-size: 10px;
    }
    th {
      background-color: #F3F4F6;
      color: #374151;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid #E5E7EB;
      text-transform: uppercase;
      font-size: 8px;
      letter-spacing: 0.4px;
    }
    td {
      padding: 6px 8px;
      border: 1px solid #E5E7EB;
      color: #1F2937;
      word-break: break-word;
      overflow-wrap: break-word;
    }
    tr:nth-child(even) {
      background-color: #FAFAFA;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .footer {
      margin-top: 24px;
      border-top: 1px solid #E5E7EB;
      padding-top: 10px;
      font-size: 9px;
      color: #9CA3AF;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
  `;
}

/**
 * Plain black-on-white print layout: a one-line header, one line of totals and
 * thin-ruled tables. No boxes or fills, so more rows fit and less ink is used.
 */
export const PRINT_CSS = `
  @page { size: A4 portrait; margin: 12mm 11mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #000; background: #fff; font-size: 10px; line-height: 1.3; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; border-bottom: 1px solid #000; padding-bottom: 4px; }
  .head b { font-size: 14px; }
  .head span { text-align: right; }
  .totals { margin: 6px 0 8px; font-size: 11px; }
  .totals span { margin-right: 18px; white-space: nowrap; }
  h2 { font-size: 11px; margin: 10px 0 3px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { text-align: left; font-weight: 700; border-bottom: 1px solid #000; padding: 3px 6px 3px 0; }
  td { border-bottom: 0.5px solid #bbb; padding: 3px 6px 3px 0; vertical-align: top; overflow-wrap: anywhere; }
  th:last-child, td:last-child { padding-right: 0; }
  .n { text-align: right; white-space: nowrap; }
  .d { white-space: nowrap; }
  .sum td { font-weight: 700; border-top: 1px solid #000; border-bottom: 0; }
  .foot { margin-top: 8px; font-size: 9px; color: #444; }
`;

export function printHead(title: string, detail: string): string {
  return `<div class="head"><b>${escapeHtml(getInstitutionName())}</b><span>${escapeHtml([title, detail].filter(Boolean).join(' · '))}</span></div>`;
}

/** Wraps report content in the standard HTML document shell. */
export function buildHtmlDocument(options: { title: string; css: string; content: string }): string {
  const { title, css, content } = options;
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
${css}
  </style>
</head>
<body>
${content}
</body>
</html>
  `;
}

/**
 * expo-print ignores the html on web and prints the page on screen. Print the
 * report from a hidden frame instead; the browser offers "Save as PDF" and
 * names the file after the report.
 */
function printHtmlOnWeb(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    frame.onload = () => {
      const target = frame.contentWindow;
      if (!target) {
        frame.remove();
        reject(new Error('Your browser blocked the PDF. Allow pop-ups for this site and try again.'));
        return;
      }
      const pageTitle = document.title;
      const reportTitle = frame.contentDocument?.title;
      let done = false;
      const cleanUp = () => {
        if (done) return;
        done = true;
        document.title = pageTitle;
        setTimeout(() => frame.remove(), 1000);
      };
      target.addEventListener('afterprint', cleanUp);
      setTimeout(cleanUp, 120000);
      if (reportTitle) document.title = reportTitle;
      target.focus();
      target.print();
      resolve();
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/**
 * Print-to-PDF via expo-print with expo-sharing, handling web and
 * no-sharing fallbacks. Shared by all report generators.
 */
export async function sharePdf(html: string, dialogTitle: string): Promise<void> {
  if (Platform.OS === 'web') {
    await printHtmlOnWeb(html);
    return;
  }

  const { uri } = await Print.printToFileAsync({ html, base64: false });
  const isAvailable = await Sharing.isAvailableAsync();
  if (isAvailable) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle,
      UTI: 'com.adobe.pdf',
    });
  } else {
    await Print.printAsync({ uri });
  }
}
