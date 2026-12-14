// A small, dependency-free PDF writer for the auction reports: A4 pages, the PDF standard fonts
// (Helvetica / Helvetica-Bold, no embedding needed), filled rectangles, lines, JPEG images and tables that
// break across pages with a repeated header. Text stays real text (searchable, selectable, small files).
//
// The standard fonts use WinAnsi encoding, so text is reduced to Latin-1: "₹" is written as "Rs", other
// characters outside Latin-1 become "?". Player names in the datasets are plain Latin text.

export const A4 = { width: 595.28, height: 841.89 } as const;

export type Rgb = readonly [number, number, number];
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

/** The site's palette. */
export const INK = hex('#0F172A');
export const MUTED = hex('#64748B');
export const ACCENT = hex('#2563EB');
export const ACCENT_2 = hex('#0EA5E9');
export const BORDER = hex('#E2E8F0');
export const HEADER_BG = hex('#F1F5F9');
export const SOFT_BG = hex('#EFF6FF');
export const WHITE: Rgb = [1, 1, 1];

// Advance widths (1/1000 em) for characters 32–126, from the Adobe Helvetica / Helvetica-Bold font metrics.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

/** Reduce text to what the standard fonts can show (Latin-1), spelling out the rupee sign. */
export function toLatin1(text: string): string {
  return text.normalize('NFC').replace(/₹\s?/g, 'Rs ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/gu, '?');
}

export function textWidth(text: string, size: number, bold = false): number {
  const w = bold ? W_BOLD : W_REG;
  let units = 0;
  for (const ch of toLatin1(text)) {
    const c = ch.charCodeAt(0);
    units += c >= 32 && c <= 126 ? w[c - 32] : 556;
  }
  return (units * size) / 1000;
}

/** Shorten text with "..." so it fits in `maxWidth` points. */
export function fitText(text: string, size: number, maxWidth: number, bold = false): string {
  const t = toLatin1(text);
  if (textWidth(t, size, bold) <= maxWidth) return t;
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(t.slice(0, mid) + '...', size, bold) <= maxWidth) lo = mid; else hi = mid - 1;
  }
  return lo > 0 ? t.slice(0, lo).trimEnd() + '...' : '';
}

