import {
  Check,
  Columns2,
  GripVertical,
  ImageOff,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ElementType, ReactNode } from 'react';
import {
  computeSelectionOffsets,
  getElementPlainText,
  insertPlainTextAtCaret,
  restoreSelectionOffsets,
} from '../lib/selectionOffsets.ts';
import { buildStyledRuns, getRangeLink, isRangeFullyStyled } from '../lib/textRuns.ts';
import type { InlineStyleProp } from '../lib/textRuns.ts';
import { resolveUnicodeBullet } from '../lib/unicode.ts';
import { HIGHLIGHT_SWATCHES } from '../types.ts';
import { EditableStyledText } from './EditableStyledText.tsx';
import type { EditableStyledHandle } from './EditableStyledText.tsx';
import { PinnedToolbar } from './PinnedToolbar.tsx';
import type { ActiveFormatBlockToolbarInfo } from './PinnedToolbar.tsx';
import type {
  ContentBlock,
  DocumentRecord,
  FontChoice,
  HighlightColor,
  InsertBlockKind,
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
  onChangeToolMode: (mode: ToolMode) => void;
  activeHighlightColor: HighlightColor;
  onRemoveBlock: (blockId: string) => void;
  onRemoveStructuralDivider: (which: 'header' | 'title' | 'footer') => void;
  onEditTitle: (title: string) => void;
  onEditBlockText: (blockId: string, text: string, itemIndex?: number) => void;
  onEditBlockAttribution: (blockId: string, attribution: string) => void;
  onEditBlockCaption: (blockId: string, caption: string) => void;
  onEditTableCell: (blockId: string, rowIdx: number, colIdx: number, value: string, isHeader: boolean) => void;
  onEditCode: (blockId: string, code: string) => void;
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
  onSetInlineLink: (
    blockId: string,
    start: number,
    end: number,
    url: string | null,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onClearInlineStyle: (
    blockId: string,
    start: number,
    end: number,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onSetBlockAlign: (blockId: string, align: TextAlignment | undefined) => void;
  onSetBlockSpacing: (
    blockId: string,
    patch: { fontSizeScale?: number; spaceAfterPx?: number }
  ) => void;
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
  onInsertBlock: (kind: InsertBlockKind, afterBlockId?: string) => void;
  onInsertImage: (file: File, afterBlockId?: string) => void;
  onSaveProject: () => void;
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
  baseBold: boolean;
  baseItalic: boolean;
  baseMono: boolean;
  boldWeight: 600 | 700;
}

function PlainEditable({
  as: Tag,
  text,
  placeholder,
  className,
  style,
  allowMultiline = true,
  onCommit,
}: {
  as: ElementType;
  text: string;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  allowMultiline?: boolean;
  onCommit: (next: string) => void;
}) {
  const elRef = useRef<HTMLElement | null>(null);
  const isFocusedRef = useRef(false);
  const skipCommitRef = useRef(false);

  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el || isFocusedRef.current) return;
    const display = text || placeholder || '';
    if (el.textContent !== display) {
      el.textContent = display;
    }
  }, [text, placeholder]);

  return (
    <Tag
      ref={elRef}
      contentEditable
      suppressContentEditableWarning
      data-editable="true"
      className={className}
      style={style}
      onFocus={(e: React.FocusEvent<HTMLElement>) => {
        isFocusedRef.current = true;
        if (!text && placeholder && e.currentTarget.textContent === placeholder) {
          e.currentTarget.textContent = '';
        }
      }}
      onBlur={(e: React.FocusEvent<HTMLElement>) => {
        isFocusedRef.current = false;
        if (skipCommitRef.current) {
          skipCommitRef.current = false;
          return;
        }
        const next = getElementPlainText(e.currentTarget);
        if (!next && placeholder && !text) {
          e.currentTarget.textContent = placeholder;
          return;
        }
        if (next !== text) {
          onCommit(next);
        }
      }}
      onPaste={(e: React.ClipboardEvent<HTMLElement>) => {
        e.preventDefault();
        const plain = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
        insertPlainTextAtCaret(plain);
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          skipCommitRef.current = true;
          e.currentTarget.textContent = text || placeholder || '';
          e.currentTarget.blur();
          return;
        }
        if (e.key === 'Enter' && allowMultiline) {
          e.preventDefault();
          insertPlainTextAtCaret('\n');
        }
      }}
    />
  );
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
    !runs[0].link &&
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

    const textContent: ReactNode = run.link ? (
      <a
        href={run.link}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2"
        style={{ color: '#000000' }}
      >
        {run.text}
      </a>
    ) : (
      run.text
    );

    if (run.color) {
      const swatch = HIGHLIGHT_SWATCHES[run.color] ?? HIGHLIGHT_SWATCHES.moss;
      return (
        <mark
          key={`${run.hlId ?? 'hl'}-${idx}`}
          data-hl-id={run.hlId}
          className={`${swatch.className} rounded-[2px] px-[1px]`}
          style={inlineStyle}
        >
          {textContent}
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
          {textContent}
        </span>
      );
    }

    if (run.link) {
      return <span key={`link-${idx}`}>{textContent}</span>;
    }

    return run.text;
  });
}

