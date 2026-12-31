import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ElementType } from 'react';
import {
  computeSelectionOffsets,
  getCaretOffsetInElement,
  getElementPlainText,
  insertPlainTextAtCaret,
  restoreSelectionOffsets,
} from '../lib/selectionOffsets.ts';
import { buildStyledRuns } from '../lib/textRuns.ts';
import type { InlineStyleProp } from '../lib/textRuns.ts';
import type { TextStyleMark } from '../types.ts';

export interface EditableStyledHandle {
  blockId: string;
  itemIndex?: number;
  applyInlineStyle: (prop: InlineStyleProp) => void;
  applyLink: (url: string | null) => void;
  clearStyles: () => void;
  splitAtCaret: () => void;
  splitColumnsAtCaret: () => void;
}

interface EditableStyledTextProps {
  as: ElementType;
  className?: string;
  style?: CSSProperties;
  blockId: string;
  itemIndex?: number;
  text: string;
  styleMarks: TextStyleMark[];
  baseBold: boolean;
  baseItalic: boolean;
  boldWeight?: 600 | 700;
  baseMono: boolean;
  nonMonoFontCss: string;
  onCommit: (nextText: string) => void;
  onToggleInlineStyle: (
    blockId: string,
    start: number,
    end: number,
    prop: InlineStyleProp,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onSetInlineLink?: (
    blockId: string,
    start: number,
    end: number,
    url: string | null,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onClearInlineStyle?: (
    blockId: string,
    start: number,
    end: number,
    itemIndex?: number,
    liveText?: string
  ) => void;
  onSplit?: (blockId: string, splitOffset?: number, liveText?: string) => void;
  onSplitColumns?: (blockId: string, splitOffset?: number, liveText?: string) => void;
  onFocusHandle: (handle: EditableStyledHandle) => void;
  onBlurHandle: (blockId: string) => void;
  onSelectionChange: (
    selection: { blockId: string; itemIndex?: number; start: number; end: number } | null
  ) => void;
}

function buildMarksSignature(marks: TextStyleMark[]): string {
  if (marks.length === 0) return '';
  return marks
    .map(
      (m) =>
        `${m.start}:${m.end}:${m.bold ? 1 : m.bold === false ? 0 : '-'}:${
          m.italic ? 1 : m.italic === false ? 0 : '-'
        }:${m.mono ? 1 : m.mono === false ? 0 : '-'}:${m.link ?? ''}`
    )
    .join('|');
}

function syncStyledDom(
  el: HTMLElement,
  text: string,
  styleMarks: TextStyleMark[],
  baseBold: boolean,
  baseItalic: boolean,
  boldWeight: 600 | 700,
  baseMono: boolean,
  nonMonoFontCss: string
): void {
  const runs = buildStyledRuns(text, [], styleMarks, baseBold, baseItalic, baseMono);
  const frag = document.createDocumentFragment();
  for (const run of runs) {
    const monoDiffers = run.mono !== baseMono;
    const hasLink = Boolean(run.link);
    const styleDiffers =
      run.bold !== baseBold || run.italic !== baseItalic || monoDiffers || hasLink;
    if (styleDiffers) {
      const span = document.createElement('span');
      if (run.bold !== baseBold || run.italic !== baseItalic) {
        span.style.fontWeight = run.bold ? String(boldWeight) : '400';
        span.style.fontStyle = run.italic ? 'italic' : 'normal';
      }
      if (monoDiffers) {
        span.style.fontFamily = run.mono ? 'var(--font-mono)' : nonMonoFontCss;
        span.style.fontSize = run.mono ? '0.92em' : '1em';
      }
      if (hasLink) {
        span.style.textDecoration = 'underline';
        span.style.textUnderlineOffset = '2px';
        span.dataset.link = run.link;
        span.title = run.link ?? '';
      }
      span.textContent = run.text;
      frag.appendChild(span);
    } else {
      frag.appendChild(document.createTextNode(run.text));
    }
  }
  el.replaceChildren(frag);
}

/**
 * Uncontrolled contentEditable component whose DOM children are synced
 * imperatively (never reconciled by React). This eliminates React 19
 * removeChild crashes, key-remount focus races, and native execCommand
 * corruption while keeping bold/italic/mono formatting live as you type.
 */
export function EditableStyledText({
  as: Tag,
  className,
  style,
  blockId,
  itemIndex,
  text,
  styleMarks,
  baseBold,
  baseItalic,
  boldWeight = 700,
  baseMono,
  nonMonoFontCss,
  onCommit,
  onToggleInlineStyle,
  onSetInlineLink,
  onClearInlineStyle,
  onSplit,
  onSplitColumns,
  onFocusHandle,
  onBlurHandle,
  onSelectionChange,
}: EditableStyledTextProps) {
  const elRef = useRef<HTMLElement | null>(null);
  const isFocusedRef = useRef(false);
  const skipBlurCommitRef = useRef(false);
  const pendingRestoreRef = useRef<{ start: number; end: number } | null>(null);
  const lastSyncRef = useRef<string>('');
  const liveTextRef = useRef<string>(text);

  const propsRef = useRef({
    blockId,
    itemIndex,
    text,
    styleMarks,
    baseBold,
    baseItalic,
    boldWeight,
    baseMono,
    nonMonoFontCss,
    onCommit,
    onToggleInlineStyle,
    onSetInlineLink,
    onClearInlineStyle,
    onSplit,
    onSplitColumns,
    onFocusHandle,
    onBlurHandle,
    onSelectionChange,
  });
  propsRef.current = {
    blockId,
    itemIndex,
    text,
    styleMarks,
    baseBold,
    baseItalic,
    boldWeight,
    baseMono,
    nonMonoFontCss,
    onCommit,
    onToggleInlineStyle,
    onSetInlineLink,
    onClearInlineStyle,
    onSplit,
    onSplitColumns,
    onFocusHandle,
    onBlurHandle,
    onSelectionChange,
  };

  const marksSig = buildMarksSignature(styleMarks);
  const syncKey = `${text}\0${marksSig}\0${baseBold}\0${baseItalic}\0${boldWeight}\0${baseMono}\0${nonMonoFontCss}`;

  // Sync DOM imperatively when mounted or when text/styles/base formatting change.
  // While the user is focused and typing, we only overwrite the DOM if we are
  // applying a style toggle (pendingRestoreRef is set) or an external change arrived.
  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const isStyleRestore = pendingRestoreRef.current !== null;
    if (lastSyncRef.current === syncKey && !isStyleRestore) return;
    if (isFocusedRef.current && !isStyleRestore && getElementPlainText(el) === text) {
      // Text matches what's already in the box; only re-sync if marks or base styles changed
      const prevMarksPart = lastSyncRef.current.split('\0').slice(1).join('\0');
      const nextMarksPart = syncKey.split('\0').slice(1).join('\0');
      if (prevMarksPart === nextMarksPart) {
        lastSyncRef.current = syncKey;
        liveTextRef.current = text;
        return;
      }
    }

    const activeSel = isFocusedRef.current && !pendingRestoreRef.current
      ? (() => {
          const s = window.getSelection();
          if (!s || s.rangeCount === 0) return null;
          const r = s.getRangeAt(0);
          if (!el.contains(r.startContainer)) return null;
          const off = computeSelectionOffsets(el, r);
          if (off) return off;
          const c = getCaretOffsetInElement(el);
          return c !== null ? { start: c, end: c } : null;
        })()
      : null;

    syncStyledDom(
      el,
      text,
      styleMarks,
      baseBold,
      baseItalic,
      boldWeight,
      baseMono,
      nonMonoFontCss
    );
    lastSyncRef.current = syncKey;
    liveTextRef.current = text;

    const toRestore = pendingRestoreRef.current ?? activeSel;
    pendingRestoreRef.current = null;
    if (toRestore && isFocusedRef.current) {
      restoreSelectionOffsets(el, toRestore.start, toRestore.end);
      if (toRestore.end > toRestore.start) {
        propsRef.current.onSelectionChange({
          blockId,
          itemIndex,
          start: toRestore.start,
          end: toRestore.end,
        });
      }
    }
  }, [
    syncKey,
    text,
    styleMarks,
    baseBold,
    baseItalic,
    boldWeight,
    baseMono,
    nonMonoFontCss,
    blockId,
    itemIndex,
  ]);