function pdfString(text: string): string {
  let out = '(';
  for (const ch of toLatin1(text)) {
    const c = ch.charCodeAt(0);
    if (ch === '(' || ch === ')' || ch === '\\') out += '\\' + ch;
    else if (c < 32 || c > 126) out += '\\' + c.toString(8).padStart(3, '0');
    else out += ch;
  }
  return out + ')';
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (c: Rgb) => c.map(num).join(' ');

export interface PdfImage { width: number; height: number; jpeg: Uint8Array }

interface Page { ops: string[] }

/** Low-level page canvas. Coordinates are in points from the TOP-left corner (converted for PDF). */
export class PdfDocument {
  private readonly pages: Page[] = [];
  private readonly images: PdfImage[] = [];
  private readonly imageIds = new Map<PdfImage, number>();
  readonly title: string;
  readonly width: number;
  readonly height: number;

  constructor(title: string, size: { width: number; height: number } = A4) {
    this.title = title;
    this.width = size.width;
    this.height = size.height;
  }

  get pageCount(): number { return this.pages.length; }

  addPage(): number {
    this.pages.push({ ops: [] });
    return this.pages.length - 1;
  }

  private op(page: number, s: string): void {
    const p = this.pages[page];
    if (!p) throw new RangeError(`No page ${page}`);
    p.ops.push(s);
  }

  text(page: number, x: number, y: number, text: string, opts: { size?: number; bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center' } = {}): void {
    const size = opts.size ?? 10;
    const bold = opts.bold ?? false;
    const w = textWidth(text, size, bold);
    const left = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
    this.op(page, `BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(opts.color ?? INK)} rg ${num(left)} ${num(this.height - y - size * 0.8)} Td ${pdfString(text)} Tj ET`);
  }

  rect(page: number, x: number, y: number, w: number, h: number, fill: Rgb, stroke?: Rgb): void {
    const path = `${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re`;
    this.op(page, stroke ? `${rgb(fill)} rg ${rgb(stroke)} RG 0.6 w ${path} B` : `${rgb(fill)} rg ${path} f`);
  }

  line(page: number, x1: number, y1: number, x2: number, y2: number, color: Rgb = BORDER, width = 0.6): void {
    this.op(page, `${rgb(color)} RG ${num(width)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`);
  }

  image(page: number, img: PdfImage, x: number, y: number, w: number, h: number): void {
    let id = this.imageIds.get(img);
    if (id === undefined) {
      id = this.images.length;
      this.images.push(img);
      this.imageIds.set(img, id);
    }
    this.op(page, `q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.height - y - h)} cm /Im${id} Do Q`);
  }

  /** Serialise to PDF 1.4 bytes. */
  toBytes(): Uint8Array {
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (p: string | Uint8Array) => {
      // Content is Latin-1 by construction; encode byte-per-char so octal escapes and the binary marker stay intact.
      const b = typeof p === 'string' ? latin1Bytes(p) : p;
      chunks.push(b);
      length += b.length;
    };
    const obj = (n: number, body: string) => { offsets[n] = length; push(`${n} 0 obj\n${body}\nendobj\n`); };

    const nPages = this.pages.length;
    const pageObj = (i: number) => 5 + i * 2;
    const firstImage = 5 + nPages * 2;
    const total = firstImage + this.images.length; // objects 1..total-1

    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${this.pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${nPages} >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const xobjects = this.images.length ? ` /XObject << ${this.images.map((_, i) => `/Im${i} ${firstImage + i} 0 R`).join(' ')} >>` : '';
    this.pages.forEach((p, i) => {
      const content = p.ops.join('\n') + '\n';
      obj(pageObj(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects} >> /Contents ${pageObj(i) + 1} 0 R >>`);
      obj(pageObj(i) + 1, `<< /Length ${latin1Bytes(content).length} >>\nstream\n${content}endstream`);
    });
    this.images.forEach((img, i) => {
      const n = firstImage + i;
      offsets[n] = length;
      push(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`);
      push(img.jpeg);
      push('\nendstream\nendobj\n');
    });
    const info = total;
    obj(info, `<< /Title ${pdfString(this.title)} /Producer (IPL 2027 Mini Auction Hub) >>`);

    const xref = length;
    const rows = Array.from({ length: total }, (_, n) => (n === 0 ? '0000000000 65535 f \n' : `${String(offsets[n]).padStart(10, '0')} 00000 n \n`));
    push(`xref\n0 ${total + 1}\n${rows.join('')}${String(offsets[info]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }
}

function latin1Bytes(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

// ====================================================================== flowing report layout

export interface Column<Row> {
  header: string;
  /** Share of the table width (columns are scaled to fill it). */
  width: number;
  align?: 'left' | 'right' | 'center';
  value: (row: Row) => string;
  bold?: (row: Row) => boolean;
}

const MARGIN = 40;

/** Report pages with a running header and footer, a top-down cursor and automatic page breaks. */
export class Report {
  readonly doc: PdfDocument;
  readonly title: string;
  readonly subtitle: string;
  private readonly logo: PdfImage | undefined;
  private page = -1;
  private y = 0;
  private readonly bottom: number;

  constructor(title: string, subtitle: string, logo?: PdfImage) {
    this.title = title;
    this.subtitle = subtitle;
    this.logo = logo;
    this.doc = new PdfDocument(title);
    this.bottom = this.doc.height - MARGIN - 18;
    this.newPage();
  }

  get contentWidth(): number { return this.doc.width - 2 * MARGIN; }

  newPage(): void {
    this.page = this.doc.addPage();
    const d = this.doc;
    d.rect(this.page, 0, 0, d.width, 6, ACCENT);
    let x = MARGIN;
    if (this.logo) {
      const h = 34;
      const w = Math.min(60, (this.logo.width / this.logo.height) * h);
      d.image(this.page, this.logo, MARGIN, 22, w, h);
      x += w + 12;
    }
    d.text(this.page, x, 22, 'IPL 2027 Mini Auction Hub', { size: 9, bold: true, color: ACCENT });
    d.text(this.page, x, 34, fitText(this.title, 16, d.width - x - MARGIN, true), { size: 16, bold: true });
    d.text(this.page, x, 54, fitText(this.subtitle, 9, d.width - x - MARGIN), { size: 9, color: MUTED });
    d.line(this.page, MARGIN, 72, d.width - MARGIN, 72);
    this.y = 84;
  }

  private ensure(height: number): void {
    if (this.y + height > this.bottom) this.newPage();
  }

  heading(text: string): void {
    this.ensure(40);
    this.y += 6;
    this.doc.text(this.page, MARGIN, this.y, fitText(text, 12.5, this.contentWidth, true), { size: 12.5, bold: true });
    this.y += 20;
  }

  paragraph(text: string, opts: { size?: number; color?: Rgb } = {}): void {
    const size = opts.size ?? 9.5;
    const words = toLatin1(text).split(/\s+/);
    let line = '';
    const flush = () => {
      if (!line) return;
      this.ensure(size + 5);
      this.doc.text(this.page, MARGIN, this.y, line, { size, color: opts.color ?? MUTED });
      this.y += size + 4;
      line = '';
    };
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (textWidth(next, size) > this.contentWidth && line) { flush(); line = w; } else line = next;
    }
    flush();
    this.y += 4;
  }

  /** A row of label/value boxes, e.g. purse and squad statistics. */
  stats(items: { label: string; value: string }[]): void {
    const gap = 8;
    const w = (this.contentWidth - gap * (items.length - 1)) / items.length;
    this.ensure(46);
    items.forEach((it, i) => {
      const x = MARGIN + i * (w + gap);
      this.doc.rect(this.page, x, this.y, w, 40, SOFT_BG, BORDER);
      this.doc.text(this.page, x + 8, this.y + 7, fitText(it.label.toUpperCase(), 7, w - 16, true), { size: 7, bold: true, color: MUTED });
      this.doc.text(this.page, x + 8, this.y + 20, fitText(it.value, 12, w - 16, true), { size: 12, bold: true });
    });
    this.y += 52;
  }

  table<Row>(columns: Column<Row>[], rows: readonly Row[], opts: { empty?: string } = {}): void {
    const totalShare = columns.reduce((n, c) => n + c.width, 0);
    const widths = columns.map((c) => (c.width / totalShare) * this.contentWidth);
    const rowH = 16;
    const size = 8.5;
    const header = () => {
      this.doc.rect(this.page, MARGIN, this.y, this.contentWidth, rowH + 2, HEADER_BG);
      let x = MARGIN;
      columns.forEach((c, i) => {
        const tx = c.align === 'right' ? x + widths[i] - 5 : c.align === 'center' ? x + widths[i] / 2 : x + 5;
        this.doc.text(this.page, tx, this.y + 5, fitText(c.header, 7.5, widths[i] - 10, true), { size: 7.5, bold: true, color: MUTED, align: c.align ?? 'left' });
        x += widths[i];
      });
      this.y += rowH + 2;
    };
    this.ensure(rowH * 3);
    header();
    if (rows.length === 0) {
      this.doc.text(this.page, MARGIN + 5, this.y + 5, opts.empty ?? 'None', { size, color: MUTED });
      this.y += rowH + 8;
      return;
    }
    rows.forEach((row, r) => {
      if (this.y + rowH > this.bottom) { this.newPage(); header(); }
      if (r % 2 === 1) this.doc.rect(this.page, MARGIN, this.y, this.contentWidth, rowH, [0.985, 0.988, 0.992]);
      let x = MARGIN;
      columns.forEach((c, i) => {
        const bold = c.bold?.(row) ?? false;
        const text = fitText(c.value(row), size, widths[i] - 10, bold);
        const tx = c.align === 'right' ? x + widths[i] - 5 : c.align === 'center' ? x + widths[i] / 2 : x + 5;
        this.doc.text(this.page, tx, this.y + 4.5, text, { size, bold, align: c.align ?? 'left' });
        x += widths[i];
      });
      this.doc.line(this.page, MARGIN, this.y + rowH, MARGIN + this.contentWidth, this.y + rowH);
      this.y += rowH;
    });
    this.y += 12;
  }

  /** Finish: page numbers and the generation note on every page. */
  toBytes(generatedAt: Date): Uint8Array {
    const n = this.doc.pageCount;
    const stamp = `Generated ${generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC from the auction server's records`;
    for (let i = 0; i < n; i++) {
      const y = this.doc.height - MARGIN + 2;
      this.doc.line(i, MARGIN, y - 6, this.doc.width - MARGIN, y - 6);
      this.doc.text(i, MARGIN, y, stamp, { size: 7.5, color: MUTED });
      this.doc.text(i, this.doc.width - MARGIN, y, `Page ${i + 1} of ${n}`, { size: 7.5, color: MUTED, align: 'right' });
    }
    return this.doc.toBytes();
  }
}