export function PaperStage({
  doc,
  settings,
  toolMode,
  onChangeToolMode,
  activeHighlightColor,
  onRemoveBlock,
  onRemoveStructuralDivider,
  onEditTitle,
  onEditBlockText,
  onEditBlockAttribution,
  onEditBlockCaption,
  onEditTableCell,
  onEditCode,
  onAddHighlight,
  onSelectColor,
  onDeleteHighlight,
  onSetBlockFont,
  onToggleBlockBold,
  onToggleBlockItalic,
  onToggleInlineStyle,
  onSetInlineLink,
  onClearInlineStyle,
  onSetBlockAlign,
  onSetBlockSpacing,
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
  onInsertBlock,
  onInsertImage,
  onSaveProject,
}: PaperStageProps) {
  const sheetRef = useRef<HTMLElement | null>(null);
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const activeEditHandleRef = useRef<EditableStyledHandle | null>(null);
  const linkTargetRef = useRef<{
    blockId: string;
    itemIndex?: number;
    start: number;
    end: number;
    mode: ToolMode;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(false);

  // Auto-fit US Letter sheet (8.5in = 816px) cleanly when Fit mode is active
  useEffect(() => {
    if (!fitMode) return;
    const scroller = stageScrollRef.current;
    if (!scroller) return;
    const updateFit = () => {
      const avail = scroller.clientWidth - 48;
      if (avail <= 0) return;
      const next = Math.min(1.15, Math.max(0.5, avail / 816));
      setZoom(Math.round(next * 100) / 100);
    };
    updateFit();
    const ro = new ResizeObserver(updateFit);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [fitMode]);
  const pendingFormatSelectionRef = useRef<{
    blockId: string;
    itemIndex?: number;
    start: number;
    end: number;
  } | null>(null);
  const [focusedEditBlockId, setFocusedEditBlockId] = useState<string | null>(null);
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
  const [pageGuides, setPageGuides] = useState<Array<{ topPx: number; pageNum: number }>>([]);
  const [manualBreakPageNums, setManualBreakPageNums] = useState<Record<string, number>>({});

  const handleFocusEdit = useCallback((handle: EditableStyledHandle) => {
    activeEditHandleRef.current = handle;
    setFocusedEditBlockId(handle.blockId);
  }, []);

  const handleBlurEdit = useCallback((blockId: string) => {
    if (activeEditHandleRef.current?.blockId === blockId) {
      activeEditHandleRef.current = null;
    }
    setFocusedEditBlockId((prev) => (prev === blockId ? null : prev));
  }, []);

  const handleEditSelectionChange = useCallback(
    (
      sel: { blockId: string; itemIndex?: number; start: number; end: number } | null
    ) => {
      setActiveEditSelection((prev) => {
        if (prev === null && sel === null) return prev;
        if (
          prev &&
          sel &&
          prev.blockId === sel.blockId &&
          prev.itemIndex === sel.itemIndex &&
          prev.start === sel.start &&
          prev.end === sel.end
        ) {
          return prev;
        }
        return sel;
      });
    },
    []
  );

  useEffect(() => {
    if (toolMode !== 'format') {
      setActiveFormatBlockId(null);
      setSelectedFormatIds([]);
      setLastSelectedFormatId(null);
      setDraggedBlockId(null);
      setDropTarget(null);
      setPendingStyle(null);
      pendingFormatSelectionRef.current = null;
    }
    if (toolMode !== 'edit') {
      setFocusedEditBlockId(null);
      setActiveEditSelection(null);
      activeEditHandleRef.current = null;
    }
  }, [toolMode]);

  useLayoutEffect(() => {
    if (toolMode !== 'format' || !pendingFormatSelectionRef.current) return;
    const target = pendingFormatSelectionRef.current;
    pendingFormatSelectionRef.current = null;
    const root = sheetRef.current;
    if (!root) return;
    const candidates = Array.from(root.querySelectorAll('[data-styleable="true"]')) as HTMLElement[];
    const el = candidates.find((node) => {
      if (node.getAttribute('data-hl-block') !== target.blockId) return false;
      const rawItem = node.getAttribute('data-hl-item');
      const idx = rawItem !== null ? Number(rawItem) : undefined;
      return idx === target.itemIndex;
    });
    if (el) {
      restoreSelectionOffsets(el, target.start, target.end);
    }
  }, [doc.textStyles, toolMode]);

  useEffect(() => {
    setDraftColor(activeHighlightColor);
  }, [activeHighlightColor]);

  useEffect(() => {
    if (toolMode !== 'highlight') {
      setPending(null);
      setDraftNote('');
    }
  }, [toolMode]);

  // Clear stale inline selection in Format mode immediately when selection collapses
  useEffect(() => {
    if (toolMode !== 'format') return;
    const onSelChange = () => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPendingStyle((prev) => (prev === null ? prev : null));
      }
    };
    document.addEventListener('selectionchange', onSelChange);
    return () => document.removeEventListener('selectionchange', onSelChange);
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
    const withNotes = list.filter((h) => (h.note ?? '').trim().length > 0);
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

    const rawText = getElementPlainText(targetEl);
    const clampedEnd = Math.min(rawText.length, offsets.end);
    const clampedStart = Math.max(0, Math.min(offsets.start, clampedEnd));
    if (clampedEnd <= clampedStart) return;

    const exactQuote = rawText.slice(clampedStart, clampedEnd);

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
      setActiveFormatBlockId(blockId);
      setPendingStyle({
        blockId,
        itemIndex,
        start: clampedStart,
        end: clampedEnd,
        quote: exactQuote,
        baseBold,
        baseItalic,
        baseMono,
        boldWeight: targetBlock.type === 'heading' ? 600 : 700,
      });
      return;
    }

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

  const lineHeightMap: Record<StyleSettings['lineHeight'], string> = {
    compact: '1.45',
    normal: '1.65',
    relaxed: '1.85',
  };

  const showMarginNotes = settings.notesPlacement === 'margin' && notesWithText.length > 0;
  const showFootnotes = settings.notesPlacement === 'footnotes' && notesWithText.length > 0;
  const rawMarginIn = Number.isFinite(settings.pageMarginIn) ? settings.pageMarginIn : 0.6;
  const safeMarginIn = Math.min(1.5, Math.max(0.25, rawMarginIn));

  const styleVars = {
    '--doc-font-family':
      settings.fontFamily === 'serif'
        ? 'var(--font-serif)'
        : settings.fontFamily === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-sans)',
    '--doc-font-size': `${settings.fontSizePx}px`,
    '--doc-line-height': lineHeightMap[settings.lineHeight],
    '--doc-max-width': '8.5in',
    '--doc-margin-in': `${safeMarginIn}in`,
    '--doc-image-scale': `${settings.imageScale}%`,
  } as React.CSSProperties;

  // Compute exact non-printing US Letter page cuts using offset metrics (immune to CSS zoom),
  // resetting the printable page height after every manual page break.
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    let rafId: number | null = null;
    const measure = () => {
      if (window.matchMedia?.('print').matches) return;
      const marginPx = safeMarginIn * 96;
      const printableH = Math.max(200, (11 - 2 * safeMarginIn) * 96);
      const sheetH = sheet.offsetHeight;
      if (!Number.isFinite(sheetH) || sheetH <= 0 || !Number.isFinite(printableH) || printableH <= 0) {
        return;
      }
      const getTopRelativeToSheet = (el: HTMLElement): number => {
        let top = 0;
        let curr: HTMLElement | null = el;
        let steps = 0;
        while (curr && curr !== sheet && steps < 64) {
          top += curr.offsetTop;
          curr = curr.offsetParent as HTMLElement | null;
          steps += 1;
        }
        return top;
      };
      const breaks = Array.from(
        sheet.querySelectorAll<HTMLElement>('.paper-page-break')
      )
        .map((el) => ({
          id: el.getAttribute('data-block-id') || '',
          top: getTopRelativeToSheet(el),
          bottom: getTopRelativeToSheet(el) + el.offsetHeight,
        }))
        .sort((a, b) => a.top - b.top);

      const nextGuides: Array<{ topPx: number; pageNum: number }> = [];
      const nextManualNums: Record<string, number> = {};
      let pageNum = 1;
      let cursor = marginPx;
      let guard = 0;

      for (const br of breaks) {
        let cut = cursor + printableH;
        while (cut < br.top - 16 && guard < 500) {
          pageNum += 1;
          nextGuides.push({ topPx: Math.round(cut), pageNum });
          cut += printableH;
          guard += 1;
        }
        pageNum += 1;
        if (br.id) nextManualNums[br.id] = pageNum;
        cursor = br.bottom;
      }

      let cut = cursor + printableH;
      const contentBottom = sheetH - marginPx;
      while (cut < contentBottom - 8 && guard < 500) {
        pageNum += 1;
        nextGuides.push({ topPx: Math.round(cut), pageNum });
        cut += printableH;
        guard += 1;
      }

      setPageGuides((prev) => {
        if (
          prev.length === nextGuides.length &&
          prev.every((g, i) => g.topPx === nextGuides[i].topPx && g.pageNum === nextGuides[i].pageNum)
        ) {
          return prev;
        }
        return nextGuides;
      });
      setManualBreakPageNums((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(nextManualNums);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[k] === nextManualNums[k])
        ) {
          return prev;
        }
        return nextManualNums;
      });
    };

    const schedule = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(sheet);
    return () => {
      ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [doc.blocks, doc.metadata, doc.highlights, settings, safeMarginIn]);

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

    const formatBar =
      toolMode === 'format' && !draggedBlockId ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`no-print absolute -top-8 right-0 z-20 whitespace-nowrap items-center gap-0.5 rounded border px-1 py-0.5 font-sans-ui text-[11px] shadow-md ${
            isFormatActive ? 'inline-flex' : 'hidden group-hover:inline-flex'
          }`}
          style={{
            backgroundColor: '#252F2F',
            borderColor: '#393F3F',
            color: '#d6dad6',
          }}
        >
          {block.type === 'divider' || block.type === 'pageBreak' ? (
            <button
              type="button"
              onClick={() => onRemoveBlock(block.id)}
              title={block.type === 'pageBreak' ? 'Remove page break' : 'Remove line separator'}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Remove</span>
            </button>
          ) : (
            <>
              {supportsQuote && (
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
                </>
              )}
              {(supportsQuote || block.type === 'heading') && (
                <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
              )}
              <div className="inline-flex items-center gap-0.5 px-0.5" title="Block text size">
                <button
                  type="button"
                  onClick={() =>
                    onSetBlockSpacing(block.id, {
                      fontSizeScale: (block.fontSizeScale ?? 1) - 0.1,
                    })
                  }
                  title="Decrease block font size"
                  className="rounded px-1 py-0.5 text-[#d6dad6] hover:bg-[#393F3F] cursor-pointer"
                >
                  A-
                </button>
                <span className="font-mono-tabular min-w-[30px] text-center text-[10px] text-[#a6aea8]">
                  {Math.round((block.fontSizeScale ?? 1) * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onSetBlockSpacing(block.id, {
                      fontSizeScale: (block.fontSizeScale ?? 1) + 0.1,
                    })
                  }
                  title="Increase block font size"
                  className="rounded px-1 py-0.5 text-[#d6dad6] hover:bg-[#393F3F] cursor-pointer"
                >
                  A+
                </button>
              </div>
              <div className="inline-flex items-center gap-0.5 px-0.5" title="Space below block">
                <button
                  type="button"
                  onClick={() =>
                    onSetBlockSpacing(block.id, {
                      spaceAfterPx: (block.spaceAfterPx ?? 16) - 4,
                    })
                  }
                  title="Less space below"
                  className="rounded px-1 py-0.5 text-[#d6dad6] hover:bg-[#393F3F] cursor-pointer"
                >
                  −
                </button>
                <span className="font-mono-tabular min-w-[26px] text-center text-[10px] text-[#a6aea8]">
                  {block.spaceAfterPx ?? 16}px
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onSetBlockSpacing(block.id, {
                      spaceAfterPx: (block.spaceAfterPx ?? 16) + 4,
                    })
                  }
                  title="More space below"
                  className="rounded px-1 py-0.5 text-[#d6dad6] hover:bg-[#393F3F] cursor-pointer"
                >
                  +
                </button>
              </div>
              <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[#393F3F]" />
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

    const isSplittableEditBlock =
      block.type === 'paragraph' ||
      block.type === 'blockquote' ||
      block.type === 'heading';

    const editActionBar =
      toolMode === 'edit' &&
      focusedEditBlockId === block.id &&
      isSplittableEditBlock ? (
        <div
          className="no-print absolute -top-7 right-0 z-20 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-sans-ui text-[10px] shadow-md whitespace-nowrap"
          style={{
            backgroundColor: '#252F2F',
            borderColor: '#393F3F',
            color: '#a6aea8',
          }}
        >
          <span className="hidden lg:inline pr-0.5">
            Enter: break · ⌘/Ctrl+Enter: split
          </span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={() =>
              activeColumnGroup
                ? onUnstackColumns(activeColumnGroup)
                : activeEditHandleRef.current?.splitColumnsAtCaret()
            }
            title={
              activeColumnGroup
                ? 'Stack these two columns into full-width boxes'
                : 'Split into two side-by-side columns at cursor'
            }
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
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
              e.preventDefault();
            }}
            onClick={() => activeEditHandleRef.current?.splitAtCaret()}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
          >
            <Scissors className="h-2.5 w-2.5" />
            <span>Split</span>
          </button>
        </div>
      ) : null;

    const textAlignClass = (align: TextAlignment) =>
      align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

    if (block.type === 'heading') {
      const Tag = block.level === 2 ? 'h2' : block.level === 3 ? 'h3' : 'h4';
      const blockStyles = stylesByBlock.get(block.id) || [];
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
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {deleteHint}
          {formatBar}
          {editActionBar}
          {toolMode === 'edit' ? (
            <EditableStyledText
              as={Tag}
              blockId={block.id}
              text={block.text}
              styleMarks={blockStyles}
              baseBold={currentEffectiveBold}
              baseItalic={currentEffectiveItalic}
              boldWeight={600}
              baseMono={currentEffectiveMono}
              nonMonoFontCss={fallbackNonMonoFontCss}
              className={`${sizeClass} ${textAlignClass(currentEffectiveAlign)} tracking-tight whitespace-pre-wrap min-h-[1.3em]`}
              style={{
                color: '#000000',
                textWrap: 'balance',
                fontFamily: fontFamilyCss(block.font ?? resolvedHeadingFont),
                fontWeight: currentEffectiveBold ? 600 : 400,
                fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
                fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
              }}
              onCommit={(next) => onEditBlockText(block.id, next)}
              onToggleInlineStyle={onToggleInlineStyle}
              onSetInlineLink={onSetInlineLink}
              onClearInlineStyle={onClearInlineStyle}
              onSplit={onSplitBlock}
              onSplitColumns={onSplitIntoColumns}
              onFocusHandle={handleFocusEdit}
              onBlurHandle={handleBlurEdit}
              onSelectionChange={handleEditSelectionChange}
            />
          ) : (
            <Tag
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
                fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
              }}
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
          )}
        </div>
      );
    }

    if (block.type === 'paragraph') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      return (
        <div
          key={block.id}
          className={`group relative my-4 transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {selectCheckbox}
          {deleteHint}
          {formatBar}
          {editActionBar}
          {toolMode === 'edit' ? (
            <EditableStyledText
              as="p"
              blockId={block.id}
              text={block.text}
              styleMarks={blockStyles}
              baseBold={currentEffectiveBold}
              baseItalic={currentEffectiveItalic}
              boldWeight={700}
              baseMono={currentEffectiveMono}
              nonMonoFontCss={fallbackNonMonoFontCss}
              className={`${textAlignClass(currentEffectiveAlign)} whitespace-pre-wrap min-h-[1.4em]`}
              style={{
                color: '#000000',
                fontFamily: fontFamilyCss(block.font),
                fontWeight: currentEffectiveBold ? 700 : 400,
                fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
                fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
              }}
              onCommit={(next) => onEditBlockText(block.id, next)}
              onToggleInlineStyle={onToggleInlineStyle}
              onSetInlineLink={onSetInlineLink}
              onClearInlineStyle={onClearInlineStyle}
              onSplit={onSplitBlock}
              onSplitColumns={onSplitIntoColumns}
              onFocusHandle={handleFocusEdit}
              onBlurHandle={handleBlurEdit}
              onSelectionChange={handleEditSelectionChange}
            />
          ) : (
            <p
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
                fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
              }}
            >
              {renderStyledSegments(
                block.text,
                blockHighlights,
                blockStyles,
                noteNumberById,
                currentEffectiveBold,
                currentEffectiveItalic,
                700,
                currentEffectiveMono,
                fallbackNonMonoFontCss
              )}
            </p>
          )}
        </div>
      );
    }

    if (block.type === 'blockquote') {
      const blockHighlights = highlightsByBlock.get(block.id) || [];
      const blockStyles = stylesByBlock.get(block.id) || [];
      return (
        <div
          key={block.id}
          className={`group relative my-6 paper-quote transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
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
              fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
            }}
          >
            {toolMode === 'edit' ? (
              <EditableStyledText
                as="p"
                blockId={block.id}
                text={block.text}
                styleMarks={blockStyles}
                baseBold={currentEffectiveBold}
                baseItalic={currentEffectiveItalic}
                boldWeight={700}
                baseMono={currentEffectiveMono}
                nonMonoFontCss={fallbackNonMonoFontCss}
                className="whitespace-pre-wrap min-h-[1.4em]"
                style={{
                  color: '#000000',
                  fontWeight: currentEffectiveBold ? 700 : 400,
                  fontStyle: currentEffectiveItalic ? 'italic' : 'normal',
                }}
                onCommit={(next) => onEditBlockText(block.id, next)}
                onToggleInlineStyle={onToggleInlineStyle}
                onSetInlineLink={onSetInlineLink}
                onClearInlineStyle={onClearInlineStyle}
                onSplit={onSplitBlock}
                onSplitColumns={onSplitIntoColumns}
                onFocusHandle={handleFocusEdit}
                onBlurHandle={handleBlurEdit}
                onSelectionChange={handleEditSelectionChange}
              />
            ) : (
              <p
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
              >
                {renderStyledSegments(
                  block.text,
                  blockHighlights,
                  blockStyles,
                  noteNumberById,
                  currentEffectiveBold,
                  currentEffectiveItalic,
                  700,
                  currentEffectiveMono,
                  fallbackNonMonoFontCss
                )}
              </p>
            )}
            {(block.attribution || toolMode === 'edit') &&
              (toolMode === 'edit' ? (
                <PlainEditable
                  as="footer"
                  text={block.attribution ? `— ${block.attribution}` : ''}
                  placeholder="Add attribution…"
                  className="mt-2 text-[0.8em]"
                  style={{
                    color: '#52606E',
                    fontFamily: fontFamilyCss(settings.metaFont),
                    fontWeight: 400,
                    fontStyle: 'normal',
                  }}
                  onCommit={(next) =>
                    onEditBlockAttribution(
                      block.id,
                      next === 'Add attribution…' ? '' : next
                    )
                  }
                />
              ) : (
                <footer
                  className="mt-2 text-[0.8em]"
                  style={{
                    color: '#52606E',
                    fontFamily: fontFamilyCss(settings.metaFont),
                    fontWeight: 400,
                    fontStyle: 'normal',
                  }}
                >
                  {`— ${block.attribution}`}
                </footer>
              ))}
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
                {toolMode === 'edit' ? (
                  <EditableStyledText
                    as="span"
                    blockId={block.id}
                    itemIndex={idx}
                    text={item}
                    styleMarks={itemStyles}
                    baseBold={currentEffectiveBold}
                    baseItalic={currentEffectiveItalic}
                    boldWeight={700}
                    baseMono={currentEffectiveMono}
                    nonMonoFontCss={fallbackNonMonoFontCss}
                    className="min-w-0 whitespace-pre-wrap"
                    onCommit={(next) => onEditBlockText(block.id, next, idx)}
                    onToggleInlineStyle={onToggleInlineStyle}
                    onSetInlineLink={onSetInlineLink}
                    onClearInlineStyle={onClearInlineStyle}
                    onFocusHandle={handleFocusEdit}
                    onBlurHandle={handleBlurEdit}
                    onSelectionChange={handleEditSelectionChange}
                  />
                ) : (
                  <span
                    className="min-w-0 whitespace-pre-wrap"
                    data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                    data-styleable={toolMode === 'format' ? 'true' : undefined}
                    data-hl-block={block.id}
                    data-hl-item={idx}
                    data-raw-text={item}
                  >
                    {renderStyledSegments(
                      item,
                      itemHighlights,
                      itemStyles,
                      noteNumberById,
                      currentEffectiveBold,
                      currentEffectiveItalic,
                      700,
                      currentEffectiveMono,
                      fallbackNonMonoFontCss
                    )}
                  </span>
                )}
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
            return toolMode === 'edit' ? (
              <EditableStyledText
                key={`${block.id}-item-${idx}`}
                as="li"
                blockId={block.id}
                itemIndex={idx}
                text={item}
                styleMarks={itemStyles}
                baseBold={currentEffectiveBold}
                baseItalic={currentEffectiveItalic}
                boldWeight={700}
                baseMono={currentEffectiveMono}
                nonMonoFontCss={fallbackNonMonoFontCss}
                className="whitespace-pre-wrap min-h-[1.35em]"
                onCommit={(next) => onEditBlockText(block.id, next, idx)}
                onToggleInlineStyle={onToggleInlineStyle}
                onSetInlineLink={onSetInlineLink}
                onClearInlineStyle={onClearInlineStyle}
                onFocusHandle={handleFocusEdit}
                onBlurHandle={handleBlurEdit}
                onSelectionChange={handleEditSelectionChange}
              />
            ) : (
              <li
                key={`${block.id}-item-${idx}`}
                className="whitespace-pre-wrap min-h-[1.35em]"
                data-highlightable={toolMode === 'highlight' ? 'true' : undefined}
                data-styleable={toolMode === 'format' ? 'true' : undefined}
                data-hl-block={block.id}
                data-hl-item={idx}
                data-raw-text={item}
              >
                {renderStyledSegments(
                  item,
                  itemHighlights,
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
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
            fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
          }}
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
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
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
          {(block.caption || toolMode === 'edit') &&
            (toolMode === 'edit' ? (
              <PlainEditable
                as="figcaption"
                text={block.caption}
                placeholder="Add caption…"
                className={`mt-2.5 text-[0.8em] leading-relaxed ${textAlignClass(currentCaptionAlign)}`}
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                }}
                onCommit={(next) =>
                  onEditBlockCaption(block.id, next === 'Add caption…' ? '' : next)
                }
              />
            ) : (
              <figcaption
                className={`mt-2.5 text-[0.8em] leading-relaxed ${textAlignClass(currentCaptionAlign)}`}
                style={{
                  color: '#52606E',
                  fontFamily: fontFamilyCss(settings.metaFont),
                }}
              >
                {block.caption}
              </figcaption>
            ))}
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
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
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
              fontSize: block.fontSizeScale ? `${block.fontSizeScale}em` : undefined,
            }}
          >
            {block.headers.length > 0 && (
              <thead>
                <tr style={{ borderBottom: '1px solid #52606E' }}>
                  {block.headers.map((header, colIdx) =>
                    toolMode === 'edit' ? (
                      <PlainEditable
                        key={`${block.id}-th-${colIdx}`}
                        as="th"
                        text={header}
                        className="px-3 py-2 text-left font-bold"
                        style={{ color: '#000000' }}
                        onCommit={(next) => onEditTableCell(block.id, -1, colIdx, next, true)}
                      />
                    ) : (
                      <th
                        key={`${block.id}-th-${colIdx}`}
                        className="px-3 py-2 text-left font-bold"
                        style={{ color: '#000000' }}
                      >
                        {header}
                      </th>
                    )
                  )}
                </tr>
              </thead>
            )}
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr
                  key={`${block.id}-tr-${rowIdx}`}
                  style={{ borderBottom: '1px solid rgba(82, 96, 110, 0.25)' }}
                >
                  {row.map((cell, colIdx) =>
                    toolMode === 'edit' ? (
                      <PlainEditable
                        key={`${block.id}-td-${rowIdx}-${colIdx}`}
                        as="td"
                        text={cell}
                        className="px-3 py-2 align-top"
                        style={{ color: '#000000' }}
                        onCommit={(next) =>
                          onEditTableCell(block.id, rowIdx, colIdx, next, false)
                        }
                      />
                    ) : (
                      <td
                        key={`${block.id}-td-${rowIdx}-${colIdx}`}
                        className="px-3 py-2 align-top"
                        style={{ color: '#000000' }}
                      >
                        {cell}
                      </td>
                    )
                  )}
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
          style={{
            marginBottom: block.spaceAfterPx !== undefined ? `${block.spaceAfterPx}px` : undefined,
          }}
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
              fontSize: block.fontSizeScale ? `${0.82 * block.fontSizeScale}em` : undefined,
            }}
          >
            {toolMode === 'edit' ? (
              <PlainEditable
                as="code"
                text={block.code}
                onCommit={(next) => onEditCode(block.id, next)}
              />
            ) : (
              <code>{block.code}</code>
            )}
          </pre>
        </div>
      );
    }

    if (block.type === 'pageBreak') {
      const targetPageNum = manualBreakPageNums[block.id];
      return (
        <div
          key={block.id}
          className={`paper-page-break group relative my-6 py-2 transition-opacity ${
            isDraggingThis ? 'opacity-40' : ''
          }`}
          {...deleteWrapperProps}
        >
          {dropIndicator}
          {dragHandle}
          {deleteHint}
          {formatBar}
          <div className="no-print flex items-center gap-3 rounded-xs bg-[#252F2F]/[0.05] px-2 py-1">
            <div
              className="flex-1 border-t-2 border-dashed"
              style={{ borderColor: '#252F2F' }}
            />
            <span
              className="font-mono-tabular whitespace-nowrap text-[10px] font-semibold tracking-wide"
              style={{ color: '#252F2F' }}
            >
              {targetPageNum ? `PAGE BREAK → PAGE ${targetPageNum}` : 'PAGE BREAK'}
            </span>
            <div
              className="flex-1 border-t-2 border-dashed"
              style={{ borderColor: '#252F2F' }}
            />
          </div>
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
        {(toolMode === 'edit' || toolMode === 'format') && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onInsertBlock('paragraph', block.id);
            }}
            title="Insert paragraph below"
            className="no-print absolute -bottom-2.5 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-1 rounded border px-1.5 py-0.5 font-sans-ui text-[10px] shadow-xs group-hover:inline-flex cursor-pointer"
            style={{
              backgroundColor: '#252F2F',
              borderColor: '#393F3F',
              color: '#d6dad6',
            }}
          >
            <Plus className="h-2.5 w-2.5" />
            <span>Paragraph</span>
          </button>
        )}
      </div>
    );
  };

  // Resolve active inline selection & active Format block info for the pinned top toolbar
  const pinnedTarget =
    toolMode === 'edit' && activeEditSelection
      ? activeEditSelection
      : toolMode === 'format' && pendingStyle
        ? pendingStyle
        : null;
  const pinnedTargetBlock = pinnedTarget
    ? doc.blocks.find((b) => b.id === pinnedTarget.blockId)
    : undefined;
  const activeFormatDocBlock =
    toolMode === 'format' && activeFormatBlockId
      ? doc.blocks.find((b) => b.id === activeFormatBlockId && !b.hidden)
      : undefined;

  const activeFormatBlockInfo: ActiveFormatBlockToolbarInfo | null = useMemo(() => {
    if (!activeFormatDocBlock) return null;
    const b = activeFormatDocBlock;
    const supportsFont =
      b.type === 'heading' ||
      b.type === 'paragraph' ||
      b.type === 'blockquote' ||
      b.type === 'list' ||
      b.type === 'table';
    const supportsHeading =
      b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'heading';
    const supportsAlign =
      b.type === 'heading' ||
      b.type === 'paragraph' ||
      b.type === 'blockquote' ||
      b.type === 'list' ||
      b.type === 'image';
    const supportsList =
      b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list';
    const effectiveFont: FontChoice =
      supportsFont && 'font' in b && b.font
        ? b.font
        : b.type === 'heading'
          ? resolvedHeadingFont
          : b.type === 'table'
            ? 'sans'
            : settings.fontFamily;
    const effectiveAlign: TextAlignment =
      b.type === 'image'
        ? b.align ?? settings.imageAlignment
        : supportsAlign && 'align' in b
          ? b.align ?? settings.bodyAlignment
          : 'left';
    const effectiveBulletStyle: ListBulletStyle =
      b.type === 'list' ? b.bulletStyle ?? settings.listBulletStyle : settings.listBulletStyle;
    const effectiveBulletCode =
      b.type === 'list'
        ? b.bulletCode !== undefined
          ? b.bulletCode
          : settings.listBulletCode
        : settings.listBulletCode;
    return {
      id: b.id,
      supportsFont,
      effectiveFont,
      blockFont: supportsFont && 'font' in b ? b.font : undefined,
      supportsHeading,
      headingLevel:
        b.type === 'heading' && (b.level === 2 || b.level === 3) ? b.level : null,
      supportsAlign,
      effectiveAlign,
      blockAlign: supportsAlign && 'align' in b ? b.align : undefined,
      isImage: b.type === 'image',
      hasCaption: b.type === 'image' && Boolean(b.caption),
      captionAlign: b.type === 'image' ? b.captionAlign ?? settings.captionAlignment : 'center',
      rawCaptionAlign: b.type === 'image' ? b.captionAlign : undefined,
      supportsList,
      isBulletList: b.type === 'list' && !b.ordered,
      isNumberedList: b.type === 'list' && b.ordered,
      effectiveBulletStyle,
      effectiveBulletCode,
      isMultiSelected: selectedFormatSet.has(b.id) && activeSelectedIds.length > 1,
      multiSelectedCount: activeSelectedIds.length,
    };
  }, [
    activeFormatDocBlock,
    activeSelectedIds.length,
    resolvedHeadingFont,
    selectedFormatSet,
    settings,
  ]);

  const activeFormatSupportsStyle = Boolean(
    activeFormatDocBlock &&
      (activeFormatDocBlock.type === 'heading' ||
        activeFormatDocBlock.type === 'paragraph' ||
        activeFormatDocBlock.type === 'blockquote' ||
        activeFormatDocBlock.type === 'list' ||
        activeFormatDocBlock.type === 'table')
  );
  const canToggleBlockStyle =
    !pinnedTarget && toolMode === 'format' && activeFormatSupportsStyle;

  const pinnedKey = pinnedTarget
    ? pinnedTarget.itemIndex !== undefined
      ? `${pinnedTarget.blockId}:${pinnedTarget.itemIndex}`
      : pinnedTarget.blockId
    : '';
  const pinnedMarks = pinnedTarget ? stylesByBlock.get(pinnedKey) || [] : [];
  const pinnedBaseFont: FontChoice =
    pinnedTargetBlock && 'font' in pinnedTargetBlock && pinnedTargetBlock.font
      ? pinnedTargetBlock.font
      : pinnedTargetBlock?.type === 'heading'
        ? resolvedHeadingFont
        : settings.fontFamily;
  const pinnedBaseBold =
    pinnedTargetBlock && 'bold' in pinnedTargetBlock
      ? pinnedTargetBlock.bold ?? pinnedTargetBlock.type === 'heading'
      : false;
  const pinnedBaseItalic =
    pinnedTargetBlock && 'italic' in pinnedTargetBlock
      ? pinnedTargetBlock.italic ?? pinnedTargetBlock.type === 'blockquote'
      : false;
  const pinnedBaseMono = pinnedBaseFont === 'mono';

  const blockBoldActive =
    canToggleBlockStyle && activeFormatDocBlock && 'bold' in activeFormatDocBlock
      ? activeFormatDocBlock.bold ?? activeFormatDocBlock.type === 'heading'
      : false;
  const blockItalicActive =
    canToggleBlockStyle && activeFormatDocBlock && 'italic' in activeFormatDocBlock
      ? activeFormatDocBlock.italic ?? activeFormatDocBlock.type === 'blockquote'
      : false;
  const blockMonoActive =
    canToggleBlockStyle && activeFormatBlockInfo
      ? activeFormatBlockInfo.effectiveFont === 'mono'
      : false;

  const pinnedBoldActive = pinnedTarget
    ? isRangeFullyStyled(pinnedMarks, pinnedTarget.start, pinnedTarget.end, 'bold', pinnedBaseBold)
    : blockBoldActive;
  const pinnedItalicActive = pinnedTarget
    ? isRangeFullyStyled(
        pinnedMarks,
        pinnedTarget.start,
        pinnedTarget.end,
        'italic',
        pinnedBaseItalic
      )
    : blockItalicActive;
  const pinnedMonoActive = pinnedTarget
    ? isRangeFullyStyled(pinnedMarks, pinnedTarget.start, pinnedTarget.end, 'mono', pinnedBaseMono)
    : blockMonoActive;
  const pinnedActiveLink = pinnedTarget
    ? getRangeLink(pinnedMarks, pinnedTarget.start, pinnedTarget.end)
    : undefined;
  const insertAnchorBlockId =
    toolMode === 'edit'
      ? focusedEditBlockId ?? undefined
      : toolMode === 'format'
        ? activeFormatBlockId ?? undefined
        : undefined;

  return (
    <div className="print-shell flex min-w-0 flex-1 flex-col">
      <PinnedToolbar
        toolMode={toolMode}
        onChangeToolMode={onChangeToolMode}
        hasSelection={Boolean(pinnedTarget)}
        canToggleBlockStyle={canToggleBlockStyle}
        isBoldActive={pinnedBoldActive}
        isItalicActive={pinnedItalicActive}
        isMonoActive={pinnedMonoActive}
        activeLink={pinnedActiveLink}
        activeFormatBlock={activeFormatBlockInfo}
        onSetBlockFont={(font) => {
          if (activeFormatBlockInfo) onSetBlockFont(activeFormatBlockInfo.id, font);
        }}
        onSetBlockHeading={(level) => {
          if (activeFormatBlockInfo) onSetBlockHeading(activeFormatBlockInfo.id, level);
        }}
        onSetBlockAlign={(align) => {
          if (activeFormatBlockInfo) onSetBlockAlign(activeFormatBlockInfo.id, align);
        }}
        onSetImageCaptionAlign={(align) => {
          if (activeFormatBlockInfo) onSetImageCaptionAlign(activeFormatBlockInfo.id, align);
        }}
        onSetBlockListFormat={(format) => {
          if (!activeFormatBlockInfo) return;
          if (activeFormatBlockInfo.isMultiSelected && activeFormatBlockInfo.multiSelectedCount > 1) {
            applyBatchList(format);
          } else {
            onSetBlockListFormat(activeFormatBlockInfo.id, format);
          }
        }}
        onSetListBullet={(style, code) => {
          if (activeFormatBlockInfo) onSetListBullet(activeFormatBlockInfo.id, style, code);
        }}
        onToggleStyle={(prop) => {
          if (toolMode === 'edit') {
            activeEditHandleRef.current?.applyInlineStyle(prop);
          } else if (toolMode === 'format' && pendingStyle) {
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
          } else if (toolMode === 'format' && activeFormatDocBlock && activeFormatSupportsStyle) {
            if (prop === 'bold') {
              onToggleBlockBold(activeFormatDocBlock.id);
            } else if (prop === 'italic') {
              onToggleBlockItalic(activeFormatDocBlock.id);
            } else if (prop === 'mono') {
              const currentFont =
                'font' in activeFormatDocBlock ? activeFormatDocBlock.font : undefined;
              onSetBlockFont(
                activeFormatDocBlock.id,
                currentFont === 'mono' ? undefined : 'mono'
              );
            }
          }
        }}
        onPrepareLink={() => {
          if (pinnedTarget) {
            linkTargetRef.current = {
              blockId: pinnedTarget.blockId,
              itemIndex: pinnedTarget.itemIndex,
              start: pinnedTarget.start,
              end: pinnedTarget.end,
              mode: toolMode,
            };
          } else {
            linkTargetRef.current = null;
          }
        }}
        onApplyLink={(url) => {
          const target = linkTargetRef.current;
          linkTargetRef.current = null;
          if (target) {
            if (target.mode === 'format') {
              pendingFormatSelectionRef.current = {
                blockId: target.blockId,
                itemIndex: target.itemIndex,
                start: target.start,
                end: target.end,
              };
            }
            onSetInlineLink(
              target.blockId,
              target.start,
              target.end,
              url,
              target.itemIndex
            );
            return;
          }
          if (toolMode === 'edit') {
            activeEditHandleRef.current?.applyLink(url);
          } else if (toolMode === 'format' && pendingStyle) {
            pendingFormatSelectionRef.current = {
              blockId: pendingStyle.blockId,
              itemIndex: pendingStyle.itemIndex,
              start: pendingStyle.start,
              end: pendingStyle.end,
            };
            onSetInlineLink(
              pendingStyle.blockId,
              pendingStyle.start,
              pendingStyle.end,
              url,
              pendingStyle.itemIndex
            );
          }
        }}
        onClearStyle={() => {
          if (toolMode === 'edit') {
            activeEditHandleRef.current?.clearStyles();
          } else if (toolMode === 'format' && pendingStyle) {
            onClearInlineStyle(
              pendingStyle.blockId,
              pendingStyle.start,
              pendingStyle.end,
              pendingStyle.itemIndex
            );
            setPendingStyle(null);
            window.getSelection()?.removeAllRanges();
          }
        }}
        onInsertBlock={(kind) => onInsertBlock(kind, insertAnchorBlockId)}
        onInsertImage={(file) => onInsertImage(file, insertAnchorBlockId)}
        onSaveProject={onSaveProject}
        zoom={zoom}
        fitMode={fitMode}
        onZoomChange={(next) => {
          setFitMode(false);
          setZoom(next);
        }}
        onFitToggle={() => {
          if (fitMode) {
            setFitMode(false);
            setZoom(1);
          } else {
            setFitMode(true);
          }
        }}
      />
      <div
        ref={stageScrollRef}
        className="print-stage flex-1 overflow-auto px-4 py-8 sm:px-8 sm:py-10"
        style={styleVars}
      >
        <div
          className="paper-letter-wrap mx-auto"
          style={{ zoom: zoom !== 1 ? zoom : undefined }}
        >
          <article
            ref={sheetRef}
            onMouseUp={handleMouseUp}
            className={`paper-sheet paper-letter-sheet relative rounded-sm ${
              toolMode === 'delete'
                ? 'mode-delete'
                : toolMode === 'edit'
                  ? 'mode-edit'
                  : toolMode === 'format'
                    ? 'mode-format'
                    : 'mode-highlight'
            }`}
          >
          {/* Crisp, zoom-safe non-printing page-cut guides (reset after every manual page break) */}
          {pageGuides.map((guide) => (
            <div
              key={`page-cut-${guide.pageNum}-${guide.topPx}`}
              aria-hidden="true"
              className="no-print pointer-events-none absolute left-0 right-0 z-10 flex items-center"
              style={{ top: `${guide.topPx}px`, transform: 'translateY(-50%)' }}
            >
              <div
                className="w-full border-t-[1.5px] border-dashed"
                style={{ borderColor: 'rgba(37, 47, 47, 0.55)' }}
              />
              <span
                className="font-mono-tabular absolute right-2 rounded-xs border px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide"
                style={{
                  backgroundColor: '#FCFDFB',
                  borderColor: 'rgba(37, 47, 47, 0.45)',
                  color: '#252F2F',
                }}
              >
                PAGE {guide.pageNum}
              </span>
            </div>
          ))}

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
              showMarginNotes ? 'paper-margin-grid print-margin-grid' : ''
            }
          >
            <div className="min-w-0">
              {/* Document Title & Quiet Metadata */}
              {(metadata.showTitle || metaItems.length > 0) && (
                <header className={`mb-7 ${headerAlignClass}`}>
                  <div className="pb-5">
                    {metadata.showTitle &&
                      (toolMode === 'edit' ? (
                        <PlainEditable
                          as="h1"
                          text={metadata.title}
                          className="text-[2em] font-semibold leading-[1.18] tracking-tight whitespace-pre-wrap min-h-[1.2em]"
                          style={{
                            color: '#000000',
                            textWrap: 'balance',
                            fontFamily: fontFamilyCss(resolvedHeadingFont),
                          }}
                          onCommit={onEditTitle}
                        />
                      ) : (
                        <h1
                          className="text-[2em] font-semibold leading-[1.18] tracking-tight whitespace-pre-wrap min-h-[1.2em]"
                          style={{
                            color: '#000000',
                            textWrap: 'balance',
                            fontFamily: fontFamilyCss(resolvedHeadingFont),
                          }}
                        >
                          {metadata.title}
                        </h1>
                      ))}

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
                            className="print-two-col-grid my-2 grid grid-cols-1 items-start gap-x-8 gap-y-2 md:grid-cols-2 min-w-0 max-w-full"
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
                          style={{ backgroundColor: (HIGHLIGHT_SWATCHES[hl.color] ?? HIGHLIGHT_SWATCHES.moss).hex }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span style={{ color: '#000000' }}>{hl.note}</span>
                          <span className="block text-[0.9em]" style={{ color: '#52606E' }}>
                            “{(hl.quote ?? '').slice(0, 90)}
                            {(hl.quote ?? '').length > 90 ? '…' : ''}”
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
                        style={{ backgroundColor: (HIGHLIGHT_SWATCHES[hl.color] ?? HIGHLIGHT_SWATCHES.moss).hex }}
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
    </div>
  );
}