  // Listen for live selection changes strictly while focused
  useEffect(() => {
    const onDocSelChange = () => {
      const el = elRef.current;
      if (!el || !isFocusedRef.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        propsRef.current.onSelectionChange(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
        propsRef.current.onSelectionChange(null);
        return;
      }
      const offsets = computeSelectionOffsets(el, range);
      if (!offsets) {
        propsRef.current.onSelectionChange(null);
        return;
      }
      propsRef.current.onSelectionChange({
        blockId: propsRef.current.blockId,
        itemIndex: propsRef.current.itemIndex,
        start: offsets.start,
        end: offsets.end,
      });
    };
    document.addEventListener('selectionchange', onDocSelChange);
    return () => document.removeEventListener('selectionchange', onDocSelChange);
  }, []);

  const handleRef = useRef<EditableStyledHandle>({
    blockId,
    itemIndex,
    applyInlineStyle: (prop: InlineStyleProp) => {
      const el = elRef.current;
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
      liveTextRef.current = liveText;
      pendingRestoreRef.current = { start, end };
      propsRef.current.onToggleInlineStyle(
        propsRef.current.blockId,
        start,
        end,
        prop,
        propsRef.current.itemIndex,
        liveText
      );
    },
    applyLink: (url: string | null) => {
      const el = elRef.current;
      if (!el || !propsRef.current.onSetInlineLink) return;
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
      liveTextRef.current = liveText;
      pendingRestoreRef.current = { start, end };
      propsRef.current.onSetInlineLink(
        propsRef.current.blockId,
        start,
        end,
        url,
        propsRef.current.itemIndex,
        liveText
      );
    },
    clearStyles: () => {
      const el = elRef.current;
      if (!el || !propsRef.current.onClearInlineStyle) return;
      const sel = window.getSelection();
      const liveText = getElementPlainText(el);
      let start = 0;
      let end = liveText.length;
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (el.contains(range.startContainer) && el.contains(range.endContainer)) {
          const offsets = computeSelectionOffsets(el, range);
          if (offsets) {
            end = Math.min(liveText.length, offsets.end);
            start = Math.max(0, Math.min(offsets.start, end));
          }
        }
      }
      if (end <= start) return;
      liveTextRef.current = liveText;
      pendingRestoreRef.current = { start, end };
      propsRef.current.onClearInlineStyle(
        propsRef.current.blockId,
        start,
        end,
        propsRef.current.itemIndex,
        liveText
      );
    },
    splitAtCaret: () => {
      const el = elRef.current;
      if (!el || !propsRef.current.onSplit) return;
      const liveText = getElementPlainText(el);
      const caret = getCaretOffsetInElement(el);
      skipBlurCommitRef.current = true;
      propsRef.current.onSplit(
        propsRef.current.blockId,
        caret ?? Math.floor(liveText.length / 2),
        liveText
      );
      el.blur();
    },
    splitColumnsAtCaret: () => {
      const el = elRef.current;
      if (!el || !propsRef.current.onSplitColumns) return;
      const liveText = getElementPlainText(el);
      const caret = getCaretOffsetInElement(el);
      skipBlurCommitRef.current = true;
      propsRef.current.onSplitColumns(
        propsRef.current.blockId,
        caret ?? Math.floor(liveText.length / 2),
        liveText
      );
      el.blur();
    },
  });
  handleRef.current.blockId = blockId;
  handleRef.current.itemIndex = itemIndex;

