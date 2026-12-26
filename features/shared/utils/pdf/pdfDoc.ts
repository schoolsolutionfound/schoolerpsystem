import { getInstitutionName } from './pdfShared';

/** One table. Cells are plain text; `total` is a bold last row. */
export interface PdfTable {
  heading?: string;
  columns: { label: string; right?: boolean; bold?: boolean; /** Takes the free width. */ wide?: boolean }[];
  rows: (string | number)[][];
  total?: (string | number)[];
  /** Shown when there are no rows. */
  empty?: string;
  /** Two half-width tables in a row sit side by side. */
  half?: boolean;
}

/** What a report says. Every PDF in the app is one of these, so they all look alike. */
export interface PdfDoc {
  /** Also the file name. */
  fileName: string;
  title: string;
  detail?: string;
  facts?: [label: string, value: string | number][];
  tables: PdfTable[];
  /** Bold line under the tables, such as an amount in words. */
  remark?: string;
  signatures?: string[];
  note?: string;
  landscape?: boolean;
}

/** 2026-12-05 as 05 Dec 2026; anything else is left as it is. */
export function pdfDate(value: string): string {
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(value) ?? [];
  if (!y) return value;
  return new Date(+y, +m - 1, +d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const INK = '#111827';
const GREY = '#6B7280';
const LINE = '#D1D5DB';
const ACCENT = '#F4C430';
const FACTS_PER_ROW = 4;

export const pdfFileName = (doc: PdfDoc) => `${doc.fileName.replace(/[\\/:*?"<>|\s]+/g, ' ').trim()}.pdf`;

const generatedOn = () => `Generated ${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`;

function groupTables(tables: PdfTable[]): PdfTable[][] {
  const groups: PdfTable[][] = [];
  for (const table of tables) {
    const last = groups[groups.length - 1];
    if (table.half && last?.length === 1 && last[0].half) last.push(table);
    else groups.push([table]);
  }
  return groups;
}

function factRows(facts: NonNullable<PdfDoc['facts']>) {
  const rows = [];
  for (let i = 0; i < facts.length; i += FACTS_PER_ROW) rows.push(facts.slice(i, i + FACTS_PER_ROW));
  return rows;
}

// ── Web: pdfmake layout ─────────────────────────────────────────────────────

function pdfTable(t: PdfTable) {
  const cell = (value: string | number, i: number, extra: object = {}) => ({
    text: String(value ?? ''),
    alignment: t.columns[i]?.right ? 'right' : 'left',
    ...(t.columns[i]?.bold ? { bold: true } : {}),
    ...extra,
  });
  const body: object[][] = [t.columns.map((c, i) => cell(c.label, i, { bold: true, fillColor: '#F3F4F6' }))];
  for (const row of t.rows) body.push(row.map((v, i) => cell(v, i)));
  if (!t.rows.length) {
    body.push([
      { text: t.empty || 'Nothing to show.', colSpan: t.columns.length, color: GREY },
      ...t.columns.slice(1).map(() => ({ text: '' })),
    ]);
  }
  if (t.total) body.push(t.total.map((v, i) => cell(v, i, { bold: true })));
  const totalLine = t.total ? body.length - 1 : -1;
  return {
    stack: [
      ...(t.heading ? [{ text: t.heading, bold: true, fontSize: 11, margin: [0, 0, 0, 4], headlineLevel: 1 }] : []),
      {
        table: { headerRows: 1, dontBreakRows: true, widths: t.columns.map((c) => (c.wide ? '*' : 'auto')), body },
        layout: {
          hLineWidth: (i: number) => (i === 0 ? 0 : i === totalLine ? 0.8 : 0.4),
          vLineWidth: () => 0,
          hLineColor: (i: number) => (i === totalLine ? INK : LINE),
          paddingLeft: () => 5,
          paddingRight: () => 5,
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
      },
    ],
  };
}

/** The document in pdfmake's format. */
export function toPdfDefinition(doc: PdfDoc, institution = getInstitutionName()) {
  const width = doc.landscape ? 842 - 72 : 595 - 72;
  const stamp = generatedOn();
  return {
    pageSize: 'A4',
    pageOrientation: doc.landscape ? 'landscape' : 'portrait',
    pageMargins: [36, 36, 36, 44],
    info: { title: doc.fileName, author: institution },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: INK, lineHeight: 1.1 },
    // A heading never stays behind at the foot of a page.
    pageBreakBefore: (node: any, rest: any) =>
      node.headlineLevel === 1 && (rest?.getFollowingNodesOnPage?.() ?? [null]).length === 0,
    footer: (page: number, pages: number) => ({
      margin: [36, 12, 36, 0],
      columns: [
        { text: stamp, fontSize: 8, color: GREY },
        { text: `Page ${page} of ${pages}`, fontSize: 8, color: GREY, alignment: 'right' },
      ],
    }),
    content: [
      {
        columns: [
          { width: '*', text: institution, fontSize: 16, bold: true },
          {
            width: 'auto',
            stack: [
              { text: doc.title, fontSize: 12, bold: true, alignment: 'right' },
              ...(doc.detail ? [{ text: doc.detail, color: GREY, alignment: 'right', margin: [0, 2, 0, 0] }] : []),
            ],
          },
        ],
        columnGap: 16,
      },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 2, lineColor: ACCENT }], margin: [0, 8, 0, 12] },
      ...factRows(doc.facts ?? []).map((row) => ({
        columns: Array.from({ length: FACTS_PER_ROW }, (_, i) => ({
          width: '*',
          stack: row[i]
            ? [
                { text: row[i][0], fontSize: 8, color: GREY },
                { text: String(row[i][1]), fontSize: 10.5, bold: true },
              ]
            : [''],
        })),
        columnGap: 12,
        margin: [0, 0, 0, 10],
      })),
      ...groupTables(doc.tables).map((group) =>
        group.length === 1
          ? { ...pdfTable(group[0]), margin: [0, 4, 0, 12] }
          : { columns: group.map((t) => ({ width: '*', ...pdfTable(t) })), columnGap: 24, margin: [0, 4, 0, 12] }
      ),
      ...(doc.remark ? [{ text: doc.remark, bold: true, margin: [0, 0, 0, 10] }] : []),
      ...(doc.note ? [{ text: doc.note, fontSize: 8, color: GREY }] : []),
      ...(doc.signatures?.length
        ? [
            {
              unbreakable: true,
              margin: [0, 48, 0, 0],
              columns: doc.signatures.map((name, i, all) => ({
                width: all.length === 1 ? 160 : '*',
                stack: [
                  { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 130, y2: 0, lineWidth: 0.6, lineColor: INK }] },
                  { text: name, margin: [0, 3, 0, 0], color: GREY },
                ],
              })),
              columnGap: 24,
            },
          ]
        : []),
    ],
  };
}

