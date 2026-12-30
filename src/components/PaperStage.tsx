import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  ImageOff,
  List,
  ListOrdered,
  Minus,
  Quote,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { normalizeUnicodeHex, resolveUnicodeBullet } from '../lib/unicode.ts';
import { HIGHLIGHT_SWATCHES } from '../types.ts';
import type {
  ContentBlock,
  DocumentRecord,
  FontChoice,
  HighlightColor,
  ListBulletStyle,
  StyleSettings,
  TextAlignment,
  TextHighlight,
  ToolMode,
} from '../types.ts';

interface PaperStageProps {
  doc: DocumentRecord;
  settings: StyleSettings;
  toolMode: ToolMode;
  activeHighlightColor: HighlightColor;
  onRemoveBlock: (blockId: string) => void;
  onRemoveStructuralDivider: (which: 'header' | 'title' | 'footer') => void;
  onEditTitle: (title: string) => void;
  onEditBlockText: (blockId: string, text: string, itemIndex?: number) => void;
  onEditBlockAttribution: (blockId: string, attribution: string) => void;
  onEditBlockCaption: (blockId: string, caption: string) => void;
  onEditTableCell: (blockId: string, rowIdx: number, colIdx: number, value: string, isHeader: boolean) => void;
  onAddHighlight: (
    blockId: string,
    start: number,
    end: number,
    quote: string,
    color: HighlightColor,
    note: string,
    itemIndex?: number
  ) => void;
  onSelectColor: (color: HighlightColor) => void;
  onDeleteHighlight: (id: string) => void;
  onSetBlockFont: (blockId: string, font: FontChoice | undefined) => void;
  onSetBlockAlign: (blockId: string, align: TextAlignment | undefined) => void;
  onSetImageCaptionAlign: (blockId: string, align: TextAlignment | undefined) => void;
  onToggleBlockQuote: (blockId: string) => void;
  onSetBlockListFormat: (blockId: string, format: 'none' | 'bullet' | 'numbered') => void;
  onBatchListFormat: (blockIds: string[], format: 'none' | 'bullet' | 'numbered') => void;
  onSplitBlock: (blockId: string, splitOffset?: number, liveText?: string) => void;
  onSetListBullet: (
    blockId: string,
    bulletStyle: ListBulletStyle | undefined,
    bulletCode?: string
  ) => void;
  onInsertDivider: (targetBlockId: string, position: 'before' | 'after') => void;
}

interface PendingSelection {
  blockId: string;
  itemIndex?: number;
  start: number;
  end: number;
  quote: string;
  top: number;
  left: number;
}

