import { DEFAULT_STYLE_SETTINGS } from '../types.ts';
import type { DocumentRecord, RecentDocEntry, StyleSettings } from '../types.ts';

const SETTINGS_KEY = 'ampersand_settings_v1';
const RECENT_KEY = 'ampersand_recent_v1';
const MAX_RECENT = 8;

export function countDocumentWords(doc: DocumentRecord): number {
  let words = 0;
  const count = (s: string) => {
    const trimmed = s.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  };
  for (const block of doc.blocks) {
    if (block.hidden) continue;
    switch (block.type) {
      case 'heading':
      case 'paragraph':
        words += count(block.text);
        break;
      case 'blockquote':
        words += count(block.text) + count(block.attribution || '');
        break;
      case 'list':
        for (const item of block.items) words += count(item);
        break;
      case 'image':
        words += count(block.caption);
        break;
      case 'table':
        for (const h of block.headers) words += count(h);
        for (const r of block.rows) {
          for (const c of r) words += count(c);
        }
        break;
      case 'code':
        words += count(block.code);
        break;
      default:
        break;
    }
  }
  return words;
}

export function loadStyleSettings(): StyleSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_STYLE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<StyleSettings>;
    return {
      ...DEFAULT_STYLE_SETTINGS,
      ...parsed,
      fontSizePx:
        typeof parsed.fontSizePx === 'number'
          ? Math.min(24, Math.max(12, parsed.fontSizePx))
          : DEFAULT_STYLE_SETTINGS.fontSizePx,
      pageMarginIn:
        typeof parsed.pageMarginIn === 'number' && Number.isFinite(parsed.pageMarginIn)
          ? Math.round(Math.min(1.5, Math.max(0.25, parsed.pageMarginIn)) * 100) / 100
          : DEFAULT_STYLE_SETTINGS.pageMarginIn,
      pageNumberPlacement:
        parsed.pageNumberPlacement === 'header' ||
        parsed.pageNumberPlacement === 'footer' ||
        parsed.pageNumberPlacement === 'none'
          ? parsed.pageNumberPlacement
          : DEFAULT_STYLE_SETTINGS.pageNumberPlacement,
      imageScale:
        typeof parsed.imageScale === 'number'
          ? Math.min(100, Math.max(0, parsed.imageScale))
          : DEFAULT_STYLE_SETTINGS.imageScale,
    };
  } catch {
    return { ...DEFAULT_STYLE_SETTINGS };
  }
}

export function saveStyleSettings(settings: StyleSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully
  }
}

export function loadRecentDocs(): RecentDocEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is RecentDocEntry =>
          Boolean(
            entry &&
              typeof entry.id === 'string' &&
              entry.record &&
              entry.record.metadata &&
              typeof entry.record.metadata === 'object' &&
              Array.isArray(entry.record.blocks)
          )
      )
      .map((entry) => ({
        ...entry,
        record: {
          ...entry.record,
          highlights: Array.isArray(entry.record.highlights)
            ? entry.record.highlights.map((h) => ({
                ...h,
                quote: typeof h.quote === 'string' ? h.quote : '',
                note: typeof h.note === 'string' ? h.note : '',
              }))
            : [],
          textStyles: Array.isArray(entry.record.textStyles) ? entry.record.textStyles : [],
        },
      }));
  } catch {
    return [];
  }
}

export function saveRecentDoc(doc: DocumentRecord): RecentDocEntry[] {
  const existing = loadRecentDocs().filter((e) => e.id !== doc.id);
  const entry: RecentDocEntry = {
    id: doc.id,
    title: doc.metadata.title.trim() || 'Untitled Document',
    sourceType: doc.sourceType,
    siteName: doc.metadata.siteName || (doc.sourceType === 'sample' ? 'Sample Essay' : 'Local Document'),
    updatedAt: doc.updatedAt,
    wordCount: countDocumentWords(doc),
    record: doc,
  };
  const next = [entry, ...existing].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // If quota is exceeded, keep only the latest 2 items
    try {
      const compact = next.slice(0, 2);
      localStorage.setItem(RECENT_KEY, JSON.stringify(compact));
      return compact;
    } catch {
      return existing;
    }
  }
  return next;
}

export function deleteRecentDoc(id: string): RecentDocEntry[] {
  const next = loadRecentDocs().filter((e) => e.id !== id);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearRecentDocs(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
}
