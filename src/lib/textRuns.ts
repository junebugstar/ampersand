import type { TextHighlight, TextStyleMark } from '../types.ts';

export type InlineStyleProp = 'bold' | 'italic' | 'mono';

export interface StyledRun {
  text: string;
  color?: TextHighlight['color'];
  hlId?: string;
  noteHlId?: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  link?: string;
}

export function sanitizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme
    ? trimmed
    : /^[^\s/]+\.[^\s/]+/.test(trimmed)
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Slices `text` at the union of highlight and inline style boundaries so
 * overlapping highlights, bold, italic, and monospace spans render cleanly
 * without embedding raw HTML.
 */
export function buildStyledRuns(
  text: string,
  highlights: TextHighlight[],
  styleMarks: TextStyleMark[],
  baseBold: boolean,
  baseItalic: boolean,
  baseMono = false
): StyledRun[] {
  if (!text) return [];

  const validHl = highlights.filter(
    (h) => h.end > h.start && h.start >= 0 && h.end <= text.length
  );
  const validMarks = styleMarks.filter(
    (m) => m.end > m.start && m.start >= 0 && m.end <= text.length
  );

  if (validHl.length === 0 && validMarks.length === 0) {
    return [{ text, bold: baseBold, italic: baseItalic, mono: baseMono }];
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
    let mono = baseMono;
    let link: string | undefined;
    for (const m of validMarks) {
      if (m.start <= a && m.end >= b) {
        if (m.bold !== undefined) bold = m.bold;
        if (m.italic !== undefined) italic = m.italic;
        if (m.mono !== undefined) mono = m.mono;
        if (m.link !== undefined) link = sanitizeLinkUrl(m.link) ?? undefined;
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
      mono,
      link,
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
      prev.italic === run.italic &&
      prev.mono === run.mono &&
      prev.link === run.link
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
  prop: InlineStyleProp,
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
 * Applies a boolean override for `prop` ('bold' | 'italic' | 'mono') over [start, end)
 * while preserving the other inline style properties on overlapping spans.
 */
export function applyInlineStyleToRange(
  existing: TextStyleMark[],
  blockId: string,
  itemIndex: number | undefined,
  text: string,
  start: number,
  end: number,
  prop: InlineStyleProp,
  nextValue: boolean,
  baseBold: boolean,
  baseItalic: boolean,
  baseMono = false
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

    let bold: boolean | undefined;
    let italic: boolean | undefined;
    let mono: boolean | undefined;
    let link: string | undefined;
    for (const m of sameTarget) {
      if (m.start <= a && m.end >= b) {
        if (m.bold !== undefined) bold = m.bold;
        if (m.italic !== undefined) italic = m.italic;
        if (m.mono !== undefined) mono = m.mono;
        if (m.link !== undefined) link = m.link;
      }
    }

    if (prop === 'bold') bold = nextValue;
    else if (prop === 'italic') italic = nextValue;
    else if (prop === 'mono') mono = nextValue;

    const boldRedundant = bold === undefined || bold === baseBold;
    const italicRedundant = italic === undefined || italic === baseItalic;
    const monoRedundant = mono === undefined || mono === baseMono;
    const safeLink = link ? sanitizeLinkUrl(link) ?? undefined : undefined;
    if (boldRedundant && italicRedundant && monoRedundant && !safeLink) continue;

    nextSame.push({
      id: makeId(),
      blockId,
      itemIndex,
      start: a,
      end: b,
      quote: text.slice(a, b),
      bold: boldRedundant ? undefined : bold,
      italic: italicRedundant ? undefined : italic,
      mono: monoRedundant ? undefined : mono,
      link: safeLink,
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
      prev.italic === m.italic &&
      prev.mono === m.mono &&
      prev.link === m.link
    ) {
      prev.end = m.end;
      prev.quote = text.slice(prev.start, prev.end);
    } else {
      coalesced.push(m);
    }
  }

  return [...others, ...coalesced];
}

export function getRangeLink(
  marks: TextStyleMark[],
  start: number,
  end: number
): string | undefined {
  if (end <= start) return undefined;
  for (const m of marks) {
    if (m.end > start && m.start < end && m.link) {
      return sanitizeLinkUrl(m.link) ?? undefined;
    }
  }
  return undefined;
}

export function applyLinkToRange(
  existing: TextStyleMark[],
  blockId: string,
  itemIndex: number | undefined,
  text: string,
  start: number,
  end: number,
  rawUrl: string | null,
  baseBold: boolean,
  baseItalic: boolean,
  baseMono = false
): TextStyleMark[] {
  const safeStart = Math.max(0, Math.min(text.length, start));
  const safeEnd = Math.max(safeStart, Math.min(text.length, end));
  if (safeEnd <= safeStart) return existing;

  const safeLink = rawUrl ? sanitizeLinkUrl(rawUrl) ?? undefined : undefined;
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

  for (let i = 0; i < sortedCuts.length - 1; i++) {
    const a = sortedCuts[i];
    const b = sortedCuts[i + 1];
    if (b <= a) continue;

    let bold: boolean | undefined;
    let italic: boolean | undefined;
    let mono: boolean | undefined;
    for (const m of sameTarget) {
      if (m.start <= a && m.end >= b) {
        if (m.bold !== undefined) bold = m.bold;
        if (m.italic !== undefined) italic = m.italic;
        if (m.mono !== undefined) mono = m.mono;
      }
    }

    const boldRedundant = bold === undefined || bold === baseBold;
    const italicRedundant = italic === undefined || italic === baseItalic;
    const monoRedundant = mono === undefined || mono === baseMono;
    if (boldRedundant && italicRedundant && monoRedundant && !safeLink) continue;

    nextSame.push({
      id: makeId(),
      blockId,
      itemIndex,
      start: a,
      end: b,
      quote: text.slice(a, b),
      bold: boldRedundant ? undefined : bold,
      italic: italicRedundant ? undefined : italic,
      mono: monoRedundant ? undefined : mono,
      link: safeLink,
    });
  }

  nextSame.sort((a, b) => a.start - b.start || a.end - b.end);
  const coalesced: TextStyleMark[] = [];
  for (const m of nextSame) {
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      prev.end === m.start &&
      prev.bold === m.bold &&
      prev.italic === m.italic &&
      prev.mono === m.mono &&
      prev.link === m.link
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
 * Removes all inline bold/italic/mono overrides intersecting [start, end).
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

/**
 * Remaps character-offset ranges from `prevText` to `nextText` using exact
 * common-prefix / common-suffix diffing. Keeps duplicate words anchored in
 * place, expands spans when typing inside them, and shrinks/drops spans when
 * deleted—never jumping formatting to a different occurrence via indexOf().
 */
export function remapRangesForTextEdit<
  T extends { start: number; end: number; quote: string }
>(prevText: string, nextText: string, items: T[]): T[] {
  if (prevText === nextText || items.length === 0) return items;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) {
    prefix++;
  }

  let prevEnd = prevText.length;
  let nextEnd = nextText.length;
  while (
    prevEnd > prefix &&
    nextEnd > prefix &&
    prevText[prevEnd - 1] === nextText[nextEnd - 1]
  ) {
    prevEnd--;
    nextEnd--;
  }

  const delta = nextEnd - prevEnd;

  const result: T[] = [];
  for (const item of items) {
    let start = item.start;
    let end = item.end;

    // Entire range sits cleanly before the edited slice
    if (end <= prefix) {
      // unchanged
    } else if (start >= prevEnd) {
      // Entire range sits cleanly after the edited slice
      start += delta;
      end += delta;
    } else {
      // Range overlaps the edited slice
      if (start > prefix) {
        // Starts inside the deleted/replaced region
        start = Math.min(nextEnd, Math.max(prefix, start + delta));
      }
      if (end >= prevEnd) {
        // Ends at or past the edited slice -> shift end by delta
        end += delta;
      } else {
        // Ends inside the edited slice -> clamp within new slice
        end = Math.min(nextEnd, Math.max(start, Math.min(end, nextEnd)));
      }
      // If user typed right inside a mark (start < prefix && end > prevEnd), end shifted cleanly!
    }

    start = Math.max(0, Math.min(nextText.length, start));
    end = Math.max(start, Math.min(nextText.length, end));
    if (end <= start) continue;

    result.push({
      ...item,
      start,
      end,
      quote: nextText.slice(start, end),
    });
  }

  return result;
}
