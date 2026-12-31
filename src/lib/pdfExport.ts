import { jsPDF } from 'jspdf';
import { buildStyledRuns } from './textRuns.ts';
import { resolveUnicodeBullet } from './unicode.ts';
import { HIGHLIGHT_SWATCHES } from '../types.ts';
import type {
  ContentBlock,
  DocumentRecord,
  FontChoice,
  HighlightColor,
  StyleSettings,
  TextAlignment,
  TextHighlight,
  TextStyleMark,
} from '../types.ts';

export function sanitizePdfBasename(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
  return cleaned || 'ampersand-document';
}

export function getPdfFilename(title: string): string {
  return `${sanitizePdfBasename(title)}.pdf`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function normalizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013]/g, '-')
    .replace(/[\u2014]/g, '--')
    .replace(/[\u2026]/g, '...')
    .replace(/\u00a0/g, ' ');
}

function isWinAnsiSafe(char: string): boolean {
  const code = char.codePointAt(0);
  if (code === undefined) return true;
  if (code >= 0x20 && code <= 0x7e) return true;
  if (code >= 0xa0 && code <= 0xff) return true;
  if (code === 0x2022) return true; // standard bullet
  return false;
}

function renderGlyphPng(symbol: string, fontSizePt: number): { dataUrl: string; sizePt: number } | null {
  try {
    const px = 96;
    const canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `64px "Linux Libertine", "Libertinus Serif", "Hanken Grotesk", "Segoe UI Symbol", "Apple Symbols", sans-serif`;
    ctx.fillText(symbol, px / 2, px / 2 + 2);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      sizePt: fontSizePt * 0.95,
    };
  } catch {
    return null;
  }
}

async function loadImageAsDataUrl(
  src: string
): Promise<{ dataUrl: string; width: number; height: number; format: 'JPEG' | 'PNG' } | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        // Cap max raster dimension so PDFs stay crisp and lightweight
        const maxDim = 1800;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const isPng = src.toLowerCase().endsWith('.png') || src.startsWith('data:image/png');
        const format = isPng ? 'PNG' : 'JPEG';
        const dataUrl = canvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.88);
        resolve({ dataUrl, width: canvas.width, height: canvas.height, format });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function pdfFontFor(choice: FontChoice): 'times' | 'helvetica' | 'courier' {
  if (choice === 'serif') return 'times';
  if (choice === 'mono') return 'courier';
  return 'helvetica';
}

function pdfFontStyleFor(bold: boolean, italic: boolean): 'normal' | 'italic' | 'bold' | 'bolditalic' {
  if (bold && italic) return 'bolditalic';
  if (bold) return 'bold';
  if (italic) return 'italic';
  return 'normal';
}

interface TextSegment {
  text: string;
  colorHex?: string;
  noteNum?: number;
  fontStyle: 'normal' | 'italic' | 'bold' | 'bolditalic';
}

function buildSegments(
  rawText: string,
  highlights: TextHighlight[],
  styleMarks: TextStyleMark[],
  baseBold: boolean,
  baseItalic: boolean,
  noteNumberById: Map<string, number>
): TextSegment[] {
  const runs = buildStyledRuns(rawText, highlights, styleMarks, baseBold, baseItalic);
  if (runs.length === 0) return [{ text: '', fontStyle: pdfFontStyleFor(baseBold, baseItalic) }];
  return runs.map((run) => ({
    text: normalizeWinAnsi(run.text),
    colorHex: run.color ? HIGHLIGHT_SWATCHES[run.color]?.hex : undefined,
    noteNum: run.noteHlId ? noteNumberById.get(run.noteHlId) : undefined,
    fontStyle: pdfFontStyleFor(run.bold, run.italic),
  }));
}

interface WrappedToken {
  text: string;
  colorHex?: string;
  noteNum?: number;
  fontStyle: 'normal' | 'italic' | 'bold' | 'bolditalic';
  width: number;
}

