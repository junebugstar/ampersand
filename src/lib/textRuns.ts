import type { TextHighlight, TextStyleMark } from '../types.ts';

export interface StyledRun {
  text: string;
  color?: TextHighlight['color'];
  hlId?: string;
  noteHlId?: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Slices `text` at the union of highlight and inline style boundaries so
 * overlapping highlights, bold spans, and italic spans render cleanly both
 * on screen and in exported PDFs without embedding raw HTML.
 */
export function buildStyledRuns(
  text: string,
  highlights: TextHighlight[],
  styleMarks: TextStyleMark[],
  baseBold: boolean,
  baseItalic: boolean
): StyledRun[] {
  if (!text) return [];

  const validHl = highlights.filter(
    (h) => h.end > h.start && h.start >= 0 && h.end <= text.length
  );
  const validMarks = styleMarks.filter(
    (m) => m.end > m.start && m.start >= 0 && m.end <= text.length
  );

  if (validHl.length === 0 && validMarks.length === 0) {
    return [{ text, bold: baseBold, italic: baseItalic }];
  }

  const cuts = new Set<number>([0, text.length]);
  for (const h of validHl) {
    cuts.add(h.start);
    cuts.add(h.end);
  }
  for (const m of validMarks) {
    cuts.add(m.start);
    cuts.add(m.end);
  }

  const sortedCuts = Array.from(cuts).sort((a, b) => a - b);
  const rawRuns: StyledRun[] = [];

  for (let i = 0; i < sortedCuts.length - 1; i++) {
    const a = sortedCuts[i];
    const b = sortedCuts[i + 1];
    if (b <= a) continue;

    let activeHl: TextHighlight | undefined;
    for (const h of validHl) {
      if (h.start <= a && h.end >= b) {
        activeHl = h;
      }
    }

    let bold = baseBold;
    let italic = baseItalic;
    for (const m of validMarks) {
      if (m.start <= a && m.end >= b) {
        if (m.bold !== undefined) bold = m.bold;
        if (m.italic !== undefined) italic = m.italic;
      }
    }

    const noteHlId = activeHl && activeHl.end === b ? activeHl.id : undefined;
    rawRuns.push({
      text: text.slice(a, b),
      color: activeHl?.color,
      hlId: activeHl?.id,
      noteHlId,
      bold,
      italic,
    });
  }

  // Merge consecutive runs with identical visual formatting and no note marker boundary
  const merged: StyledRun[] = [];
  for (const run of rawRuns) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !prev.noteHlId &&
      prev.color === run.color &&
      prev.hlId === run.hlId &&
      prev.bold === run.bold &&
      prev.italic === run.italic
    ) {
      prev.text += run.text;
      prev.noteHlId = run.noteHlId;
    } else {
      merged.push({ ...run });
    }
  }

  return merged;
}

/**
 * Checks whether every character in [start, end) evaluates to `true` for `prop`
 * when overlaying `marks` onto `baseValue`.
 */
export function isRangeFullyStyled(
  marks: TextStyleMark[],
  start: number,
  end: number,
  prop: 'bold' | 'italic',
  baseValue: boolean
): boolean {
  if (end <= start) return false;
  const relevant = marks.filter((m) => m.end > start && m.start < end);
  const cuts = new Set<number>([start, end]);
  for (const m of relevant) {
    cuts.add(Math.max(start, m.start));
    cuts.add(Math.min(end, m.end));
  }
  const sorted = Array.from(cuts).sort((a, b) => a - b);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b <= a) continue;
    let val = baseValue;
    for (const m of relevant) {
      if (m.start <= a && m.end >= b && m[prop] !== undefined) {
        val = Boolean(m[prop]);
      }
    }
    if (!val) return false;
  }
  return true;
}

/**
 * Applies a boolean override for `prop` ('bold' | 'italic') over [start, end)
 * while preserving the orthogonal style property on overlapping spans.
 */
