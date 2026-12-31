import { sanitizeLinkUrl } from './textRuns.ts';
import type { ContentBlock, DocumentRecord, StyleSettings } from '../types.ts';

export const AMPERSAND_FILE_FORMAT = 'ampersand-document';
export const AMPERSAND_FILE_VERSION = 1;

interface AmpersandProjectPayload {
  format: typeof AMPERSAND_FILE_FORMAT;
  version: typeof AMPERSAND_FILE_VERSION;
  savedAt: number;
  document: DocumentRecord;
  settings: StyleSettings;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return cleaned || 'untitled-document';
}

export function exportProjectFile(doc: DocumentRecord, settings: StyleSettings): string {
  const payload: AmpersandProjectPayload = {
    format: AMPERSAND_FILE_FORMAT,
    version: AMPERSAND_FILE_VERSION,
    savedAt: Date.now(),
    document: doc,
    settings,
  };
  const filename = `${sanitizeFilename(doc.metadata.title)}.ampersand`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

const VALID_BLOCK_TYPES = new Set<ContentBlock['type']>([
  'heading',
  'paragraph',
  'blockquote',
  'list',
  'image',
  'table',
  'code',
  'divider',
  'pageBreak',
]);

export function parseProjectFile(raw: string): {
  document: DocumentRecord;
  settings?: Partial<StyleSettings>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('That .ampersand file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('That .ampersand file appears empty or corrupted.');
  }

  const record = parsed as Partial<AmpersandProjectPayload> & Partial<DocumentRecord>;
  const docCandidate =
    record.format === AMPERSAND_FILE_FORMAT && record.document
      ? record.document
      : (record as Partial<DocumentRecord>);

  if (
    !docCandidate ||
    !docCandidate.metadata ||
    typeof docCandidate.metadata !== 'object' ||
    !Array.isArray(docCandidate.blocks)
  ) {
    throw new Error('That file does not match the .ampersand document format.');
  }

  const blocks = docCandidate.blocks.filter(
    (b): b is ContentBlock =>
      Boolean(b && typeof b === 'object' && typeof b.id === 'string' && VALID_BLOCK_TYPES.has(b.type))
  );

  const VALID_HIGHLIGHT_COLORS = new Set(['mauve', 'moss', 'mist', 'stone']);
  const highlights = Array.isArray(docCandidate.highlights)
    ? docCandidate.highlights
        .filter(
          (h) =>
            Boolean(
              h &&
                typeof h.id === 'string' &&
                typeof h.blockId === 'string' &&
                typeof h.start === 'number' &&
                typeof h.end === 'number'
            )
        )
        .map((h) => ({
          ...h,
          color: VALID_HIGHLIGHT_COLORS.has(h.color) ? h.color : ('moss' as const),
          quote: typeof h.quote === 'string' ? h.quote : '',
          note: typeof h.note === 'string' ? h.note : '',
        }))
    : [];

  const textStyles = Array.isArray(docCandidate.textStyles)
    ? docCandidate.textStyles
        .filter(
          (m) =>
            Boolean(
              m &&
                typeof m.id === 'string' &&
                typeof m.blockId === 'string' &&
                typeof m.start === 'number' &&
                typeof m.end === 'number'
            )
        )
        .map((m) => ({
          ...m,
          link: m.link ? sanitizeLinkUrl(m.link) ?? undefined : undefined,
        }))
    : undefined;

  const doc: DocumentRecord = {
    id:
      typeof docCandidate.id === 'string' && docCandidate.id.trim()
        ? docCandidate.id
        : `doc-${Date.now().toString(36)}`,
    sourceType: docCandidate.sourceType ?? 'text',
    createdAt: typeof docCandidate.createdAt === 'number' ? docCandidate.createdAt : Date.now(),
    updatedAt: Date.now(),
    metadata: docCandidate.metadata,
    blocks,
    highlights,
    textStyles,
  };

  const settings =
    record.settings && typeof record.settings === 'object' ? record.settings : undefined;

  return { document: doc, settings };
}
