import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ContentBlock, DocumentRecord } from '../types.ts';

// Bundle the worker locally so PDF import works 100% offline in both web and Electron builds.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RawPdfItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  hasEOL: boolean;
}

interface TextLine {
  y: number;
  height: number;
  text: string;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatPdfDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // PDF date format looks like D:20240314123000-05'00'
  const match = raw.match(/^D:(\d{4})(\d{2})?(\d{2})?/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2] || '1') - 1;
  const day = Number(match[3] || '1');
  const dt = new Date(year, month, day);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 12;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function groupItemsIntoLines(items: RawPdfItem[]): TextLine[] {
  if (items.length === 0) return [];
  // Sort top-to-bottom (descending PDF y), then left-to-right (ascending x)
  const sorted = [...items].sort((a, b) => {
    const yDiff = b.y - a.y;
    const tol = Math.max(a.height, b.height, 8) * 0.45;
    if (Math.abs(yDiff) > tol) return yDiff;
    return a.x - b.x;
  });

  const rows: Array<{ y: number; height: number; items: RawPdfItem[] }> = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    const tol = last ? Math.max(last.height, item.height, 8) * 0.5 : 4;
    if (last && Math.abs(last.y - item.y) <= tol) {
      last.items.push(item);
      last.height = Math.max(last.height, item.height);
    } else {
      rows.push({ y: item.y, height: item.height, items: [item] });
    }
  }

  const lines: TextLine[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let lineText = '';
    let prevEndX = -Infinity;
    for (const part of row.items) {
      const piece = part.str;
      if (!piece) continue;
      if (lineText && prevEndX > -Infinity) {
        const gap = part.x - prevEndX;
        const spaceThreshold = Math.max(1.5, (part.height || row.height || 10) * 0.18);
        if (gap > spaceThreshold && !lineText.endsWith(' ') && !piece.startsWith(' ')) {
          lineText += ' ';
        }
      }
      lineText += piece;
      prevEndX = part.x + part.width;
    }
    const cleaned = lineText.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      lines.push({
        y: row.y,
        height: row.height || 12,
        text: cleaned,
      });
    }
  }

  return lines;
}

const BULLET_PREFIX_RE = /^(?:[•◦▪‣▸►–—*-])\s+(.*)$/;
const NUMBERED_PREFIX_RE = /^(\d{1,3})[.)]\s+(.*)$/;