  return (
    <Tag
      ref={elRef}
      contentEditable
      suppressContentEditableWarning
      data-editable="true"
      data-hl-block={blockId}
      data-hl-item={itemIndex !== undefined ? String(itemIndex) : undefined}
      data-raw-text={text}
      className={className}
      style={style}
      onFocus={() => {
        isFocusedRef.current = true;
        propsRef.current.onFocusHandle(handleRef.current);
      }}
      onInput={() => {
        const el = elRef.current;
        if (!el) return;
        liveTextRef.current = getElementPlainText(el);
      }}
      onPaste={(e: React.ClipboardEvent<HTMLElement>) => {
        e.preventDefault();
        const plain = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
        insertPlainTextAtCaret(plain);
        if (elRef.current) {
          liveTextRef.current = getElementPlainText(elRef.current);
        }
      }}
      onBlur={() => {
        isFocusedRef.current = false;
        pendingRestoreRef.current = null;
        propsRef.current.onSelectionChange(null);
        propsRef.current.onBlurHandle(propsRef.current.blockId);
        if (skipBlurCommitRef.current) {
          skipBlurCommitRef.current = false;
          return;
        }
        const el = elRef.current;
        if (!el) return;
        const next = getElementPlainText(el);
        liveTextRef.current = next;
        if (next !== propsRef.current.text) {
          propsRef.current.onCommit(next);
        }
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          const el = elRef.current;
          if (el) {
            skipBlurCommitRef.current = true;
            syncStyledDom(
              el,
              propsRef.current.text,
              propsRef.current.styleMarks,
              propsRef.current.baseBold,
              propsRef.current.baseItalic,
              propsRef.current.boldWeight,
              propsRef.current.baseMono,
              propsRef.current.nonMonoFontCss
            );
            liveTextRef.current = propsRef.current.text;
            el.blur();
          }
          return;
        }
        if ((e.metaKey || e.ctrlKey) && !e.altKey) {
          const lower = e.key.toLowerCase();
          const prop: InlineStyleProp | null =
            !e.shiftKey && lower === 'b'
              ? 'bold'
              : !e.shiftKey && lower === 'i'
                ? 'italic'
                : e.shiftKey && lower === 'm'
                  ? 'mono'
                  : null;
          if (prop) {
            // Always prevent native contentEditable execCommand from injecting rogue <b>/<i> tags
            e.preventDefault();
            handleRef.current.applyInlineStyle(prop);
            return;
          }
          if (e.key === 'Enter' && propsRef.current.onSplit) {
            e.preventDefault();
            handleRef.current.splitAtCaret();
            return;
          }
        }
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          insertPlainTextAtCaret('\n');
          if (elRef.current) {
            liveTextRef.current = getElementPlainText(elRef.current);
          }
        }
      }}
    />
  );
}