export async function exportDocumentToPdf(
  doc: DocumentRecord,
  settings: StyleSettings
): Promise<string> {
  // US Letter in points (72 pt = 1 in)
  const pdf = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' });
  const pageWidth = pdf.internal.pageSize.getWidth(); // 612pt
  const pageHeight = pdf.internal.pageSize.getHeight(); // 792pt
  const marginX = 54; // 0.75 in
  const marginY = 50; // ~0.7 in
  const printableWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginY;

  const visibleBlocks = doc.blocks.filter((b) => !b.hidden);
  const visibleBlockIds = new Set(visibleBlocks.map((b) => b.id));
  const visibleHighlights = doc.highlights.filter((h) => visibleBlockIds.has(h.blockId));
  const notesWithText = visibleHighlights.filter((h) => h.note.trim().length > 0);
  const noteNumberById = new Map<string, number>();
  if (settings.notesPlacement !== 'hidden') {
    notesWithText.forEach((h, idx) => noteNumberById.set(h.id, idx + 1));
  }

  const highlightsByBlock = new Map<string, TextHighlight[]>();
  for (const hl of visibleHighlights) {
    const key = hl.itemIndex !== undefined ? `${hl.blockId}:${hl.itemIndex}` : hl.blockId;
    const list = highlightsByBlock.get(key) || [];
    list.push(hl);
    highlightsByBlock.set(key, list);
  }

  const stylesByBlock = new Map<string, TextStyleMark[]>();
  for (const m of doc.textStyles ?? []) {
    if (!visibleBlockIds.has(m.blockId)) continue;
    const key = m.itemIndex !== undefined ? `${m.blockId}:${m.itemIndex}` : m.blockId;
    const list = stylesByBlock.get(key) || [];
    list.push(m);
    stylesByBlock.set(key, list);
  }

  const showMarginNotes = settings.notesPlacement === 'margin' && notesWithText.length > 0;
  const showFootnotes = settings.notesPlacement === 'footnotes' && notesWithText.length > 0;
  const marginColGap = 20;
  const marginColWidth = showMarginNotes ? 140 : 0;
  const contentWidth = showMarginNotes
    ? printableWidth - marginColWidth - marginColGap
    : printableWidth;

  const baseFontPt = settings.fontSizePx * 0.75; // px -> pt (16px = 12pt)
  const lineHeightFactor =
    settings.lineHeight === 'compact' ? 1.38 : settings.lineHeight === 'relaxed' ? 1.72 : 1.54;
  const resolvedHeadingFont: FontChoice =
    settings.headingFont === 'match' ? settings.fontFamily : settings.headingFont;

  let y = marginY;
  const glyphCache = new Map<string, { dataUrl: string; sizePt: number } | null>();

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > maxY && y > marginY + 1) {
      pdf.addPage();
      y = marginY;
    }
  };

  const drawHorizontalRule = (x: number, width: number, yPos: number, alpha = 0.35) => {
    const r = Math.round(82 * alpha + 255 * (1 - alpha));
    const g = Math.round(96 * alpha + 255 * (1 - alpha));
    const b = Math.round(110 * alpha + 255 * (1 - alpha));
    pdf.setDrawColor(r, g, b);
    pdf.setLineWidth(0.6);
    pdf.line(x, yPos, x + width, yPos);
  };

  const drawRichText = (
    rawText: string,
    x: number,
    maxWidth: number,
    fontName: 'times' | 'helvetica' | 'courier',
    fontStyle: 'normal' | 'italic' | 'bold' | 'bolditalic',
    fontSizePt: number,
    align: TextAlignment,
    colorRgb: [number, number, number],
    highlights: TextHighlight[] = [],
    leadingFactor = lineHeightFactor,
    measureOnly = false,
    styleMarks: TextStyleMark[] = []
  ): number => {
    const baseBold = fontStyle === 'bold' || fontStyle === 'bolditalic';
    const baseItalic = fontStyle === 'italic' || fontStyle === 'bolditalic';
    pdf.setFont(fontName, fontStyle);
    pdf.setFontSize(fontSizePt);
    const lineStep = fontSizePt * leadingFactor;

    const segments = buildSegments(
      rawText,
      highlights,
      styleMarks,
      baseBold,
      baseItalic,
      noteNumberById
    );
    // Split segments into explicit lines first so blank lines never collapse,
    // and keep consecutive/leading space runs intact within each line.
    const explicitLines: Array<
      Array<{
        text: string;
        colorHex?: string;
        noteNum?: number;
        fontStyle: 'normal' | 'italic' | 'bold' | 'bolditalic';
      }>
    > = [[]];
    for (const seg of segments) {
      const subLines = seg.text.split('\n');
      subLines.forEach((sub, sIdx) => {
        if (sIdx > 0) explicitLines.push([]);
        if (!sub) return;
        const parts = sub.split(/( +)/);
        parts.forEach((part, pIdx) => {
          if (!part) return;
          const isVeryLast = sIdx === subLines.length - 1 && pIdx === parts.length - 1;
          explicitLines[explicitLines.length - 1].push({
            text: part,
            colorHex: seg.colorHex,
            noteNum: isVeryLast ? seg.noteNum : undefined,
            fontStyle: seg.fontStyle,
          });
        });
      });
    }

    const lines: WrappedToken[][] = [];
    for (const rawLineTokens of explicitLines) {
      if (rawLineTokens.length === 0) {
        lines.push([]);
        continue;
      }
      let currentLine: WrappedToken[] = [];
      let currentLineWidth = 0;
      let justSoftWrapped = false;

      for (const tok of rawLineTokens) {
        const isSpace = /^ +$/.test(tok.text);
        if (isSpace && justSoftWrapped && currentLine.length === 0) continue;

        pdf.setFont(fontName, tok.fontStyle);
        pdf.setFontSize(fontSizePt);
        const noteExtra = tok.noteNum !== undefined ? fontSizePt * 0.65 : 0;
        const w = pdf.getTextWidth(tok.text) + noteExtra;

        if (currentLine.length > 0 && currentLineWidth + w > maxWidth && !isSpace) {
          lines.push(currentLine);
          currentLine = [];
          currentLineWidth = 0;
          justSoftWrapped = true;
        }

        // Break extremely long unbroken words safely
        if (w > maxWidth && currentLine.length === 0 && !isSpace) {
          const chunks = pdf.splitTextToSize(tok.text, maxWidth) as string[];
          chunks.forEach((c, cIdx) => {
            const cw = pdf.getTextWidth(c);
            if (cIdx < chunks.length - 1) {
              lines.push([{ text: c, colorHex: tok.colorHex, fontStyle: tok.fontStyle, width: cw }]);
            } else {
              currentLine = [
                {
                  text: c,
                  colorHex: tok.colorHex,
                  noteNum: tok.noteNum,
                  fontStyle: tok.fontStyle,
                  width: cw + noteExtra,
                },
              ];
              currentLineWidth = cw + noteExtra;
            }
          });
          justSoftWrapped = false;
          continue;
        }

        currentLine.push({
          text: tok.text,
          colorHex: tok.colorHex,
          noteNum: tok.noteNum,
          fontStyle: tok.fontStyle,
          width: w,
        });
        currentLineWidth += w;
        justSoftWrapped = false;
      }

      lines.push(currentLine);
    }

    if (measureOnly) {
      return Math.max(lineStep, lines.length * lineStep);
    }

    for (const line of lines) {
      ensureSpace(lineStep);
      const totalWidth = line.reduce((sum, t) => sum + t.width, 0);
      let cursorX = x;
      if (align === 'center') cursorX = x + Math.max(0, (maxWidth - totalWidth) / 2);
      else if (align === 'right') cursorX = x + Math.max(0, maxWidth - totalWidth);

      const baselineY = y + fontSizePt;
      for (const tok of line) {
        if (tok.colorHex) {
          const [r, g, b] = hexToRgb(tok.colorHex);
          pdf.setFillColor(r, g, b);
          pdf.rect(cursorX - 0.5, y + fontSizePt * 0.14, tok.width + 1, fontSizePt * 1.15, 'F');
        }
        pdf.setFont(fontName, tok.fontStyle);
        pdf.setFontSize(fontSizePt);
        pdf.setTextColor(colorRgb[0], colorRgb[1], colorRgb[2]);
        pdf.text(tok.text, cursorX, baselineY);
        const textOnlyWidth = pdf.getTextWidth(tok.text);
        if (tok.noteNum !== undefined) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(fontSizePt * 0.65);
          pdf.setTextColor(0, 0, 0);
          pdf.text(String(tok.noteNum), cursorX + textOnlyWidth + 1, baselineY - fontSizePt * 0.36);
        }
        cursorX += tok.width;
      }
      y += lineStep;
    }

    return Math.max(lineStep, lines.length * lineStep);
  };

  // Preload images in parallel
  const imageDataMap = new Map<
    string,
    { dataUrl: string; width: number; height: number; format: 'JPEG' | 'PNG' }
  >();
  if (!settings.hideImages && settings.imageScale > 0) {
    const imgBlocks = visibleBlocks.filter((b): b is Extract<ContentBlock, { type: 'image' }> => b.type === 'image');
    const results = await Promise.all(
      imgBlocks.map(async (b) => ({ id: b.id, data: await loadImageAsDataUrl(b.src) }))
    );
    for (const r of results) {
      if (r.data) imageDataMap.set(r.id, r.data);
    }
  }

  const { metadata } = doc;
  const mutedRgb: [number, number, number] = [82, 96, 110];
  const blackRgb: [number, number, number] = [0, 0, 0];
  const metaPdfFont = pdfFontFor(settings.metaFont);

  // 1. Custom Print Header
  if (metadata.showCustomHeader && metadata.customHeader.trim()) {
    drawRichText(
      metadata.customHeader.trim(),
      marginX,
      printableWidth,
      metaPdfFont,
      'normal',
      baseFontPt * 0.78,
      settings.headerAlignment,
      mutedRgb,
      [],
      1.35
    );
    if (metadata.showHeaderDivider !== false) {
      y += 4;
      drawHorizontalRule(marginX, printableWidth, y, 0.35);
      y += 14;
    } else {
      y += 12;
    }
  }

  // 2. Document Title & Metadata Header
  const metaItems: Array<{ key: string; value: string; mono?: boolean }> = [];
  if (metadata.showByline && metadata.author.trim()) {
    metaItems.push({ key: 'author', value: metadata.author.trim() });
  }
  if (metadata.showDate && metadata.publishedDate.trim()) {
    metaItems.push({ key: 'date', value: metadata.publishedDate.trim(), mono: true });
  }
  if (metadata.showSourceUrl && metadata.sourceUrl.trim()) {
    metaItems.push({ key: 'source', value: metadata.sourceUrl.trim(), mono: true });
  }

  if (metadata.showTitle || metaItems.length > 0) {
    if (metadata.showTitle) {
      drawRichText(
        metadata.title || 'Untitled Document',
        marginX,
        contentWidth,
        pdfFontFor(resolvedHeadingFont),
        'bold',
        baseFontPt * 1.95,
        settings.headerAlignment,
        blackRgb,
        [],
        1.18
      );
      y += 6;
    }

    if (metaItems.length > 0) {
      const metaParts: string[] = [];
      metaItems.forEach((item, idx) => {
        const prev = idx > 0 ? metaItems[idx - 1] : null;
        if (prev?.key === 'author' && item.key === 'date') {
          metaParts.push('·');
        } else if (idx > 0) {
          metaParts.push('  ');
        }
        metaParts.push(item.value);
      });
      drawRichText(
        metaParts.join(' '),
        marginX,
        contentWidth,
        metaPdfFont,
        'normal',
        baseFontPt * 0.82,
        settings.headerAlignment,
        mutedRgb,
        [],
        1.35
      );
    }

    if (metadata.showTitleDivider !== false) {
      y += 10;
      drawHorizontalRule(marginX, contentWidth, y, 0.38);
      y += 16;
    } else {
      y += 14;
    }
  }

  // Track margin notes to place neatly on the right column of the page where their block sits
  const renderedMarginNoteIds = new Set<string>();
  let marginNotesBottomYByPage = new Map<number, number>();
  const flushMarginNotesForBlock = (blockId: string) => {
    if (!showMarginNotes) return;
    const blockNotes = notesWithText.filter(
      (n) => n.blockId === blockId && !renderedMarginNoteIds.has(n.id)
    );
    if (!blockNotes.length) return;

    const currentPage = pdf.getNumberOfPages();
    const noteX = marginX + contentWidth + marginColGap;
    const prevY = marginNotesBottomYByPage.get(currentPage) ?? marginY;
    let ny = Math.max(prevY, Math.min(y - 16, maxY - 40));

    const savedPage = currentPage;
    const savedY = y;

    for (const hl of blockNotes) {
      const num = noteNumberById.get(hl.id);
      const swatchHex = HIGHLIGHT_SWATCHES[hl.color]?.hex || '#B2B9AE';
      const [sr, sg, sb] = hexToRgb(swatchHex);
      const textH = drawRichText(
        hl.note.trim(),
        noteX + 6,
        marginColWidth - 12,
        'helvetica',
        'normal',
        baseFontPt * 0.72,
        'left',
        blackRgb,
        [],
        1.35,
        true
      );
      const boxH = textH + 20;
      if (ny + boxH > maxY) {
        break; // Avoid clipping off bottom; remaining notes fall back to endnotes
      }
      pdf.setFillColor(250, 251, 251);
      pdf.setDrawColor(200, 208, 214);
      pdf.setLineWidth(0.5);
      pdf.rect(noteX, ny, marginColWidth, boxH, 'FD');

      pdf.setFillColor(sr, sg, sb);
      pdf.rect(noteX + 6, ny + 5, 32, 10, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(0, 0, 0);
      pdf.text(`Note ${num ?? ''}`, noteX + 9, ny + 12.2);

      y = ny + 16;
      drawRichText(
        hl.note.trim(),
        noteX + 6,
        marginColWidth - 12,
        'helvetica',
        'normal',
        baseFontPt * 0.72,
        'left',
        blackRgb,
        [],
        1.35
      );
      ny += boxH + 8;
      renderedMarginNoteIds.add(hl.id);
    }

    marginNotesBottomYByPage.set(savedPage, ny);
    y = savedY;
  };

  // 3. Render Content Blocks
  for (const block of visibleBlocks) {
    if (block.type === 'heading') {
      const headingFont = pdfFontFor(block.font ?? resolvedHeadingFont);
      const headingStyle = pdfFontStyleFor(block.bold ?? true, block.italic ?? false);
      const blockStyles = stylesByBlock.get(block.id) || [];
      const scale = block.level === 2 ? 1.4 : block.level === 3 ? 1.18 : 1.05;
      const align = block.align ?? settings.bodyAlignment;
      y += block.level === 2 ? 14 : 10;
      ensureSpace(baseFontPt * scale * 2.2); // keep with following line
      drawRichText(
        block.text,
        marginX,
        contentWidth,
        headingFont,
        headingStyle,
        baseFontPt * scale,
        align,
        blackRgb,
        [],
        1.25,
        false,
        blockStyles
      );
      y += 5;
      continue;
    }

    if (block.type === 'paragraph') {
      const align = block.align ?? settings.bodyAlignment;
      const font = pdfFontFor(block.font ?? settings.fontFamily);
      const fontStyle = pdfFontStyleFor(block.bold ?? false, block.italic ?? false);
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      y += 3;
      drawRichText(
        block.text,
        marginX,
        contentWidth,
        font,
        fontStyle,
        baseFontPt,
        align,
        blackRgb,
        blockHighlights,
        lineHeightFactor,
        false,
        blockStyles
      );
      flushMarginNotesForBlock(block.id);
      y += 6;
      continue;
    }

    if (block.type === 'blockquote') {
      const align = block.align ?? settings.bodyAlignment;
      const font = pdfFontFor(block.font ?? settings.fontFamily);
      const quoteStyle = pdfFontStyleFor(block.bold ?? false, block.italic ?? true);
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      const padX = 14;
      const padY = 10;
      const innerW = contentWidth - padX * 2;
      const quoteH = drawRichText(
        block.text,
        marginX + padX,
        innerW,
        font,
        quoteStyle,
        baseFontPt,
        align,
        blackRgb,
        blockHighlights,
        lineHeightFactor,
        true,
        blockStyles
      );
      const attrH = block.attribution
        ? drawRichText(
            `-- ${block.attribution}`,
            marginX + padX,
            innerW,
            metaPdfFont,
            'normal',
            baseFontPt * 0.8,
            align,
            mutedRgb,
            [],
            1.35,
            true
          ) + 6
        : 0;
      const boxH = quoteH + attrH + padY * 2;
      y += 6;
      ensureSpace(boxH);
      pdf.setFillColor(247, 248, 248);
      pdf.setDrawColor(200, 208, 214);
      pdf.setLineWidth(0.6);
      pdf.rect(marginX, y, contentWidth, boxH, 'FD');
      y += padY;
      drawRichText(
        block.text,
        marginX + padX,
        innerW,
        font,
        quoteStyle,
        baseFontPt,
        align,
        blackRgb,
        blockHighlights,
        lineHeightFactor,
        false,
        blockStyles
      );
      if (block.attribution) {
        y += 6;
        drawRichText(
          `-- ${block.attribution}`,
          marginX + padX,
          innerW,
          metaPdfFont,
          'normal',
          baseFontPt * 0.8,
          align,
          mutedRgb,
          [],
          1.35
        );
      }
      y += padY + 8;
      flushMarginNotesForBlock(block.id);
      continue;
    }

    if (block.type === 'list') {
      const font = pdfFontFor(block.font ?? settings.fontFamily);
      const listFontStyle = pdfFontStyleFor(block.bold ?? false, block.italic ?? false);
      const align = block.align ?? settings.bodyAlignment;
      const effectiveBulletStyle = block.bulletStyle ?? settings.listBulletStyle;
      const effectiveCode =
        block.bulletCode !== undefined ? block.bulletCode : settings.listBulletCode;
      const customSymbol =
        !block.ordered && effectiveBulletStyle === 'unicode'
          ? resolveUnicodeBullet(effectiveCode)
          : null;

      let customGlyph: { dataUrl: string; sizePt: number } | null = null;
      if (customSymbol && !isWinAnsiSafe(customSymbol)) {
        if (!glyphCache.has(customSymbol)) {
          glyphCache.set(customSymbol, renderGlyphPng(customSymbol, baseFontPt));
        }
        customGlyph = glyphCache.get(customSymbol) ?? null;
      }

      const startNum = block.ordered && block.start && block.start > 1 ? block.start : 1;
      const boxPadX = block.quoteStyle ? 14 : 0;
      const boxPadY = block.quoteStyle ? 10 : 0;
      const itemIndent = 18;
      const listStartY = y + 4;

      if (block.quoteStyle) {
        // Measure total height so the quote box wraps cleanly
        let estH = boxPadY * 2;
        block.items.forEach((item, idx) => {
          const itemHl = highlightsByBlock.get(`${block.id}:${idx}`) || [];
          const itemStyles = stylesByBlock.get(`${block.id}:${idx}`) || [];
          estH +=
            drawRichText(
              item,
              marginX + boxPadX + itemIndent,
              contentWidth - boxPadX * 2 - itemIndent,
              font,
              listFontStyle,
              baseFontPt,
              align,
              blackRgb,
              itemHl,
              lineHeightFactor,
              true,
              itemStyles
            ) + 4;
        });
        ensureSpace(Math.min(estH, maxY - marginY));
        if (listStartY + estH <= maxY) {
          pdf.setFillColor(247, 248, 248);
          pdf.setDrawColor(200, 208, 214);
          pdf.setLineWidth(0.6);
          pdf.rect(marginX, listStartY, contentWidth, estH, 'FD');
        }
        y = listStartY + boxPadY;
      } else {
        y = listStartY;
      }

      block.items.forEach((item, idx) => {
        const itemHl = highlightsByBlock.get(`${block.id}:${idx}`) || [];
        const itemStyles = stylesByBlock.get(`${block.id}:${idx}`) || [];
        const markerText = block.ordered
          ? `${startNum + idx}.`
          : customSymbol && isWinAnsiSafe(customSymbol)
            ? customSymbol
            : '•';
        ensureSpace(baseFontPt * lineHeightFactor + 4);
        const markerX = marginX + boxPadX + 4;
        const textX = marginX + boxPadX + itemIndent;
        const textMaxW = contentWidth - boxPadX * 2 - itemIndent;

        if (customGlyph) {
          pdf.addImage(
            customGlyph.dataUrl,
            'PNG',
            markerX - 1,
            y + baseFontPt * 0.16,
            customGlyph.sizePt,
            customGlyph.sizePt
          );
        } else {
          pdf.setFont(font, listFontStyle);
          pdf.setFontSize(baseFontPt);
          pdf.setTextColor(0, 0, 0);
          pdf.text(markerText, markerX, y + baseFontPt);
        }

        drawRichText(
          item,
          textX,
          textMaxW,
          font,
          listFontStyle,
          baseFontPt,
          align,
          blackRgb,
          itemHl,
          lineHeightFactor,
          false,
          itemStyles
        );
        y += 4;
      });

      y += block.quoteStyle ? boxPadY + 6 : 6;
      flushMarginNotesForBlock(block.id);
      continue;
    }

    if (block.type === 'image') {
      if (settings.hideImages || settings.imageScale === 0) continue;
      const loaded = imageDataMap.get(block.id);
      const scaleFactor = Math.min(100, Math.max(10, settings.imageScale)) / 100;
      const targetW = contentWidth * scaleFactor;
      const align = block.align ?? settings.imageAlignment;
      const captionAlign = block.captionAlign ?? settings.captionAlignment;

      if (loaded) {
        const aspect = loaded.height / loaded.width;
        let drawW = targetW;
        let drawH = drawW * aspect;
        const maxImgH = maxY - marginY - 36;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = drawH / aspect;
        }
        const drawX =
          align === 'left'
            ? marginX
            : align === 'right'
              ? marginX + contentWidth - drawW
              : marginX + (contentWidth - drawW) / 2;

        y += 6;
        ensureSpace(drawH + (block.caption ? 22 : 6));
        pdf.addImage(loaded.dataUrl, loaded.format, drawX, y, drawW, drawH);
        y += drawH + 8;
      }

      if (block.caption) {
        drawRichText(
          block.caption,
          marginX,
          contentWidth,
          metaPdfFont,
          'normal',
          baseFontPt * 0.8,
          captionAlign,
          mutedRgb,
          [],
          1.35
        );
      }
      y += 8;
      continue;
    }

    if (block.type === 'table') {
      const tableFont = pdfFontFor(block.font ?? 'sans');
      const tableBodyStyle = pdfFontStyleFor(block.bold ?? false, block.italic ?? false);
      const tableHeaderStyle = pdfFontStyleFor(true, block.italic ?? false);
      const tableFontPt = baseFontPt * 0.84;
      const colCount = Math.max(
        block.headers.length,
        ...block.rows.map((r) => r.length),
        1
      );
      const colW = contentWidth / colCount;
      const cellPadX = 6;
      const cellPadY = 5;

      y += 6;
      if (block.headers.length > 0) {
        let rowH = tableFontPt * 1.4 + cellPadY * 2;
        block.headers.forEach((h) => {
          const hMeas =
            drawRichText(h, 0, colW - cellPadX * 2, tableFont, tableHeaderStyle, tableFontPt, 'left', blackRgb, [], 1.35, true) +
            cellPadY * 2;
          if (hMeas > rowH) rowH = hMeas;
        });
        ensureSpace(rowH + 14);
        const rowStartY = y;
        block.headers.forEach((h, ci) => {
          y = rowStartY + cellPadY;
          drawRichText(
            h,
            marginX + ci * colW + cellPadX,
            colW - cellPadX * 2,
            tableFont,
            tableHeaderStyle,
            tableFontPt,
            'left',
            blackRgb,
            [],
            1.35
          );
        });
        y = rowStartY + rowH;
        drawHorizontalRule(marginX, contentWidth, y, 0.85);
      }

      for (const row of block.rows) {
        let rowH = tableFontPt * 1.4 + cellPadY * 2;
        row.forEach((cell) => {
          const cMeas =
            drawRichText(cell, 0, colW - cellPadX * 2, tableFont, tableBodyStyle, tableFontPt, 'left', blackRgb, [], 1.35, true) +
            cellPadY * 2;
          if (cMeas > rowH) rowH = cMeas;
        });
        ensureSpace(rowH);
        const rowStartY = y;
        row.forEach((cell, ci) => {
          y = rowStartY + cellPadY;
          drawRichText(
            cell,
            marginX + ci * colW + cellPadX,
            colW - cellPadX * 2,
            tableFont,
            tableBodyStyle,
            tableFontPt,
            'left',
            blackRgb,
            [],
            1.35
          );
        });
        y = rowStartY + rowH;
        drawHorizontalRule(marginX, contentWidth, y, 0.25);
      }
      y += 10;
      continue;
    }

    if (block.type === 'code') {
      const codeFontPt = baseFontPt * 0.8;
      const pad = 10;
      const lines = pdf.splitTextToSize(normalizeWinAnsi(block.code), contentWidth - pad * 2) as string[];
      const lineStep = codeFontPt * 1.45;
      const boxH = lines.length * lineStep + pad * 2;
      y += 6;
      ensureSpace(Math.min(boxH, maxY - marginY));
      if (y + boxH <= maxY) {
        pdf.setFillColor(244, 246, 246);
        pdf.setDrawColor(200, 208, 214);
        pdf.setLineWidth(0.5);
        pdf.rect(marginX, y, contentWidth, boxH, 'FD');
      }
      y += pad;
      pdf.setFont('courier', 'normal');
      pdf.setFontSize(codeFontPt);
      pdf.setTextColor(0, 0, 0);
      for (const line of lines) {
        ensureSpace(lineStep);
        pdf.text(line, marginX + pad, y + codeFontPt);
        y += lineStep;
      }
      y += pad + 8;
      continue;
    }

    if (block.type === 'divider') {
      y += 8;
      ensureSpace(14);
      drawHorizontalRule(marginX, contentWidth, y, 0.35);
      y += 12;
    }
  }

  // 4. Consolidated Endnotes (when footnotes selected OR any margin note couldn't fit on its page)
  const remainingNotes = showFootnotes
    ? notesWithText
    : showMarginNotes
      ? notesWithText.filter((n) => !renderedMarginNoteIds.has(n.id))
      : [];

  if (remainingNotes.length > 0) {
    y += 16;
    ensureSpace(44);
    drawHorizontalRule(marginX, contentWidth, y, 0.85);
    y += 14;
    drawRichText('Notes', marginX, contentWidth, 'helvetica', 'bold', baseFontPt * 0.9, 'left', blackRgb, [], 1.3);
    y += 4;
    for (const hl of remainingNotes) {
      const num = noteNumberById.get(hl.id);
      const swatchHex = HIGHLIGHT_SWATCHES[hl.color]?.hex || '#B2B9AE';
      const [sr, sg, sb] = hexToRgb(swatchHex);
      ensureSpace(baseFontPt * 2.6);
      pdf.setFillColor(sr, sg, sb);
      pdf.rect(marginX, y + 1, 13, 12, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.setTextColor(0, 0, 0);
      pdf.text(String(num ?? ''), marginX + 4.2, y + 10);

      const startY = y;
      drawRichText(hl.note.trim(), marginX + 20, contentWidth - 20, 'helvetica', 'normal', baseFontPt * 0.82, 'left', blackRgb, [], 1.4);
      const excerpt = `"${hl.quote.slice(0, 90)}${hl.quote.length > 90 ? '...' : ''}"`;
      drawRichText(excerpt, marginX + 20, contentWidth - 20, 'helvetica', 'italic', baseFontPt * 0.74, 'left', mutedRgb, [], 1.35);
      y = Math.max(y, startY + 14) + 5;
    }
  }

  // 5. Custom Footer (if enabled)
  if (metadata.showCustomFooter && metadata.customFooter.trim()) {
    y += 16;
    ensureSpace(28);
    if (metadata.showFooterDivider !== false) {
      drawHorizontalRule(marginX, contentWidth, y, 0.35);
      y += 10;
    }
    drawRichText(
      metadata.customFooter.trim(),
      marginX,
      contentWidth,
      metaPdfFont,
      'normal',
      baseFontPt * 0.78,
      'left',
      mutedRgb,
      [],
      1.35
    );
  }

  const filename = getPdfFilename(metadata.title);
  pdf.save(filename);
  return filename;
}