export async function parsePdfFileToDocument(file: File): Promise<DocumentRecord> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });
  const pdf = await loadingTask.promise;

  try {
    const metaResult = await pdf.getMetadata().catch(() => null);
    const info = (metaResult?.info ?? {}) as Record<string, unknown>;

    const baseTitle = file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();
    const pdfTitle = typeof info.Title === 'string' && info.Title.trim() ? info.Title.trim() : '';
    const pdfAuthor =
      typeof info.Author === 'string' && info.Author.trim() ? info.Author.trim() : '';
    const publishedDate =
      formatPdfDate(info.CreationDate) ||
      formatPdfDate(info.ModDate) ||
      new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const pageLinesList: TextLine[][] = [];
    const allHeights: number[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rawItems: RawPdfItem[] = [];

      for (const entry of textContent.items) {
        if (!('str' in entry)) continue;
        const str = entry.str;
        if (!str || !str.trim()) continue;
        const transform = entry.transform || [1, 0, 0, 1, 0, 0];
        const x = Number(transform[4] || 0);
        const y = Number(transform[5] || 0);
        const height =
          Number(entry.height) > 0
            ? Number(entry.height)
            : Math.hypot(Number(transform[0] || 0), Number(transform[1] || 0)) || 12;
        rawItems.push({
          str,
          x,
          y,
          width: Number(entry.width || 0),
          height,
          hasEOL: Boolean(entry.hasEOL),
        });
        if (str.trim().length >= 3) {
          allHeights.push(Math.round(height * 10) / 10);
        }
      }

      const lines = groupItemsIntoLines(rawItems);
      if (lines.length > 0) {
        pageLinesList.push(lines);
      }
    }

    const totalLines = pageLinesList.reduce((acc, l) => acc + l.length, 0);
    if (totalLines === 0) {
      throw new Error(
        'No selectable text was found in this PDF. It may be a scanned image PDF that requires OCR before formatting.'
      );
    }

    const bodyHeight = computeMedian(allHeights);
    const blocks: ContentBlock[] = [];
    let detectedTitle = pdfTitle;

    const pushParagraph = (lines: string[]) => {
      const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
      if (!joined) return;
      blocks.push({
        id: makeId('p'),
        type: 'paragraph',
        text: joined,
      });
    };

    const pushList = (ordered: boolean, items: string[], start?: number) => {
      if (items.length === 0) return;
      blocks.push({
        id: makeId('l'),
        type: 'list',
        ordered,
        start: ordered && start && start > 1 ? start : undefined,
        items,
      });
    };

    for (let pIdx = 0; pIdx < pageLinesList.length; pIdx++) {
      const lines = pageLinesList[pIdx];
      let paraBuffer: string[] = [];
      let listBuffer: { ordered: boolean; items: string[]; start?: number } | null = null;

      const flushPara = () => {
        if (paraBuffer.length > 0) {
          pushParagraph(paraBuffer);
          paraBuffer = [];
        }
      };

      const flushList = () => {
        if (listBuffer) {
          pushList(listBuffer.ordered, listBuffer.items, listBuffer.start);
          listBuffer = null;
        }
      };

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const prev = i > 0 ? lines[i - 1] : null;
        const yGap = prev ? prev.y - line.y : 0;
        const isLargeGap = prev !== null && yGap > Math.max(prev.height, line.height, bodyHeight) * 1.55;
        const isHeading =
          line.height >= bodyHeight * 1.18 &&
          line.text.length <= 120 &&
          !BULLET_PREFIX_RE.test(line.text) &&
          !NUMBERED_PREFIX_RE.test(line.text);

        if (isHeading) {
          flushPara();
          flushList();
          if (!detectedTitle && pIdx === 0 && blocks.length === 0 && line.height >= bodyHeight * 1.3) {
            detectedTitle = line.text;
            continue;
          }
          blocks.push({
            id: makeId('h'),
            type: 'heading',
            level: line.height >= bodyHeight * 1.38 ? 2 : 3,
            text: line.text,
          });
          continue;
        }

        const bulletMatch = line.text.match(BULLET_PREFIX_RE);
        if (bulletMatch) {
          flushPara();
          if (!listBuffer || listBuffer.ordered) {
            flushList();
            listBuffer = { ordered: false, items: [] };
          }
          listBuffer.items.push(bulletMatch[1].trim());
          continue;
        }

        const numMatch = line.text.match(NUMBERED_PREFIX_RE);
        if (numMatch) {
          flushPara();
          const numVal = Number(numMatch[1]);
          if (!listBuffer || !listBuffer.ordered) {
            flushList();
            listBuffer = { ordered: true, items: [], start: numVal };
          }
          listBuffer.items.push(numMatch[2].trim());
          continue;
        }

        // Regular prose line: either continues a list item (small gap) or belongs to a paragraph
        if (listBuffer) {
          if (!isLargeGap && listBuffer.items.length > 0 && !/^[A-Z]/.test(line.text)) {
            listBuffer.items[listBuffer.items.length - 1] += ` ${line.text}`;
            continue;
          }
          flushList();
        }

        if (isLargeGap) {
          flushPara();
        }

        // Rejoin hyphenated line breaks cleanly
        if (paraBuffer.length > 0) {
          const last = paraBuffer[paraBuffer.length - 1];
          if (/[a-zA-Z]-$/.test(last) && /^[a-z]/.test(line.text)) {
            paraBuffer[paraBuffer.length - 1] = last.slice(0, -1) + line.text;
            continue;
          }
        }
        paraBuffer.push(line.text);
      }

      flushPara();
      flushList();
    }

    const now = Date.now();
    return {
      id: makeId('doc'),
      sourceType: 'pdf',
      createdAt: now,
      updatedAt: now,
      metadata: {
        title: detectedTitle || baseTitle || 'Untitled PDF',
        author: pdfAuthor,
        publishedDate,
        siteName: file.name,
        sourceUrl: '',
        customHeader: 'ampersand Reading Edition',
        customFooter: 'Prepared locally with ampersand',
        showTitle: true,
        showByline: Boolean(pdfAuthor),
        showDate: Boolean(publishedDate),
        showSourceUrl: false,
        showCustomHeader: false,
        showCustomFooter: false,
      },
      blocks,
      highlights: [],
    };
  } finally {
    await loadingTask.destroy();
  }
}