// ── Phones: the same layout as HTML, which the system turns into a PDF ──────

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function htmlTable(t: PdfTable): string {
  const cls = (i: number) => [t.columns[i]?.right && 'n', t.columns[i]?.bold && 'b', t.columns[i]?.wide && 'w'].filter(Boolean).join(' ');
  const row = (cells: (string | number)[], tag: 'td' | 'th', c = '') =>
    `<tr class="${c}">${cells.map((v, i) => `<${tag} class="${cls(i)}">${esc(v)}</${tag}>`).join('')}</tr>`;
  return `<div class="t">${t.heading ? `<h2>${esc(t.heading)}</h2>` : ''}<table><thead>${row(t.columns.map((c) => c.label), 'th')}</thead><tbody>${
    t.rows.length
      ? t.rows.map((r) => row(r, 'td')).join('')
      : `<tr><td class="g" colspan="${t.columns.length}">${esc(t.empty || 'Nothing to show.')}</td></tr>`
  }${t.total ? row(t.total, 'td', 'sum') : ''}</tbody></table></div>`;
}

export function toPdfHtml(doc: PdfDoc, institution = getInstitutionName()): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>${esc(doc.fileName)}</title><style>
  @page { size: A4 ${doc.landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Roboto, 'Segoe UI', Helvetica, Arial, sans-serif; color: ${INK}; font-size: 10px; line-height: 1.35; margin: 0; }
  .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid ${ACCENT}; padding-bottom: 8px; margin-bottom: 12px; }
  .head h1 { font-size: 18px; margin: 0; } .head div { text-align: right; } .head b { font-size: 13px; }
  .facts { display: flex; flex-wrap: wrap; } .facts div { width: 25%; padding: 0 10px 10px 0; } .facts b { display: block; font-size: 12px; }
  .g, .facts span, .foot { color: ${GREY}; font-size: 9px; }
  .split { display: flex; gap: 24px; } .split > div { flex: 1; }
  .t { margin: 4px 0 14px; } h2 { font-size: 12px; margin: 0 0 4px; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th { background: #F3F4F6; } th, td { text-align: left; padding: 4px 6px; border-bottom: 0.5px solid ${LINE}; vertical-align: top; white-space: pre-line; }
  .n { text-align: right; white-space: nowrap; } td.b { font-weight: 700; } .w { width: 40%; }
  .sum td { font-weight: 700; border-top: 1px solid ${INK}; }
  .sign { display: flex; justify-content: space-between; margin-top: 56px; break-inside: avoid; }
  .sign div { border-top: 1px solid ${INK}; width: 150px; padding-top: 3px; color: ${GREY}; } .foot { margin-top: 12px; }
  </style></head><body>
  <div class="head"><h1>${esc(institution)}</h1><div><b>${esc(doc.title)}</b><br/><span class="g">${esc(doc.detail)}</span></div></div>
  <div class="facts">${(doc.facts ?? []).map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
  ${groupTables(doc.tables).map((g) => (g.length > 1 ? `<div class="split">${g.map(htmlTable).join('')}</div>` : htmlTable(g[0]))).join('')}
  ${doc.remark ? `<p><b>${esc(doc.remark)}</b></p>` : ''}${doc.note ? `<div class="g">${esc(doc.note)}</div>` : ''}
  ${doc.signatures?.length ? `<div class="sign">${doc.signatures.map((n) => `<div>${esc(n)}</div>`).join('')}</div>` : ''}
  <div class="foot">${esc(generatedOn())}</div></body></html>`;
}
