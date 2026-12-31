import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Columns2,
  GripVertical,
  ImageOff,
  Italic,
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
import { buildStyledRuns, isRangeFullyStyled } from '../lib/textRuns.ts';
import type { InlineStyleProp } from '../lib/textRuns.ts';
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
  TextStyleMark,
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
  onToggleBlockBold: (blockId: string) => void;
  onToggleBlockItalic: (blockId: string) => void;
  onToggleInlineStyle: (
    blockId: string,
    start: number,
    end: number,
    prop: InlineStyleProp,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onClearInlineStyle: (
    blockId: string,
    start: number,
    end: number,
    itemIndex?: number
  ) => void;
  onSetBlockAlign: (blockId: string, align: TextAlignment | undefined) => void;
  onSetImageCaptionAlign: (blockId: string, align: TextAlignment | undefined) => void;
  onToggleBlockQuote: (blockId: string) => void;
  onSetBlockHeading: (blockId: string, level: 2 | 3 | null) => void;
  onReorderBlock: (draggedId: string, targetId: string, position: 'before' | 'after') => void;
  onSetBlockListFormat: (blockId: string, format: 'none' | 'bullet' | 'numbered') => void;
  onBatchListFormat: (blockIds: string[], format: 'none' | 'bullet' | 'numbered') => void;
  onSplitBlock: (blockId: string, splitOffset?: number, liveText?: string) => void;
  onSplitIntoColumns: (blockId: string, splitOffset?: number, liveText?: string) => void;
  onUnstackColumns: (columnGroup: string) => void;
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

interface InlineStyleSelection {
  blockId: string;
  itemIndex?: number;
  start: number;
  end: number;
  quote: string;
  top: number;
  left: number;
  baseBold: boolean;
  baseItalic: boolean;
  baseMono: boolean;
  boldWeight: 600 | 700;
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

function renderStyledSegments(
  text: string,
  highlights: TextHighlight[],
  styleMarks: TextStyleMark[],
  noteNumberById: Map<string, number>,
  baseBold: boolean,
  baseItalic: boolean,
  boldWeight: 600 | 700 = 700,
  baseMono = false,
  nonMonoFontCss = 'var(--font-serif)'
): ReactNode {
  const runs = buildStyledRuns(text, highlights, styleMarks, baseBold, baseItalic, baseMono);
  if (runs.length === 0) return text;
  if (
    runs.length === 1 &&
    !runs[0].color &&
    !runs[0].noteHlId &&
    runs[0].bold === baseBold &&
    runs[0].italic === baseItalic &&
    runs[0].mono === baseMono
  ) {
    return text;
  }

  return runs.map((run, idx) => {
    const num = run.noteHlId ? noteNumberById.get(run.noteHlId) : undefined;
    const monoDiffers = run.mono !== baseMono;
    const styleDiffers = run.bold !== baseBold || run.italic !== baseItalic || monoDiffers;
    const inlineStyle: React.CSSProperties | undefined = styleDiffers
      ? {
          fontWeight: run.bold ? boldWeight : 400,
          fontStyle: run.italic ? 'italic' : 'normal',
          ...(monoDiffers
            ? {
                fontFamily: run.mono ? 'var(--font-mono)' : nonMonoFontCss,
                fontSize: run.mono ? '0.92em' : '1em',
              }
            : {}),
        }
      : undefined;

    if (run.color) {
      const swatch = HIGHLIGHT_SWATCHES[run.color];
      return (
        <mark
          key={`${run.hlId ?? 'hl'}-${idx}`}
          data-hl-id={run.hlId}
          className={`${swatch.className} rounded-[2px] px-[1px]`}
          style={inlineStyle}
        >
          {run.text}
          {num !== undefined && (
            <sup
              className="font-mono-tabular ml-0.5 text-[0.7em] font-medium"
              style={{ color: '#000000', fontStyle: 'normal', fontWeight: 500 }}
            >
              {num}
            </sup>
          )}
        </mark>
      );
    }

    if (styleDiffers) {
      return (
        <span key={`run-${idx}`} style={inlineStyle}>
          {run.text}
        </span>
      );
    }

    return run.text;
  });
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
    return getNormalizedPointOffset(container, range.startContainer, range.startOffset);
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

function getNormalizedPointOffset(
  container: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number | null {
  try {
    const boundary = document.createRange();
    boundary.setStart(targetNode, targetOffset);
    boundary.collapse(true);
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    let total = 0;
    while ((node = walker.nextNode())) {
      const raw = node.textContent || '';
      if (node === targetNode) {
        return total + normalizeEditableText(raw.slice(0, targetOffset)).length;
      }
      if (boundary.comparePoint(node, 0) >= 0) {
        return total;
      }
      total += normalizeEditableText(raw).length;
    }
    return total;
  } catch {
    return null;
  }
}

function getElementPlainText(container: HTMLElement): string {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let out = '';
  while ((node = walker.nextNode())) {
    out += node.textContent || '';
  }
  return normalizeEditableText(out);
}

function computeSelectionOffsets(container: HTMLElement, range: Range): { start: number; end: number } | null {
  try {
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
      return null;
    }
    const start = getNormalizedPointOffset(container, range.startContainer, range.startOffset);
    const end = getNormalizedPointOffset(container, range.endContainer, range.endOffset);
    if (start === null || end === null || end <= start) return null;
    return { start, end };
  } catch {
    return null;
  }
}

function restoreSelectionOffsets(container: HTMLElement, start: number, end: number): void {
  try {
    const sel = window.getSelection();
    if (!sel) return;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    let offset = 0;
    let startNode: Node | null = null;
    let startOffset = 0;
    let endNode: Node | null = null;
    let endOffset = 0;

    while ((node = walker.nextNode())) {
      const text = normalizeEditableText(node.textContent || '');
      const len = text.length;
      if (startNode === null && offset + len >= start) {
        startNode = node;
        startOffset = Math.max(0, Math.min((node.textContent || '').length, start - offset));
      }
      if (endNode === null && offset + len >= end) {
        endNode = node;
        endOffset = Math.max(0, Math.min((node.textContent || '').length, end - offset));
        break;
      }
      offset += len;
    }

    const range = document.createRange();
    if (startNode) {
      range.setStart(startNode, startOffset);
      if (endNode) {
        range.setEnd(endNode, endOffset);
      } else {
        range.collapse(true);
      }
    } else {
      range.selectNodeContents(container);
      range.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // ignore DOM range errors gracefully
  }
}

function makeEditKey(blockId: string, itemIndex?: number): string {
  return `${blockId}:${itemIndex ?? 'main'}`;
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
  onToggleBlockBold,
  onToggleBlockItalic,
  onToggleInlineStyle,
  onClearInlineStyle,
  onSetBlockAlign,
  onSetImageCaptionAlign,
  onToggleBlockQuote,
  onSetBlockHeading,
  onReorderBlock,
  onSetBlockListFormat,
  onBatchListFormat,
  onSplitBlock,
  onSplitIntoColumns,
  onUnstackColumns,
  onSetListBullet,
  onInsertDivider,
}: PaperStageProps) {
  const sheetRef = useRef<HTMLElement | null>(null);
  const focusedEditElRef = useRef<HTMLElement | null>(null);
  const pendingEditSelectionRef = useRef<{
    editKey: string;
    blockId: string;
    itemIndex?: number;
    start: number;
    end: number;
  } | null>(null);
  const pendingFormatSelectionRef = useRef<{
    blockId: string;
    itemIndex?: number;
    start: number;
    end: number;
  } | null>(null);
  const skipNextBlurCommitRef = useRef<string | null>(null);
  const [focusedEditBlockId, setFocusedEditBlockId] = useState<string | null>(null);
  const [editRenderRevisions, setEditRenderRevisions] = useState<Record<string, number>>({});
  const [activeEditSelection, setActiveEditSelection] = useState<{
    blockId: string;
    itemIndex?: number;
    start: number;
    end: number;
  } | null>(null);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [pendingStyle, setPendingStyle] = useState<InlineStyleSelection | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftColor, setDraftColor] = useState<HighlightColor>(activeHighlightColor);
  const [activeFormatBlockId, setActiveFormatBlockId] = useState<string | null>(null);
  const [selectedFormatIds, setSelectedFormatIds] = useState<string[]>([]);
  const [lastSelectedFormatId, setLastSelectedFormatId] = useState<string | null>(null);
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ blockId: string; position: 'before' | 'after' } | null>(null);

  useEffect(() => {
    if (toolMode !== 'format') {
      setActiveFormatBlockId(null);
      setSelectedFormatIds([]);
      setLastSelectedFormatId(null);
      setDraggedBlockId(null);
      setDropTarget(null);
      setPendingStyle(null);
    }
    if (toolMode !== 'edit') {
      setFocusedEditBlockId(null);
      setActiveEditSelection(null);
      pendingEditSelectionRef.current = null;
      skipNextBlurCommitRef.current = null;
      focusedEditElRef.current = null;
    }
  }, [toolMode]);

  useEffect(() => {
    if (toolMode === 'format' && pendingFormatSelectionRef.current) {
      const target = pendingFormatSelectionRef.current;
      pendingFormatSelectionRef.current = null;
      const selector =
        target.itemIndex !== undefined
          ? `[data-styleable="true"][data-hl-block="${target.blockId}"][data-hl-item="${target.itemIndex}"]`
          : `[data-styleable="true"][data-hl-block="${target.blockId}"]`;
      const el = sheetRef.current?.querySelector(selector) as HTMLElement | null;
      if (el) {
        restoreSelectionOffsets(el, target.start, target.end);
      }
    }
    if (toolMode !== 'edit' || !pendingEditSelectionRef.current) return;
    const pendingSel = pendingEditSelectionRef.current;
    pendingEditSelectionRef.current = null;
    skipNextBlurCommitRef.current = null;
    const el = sheetRef.current?.querySelector(
      `[data-edit-key="${pendingSel.editKey}"]`
    ) as HTMLElement | null;
    if (!el) return;
    focusedEditElRef.current = el;
    setFocusedEditBlockId(pendingSel.blockId);
    el.focus();
    restoreSelectionOffsets(el, pendingSel.start, pendingSel.end);
    setActiveEditSelection({
      blockId: pendingSel.blockId,
      itemIndex: pendingSel.itemIndex,
      start: pendingSel.start,
      end: pendingSel.end,
    });
  }, [doc.textStyles, editRenderRevisions, toolMode]);

  useEffect(() => {
    if (toolMode !== 'edit') return;
    const onSelectionChange = () => {
      const el = focusedEditElRef.current;
      if (!el || !focusedEditBlockId) {
        setActiveEditSelection(null);
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setActiveEditSelection(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
        setActiveEditSelection(null);
        return;
      }
      const offsets = computeSelectionOffsets(el, range);
      if (!offsets) {
        setActiveEditSelection(null);
        return;
      }
      const rawItem = el.getAttribute('data-hl-item');
      setActiveEditSelection({
        blockId: focusedEditBlockId,
        itemIndex: rawItem !== null ? Number(rawItem) : undefined,
        start: offsets.start,
        end: offsets.end,
      });
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [focusedEditBlockId, toolMode]);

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
        setPendingStyle(null);
        setDraftNote('');
        setSelectedFormatIds([]);
        setLastSelectedFormatId(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      if (
        toolMode === 'format' &&
        pendingStyle &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey
      ) {
        const key = e.key.toLowerCase();
        const prop: InlineStyleProp | null =
          !e.shiftKey && key === 'b'
            ? 'bold'
            : !e.shiftKey && key === 'i'
              ? 'italic'
              : e.shiftKey && key === 'm'
                ? 'mono'
                : null;
        if (prop) {
          e.preventDefault();
          pendingFormatSelectionRef.current = {
            blockId: pendingStyle.blockId,
            itemIndex: pendingStyle.itemIndex,
            start: pendingStyle.start,
            end: pendingStyle.end,
          };
          onToggleInlineStyle(
            pendingStyle.blockId,
            pendingStyle.start,
            pendingStyle.end,
            prop,
            pendingStyle.itemIndex
          );
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleInlineStyle, pendingStyle, toolMode]);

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

  const stylesByBlock = useMemo(() => {
    const visibleBlockIds = new Set(visibleBlocks.map((b) => b.id));
    const map = new Map<string, TextStyleMark[]>();
    for (const m of doc.textStyles ?? []) {
      if (!visibleBlockIds.has(m.blockId)) continue;
      const key = m.itemIndex !== undefined ? `${m.blockId}:${m.itemIndex}` : m.blockId;
      const arr = map.get(key) || [];
      arr.push(m);
      map.set(key, arr);
    }
    return map;
  }, [doc.textStyles, visibleBlocks]);

  const handleMouseUp = () => {
    if (toolMode !== 'highlight' && toolMode !== 'format') return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      if (toolMode === 'format') setPendingStyle(null);
      return;
    }

    const range = selection.getRangeAt(0);
    const quote = range.toString().trim();
    if (!quote) {
      if (toolMode === 'format') setPendingStyle(null);
      return;
    }

    const anchorNode =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as Element)
        : range.commonAncestorContainer.parentElement;

    const selector =
      toolMode === 'highlight' ? '[data-highlightable="true"]' : '[data-styleable="true"]';
    const targetEl = anchorNode?.closest(selector) as HTMLElement | null;
    if (!targetEl || !sheetRef.current) {
      if (toolMode === 'format') setPendingStyle(null);
      return;
    }

    const blockId = targetEl.getAttribute('data-hl-block');
    if (!blockId) return;
    const rawItemIdx = targetEl.getAttribute('data-hl-item');
    const itemIndex = rawItemIdx !== null ? Number(rawItemIdx) : undefined;

    // Ensure both start and end belong inside the same target element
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

    if (toolMode === 'format') {
      const targetBlock = doc.blocks.find((b) => b.id === blockId);
      if (
        !targetBlock ||
        (targetBlock.type !== 'heading' &&
          targetBlock.type !== 'paragraph' &&
          targetBlock.type !== 'blockquote' &&
          targetBlock.type !== 'list')
      ) {
        return;
      }
      const resolvedHeading: FontChoice =
        settings.headingFont === 'match' ? settings.fontFamily : settings.headingFont;
      const effectiveBlockFont: FontChoice =
        targetBlock.font ?? (targetBlock.type === 'heading' ? resolvedHeading : settings.fontFamily);
      const baseBold = targetBlock.bold ?? targetBlock.type === 'heading';
      const baseItalic = targetBlock.italic ?? targetBlock.type === 'blockquote';
      const baseMono = effectiveBlockFont === 'mono';
      const relTop = rangeRect.top - sheetRect.top;
      const top =
        relTop > 46
          ? relTop - 40
          : Math.max(12, rangeRect.bottom - sheetRect.top + 8);
      setActiveFormatBlockId(null);
      setPendingStyle({
        blockId,
        itemIndex,
        start: clampedStart,
        end: clampedEnd,
        quote: exactQuote,
        top,
        left: Math.min(
          Math.max(12, rangeRect.left - sheetRect.left),
          Math.max(12, sheetRect.width - 240)
        ),
        baseBold,
        baseItalic,
        baseMono,
        boldWeight: targetBlock.type === 'heading' ? 600 : 700,
      });
      return;
    }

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
    '--doc-font-family':
      settings.fontFamily === 'serif'
        ? 'var(--font-serif)'
        : settings.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-sans)',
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
    const liveText = getElementPlainText(el);
    const caret = getCaretOffsetInElement(el);
    skipNextBlurCommitRef.current = makeEditKey(blockId);
    onSplitBlock(blockId, caret ?? Math.floor(liveText.length / 2), liveText);
    setFocusedEditBlockId(null);
    focusedEditElRef.current = null;
    el.blur();
  };

  const triggerColumnSplitAtCaret = (blockId: string, el: HTMLElement | null) => {
    if (!el) {
      onSplitIntoColumns(blockId);
      return;
    }
    const liveText = getElementPlainText(el);
    const caret = getCaretOffsetInElement(el);
    skipNextBlurCommitRef.current = makeEditKey(blockId);
    onSplitIntoColumns(blockId, caret ?? Math.floor(liveText.length / 2), liveText);
    setFocusedEditBlockId(null);
    focusedEditElRef.current = null;
    el.blur();
  };

  const applyInlineStyleFromEditEl = (
    blockId: string,
    el: HTMLElement | null,
    prop: InlineStyleProp,
    itemIndex?: number
  ) => {
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;
    const offsets = computeSelectionOffsets(el, range);
    if (!offsets) return;
    const liveText = getElementPlainText(el);
    const end = Math.min(liveText.length, offsets.end);
    const start = Math.max(0, Math.min(offsets.start, end));
    if (end <= start) return;
    const key = makeEditKey(blockId, itemIndex);
    skipNextBlurCommitRef.current = key;
    pendingEditSelectionRef.current = {
      editKey: key,
      blockId,
      itemIndex,
      start,
      end,
    };
    onToggleInlineStyle(blockId, start, end, prop, itemIndex, liveText);
    setEditRenderRevisions((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  };

  const renderEditableTextProps = (
    currentText: string,
    onCommit: (next: string) => void,
    options?: {
      splittableBlockId?: string;
      styleBlockId?: string;
      styleItemIndex?: number;
      allowMultiline?: boolean;
    }
  ) =>
    toolMode === 'edit'
      ? {
          contentEditable: true,
          suppressContentEditableWarning: true,
          'data-editable': 'true',
          'data-edit-key':
            options?.styleBlockId || options?.splittableBlockId
              ? makeEditKey(
                  (options.styleBlockId ?? options.splittableBlockId)!,
                  options.styleItemIndex
                )
              : undefined,
          onFocus: (e: React.FocusEvent<HTMLElement>) => {
            const targetBlockId = options?.splittableBlockId ?? options?.styleBlockId;
            if (targetBlockId) {
              setFocusedEditBlockId(targetBlockId);
              focusedEditElRef.current = e.currentTarget;
            }
          },
          onBlur: (e: React.FocusEvent<HTMLElement>) => {
            const editKey =
              options?.styleBlockId || options?.splittableBlockId
                ? makeEditKey(
                    (options.styleBlockId ?? options.splittableBlockId)!,
                    options.styleItemIndex
                  )
                : null;
            if (editKey && skipNextBlurCommitRef.current === editKey) {
              skipNextBlurCommitRef.current = null;
              return;
            }
            const next = getElementPlainText(e.currentTarget);
            const targetBlockId = options?.splittableBlockId ?? options?.styleBlockId;
            if (targetBlockId) {
              setFocusedEditBlockId((prev) =>
                prev === targetBlockId ? null : prev
              );
            }
            if (focusedEditElRef.current === e.currentTarget) {
              focusedEditElRef.current = null;
              setActiveEditSelection(null);
            }
            if (next !== currentText) {
              onCommit(next);
            }
          },
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key === 'Escape') {
              const editKey =
                options?.styleBlockId || options?.splittableBlockId
                  ? makeEditKey(
                      (options.styleBlockId ?? options.splittableBlockId)!,
                      options.styleItemIndex
                    )
                  : null;
              if (editKey) {
                skipNextBlurCommitRef.current = editKey;
                setEditRenderRevisions((prev) => ({
                  ...prev,
                  [editKey]: (prev[editKey] ?? 0) + 1,
                }));
              } else {
                e.currentTarget.textContent = currentText;
              }
              e.currentTarget.blur();
              return;
            }
            if ((e.metaKey || e.ctrlKey) && !e.altKey) {
              const lower = e.key.toLowerCase();
              const targetBlockId = options?.styleBlockId ?? options?.splittableBlockId;
              const prop: InlineStyleProp | null =
                !e.shiftKey && lower === 'b'
                  ? 'bold'
                  : !e.shiftKey && lower === 'i'
                    ? 'italic'
                    : e.shiftKey && lower === 'm'
                      ? 'mono'
                      : null;
              if (prop && targetBlockId) {
                const sel = window.getSelection();
                if (sel && !sel.isCollapsed) {
                  e.preventDefault();
                  applyInlineStyleFromEditEl(
                    targetBlockId,
                    e.currentTarget,
                    prop,
                    options?.styleItemIndex
                  );
                  return;
                }
              }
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
    choice === 'serif'
      ? 'var(--font-serif)'
      : choice === 'sans'
        ? 'var(--font-sans)'
        : choice === 'mono'
          ? 'var(--font-mono)'
          : undefined;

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
    const isDraggingThis = toolMode === 'format' && draggedBlockId === block.id;
    const activeDropPos =
      toolMode === 'format' && dropTarget?.blockId === block.id && draggedBlockId !== block.id
        ? dropTarget.position
        : null;

    const deleteWrapperProps = {
      'data-block-id': block.id,
      'data-format-block': toolMode === 'format' ? 'true' : undefined,
      'data-format-selected': isMultiSelected ? 'true' : undefined,
      onClick: (e: React.MouseEvent) => {
        if (toolMode === 'delete') {
          handleBlockClick(e, block.id);
        } else if (toolMode === 'format') {
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
            return;
          }
          if (isListEligible && (e.shiftKey || e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            toggleBlockSelection(block.id, e.shiftKey);
            return;
          }
          setPendingStyle(null);
          setActiveFormatBlockId((prev) => (prev === block.id ? null : block.id));
        }
      },
      onDragOver:
        toolMode === 'format' && draggedBlockId !== null
          ? (e: React.DragEvent<HTMLElement>) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (draggedBlockId === block.id) {
                if (dropTarget) setDropTarget(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const position: 'before' | 'after' =
                e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
              setDropTarget((prev) =>
                prev && prev.blockId === block.id && prev.position === position
                  ? prev
                  : { blockId: block.id, position }
              );
            }
          : undefined,
      onDragLeave:
        toolMode === 'format' && draggedBlockId !== null
          ? (e: React.DragEvent<HTMLElement>) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDropTarget((prev) => (prev?.blockId === block.id ? null : prev));
              }
            }
          : undefined,
      onDrop:
        toolMode === 'format' && draggedBlockId !== null
          ? (e: React.DragEvent<HTMLElement>) => {
              e.preventDefault();
              const sourceId = draggedBlockId || e.dataTransfer.getData('text/plain');
              const rect = e.currentTarget.getBoundingClientRect();
              const position: 'before' | 'after' =
                e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
              if (sourceId && sourceId !== block.id) {
                onReorderBlock(sourceId, block.id, position);
              }
              setDraggedBlockId(null);
              setDropTarget(null);
            }
          : undefined,
      title: toolMode === 'delete' ? 'Click to remove this element' : undefined,
    };

    const dragHandle =
      toolMode === 'format' ? (
        <button
          type="button"
          draggable
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', block.id);
            setDraggedBlockId(block.id);
            setActiveFormatBlockId(null);
          }}
          onDragEnd={() => {
            setDraggedBlockId(null);
            setDropTarget(null);
          }}
          aria-label="Drag to reorder section"
          title="Drag to reorder"
          className={`no-print absolute ${
            isListEligible ? '-left-10 sm:-left-11' : '-left-5 sm:-left-6'
          } top-1 z-10 inline-flex h-5 w-4 sm:w-5 items-center justify-center rounded border transition-opacity cursor-grab active:cursor-grabbing ${
            isDraggingThis
              ? 'opacity-100 bg-[#252F2F] border-[#252F2F] text-[#d6dad6]'
              : 'opacity-0 group-hover:opacity-100 bg-[#FCFDFB] border-[#52606E]/60 text-[#52606E] hover:bg-[#EDF0F0]'
          }`}
        >
          <GripVertical className="h-3 w-3" />
        </button>
      ) : null;

    const dropIndicator =
      activeDropPos ? (
        <div
          aria-hidden="true"
          className={`no-print pointer-events-none absolute left-0 right-0 z-30 h-0.5 rounded-full bg-[#252F2F] ${
            activeDropPos === 'before' ? '-top-2' : '-bottom-2'
          }`}
        >
          <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-[#252F2F]" />
        </div>
      ) : null;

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
          className={`no-print absolute -left-5 sm:-left-6 top-1 z-10 inline-flex h-5 w-5 items-center justify-center rounded border transition-opacity cursor-pointer ${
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
    const currentEffectiveBold = supportsFont
      ? block.bold ?? block.type === 'heading'
      : false;
    const currentEffectiveItalic = supportsFont
      ? block.italic ?? block.type === 'blockquote'
      : false;
    const currentEffectiveMono = currentEffectiveFont === 'mono';
    const fallbackNonMonoFontCss =
      settings.fontFamily === 'sans' ? 'var(--font-sans)' : 'var(--font-serif)';
    const activeColumnGroup =
      'columnGroup' in block ? block.columnGroup : undefined;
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
      toolMode === 'format' && !draggedBlockId ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`no-print absolute -top-7 right-0 z-20 max-w-[min(640px,92vw)] flex-wrap items-center gap-0.5 rounded border px-1 py-0.5 font-sans-ui text-[11px] shadow-md ${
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
              <button
                type="button"
                onClick={() => onSetBlockFont(block.id, block.font === 'mono' ? undefined : 'mono')}
                title="Use Monospace (DM Mono)"
                className={`rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  currentEffectiveFont === 'mono'
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                Mono
              </button>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
              <button
                type="button"
                onClick={() => onToggleBlockBold(block.id)}
                title={currentEffectiveBold ? 'Remove bold' : 'Bold'}
                aria-label="Bold"
                aria-pressed={currentEffectiveBold}
                className={alignBtnClass(currentEffectiveBold)}
              >
                <Bold className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onToggleBlockItalic(block.id)}
                title={currentEffectiveItalic ? 'Remove italic' : 'Italic'}
                aria-label="Italic"
                aria-pressed={currentEffectiveItalic}
                className={alignBtnClass(currentEffectiveItalic)}
              >
                <Italic className="h-3 w-3" />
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
                onClick={() =>
                  onSetBlockHeading(
                    block.id,
                    block.type === 'heading' && block.level === 2 ? null : 2
                  )
                }
                title={
                  block.type === 'heading' && block.level === 2
                    ? 'Convert heading back to body text'
                    : 'Format as section heading'
                }
                className={`rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  block.type === 'heading' && block.level === 2
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                Heading
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetBlockHeading(
                    block.id,
                    block.type === 'heading' && block.level === 3 ? null : 3
                  )
                }
                title={
                  block.type === 'heading' && block.level === 3
                    ? 'Convert subheading back to body text'
                    : 'Format as subheading'
                }
                className={`rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  block.type === 'heading' && block.level === 3
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                Subheading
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
              <button
                type="button"
                onClick={() =>
                  activeColumnGroup
                    ? onUnstackColumns(activeColumnGroup)
                    : onSplitIntoColumns(block.id)
                }
                title={
                  activeColumnGroup
                    ? 'Stack these two columns back into full-width text boxes'
                    : 'Split this text box into two side-by-side columns'
                }
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                  activeColumnGroup
                    ? 'bg-[#77817F] text-[#000000] font-medium'
                    : 'text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                <Columns2 className="h-3 w-3" />
                <span>{activeColumnGroup ? 'Stack' : '2 Col'}</span>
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

    const isSelInThisBlock =
      toolMode === 'edit' &&
      activeEditSelection !== null &&
      activeEditSelection.blockId === block.id;
    const editSelItemIndex = isSelInThisBlock ? activeEditSelection.itemIndex : undefined;
    const editSelKey =
      editSelItemIndex !== undefined ? `${block.id}:${editSelItemIndex}` : block.id;
    const editSelMarks = isSelInThisBlock ? stylesByBlock.get(editSelKey) || [] : [];
    const editBoldActive = isSelInThisBlock
      ? isRangeFullyStyled(
          editSelMarks,
          activeEditSelection.start,
          activeEditSelection.end,
          'bold',
          currentEffectiveBold
        )
      : false;
    const editItalicActive = isSelInThisBlock
      ? isRangeFullyStyled(
          editSelMarks,
          activeEditSelection.start,
          activeEditSelection.end,
          'italic',
          currentEffectiveItalic
        )
      : false;
    const editMonoActive = isSelInThisBlock
      ? isRangeFullyStyled(
          editSelMarks,
          activeEditSelection.start,
          activeEditSelection.end,
          'mono',
          currentEffectiveMono
        )
      : false;
    const isSplittableEditBlock =
      block.type === 'paragraph' ||
      block.type === 'blockquote' ||
      block.type === 'heading';

    const editActionBar =
      toolMode === 'edit' &&
      focusedEditBlockId === block.id &&
      (isSplittableEditBlock || block.type === 'list') ? (
        <div
          className="no-print absolute -top-7 right-0 z-20 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-sans-ui text-[10px] shadow-md"
          style={{
            backgroundColor: '#252F2F',
            borderColor: '#393F3F',
            color: '#a6aea8',
          }}
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              applyInlineStyleFromEditEl(
                block.id,
                focusedEditElRef.current,
                'bold',
                editSelItemIndex
              )
            }
            title="Bold selected words (Ctrl/Cmd+B)"
            aria-label="Bold selected words"
            aria-pressed={editBoldActive}
            className={`rounded p-0.5 transition-colors cursor-pointer ${
              editBoldActive
                ? 'bg-[#77817F] text-[#000000]'
                : 'text-[#d6dad6] hover:bg-[#393F3F]'
            }`}
          >
            <Bold className="h-3 w-3" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              applyInlineStyleFromEditEl(
                block.id,
                focusedEditElRef.current,
                'italic',
                editSelItemIndex
              )
            }
            title="Italicize selected words (Ctrl/Cmd+I)"
            aria-label="Italicize selected words"
            aria-pressed={editItalicActive}
            className={`rounded p-0.5 transition-colors cursor-pointer ${
              editItalicActive
                ? 'bg-[#77817F] text-[#000000]'
                : 'text-[#d6dad6] hover:bg-[#393F3F]'
            }`}
          >
            <Italic className="h-3 w-3" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              applyInlineStyleFromEditEl(
                block.id,
                focusedEditElRef.current,
                'mono',
                editSelItemIndex
              )
            }
            title="Monospace selected words (Ctrl/Cmd+Shift+M)"
            aria-label="Monospace selected words"
            aria-pressed={editMonoActive}
            className={`font-mono-tabular inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-medium leading-none transition-colors cursor-pointer ${
              editMonoActive
                ? 'bg-[#77817F] text-[#000000]'
                : 'text-[#d6dad6] hover:bg-[#393F3F]'
            }`}
          >
            M
          </button>
          {isSplittableEditBlock && (
            <>
              <span aria-hidden="true" className="mx-0.5 h-3 w-px bg-[#393F3F]" />
              <span className="hidden lg:inline whitespace-nowrap pr-0.5">
                Enter: break · ⌘/Ctrl+Enter: split
              </span>
              <button
                type="button"
                onMouseDown={(e) => {
                  // Keep the caret inside the active contentEditable before splitting
                  e.preventDefault();
                }}
                onClick={() =>
                  activeColumnGroup
                    ? onUnstackColumns(activeColumnGroup)
                    : triggerColumnSplitAtCaret(block.id, focusedEditElRef.current)
                }
                title={
                  activeColumnGroup
                    ? 'Stack these two columns into full-width boxes'
                    : 'Split into two side-by-side columns at cursor'
                }
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  activeColumnGroup
                    ? 'bg-[#393F3F] text-[#d6dad6] hover:bg-[#5E6467]'
                    : 'border border-[#393F3F] text-[#d6dad6] hover:bg-[#393F3F]'
                }`}
              >
                <Columns2 className="h-2.5 w-2.5" />
                <span>{activeColumnGroup ? 'Stack' : '2 Col'}</span>
              </button>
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
                <span>Split</span>
              </button>
            </>
          )}
        </div>
      ) : null;

    const textAlignClass = (align: TextAlignment) =>
      align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

    if (block.type === 'heading') {
      const Tag = block.level === 2 ? 'h2' : block.level === 3 ? 'h3' : 'h4';
      const blockStyles = stylesByBlock.get(block.id) || [];
      const rev = editRenderRevisions[makeEditKey(block.id)] ?? 0;
      const sizeClass =
        block.level === 2
          ? 'text-[1.45em] mt-8 mb-3 leading-snug'
          : block.level === 3
            ? 'text-[1.2em] mt-6 mb-2 leading-snug'
            : 'text-[1.05em] mt-5 mb-2 leading-snug';
      return (
        <div
          key={block.id}
          className={`group relative transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {deleteHint}
          {formatBar}
          {editActionBar}
          <Tag
            key={toolMode === 'edit' ? `edit-${block.id}-${rev}` : undefined}
            className={`${sizeClass} ${textAlignClass(currentEffectiveAlign)} tracking-tight whitespace-pre-wrap min-h-[1.3em]`}
            data-styleable={toolMode === 'format' ? 'true' : undefined}
            data-hl-block={block.id}
            data-raw-text={block.text}
            style={{
              color: '#000000',
              textWrap: 'balance',
              fontFamily: fontFamilyCss(block.font ?? resolvedHeadingFont),
              fontWeight: currentEffectiveBold ? 600 : 400,
              fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
            }}
            {...renderEditableTextProps(
              block.text,
              (next) => onEditBlockText(block.id, next),
              { splittableBlockId: block.id }
            )}
          >
            {renderStyledSegments(
              block.text,
              [],
              blockStyles,
              noteNumberById,
              currentEffectiveBold,
              currentEffectiveItalic,
              600,
              currentEffectiveMono,
              fallbackNonMonoFontCss
            )}
          </Tag>
        </div>
      );
    }

    if (block.type === 'paragraph') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      const rev = editRenderRevisions[makeEditKey(block.id)] ?? 0;
      return (
        <div
          key={block.id}
          className={`group relative my-4 transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {selectCheckbox}
          {deleteHint}
          {formatBar}
          {editActionBar}
          <p
            key={toolMode === 'edit' ? `edit-${block.id}-${rev}` : undefined}
            className={`${textAlignClass(currentEffectiveAlign)} whitespace-pre-wrap min-h-[1.4em]`}
            data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
            data-styleable={toolMode === 'format' ? 'true' : undefined}
            data-hl-block={block.id}
            data-raw-text={block.text}
            style={{
              color: '#000000',
              fontFamily: fontFamilyCss(block.font),
              fontWeight: currentEffectiveBold ? 700 : 400,
              fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
            }}
            {...renderEditableTextProps(
              block.text,
              (next) => onEditBlockText(block.id, next),
              { splittableBlockId: block.id }
            )}
          >
            {renderStyledSegments(
              block.text,
              toolMode === 'edit' ? [] : blockHighlights,
              blockStyles,
              noteNumberById,
              currentEffectiveBold,
              currentEffectiveItalic,
              700,
              currentEffectiveMono,
              fallbackNonMonoFontCss
            )}
          </p>
        </div>
      );
    }

    if (block.type === 'blockquote') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      const rev = editRenderRevisions[makeEditKey(block.id)] ?? 0;
      return (
        <div
          key={block.id}
          className={`group relative my-6 paper-quote transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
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
              key={toolMode === 'edit' ? `edit-${block.id}-${rev}` : undefined}
              data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
              data-styleable={toolMode === 'format' ? 'true' : undefined}
              data-hl-block={block.id}
              data-raw-text={block.text}
              className="whitespace-pre-wrap min-h-[1.4em]"
              style={{
                color: '#000000',
                fontWeight: currentEffectiveBold ? 700 : 400,
                fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
              }}
              {...renderEditableTextProps(
                block.text,
                (next) => onEditBlockText(block.id, next),
                { splittableBlockId: block.id }
              )}
            >
              {renderStyledSegments(
                block.text,
                toolMode === 'edit' ? [] : blockHighlights,
                blockStyles,
                noteNumberById,
                currentEffectiveBold,
                currentEffectiveItalic,
                700,
                currentEffectiveMono,
                fallbackNonMonoFontCss
              )}
            </p>
            {(block.attribution || toolMode === 'edit') && (
              <footer
                className="mt-2 text-[0.8em]"
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                  fontWeight: 400,
                  fontStyle: 'normal',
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
            fontWeight: currentEffectiveBold ? 700 : 400,
            fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
          }}
        >
          {block.items.map((item, idx) => {
            const itemHighlights = highlightsByBlock.get(`${block.id}:${idx}`) || [];
            const itemStyles = stylesByBlock.get(`${block.id}:${idx}`) || [];
            const itemRev = editRenderRevisions[makeEditKey(block.id, idx)] ?? 0;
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
                  key={toolMode === 'edit' ? `edit-${block.id}-${idx}-${itemRev}` : undefined}
                  className="min-w-0 whitespace-pre-wrap"
                  data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                  data-styleable={toolMode === 'format' ? 'true' : undefined}
                  data-hl-block={block.id}
                  data-hl-item={idx}
                  data-raw-text={item}
                  {...renderEditableTextProps(
                    item,
                    (next) => onEditBlockText(block.id, next, idx),
                    { styleBlockId: block.id, styleItemIndex: idx }
                  )}
                >
                  {renderStyledSegments(
                    item,
                    toolMode === 'edit' ? [] : itemHighlights,
                    itemStyles,
                    noteNumberById,
                    currentEffectiveBold,
                    currentEffectiveItalic,
                    700,
                    currentEffectiveMono,
                    fallbackNonMonoFontCss
                  )}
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
            fontWeight: currentEffectiveBold ? 700 : 400,
            fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
          }}
        >
          {block.items.map((item, idx) => {
            const itemHighlights = highlightsByBlock.get(`${block.id}:${idx}`) || [];
            const itemStyles = stylesByBlock.get(`${block.id}:${idx}`) || [];
            const itemRev = editRenderRevisions[makeEditKey(block.id, idx)] ?? 0;
            return (
              <li
                key={
                  toolMode === 'edit'
                    ? `${block.id}-item-${idx}-${itemRev}`
                    : `${block.id}-item-${idx}`
                }
                className="whitespace-pre-wrap min-h-[1.35em]"
                data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                data-styleable={toolMode === 'format' ? 'true' : undefined}
                data-hl-block={block.id}
                data-hl-item={idx}
                data-raw-text={item}
                {...renderEditableTextProps(
                  item,
                  (next) => onEditBlockText(block.id, next, idx),
                  { styleBlockId: block.id, styleItemIndex: idx }
                )}
              >
                {renderStyledSegments(
                  item,
                  toolMode === 'edit' ? [] : itemHighlights,
                  itemStyles,
                  noteNumberById,
                  currentEffectiveBold,
                  currentEffectiveItalic,
                  700,
                  currentEffectiveMono,
                  fallbackNonMonoFontCss
                )}
              </li>
            );
          })}
        </ListTag>
      );
      return (
        <div
          key={block.id}
          className={`group relative ${block.quoteStyle ? 'my-6 paper-quote' : 'my-4'} transition-opacity ${
            isDraggingThis ? 'opacity-40' : ''
          }`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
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
          className={`group relative my-6 paper-figure transition-opacity ${
            isDraggingThis ? 'opacity-40' : ''
          }`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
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
          className={`group relative my-6 overflow-x-auto paper-table-wrap transition-opacity ${
            isDraggingThis ? 'opacity-40' : ''
          }`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {deleteHint}
          {formatBar}
          <table
            className="w-full border-collapse text-[0.86em]"
            style={{
              fontFamily: fontFamilyCss(block.font ?? 'sans'),
              fontWeight: currentEffectiveBold ? 700 : 400,
              fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
            }}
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
        <div
          key={block.id}
          className={`group relative my-5 paper-code transition-opacity ${
            isDraggingThis ? 'opacity-40' : ''
          }`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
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
        className={`group relative my-4 py-3 transition-opacity ${
          isDraggingThis ? 'opacity-40' : ''
        }`}
        {...deleteWrapperProps}
      >
        {dropIndicator}
        {dragHandle}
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
          {/* Floating Inline Bold / Italic / Mono Selection Popover (Format mode) */}
          {pendingStyle && toolMode === 'format' && (() => {
            const key =
              pendingStyle.itemIndex !== undefined
                ? `${pendingStyle.blockId}:${pendingStyle.itemIndex}`
                : pendingStyle.blockId;
            const marks = stylesByBlock.get(key) || [];
            const isBoldActive = isRangeFullyStyled(
              marks,
              pendingStyle.start,
              pendingStyle.end,
              'bold',
              pendingStyle.baseBold
            );
            const isItalicActive = isRangeFullyStyled(
              marks,
              pendingStyle.start,
              pendingStyle.end,
              'italic',
              pendingStyle.baseItalic
            );
            const isMonoActive = isRangeFullyStyled(
              marks,
              pendingStyle.start,
              pendingStyle.end,
              'mono',
              pendingStyle.baseMono
            );
            const hasOverride = marks.some(
              (m) => m.end > pendingStyle.start && m.start < pendingStyle.end
            );
            const triggerFormatToggle = (prop: InlineStyleProp) => {
              pendingFormatSelectionRef.current = {
                blockId: pendingStyle.blockId,
                itemIndex: pendingStyle.itemIndex,
                start: pendingStyle.start,
                end: pendingStyle.end,
              };
              onToggleInlineStyle(
                pendingStyle.blockId,
                pendingStyle.start,
                pendingStyle.end,
                prop,
                pendingStyle.itemIndex
              );
            };
            const btnClass = (active: boolean) =>
              `inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#77817F] text-[#000000]'
                  : 'text-[#d6dad6] hover:bg-[#393F3F]'
              }`;
            return (
              <div
                className="no-print absolute z-30 inline-flex items-center gap-1 rounded-md border px-1.5 py-1 shadow-xl font-sans-ui"
                style={{
                  top: pendingStyle.top,
                  left: pendingStyle.left,
                  backgroundColor: 'var(--sidebar)',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
                onMouseDown={(e) => e.preventDefault()}
                onMouseUp={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => triggerFormatToggle('bold')}
                  title={isBoldActive ? 'Unbold selection' : 'Bold selection'}
                  aria-label="Bold selected text"
                  aria-pressed={isBoldActive}
                  className={btnClass(isBoldActive)}
                >
                  <Bold className="h-3.5 w-3.5" />
                  <span>Bold</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerFormatToggle('italic')}
                  title={isItalicActive ? 'Remove italic from selection' : 'Italicize selection'}
                  aria-label="Italicize selected text"
                  aria-pressed={isItalicActive}
                  className={btnClass(isItalicActive)}
                >
                  <Italic className="h-3.5 w-3.5" />
                  <span>Italic</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerFormatToggle('mono')}
                  title={
                    isMonoActive
                      ? 'Remove monospace from selection'
                      : 'Monospace selection (Ctrl/Cmd+Shift+M)'
                  }
                  aria-label="Monospace selected text"
                  aria-pressed={isMonoActive}
                  className={btnClass(isMonoActive)}
                >
                  <span className="font-mono-tabular text-[11px] font-semibold leading-none">M</span>
                  <span>Mono</span>
                </button>
                {hasOverride && (
                  <>
                    <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
                    <button
                      type="button"
                      onClick={() => {
                        onClearInlineStyle(
                          pendingStyle.blockId,
                          pendingStyle.start,
                          pendingStyle.end,
                          pendingStyle.itemIndex
                        );
                        setPendingStyle(null);
                        window.getSelection()?.removeAllRanges();
                      }}
                      className="rounded px-1.5 py-1 text-[11px] text-[#a6aea8] transition-colors hover:bg-[#393F3F] hover:text-[#d6dad6] cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPendingStyle(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                  aria-label="Close selection toolbar"
                  className="rounded p-1 hover:bg-[#393F3F] cursor-pointer"
                  style={{ color: 'var(--muted-foreground)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })()}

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

              {/* Body Blocks (grouping consecutive columnGroup pairs side-by-side) */}
              {visibleBlocks.length > 0 ? (
                <div>
                  {(() => {
                    const nodes: ReactNode[] = [];
                    let i = 0;
                    while (i < visibleBlocks.length) {
                      const current = visibleBlocks[i];
                      const next = visibleBlocks[i + 1];
                      const cg = 'columnGroup' in current ? current.columnGroup : undefined;
                      const nextCg = next && 'columnGroup' in next ? next.columnGroup : undefined;
                      if (cg && nextCg && cg === nextCg) {
                        nodes.push(
                          <div
                            key={`col-${cg}`}
                            className="print-two-col-grid my-2 grid grid-cols-1 items-start gap-x-8 gap-y-2 md:grid-cols-2"
                          >
                            {renderBlock(current)}
                            {renderBlock(next)}
                          </div>
                        );
                        i += 2;
                      } else {
                        nodes.push(renderBlock(current));
                        i += 1;
                      }
                    }
                    return nodes;
                  })()}
                </div>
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