function ImageWithFallback({
  src,
  alt,
  align,
}: {
  src: string;
  alt: string;
  align: TextAlignment;
}) {
  const [failed, setFailed] = useState(false);
  const alignMarginClass =
    align === 'left' ? 'mr-auto ml-0' : align === 'right' ? 'ml-auto mr-0' : 'mx-auto';

  if (failed || !src) {
    return (
      <div
        className={`flex items-center gap-3 rounded-xs border px-4 py-6 text-xs ${alignMarginClass}`}
        style={{
          borderColor: 'rgba(82, 96, 110, 0.35)',
          backgroundColor: '#F3F5F4',
          color: '#52606E',
          width: 'var(--doc-image-scale)',
          maxWidth: '100%',
        }}
      >
        <ImageOff className="h-4 w-4 shrink-0" />
        <span>{alt || 'Image could not be displayed offline.'}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${alignMarginClass} rounded-xs`}
    />
  );
}

function renderHighlightedSegments(
  text: string,
  highlights: TextHighlight[],
  noteNumberById: Map<string, number>
): ReactNode {
  if (!highlights.length) return text;

  const sorted = [...highlights]
    .filter((h) => h.end > h.start && h.start >= 0 && h.end <= text.length)
    .sort((a, b) => a.start - b.start);

  if (!sorted.length) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (const hl of sorted) {
    if (hl.start < cursor) continue; // skip overlapping fragment cleanly
    if (hl.start > cursor) {
      nodes.push(text.slice(cursor, hl.start));
    }
    const num = noteNumberById.get(hl.id);
    const swatch = HIGHLIGHT_SWATCHES[hl.color];
    nodes.push(
      <mark
        key={hl.id}
        data-hl-id={hl.id}
        className={`${swatch.className} rounded-[2px] px-[1px]`}
      >
        {text.slice(hl.start, hl.end)}
        {num !== undefined && (
          <sup
            className="font-mono-tabular ml-0.5 text-[0.7em] font-medium"
            style={{ color: '#000000' }}
          >
            {num}
          </sup>
        )}
      </mark>
    );
    cursor = hl.end;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return nodes;
}

function normalizeEditableText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
}

function getCaretOffsetInElement(container: HTMLElement): number | null {
  try {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.startContainer)) return null;
    const preRange = range.cloneRange();
    preRange.selectNodeContents(container);
    preRange.setEnd(range.startContainer, range.startOffset);
    return normalizeEditableText(preRange.toString()).length;
  } catch {
    return null;
  }
}

function insertPlainNewlineAtCaret(): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const nl = document.createTextNode('\n');
  range.insertNode(nl);
  range.setStartAfter(nl);
  range.setEndAfter(nl);
  sel.removeAllRanges();
  sel.addRange(range);
}

function computeSelectionOffsets(container: HTMLElement, range: Range): { start: number; end: number } | null {
  try {
    const preRange = range.cloneRange();
    preRange.selectNodeContents(container);
    preRange.setEnd(range.startContainer, range.startOffset);
    const start = preRange.toString().length;
    const selectedText = range.toString();
    const end = start + selectedText.length;
    if (end <= start) return null;
    return { start, end };
  } catch {
    return null;
  }
}

export function PaperStage({
  doc,
  settings,
  toolMode,
  activeHighlightColor,
  onRemoveBlock,
  onRemoveStructuralDivider,
  onEditTitle,
  onEditBlockText,
  onEditBlockAttribution,
  onEditBlockCaption,
  onEditTableCell,
  onAddHighlight,
  onSelectColor,
  onDeleteHighlight,
  onSetBlockFont,
  onSetBlockAlign,
  onSetImageCaptionAlign,
  onToggleBlockQuote,
  onSetBlockListFormat,
  onBatchListFormat,
  onSplitBlock,
  onSetListBullet,
  onInsertDivider,
}: PaperStageProps) {
  const sheetRef = useRef<HTMLElement | null>(null);
  const focusedEditElRef = useRef<HTMLElement | null>(null);
  const [focusedEditBlockId, setFocusedEditBlockId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftColor, setDraftColor] = useState<HighlightColor>(activeHighlightColor);
  const [activeFormatBlockId, setActiveFormatBlockId] = useState<string | null>(null);
  const [selectedFormatIds, setSelectedFormatIds] = useState<string[]>([]);
  const [lastSelectedFormatId, setLastSelectedFormatId] = useState<string | null>(null);

  useEffect(() => {
    if (toolMode !== 'format') {
      setActiveFormatBlockId(null);
      setSelectedFormatIds([]);
      setLastSelectedFormatId(null);
    }
    if (toolMode !== 'edit') {
      setFocusedEditBlockId(null);
      focusedEditElRef.current = null;
    }
  }, [toolMode]);

  useEffect(() => {
    setDraftColor(activeHighlightColor);
  }, [activeHighlightColor]);

  useEffect(() => {
    if (toolMode !== 'highlight') {
      setPending(null);
      setDraftNote('');
    }
  }, [toolMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPending(null);
        setDraftNote('');
        setSelectedFormatIds([]);
        setLastSelectedFormatId(null);
        window.getSelection()?.removeAllRanges();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visibleBlocks = useMemo(
    () => doc.blocks.filter((b) => !b.hidden),
    [doc.blocks]
  );

  const visibleEligibleIds = useMemo(
    () =>
      visibleBlocks
        .filter((b) => b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list')
        .map((b) => b.id),
    [visibleBlocks]
  );

  const selectedFormatSet = useMemo(() => {
    const valid = new Set(visibleEligibleIds);
    return new Set(selectedFormatIds.filter((id) => valid.has(id)));
  }, [selectedFormatIds, visibleEligibleIds]);

  const activeSelectedIds = useMemo(
    () => visibleEligibleIds.filter((id) => selectedFormatSet.has(id)),
    [visibleEligibleIds, selectedFormatSet]
  );

  const selectedHasList = useMemo(
    () =>
      visibleBlocks.some((b) => selectedFormatSet.has(b.id) && b.type === 'list'),
    [visibleBlocks, selectedFormatSet]
  );

  const toggleBlockSelection = (blockId: string, shiftKey = false) => {
    if (shiftKey && lastSelectedFormatId && visibleEligibleIds.includes(lastSelectedFormatId)) {
      const a = visibleEligibleIds.indexOf(lastSelectedFormatId);
      const b = visibleEligibleIds.indexOf(blockId);
      if (a >= 0 && b >= 0) {
        const [start, end] = a <= b ? [a, b] : [b, a];
        const rangeIds = visibleEligibleIds.slice(start, end + 1);
        setSelectedFormatIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
        setLastSelectedFormatId(blockId);
        return;
      }
    }
    setSelectedFormatIds((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId]
    );
    setLastSelectedFormatId(blockId);
  };

  const applyBatchList = (format: 'none' | 'bullet' | 'numbered') => {
    if (activeSelectedIds.length === 0) return;
    onBatchListFormat(activeSelectedIds, format);
    setSelectedFormatIds([]);
    setLastSelectedFormatId(null);
    setActiveFormatBlockId(null);
  };

  // Map highlight IDs to sequential note numbers (only for highlights inside visible blocks)
  const { visibleHighlights, notesWithText, noteNumberById } = useMemo(() => {
    const visibleBlockIds = new Set(visibleBlocks.map((b) => b.id));
    const list = doc.highlights.filter((h) => visibleBlockIds.has(h.blockId));
    const withNotes = list.filter((h) => h.note.trim().length > 0);
    const numMap = new Map<string, number>();
    if (settings.notesPlacement !== 'hidden') {
      withNotes.forEach((h, idx) => numMap.set(h.id, idx + 1));
    }
    return { visibleHighlights: list, notesWithText: withNotes, noteNumberById: numMap };
  }, [doc.highlights, visibleBlocks, settings.notesPlacement]);

  const highlightsByBlock = useMemo(() => {
    const map = new Map<string, TextHighlight[]>();
    for (const hl of visibleHighlights) {
      const key = hl.itemIndex !== undefined ? `${hl.blockId}:${hl.itemIndex}` : hl.blockId;
      const arr = map.get(key) || [];
      arr.push(hl);
      map.set(key, arr);
    }
    return map;
  }, [visibleHighlights]);

  const handleMouseUp = () => {
    if (toolMode !== 'highlight') return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      return;
    }

    const range = selection.getRangeAt(0);
    const quote = range.toString().trim();
    if (!quote) return;

    const anchorNode =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as Element)
        : range.commonAncestorContainer.parentElement;

    const targetEl = anchorNode?.closest('[data-highlightable="true"]') as HTMLElement | null;
    if (!targetEl || !sheetRef.current) return;

    const blockId = targetEl.getAttribute('data-hl-block');
    if (!blockId) return;
    const rawItemIdx = targetEl.getAttribute('data-hl-item');
    const itemIndex = rawItemIdx !== null ? Number(rawItemIdx) : undefined;

    // Ensure both start and end belong inside the same highlightable element
    if (!targetEl.contains(range.startContainer) || !targetEl.contains(range.endContainer)) {
      return;
    }

    const offsets = computeSelectionOffsets(targetEl, range);
    if (!offsets) return;

    const rawText = targetEl.getAttribute('data-raw-text') || targetEl.textContent || '';
    const clampedEnd = Math.min(rawText.length, offsets.end);
    const clampedStart = Math.max(0, Math.min(offsets.start, clampedEnd));
    if (clampedEnd <= clampedStart) return;

    const exactQuote = rawText.slice(clampedStart, clampedEnd);
    const rangeRect = range.getBoundingClientRect();
    const sheetRect = sheetRef.current.getBoundingClientRect();

    setDraftColor(activeHighlightColor);
    setDraftNote('');
    setPending({
      blockId,
      itemIndex,
      start: clampedStart,
      end: clampedEnd,
      quote: exactQuote,
      top: Math.max(12, rangeRect.bottom - sheetRect.top + 8),
      left: Math.min(
        Math.max(16, rangeRect.left - sheetRect.left),
        Math.max(16, sheetRect.width - 312)
      ),
    });
  };

  const handleSaveHighlight = () => {
    if (!pending) return;
    onAddHighlight(
      pending.blockId,
      pending.start,
      pending.end,
      pending.quote,
      draftColor,
      draftNote.trim(),
      pending.itemIndex
    );
    setPending(null);
    setDraftNote('');
    window.getSelection()?.removeAllRanges();
  };

  const handleBlockClick = (e: React.MouseEvent, blockId: string) => {
    if (toolMode !== 'delete') return;
    e.preventDefault();
    e.stopPropagation();
    onRemoveBlock(blockId);
  };

  const widthMap: Record<StyleSettings['pageWidth'], string> = {
    narrow: '560px',
    standard: '700px',
    wide: '860px',
  };

  const lineHeightMap: Record<StyleSettings['lineHeight'], string> = {
    compact: '1.45',
    normal: '1.65',
    relaxed: '1.85',
  };

  const showMarginNotes = settings.notesPlacement === 'margin' && notesWithText.length > 0;
  const showFootnotes = settings.notesPlacement === 'footnotes' && notesWithText.length > 0;

  const styleVars = {
    '--doc-font-family': settings.fontFamily === 'serif' ? 'var(--font-serif)' : 'var(--font-sans)',
    '--doc-font-size': `${settings.fontSizePx}px`,
    '--doc-line-height': lineHeightMap[settings.lineHeight],
    '--doc-max-width': showMarginNotes ? '1040px' : widthMap[settings.pageWidth],
    '--doc-image-scale': `${settings.imageScale}%`,
  } as React.CSSProperties;

  const { metadata } = doc;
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

  const triggerSplitAtCaret = (blockId: string, el: HTMLElement | null) => {
    if (!el) {
      onSplitBlock(blockId);
      return;
    }
    const liveText = normalizeEditableText(el.textContent || '');
    const caret = getCaretOffsetInElement(el);
    onSplitBlock(blockId, caret ?? Math.floor(liveText.length / 2), liveText);
    setFocusedEditBlockId(null);
    focusedEditElRef.current = null;
    el.blur();
  };

  const renderEditableTextProps = (
    currentText: string,
    onCommit: (next: string) => void,
    options?: { splittableBlockId?: string; allowMultiline?: boolean }
  ) =>
    toolMode === 'edit'
      ? {
          contentEditable: true,
          suppressContentEditableWarning: true,
          'data-editable': 'true',
          onFocus: (e: React.FocusEvent<HTMLElement>) => {
            if (options?.splittableBlockId) {
              setFocusedEditBlockId(options.splittableBlockId);
              focusedEditElRef.current = e.currentTarget;
            }
          },
          onBlur: (e: React.FocusEvent<HTMLElement>) => {
            const next = normalizeEditableText(e.currentTarget.textContent || '');
            if (options?.splittableBlockId) {
              setFocusedEditBlockId((prev) =>
                prev === options.splittableBlockId ? null : prev
              );
              if (focusedEditElRef.current === e.currentTarget) {
                focusedEditElRef.current = null;
              }
            }
            if (next !== currentText) {
              onCommit(next);
            }
          },
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key === 'Escape') {
              e.currentTarget.textContent = currentText;
              e.currentTarget.blur();
              return;
            }
            if (
              (e.metaKey || e.ctrlKey) &&
              e.key === 'Enter' &&
              options?.splittableBlockId
            ) {
              e.preventDefault();
              triggerSplitAtCaret(options.splittableBlockId, e.currentTarget);
              return;
            }
            if (e.key === 'Enter' && options?.allowMultiline !== false) {
              e.preventDefault();
              insertPlainNewlineAtCaret();
            }
          },
        }
      : {};

  const fontFamilyCss = (choice: FontChoice | undefined) =>
    choice === 'serif' ? 'var(--font-serif)' : choice === 'sans' ? 'var(--font-sans)' : undefined;

  const resolvedHeadingFont: FontChoice =
    settings.headingFont === 'match' ? settings.fontFamily : settings.headingFont;

  const headerAlignClass =
    settings.headerAlignment === 'center'
      ? 'text-center'
      : settings.headerAlignment === 'right'
        ? 'text-right'
        : 'text-left';

  const metaJustifyClass =
    settings.headerAlignment === 'center'
      ? 'justify-center'
      : settings.headerAlignment === 'right'
        ? 'justify-end'
        : 'justify-start';

  const renderBlock = (block: ContentBlock) => {
    const isListEligible =
      block.type === 'paragraph' || block.type === 'blockquote' || block.type === 'list';
    const isMultiSelected = toolMode === 'format' && isListEligible && selectedFormatSet.has(block.id);

    const deleteWrapperProps = {
      'data-block-id': block.id,
      'data-format-block': toolMode === 'format' ? 'true' : undefined,
      'data-format-selected': isMultiSelected ? 'true' : undefined,
      onClick: (e: React.MouseEvent) => {
        if (toolMode === 'delete') {
          handleBlockClick(e, block.id);
        } else if (toolMode === 'format') {
          if (isListEligible && (e.shiftKey || e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            toggleBlockSelection(block.id, e.shiftKey);
            return;
          }
          setActiveFormatBlockId((prev) => (prev === block.id ? null : block.id));
        }
      },
      title: toolMode === 'delete' ? 'Click to remove this element' : undefined,
    };

    const selectCheckbox =
      toolMode === 'format' && isListEligible ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleBlockSelection(block.id, e.shiftKey);
          }}
          aria-label={isMultiSelected ? 'Deselect block' : 'Select block for multi-list formatting'}
          aria-pressed={isMultiSelected}
          title={
            isMultiSelected
              ? 'Selected (Shift+click for range)'
              : 'Select block to number or list together (Shift+click for range)'
          }
          className={`no-print absolute -left-5 sm:-left-7 top-1 z-10 inline-flex h-5 w-5 items-center justify-center rounded border transition-opacity cursor-pointer ${
            isMultiSelected
              ? 'opacity-100 bg-[#252F2F] border-[#252F2F] text-[#d6dad6]'
              : 'opacity-0 group-hover:opacity-100 bg-[#FCFDFB] border-[#52606E] text-transparent hover:bg-[#EDF0F0]'
          }`}
        >
          <Check className="h-3 w-3" />
        </button>
      ) : null;

    const deleteHint =
      toolMode === 'delete' ? (
        <span
          aria-hidden="true"
          className="no-print pointer-events-none absolute -top-2.5 right-0 hidden items-center gap-1 rounded bg-[#252F2F] px-1.5 py-0.5 font-sans-ui text-[10px] font-medium text-[#d6dad6] group-hover:inline-flex"
        >
          <Trash2 className="h-2.5 w-2.5" />
          Remove
        </span>
      ) : null;

    const isFormatActive = activeFormatBlockId === block.id;
    const supportsFont =
      block.type === 'heading' ||
      block.type === 'paragraph' ||
      block.type === 'blockquote' ||
      block.type === 'list' ||
      block.type === 'table';
    const supportsTextAlign =
      block.type === 'heading' ||
      block.type === 'paragraph' ||
      block.type === 'blockquote' ||
      block.type === 'list';
    const supportsQuote =
      block.type === 'paragraph' || block.type === 'blockquote' || block.type === 'list';
    const isQuoted =
      block.type === 'blockquote' || (block.type === 'list' && Boolean(block.quoteStyle));
    const currentEffectiveFont: FontChoice =
      supportsFont && block.font
        ? block.font
        : block.type === 'heading'
          ? resolvedHeadingFont
          : block.type === 'table'
            ? 'sans'
            : settings.fontFamily;
    const currentEffectiveAlign: TextAlignment =
      block.type === 'image'
        ? block.align ?? settings.imageAlignment
        : supportsTextAlign
          ? block.align ?? settings.bodyAlignment
          : 'left';
    const currentCaptionAlign: TextAlignment =
      block.type === 'image' ? block.captionAlign ?? settings.captionAlignment : 'center';

    const alignBtnClass = (active: boolean) =>
      `rounded p-1 transition-colors cursor-pointer ${
        active ? 'bg-[#77817F] text-[#000000]' : 'text-[#d6dad6] hover:bg-[#393F3F]'
      }`;

    const formatBar =
      toolMode === 'format' ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`no-print absolute -top-7 right-0 z-20 max-w-[min(560px,92vw)] flex-wrap items-center gap-0.5 rounded border px-1 py-0.5 font-sans-ui text-[11px] shadow-md ${
            isFormatActive ? 'inline-flex' : 'hidden group-hover:inline-flex'
          }`}
          style={{
            backgroundColor: '#252F2F',
            borderColor: '#393F3F',
            color: '#d6dad6',
          }}
        >
          {supportsFont && (
            <>
              <button
                type="button"
                onClick={() => onSetBlockFont(block.id, block.font === 'serif' ? undefined : 'serif')}
                title="Use Serif (Linux Libertine)"
                className={`rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  currentEffectiveFont === 'serif'
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                Serif
              </button>
              <button
                type="button"
                onClick={() => onSetBlockFont(block.id, block.font === 'sans' ? undefined : 'sans')}
                title="Use Sans (Hanken Grotesk)"
                className={`rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  currentEffectiveFont === 'sans'
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                Sans
              </button>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
            </>
          )}
          {(supportsTextAlign || block.type === 'image') && (
            <>
              <button
                type="button"
                onClick={() =>
                  onSetBlockAlign(block.id, block.align === 'left' ? undefined : 'left')
                }
                title={block.type === 'image' ? 'Align image left' : 'Align left'}
                aria-label={block.type === 'image' ? 'Align image left' : 'Align left'}
                className={alignBtnClass(currentEffectiveAlign === 'left')}
              >
                <AlignLeft className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetBlockAlign(block.id, block.align === 'center' ? undefined : 'center')
                }
                title={block.type === 'image' ? 'Align image center' : 'Align center'}
                aria-label={block.type === 'image' ? 'Align image center' : 'Align center'}
                className={alignBtnClass(currentEffectiveAlign === 'center')}
              >
                <AlignCenter className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetBlockAlign(block.id, block.align === 'right' ? undefined : 'right')
                }
                title={block.type === 'image' ? 'Align image right' : 'Align right'}
                aria-label={block.type === 'image' ? 'Align image right' : 'Align right'}
                className={alignBtnClass(currentEffectiveAlign === 'right')}
              >
                <AlignRight className="h-3 w-3" />
              </button>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
            </>
          )}
          {block.type === 'image' && block.caption && (
            <>
              <span className="px-1 text-[10px]" style={{ color: '#a6aea8' }}>
                Cap
              </span>
              {(['left', 'center', 'right'] as TextAlignment[]).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() =>
                    onSetImageCaptionAlign(
                      block.id,
                      block.captionAlign === dir ? undefined : dir
                    )
                  }
                  title={`Align caption ${dir}`}
                  className={`rounded px-1 py-0.5 text-[10px] uppercase transition-colors cursor-pointer ${
                    currentCaptionAlign === dir
                      ? 'bg-[#77817F] text-[#000000] font-medium'
                      : 'text-[#d6dad6] hover:bg-[#393F3F]'
                  }`}
                >
                  {dir[0]}
                </button>
              ))}
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
            </>
          )}
          {supportsQuote && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (isMultiSelected && activeSelectedIds.length > 1) {
                    applyBatchList('bullet');
                  } else {
                    onSetBlockListFormat(
                      block.id,
                      block.type === 'list' && !block.ordered ? 'none' : 'bullet'
                    );
                  }
                }}
                title={
                  isMultiSelected && activeSelectedIds.length > 1
                    ? `Format ${activeSelectedIds.length} selected blocks as bullet list`
                    : block.type === 'list' && !block.ordered
                      ? 'Remove bullet list formatting'
                      : 'Format as bullet list'
                }
                aria-label="Bullet list"
                className={alignBtnClass(block.type === 'list' && !block.ordered)}
              >
                <List className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMultiSelected && activeSelectedIds.length > 1) {
                    applyBatchList('numbered');
                  } else {
                    onSetBlockListFormat(
                      block.id,
                      block.type === 'list' && block.ordered ? 'none' : 'numbered'
                    );
                  }
                }}
                title={
                  isMultiSelected && activeSelectedIds.length > 1
                    ? `Number ${activeSelectedIds.length} selected blocks in sequence`
                    : block.type === 'list' && block.ordered
                      ? 'Remove numbered list formatting'
                      : 'Format as numbered list'
                }
                aria-label="Numbered list"
                className={alignBtnClass(block.type === 'list' && block.ordered)}
              >
                <ListOrdered className="h-3 w-3" />
              </button>
              {block.type === 'list' && !block.ordered && (() => {
                const effectiveBulletStyle = block.bulletStyle ?? settings.listBulletStyle;
                const effectiveCode =
                  block.bulletCode !== undefined ? block.bulletCode : settings.listBulletCode;
                return (
                  <div className="ml-0.5 inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSetListBullet(
                          block.id,
                          effectiveBulletStyle === 'unicode' ? 'disc' : 'unicode',
                          effectiveCode || '273F'
                        )
                      }
                      title={
                        effectiveBulletStyle === 'unicode'
                          ? 'Switch back to circle bullet'
                          : 'Use custom Unicode symbol'
                      }
                      className={`rounded px-1 py-0.5 text-[10px] transition-colors cursor-pointer ${
                        effectiveBulletStyle === 'unicode'
                          ? 'bg-[#77817F] text-[#000000] font-medium'
                          : 'text-[#d6dad6] hover:bg-[#393F3F]'
                      }`}
                    >
                      U+
                    </button>
                    {effectiveBulletStyle === 'unicode' && (
                      <input
                        type="text"
                        value={effectiveCode}
                        onChange={(e) =>
                          onSetListBullet(
                            block.id,
                            'unicode',
                            normalizeUnicodeHex(e.target.value)
                          )
                        }
                        placeholder="273F"
                        aria-label="Custom Unicode hex for this list"
                        className="h-5 w-14 rounded border px-1 font-mono-tabular text-[10px] outline-none focus:border-[#d6dad6]"
                        style={{
                          backgroundColor: '#1B2323',
                          borderColor: '#393F3F',
                          color: '#d6dad6',
                        }}
                      />
                    )}
                  </div>
                );
              })()}
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
              <button
                type="button"
                onClick={() => onToggleBlockQuote(block.id)}
                title={isQuoted ? 'Remove blockquote styling' : 'Apply blockquote styling'}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  isQuoted
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                <Quote className="h-3 w-3" />
                <span>Quote</span>
              </button>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
            </>
          )}
          {(block.type === 'paragraph' ||
            block.type === 'blockquote' ||
            block.type === 'heading') && (
            <>
              <button
                type="button"
                onClick={() => onSplitBlock(block.id)}
                title="Split this text box into separate boxes"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
              >
                <Scissors className="h-3 w-3" />
                <span>Split</span>
              </button>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
            </>
          )}
          {block.type === 'divider' ? (
            <button
              type="button"
              onClick={() => onRemoveBlock(block.id)}
              title="Remove line separator"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Remove</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onInsertDivider(block.id, 'before')}
                title="Insert line separator above"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
              >
                <Minus className="h-3 w-3" />
                <span>↑</span>
              </button>
              <button
                type="button"
                onClick={() => onInsertDivider(block.id, 'after')}
                title="Insert line separator below"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
              >
                <Minus className="h-3 w-3" />
                <span>↓</span>
              </button>
            </>
          )}
        </div>
      ) : null;

    const editActionBar =
      toolMode === 'edit' &&
      focusedEditBlockId === block.id &&
      (block.type === 'paragraph' ||
        block.type === 'blockquote' ||
        block.type === 'heading') ? (
        <div
          className="no-print absolute -top-7 right-0 z-20 inline-flex items-center gap-2 rounded border px-2 py-0.5 font-sans-ui text-[10px] shadow-md"
          style={{
            backgroundColor: '#252F2F',
            borderColor: '#393F3F',
            color: '#a6aea8',
          }}
        >
          <span className="hidden sm:inline whitespace-nowrap">
            Enter: line break · ⌘/Ctrl+Enter: split
          </span>
          <button
            type="button"
            onMouseDown={(e) => {
              // Keep the caret inside the active contentEditable before splitting
              e.preventDefault();
            }}
            onClick={() => triggerSplitAtCaret(block.id, focusedEditElRef.current)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
          >
            <Scissors className="h-2.5 w-2.5" />
            <span>Split at cursor</span>
          </button>
        </div>
      ) : null;

    const textAlignClass = (align: TextAlignment) =>
      align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

    if (block.type === 'heading') {
      const Tag = block.level === 2 ? 'h2' : block.level === 3 ? 'h3' : 'h4';
      const sizeClass =
        block.level === 2
          ? 'text-[1.45em] mt-8 mb-3 font-semibold leading-snug'
          : block.level === 3
            ? 'text-[1.2em] mt-6 mb-2 font-semibold leading-snug'
            : 'text-[1.05em] mt-5 mb-2 font-semibold leading-snug';
      return (
        <div key={block.id} className="group relative" {...deleteWrapperProps}>
          {deleteHint}
          {formatBar}
          {editActionBar}
          <Tag
            className={`${sizeClass} ${textAlignClass(currentEffectiveAlign)} tracking-tight whitespace-pre-wrap min-h-[1.3em]`}
            style={{
              color: '#000000',
              textWrap: 'balance',
              fontFamily: fontFamilyCss(block.font ?? resolvedHeadingFont),
            }}
            {...renderEditableTextProps(
              block.text,
              (next) => onEditBlockText(block.id, next),
              { splittableBlockId: block.id }
            )}
          >
            {block.text}
          </Tag>
        </div>
      );
    }

    if (block.type === 'paragraph') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      return (
        <div key={block.id} className="group relative my-4" {...deleteWrapperProps}>
          {selectCheckbox}
          {deleteHint}
          {formatBar}
          {editActionBar}
          <p
            className={`${textAlignClass(currentEffectiveAlign)} whitespace-pre-wrap min-h-[1.4em]`}
            data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
            data-hl-block={block.id}
            data-raw-text={block.text}
            style={{
              color: '#000000',
              fontFamily: fontFamilyCss(block.font),
            }}
            {...renderEditableTextProps(
              block.text,
              (next) => onEditBlockText(block.id, next),
              { splittableBlockId: block.id }
            )}
          >
            {toolMode === 'edit'
              ? block.text
              : renderHighlightedSegments(block.text, blockHighlights, noteNumberById)}
          </p>
        </div>
      );
    }

    if (block.type === 'blockquote') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      return (
        <div key={block.id} className="group relative my-6 paper-quote" {...deleteWrapperProps}>
          {selectCheckbox}
          {deleteHint}
          {formatBar}
          {editActionBar}
          <blockquote
            className={`rounded-xs border px-5 py-4 ${textAlignClass(currentEffectiveAlign)}`}
            style={{
              borderColor: 'rgba(82, 96, 110, 0.28)',
              backgroundColor: '#F7F8F8',
              fontFamily: fontFamilyCss(block.font),
            }}
          >
            <p
              data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
              data-hl-block={block.id}
              data-raw-text={block.text}
              className="italic whitespace-pre-wrap min-h-[1.4em]"
              style={{ color: '#000000' }}
              {...renderEditableTextProps(
                block.text,
                (next) => onEditBlockText(block.id, next),
                { splittableBlockId: block.id }
              )}
            >
              {toolMode === 'edit'
                ? block.text
                : renderHighlightedSegments(block.text, blockHighlights, noteNumberById)}
            </p>
            {(block.attribution || toolMode === 'edit') && (
              <footer
                className="mt-2 text-[0.8em]"
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                }}
                {...renderEditableTextProps(block.attribution || '', (next) =>
                  onEditBlockAttribution(block.id, next)
                )}
              >
                {block.attribution ? `— ${block.attribution}` : 'Add attribution…'}
              </footer>
            )}
          </blockquote>
        </div>
      );
    }

    if (block.type === 'list') {
      const ListTag = block.ordered ? 'ol' : 'ul';
      const effectiveBulletStyle: ListBulletStyle = block.bulletStyle ?? settings.listBulletStyle;
      const effectiveBulletCode =
        block.bulletCode !== undefined ? block.bulletCode : settings.listBulletCode;
      const customSymbol =
        !block.ordered && effectiveBulletStyle === 'unicode'
          ? resolveUnicodeBullet(effectiveBulletCode)
          : null;

      const listInner = customSymbol ? (
        <ul
          className={`space-y-2 pl-0 list-none ${textAlignClass(currentEffectiveAlign)}`}
          style={{
            color: '#000000',
            fontFamily: fontFamilyCss(block.font),
          }}
        >
          {block.items.map((item, idx) => {
            const itemHighlights = highlightsByBlock.get(`${block.id}:${idx}`) || [];
            const itemJustify =
              currentEffectiveAlign === 'center'
                ? 'justify-center'
                : currentEffectiveAlign === 'right'
                  ? 'justify-end'
                  : 'justify-start';
            return (
              <li
                key={`${block.id}-item-${idx}`}
                className={`flex items-baseline gap-2.5 ${itemJustify}`}
              >
                <span
                  aria-hidden="true"
                  className="shrink-0 select-none"
                  style={{ color: '#000000' }}
                >
                  {customSymbol}
                </span>
                <span
                  className="min-w-0 whitespace-pre-wrap"
                  data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                  data-hl-block={block.id}
                  data-hl-item={idx}
                  data-raw-text={item}
                  {...renderEditableTextProps(item, (next) => onEditBlockText(block.id, next, idx))}
                >
                  {toolMode === 'edit'
                    ? item
                    : renderHighlightedSegments(item, itemHighlights, noteNumberById)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <ListTag
          start={block.ordered && block.start && block.start > 1 ? block.start : undefined}
          className={`space-y-2 ${
            currentEffectiveAlign === 'left' ? 'pl-6 list-outside' : 'pl-0 list-inside'
          } ${textAlignClass(currentEffectiveAlign)} ${block.ordered ? 'list-decimal' : 'list-disc'}`}
          style={{
            color: '#000000',
            fontFamily: fontFamilyCss(block.font),
          }}
        >
          {block.items.map((item, idx) => {
            const itemHighlights = highlightsByBlock.get(`${block.id}:${idx}`) || [];
            return (
              <li
                key={`${block.id}-item-${idx}`}
                className="whitespace-pre-wrap min-h-[1.35em]"
                data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                data-hl-block={block.id}
                data-hl-item={idx}
                data-raw-text={item}
                {...renderEditableTextProps(item, (next) => onEditBlockText(block.id, next, idx))}
              >
                {toolMode === 'edit'
                  ? item
                  : renderHighlightedSegments(item, itemHighlights, noteNumberById)}
              </li>
            );
          })}
        </ListTag>
      );
      return (
        <div
          key={block.id}
          className={`group relative ${block.quoteStyle ? 'my-6 paper-quote' : 'my-4'}`}
          {...deleteWrapperProps}
        >
          {selectCheckbox}
          {deleteHint}
          {formatBar}
          {block.quoteStyle ? (
            <div
              className="rounded-xs border px-5 py-4"
              style={{
                borderColor: 'rgba(82, 96, 110, 0.28)',
                backgroundColor: '#F7F8F8',
              }}
            >
              {listInner}
            </div>
          ) : (
            listInner
          )}
        </div>
      );
    }

    if (block.type === 'image') {
      if (settings.hideImages || settings.imageScale === 0) {
        return null;
      }
      return (
        <figure
          key={block.id}
          className="group relative my-6 paper-figure"
          {...deleteWrapperProps}
        >
          {deleteHint}
          {formatBar}
          <ImageWithFallback
            src={block.src}
            alt={block.alt}
            align={currentEffectiveAlign}
          />
          {(block.caption || toolMode === 'edit') && (
            <figcaption
              className={`mt-2.5 text-[0.8em] leading-relaxed ${textAlignClass(currentCaptionAlign)}`}
              style={{
                color: '#52606E',
                fontFamily: fontFamilyCss(settings.metaFont),
              }}
              {...renderEditableTextProps(block.caption, (next) =>
                onEditBlockCaption(block.id, next)
              )}
            >
              {block.caption || 'Add caption…'}
            </figcaption>
          )}
        </figure>
      );
    }

    if (block.type === 'table') {
      return (
        <div
          key={block.id}
          className="group relative my-6 overflow-x-auto paper-table-wrap"
          {...deleteWrapperProps}
        >
          {deleteHint}
          {formatBar}
          <table
            className="w-full border-collapse text-[0.86em]"
            style={{ fontFamily: fontFamilyCss(block.font ?? 'sans') }}
          >
            {block.headers.length > 0 && (
              <thead>
                <tr style={{ borderBottom: '1px solid #52606E' }}>
                  {block.headers.map((header, colIdx) => (
                    <th
                      key={`${block.id}-th-${colIdx}`}
                      className="px-3 py-2 text-left font-bold"
                      style={{ color: '#000000' }}
                      {...renderEditableTextProps(header, (next) =>
                        onEditTableCell(block.id, -1, colIdx, next, true)
                      )}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr
                  key={`${block.id}-tr-${rowIdx}`}
                  style={{ borderBottom: '1px solid rgba(82, 96, 110, 0.25)' }}
                >
                  {row.map((cell, colIdx) => (
                    <td
                      key={`${block.id}-td-${rowIdx}-${colIdx}`}
                      className="px-3 py-2 align-top"
                      style={{ color: '#000000' }}
                      {...renderEditableTextProps(cell, (next) =>
                        onEditTableCell(block.id, rowIdx, colIdx, next, false)
                      )}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (block.type === 'code') {
      return (
        <div key={block.id} className="group relative my-5 paper-code" {...deleteWrapperProps}>
          {deleteHint}
          {formatBar}
          <pre
            className="overflow-x-auto rounded-xs border p-4 font-mono-tabular text-[0.82em] leading-relaxed"
            style={{
              backgroundColor: '#F4F6F6',
              borderColor: 'rgba(82, 96, 110, 0.28)',
              color: '#000000',
            }}
          >
            <code>{block.code}</code>
          </pre>
        </div>
      );
    }

    return (
      <div
        key={block.id}
        className="group relative my-4 py-3"
        {...deleteWrapperProps}
      >
        {deleteHint}
        {formatBar}
        <hr className="border-0 border-t" style={{ borderColor: 'rgba(82, 96, 110, 0.35)' }} />
      </div>
    );
  };

  return (
    <div
      className="print-stage flex-1 overflow-y-auto px-4 py-8 sm:px-8 sm:py-10"
      style={styleVars}
    >
      <div className="paper-prose-container mx-auto transition-all duration-150">
        <article
          ref={sheetRef}
          onMouseUp={handleMouseUp}
          className={`paper-sheet relative rounded-sm px-6 py-10 sm:px-12 sm:py-14 ${
            toolMode === 'delete'
              ? 'mode-delete'
              : toolMode === 'edit'
                ? 'mode-edit'
                : toolMode === 'format'
                  ? 'mode-format'
                  : 'mode-highlight'
          }`}
        >
          {/* Floating Highlight + Note Popover */}
          {pending && (
            <div
              className="no-print absolute z-30 w-[296px] rounded-md border p-3 shadow-xl font-sans-ui"
              style={{
                top: pending.top,
                left: pending.left,
                backgroundColor: 'var(--sidebar)',
                borderColor: 'var(--border)',
                color: 'var(--foreground)',
              }}
              onMouseUp={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 pb-2">
                <span className="text-xs font-bold">Highlight &amp; Note</span>
                <button
                  type="button"
                  onClick={() => {
                    setPending(null);
                    setDraftNote('');
                  }}
                  aria-label="Cancel highlight"
                  className="rounded p-0.5 hover:bg-[#393F3F] cursor-pointer"
                  style={{ color: 'var(--muted-foreground)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mb-2.5 grid grid-cols-4 gap-1.5">
                {(['mauve', 'moss', 'mist', 'stone'] as HighlightColor[]).map((colorKey) => {
                  const sw = HIGHLIGHT_SWATCHES[colorKey];
                  const active = draftColor === colorKey;
                  return (
                    <button
                      key={colorKey}
                      type="button"
                      onClick={() => {
                        setDraftColor(colorKey);
                        onSelectColor(colorKey);
                      }}
                      title={sw.label}
                      aria-label={sw.label}
                      className="h-6 rounded-xs cursor-pointer"
                      style={{
                        backgroundColor: sw.hex,
                        outline: active ? '2px solid #d6dad6' : '1px solid #393F3F',
                        outlineOffset: active ? '1px' : '0px',
                      }}
                    />
                  );
                })}
              </div>
              <textarea
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                rows={2}
                placeholder="Optional note for margin or endnotes…"
                autoFocus
                className="w-full resize-none rounded border px-2.5 py-1.5 text-xs outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPending(null);
                    setDraftNote('');
                  }}
                  className="rounded px-2.5 py-1 text-xs transition-colors hover:bg-[#393F3F] cursor-pointer"
                  style={{ color: 'var(--muted-foreground)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveHighlight}
                  className="rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
                >
                  Save Highlight
                </button>
              </div>
            </div>
          )}

          {/* Custom Print Header */}
          {metadata.showCustomHeader && metadata.customHeader.trim() && (
            <div className="mb-6">
              <div
                className={`pb-2.5 text-[0.75em] tracking-wide ${headerAlignClass}`}
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                }}
              >
                {metadata.customHeader}
              </div>
              {metadata.showHeaderDivider !== false && (
                <div
                  className={`group relative py-1 ${toolMode === 'delete' ? 'cursor-pointer' : ''}`}
                  data-block-id={toolMode === 'delete' ? 'structural-header-line' : undefined}
                  onClick={
                    toolMode === 'delete'
                      ? (e) => {
                          e.stopPropagation();
                          onRemoveStructuralDivider('header');
                        }
                      : undefined
                  }
                  title={toolMode === 'delete' ? 'Click to remove this line separator' : undefined}
                >
                  {toolMode === 'delete' && (
                    <span
                      aria-hidden="true"
                      className="no-print pointer-events-none absolute -top-3 right-0 hidden items-center gap-1 rounded bg-[#252F2F] px-1.5 py-0.5 font-sans-ui text-[10px] font-medium text-[#d6dad6] group-hover:inline-flex"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                      Remove
                    </span>
                  )}
                  <hr
                    className="border-0 border-t"
                    style={{ borderColor: 'rgba(82, 96, 110, 0.35)' }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Main Grid: single column OR prose + margin notes */}
          <div
            className={
              showMarginNotes
                ? 'print-margin-grid grid gap-8 md:grid-cols-[minmax(0,1fr)_220px]'
                : ''
            }
          >
            <div className="min-w-0">
              {/* Document Title & Quiet Metadata */}
              {(metadata.showTitle || metaItems.length > 0) && (
                <header className={`mb-7 ${headerAlignClass}`}>
                  <div className="pb-5">
                    {metadata.showTitle && (
                      <h1
                        className="text-[2em] font-semibold leading-[1.18] tracking-tight whitespace-pre-wrap min-h-[1.2em]"
                        style={{
                          color: '#000000',
                          textWrap: 'balance',
                          fontFamily: fontFamilyCss(resolvedHeadingFont),
                        }}
                        {...renderEditableTextProps(metadata.title, onEditTitle)}
                      >
                        {metadata.title}
                      </h1>
                    )}

                    {metaItems.length > 0 && (
                      <div
                        className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8em] ${metaJustifyClass}`}
                        style={{
                          color: '#52606E',
                          fontFamily: fontFamilyCss(settings.metaFont),
                        }}
                      >
                        {metaItems.map((item, idx) => {
                          const prev = idx > 0 ? metaItems[idx - 1] : null;
                          const showAuthorDateBullet =
                            prev?.key === 'author' && item.key === 'date';
                          return (
                            <span
                              key={item.key}
                              className="inline-flex items-center gap-3 break-all"
                            >
                              {showAuthorDateBullet && (
                                <span
                                  aria-hidden="true"
                                  className="text-[1.45em] font-bold leading-none"
                                >
                                  ·
                                </span>
                              )}
                              <span className={item.mono ? 'font-mono-tabular' : ''}>
                                {item.value}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {metadata.showTitleDivider !== false && (
                    <div
                      className={`group relative py-1 ${toolMode === 'delete' ? 'cursor-pointer' : ''}`}
                      data-block-id={toolMode === 'delete' ? 'structural-title-line' : undefined}
                      onClick={
                        toolMode === 'delete'
                          ? (e) => {
                              e.stopPropagation();
                              onRemoveStructuralDivider('title');
                            }
                          : undefined
                      }
                      title={toolMode === 'delete' ? 'Click to remove this line separator' : undefined}
                    >
                      {toolMode === 'delete' && (
                        <span
                          aria-hidden="true"
                          className="no-print pointer-events-none absolute -top-3 right-0 hidden items-center gap-1 rounded bg-[#252F2F] px-1.5 py-0.5 font-sans-ui text-[10px] font-medium text-[#d6dad6] group-hover:inline-flex"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                          Remove
                        </span>
                      )}
                      <hr
                        className="border-0 border-t"
                        style={{ borderColor: 'rgba(82, 96, 110, 0.35)' }}
                      />
                    </div>
                  )}
                </header>
              )}

              {/* Body Blocks */}
              {visibleBlocks.length > 0 ? (
                <div>{visibleBlocks.map(renderBlock)}</div>
              ) : (
                <div
                  className="py-12 text-center font-sans-ui text-sm"
                  style={{ color: '#52606E' }}
                >
                  All sections have been removed. Use Undo or Restore All in the left panel to bring them back.
                </div>
              )}

              {/* Consolidated Footnotes / Endnotes */}
              {showFootnotes && (
                <section
                  className="mt-10 border-t pt-5 font-sans-ui"
                  style={{ borderColor: '#52606E' }}
                >
                  <h2 className="mb-3 text-[0.85em] font-bold" style={{ color: '#000000' }}>
                    Notes
                  </h2>
                  <ol className="space-y-2.5 text-[0.82em] leading-relaxed">
                    {notesWithText.map((hl, idx) => (
                      <li key={hl.id} className="print-footnote-item flex items-start gap-2.5">
                        <span
                          className="font-mono-tabular mt-0.5 inline-block h-3.5 w-3.5 shrink-0 rounded-[2px] text-center text-[10px] leading-[14px] text-[#000000]"
                          style={{ backgroundColor: HIGHLIGHT_SWATCHES[hl.color].hex }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span style={{ color: '#000000' }}>{hl.note}</span>
                          <span className="block text-[0.9em]" style={{ color: '#52606E' }}>
                            “{hl.quote.slice(0, 90)}
                            {hl.quote.length > 90 ? '…' : ''}”
                          </span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>

            {/* Right Margin Notes Column */}
            {showMarginNotes && (
              <aside
                aria-label="Margin notes"
                className="space-y-4 border-t pt-5 font-sans-ui md:border-l md:border-t-0 md:pl-5 md:pt-1"
                style={{ borderColor: 'rgba(82, 96, 110, 0.28)' }}
              >
                <h2 className="text-[0.75em] font-bold tracking-wide" style={{ color: '#52606E' }}>
                  Margin Notes
                </h2>
                {notesWithText.map((hl, idx) => (
                  <div
                    key={hl.id}
                    className="paper-margin-note rounded-xs border p-2.5 text-[0.78em] leading-relaxed"
                    style={{
                      borderColor: 'rgba(82, 96, 110, 0.25)',
                      backgroundColor: '#FAFBFB',
                    }}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span
                        className="font-mono-tabular inline-block rounded-[2px] px-1.5 py-0.5 text-[10px] font-medium text-[#000000]"
                        style={{ backgroundColor: HIGHLIGHT_SWATCHES[hl.color].hex }}
                      >
                        Note {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteHighlight(hl.id)}
                        aria-label="Delete note"
                        className="no-print rounded p-0.5 opacity-60 transition-opacity hover:opacity-100 cursor-pointer"
                        style={{ color: '#52606E' }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <p style={{ color: '#000000' }}>{hl.note}</p>
                  </div>
                ))}
              </aside>
            )}
          </div>

          {/* Custom Print Footer */}
          {metadata.showCustomFooter && metadata.customFooter.trim() && (
            <div className="mt-10">
              {metadata.showFooterDivider !== false && (
                <div
                  className={`group relative py-1 ${toolMode === 'delete' ? 'cursor-pointer' : ''}`}
                  data-block-id={toolMode === 'delete' ? 'structural-footer-line' : undefined}
                  onClick={
                    toolMode === 'delete'
                      ? (e) => {
                          e.stopPropagation();
                          onRemoveStructuralDivider('footer');
                        }
                      : undefined
                  }
                  title={toolMode === 'delete' ? 'Click to remove this line separator' : undefined}
                >
                  {toolMode === 'delete' && (
                    <span
                      aria-hidden="true"
                      className="no-print pointer-events-none absolute -top-3 right-0 hidden items-center gap-1 rounded bg-[#252F2F] px-1.5 py-0.5 font-sans-ui text-[10px] font-medium text-[#d6dad6] group-hover:inline-flex"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                      Remove
                    </span>
                  )}
                  <hr
                    className="border-0 border-t"
                    style={{ borderColor: 'rgba(82, 96, 110, 0.35)' }}
                  />
                </div>
              )}
              <footer
                className="pt-2.5 text-[0.75em]"
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                }}
              >
                {metadata.customFooter}
              </footer>
            </div>
          )}
        </article>
      </div>

      {/* Multi-block selection floating toolbar in Format mode */}
      {toolMode === 'format' && activeSelectedIds.length >= 2 && (
        <div
          className="no-print fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-md border px-3 py-2 font-sans-ui text-xs shadow-xl"
          style={{
            backgroundColor: 'var(--sidebar)',
            borderColor: 'var(--border)',
            color: 'var(--foreground)',
          }}
        >
          <span className="font-mono-tabular whitespace-nowrap px-1" style={{ color: 'var(--muted-foreground)' }}>
            {activeSelectedIds.length} selected
          </span>
          <span aria-hidden="true" className="h-4 w-px bg-[#393F3F]" />
          <button
            type="button"
            onClick={() => applyBatchList('numbered')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
          >
            <ListOrdered className="h-3.5 w-3.5" />
            <span>Numbered list</span>
          </button>
          <button
            type="button"
            onClick={() => applyBatchList('bullet')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2.5 py-1 font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            <List className="h-3.5 w-3.5" />
            <span>Bullet list</span>
          </button>
          {selectedHasList && (
            <button
              type="button"
              onClick={() => applyBatchList('none')}
              className="whitespace-nowrap rounded px-2 py-1 text-[#a6aea8] transition-colors hover:bg-[#393F3F] hover:text-[#d6dad6] cursor-pointer"
            >
              Unlist
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectedFormatIds([]);
              setLastSelectedFormatId(null);
            }}
            aria-label="Clear selection"
            className="rounded p-1 transition-colors hover:bg-[#393F3F] cursor-pointer"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