export function applyInlineStyleToRange(
  existing: TextStyleMark[],
  blockId: string,
  itemIndex: number | undefined,
  text: string,
  start: number,
  end: number,
  prop: 'bold' | 'italic',
  nextValue: boolean,
  baseBold: boolean,
  baseItalic: boolean
): TextStyleMark[] {
  const safeStart = Math.max(0, Math.min(text.length, start));
  const safeEnd = Math.max(safeStart, Math.min(text.length, end));
  if (safeEnd <= safeStart) return existing;

  const makeId = () =>
    `ts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const others = existing.filter(
    (m) => m.blockId !== blockId || m.itemIndex !== itemIndex
  );
  const sameTarget = existing.filter(
    (m) => m.blockId === blockId && m.itemIndex === itemIndex
  );

  const cuts = new Set<number>([safeStart, safeEnd]);
  for (const m of sameTarget) {
    if (m.end > safeStart && m.start < safeEnd) {
      cuts.add(Math.max(safeStart, m.start));
      cuts.add(Math.min(safeEnd, m.end));
    }
  }
  const sortedCuts = Array.from(cuts).sort((a, b) => a - b);

  const nextSame: TextStyleMark[] = [];

  // Keep non-overlapping portions of existing marks intact
  for (const m of sameTarget) {
    if (m.end <= safeStart || m.start >= safeEnd) {
      nextSame.push(m);
      continue;
    }
    if (m.start < safeStart) {
      nextSame.push({
        ...m,
        id: makeId(),
        end: safeStart,
        quote: text.slice(m.start, safeStart),
      });
    }
    if (m.end > safeEnd) {
      nextSame.push({
        ...m,
        id: makeId(),
        start: safeEnd,
        quote: text.slice(safeEnd, m.end),
      });
    }
  }

  // Rebuild each sub-interval inside [safeStart, safeEnd)
  for (let i = 0; i < sortedCuts.length - 1; i++) {
    const a = sortedCuts[i];
    const b = sortedCuts[i + 1];
    if (b <= a) continue;

    let otherPropVal: boolean | undefined;
    const otherProp: 'bold' | 'italic' = prop === 'bold' ? 'italic' : 'bold';
    for (const m of sameTarget) {
      if (m.start <= a && m.end >= b && m[otherProp] !== undefined) {
        otherPropVal = m[otherProp];
      }
    }

    const bold = prop === 'bold' ? nextValue : otherPropVal;
    const italic = prop === 'italic' ? nextValue : otherPropVal;

    const boldRedundant = bold === undefined || bold === baseBold;
    const italicRedundant = italic === undefined || italic === baseItalic;
    if (boldRedundant && italicRedundant) continue;

    nextSame.push({
      id: makeId(),
      blockId,
      itemIndex,
      start: a,
      end: b,
      quote: text.slice(a, b),
      bold: boldRedundant ? undefined : bold,
      italic: italicRedundant ? undefined : italic,
    });
  }

  // Sort and coalesce adjacent identical marks
  nextSame.sort((a, b) => a.start - b.start || a.end - b.end);
  const coalesced: TextStyleMark[] = [];
  for (const m of nextSame) {
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      prev.end === m.start &&
      prev.bold === m.bold &&
      prev.italic === m.italic
    ) {
      prev.end = m.end;
      prev.quote = text.slice(prev.start, prev.end);
    } else {
      coalesced.push(m);
    }
  }

  return [...others, ...coalesced];
}

/**
 * Removes all inline bold/italic overrides intersecting [start, end).
 */
export function clearInlineStyleInRange(
  existing: TextStyleMark[],
  blockId: string,
  itemIndex: number | undefined,
  text: string,
  start: number,
  end: number
): TextStyleMark[] {
  const safeStart = Math.max(0, Math.min(text.length, start));
  const safeEnd = Math.max(safeStart, Math.min(text.length, end));
  if (safeEnd <= safeStart) return existing;

  const makeId = () =>
    `ts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const next: TextStyleMark[] = [];
  for (const m of existing) {
    if (m.blockId !== blockId || m.itemIndex !== itemIndex) {
      next.push(m);
      continue;
    }
    if (m.end <= safeStart || m.start >= safeEnd) {
      next.push(m);
      continue;
    }
    if (m.start < safeStart) {
      next.push({
        ...m,
        id: makeId(),
        end: safeStart,
        quote: text.slice(m.start, safeStart),
      });
    }
    if (m.end > safeEnd) {
      next.push({
        ...m,
        id: makeId(),
        start: safeEnd,
        quote: text.slice(safeEnd, m.end),
      });
    }
  }
  return next;
}
