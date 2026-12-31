import { Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ControlSidebar } from './components/ControlSidebar.tsx';
import { IntakeView } from './components/IntakeView.tsx';
import { PaperStage } from './components/PaperStage.tsx';
import { ShortcutsModal } from './components/ShortcutsModal.tsx';
import { TopBar } from './components/TopBar.tsx';
import {
  cleanHtmlToDocument,
  looksLikeHtml,
  parseMarkdownOrTextToDocument,
} from './lib/cleaner.ts';
import { parsePdfFileToDocument } from './lib/pdfImport.ts';
import { exportProjectFile, parseProjectFile } from './lib/projectFile.ts';
import {
  clearRecentDocs,
  countDocumentWords,
  deleteRecentDoc,
  loadRecentDocs,
  loadStyleSettings,
  saveRecentDoc,
  saveStyleSettings,
} from './lib/storage.ts';
import {
  applyInlineStyleToRange,
  applyLinkToRange,
  clearInlineStyleInRange,
  isRangeFullyStyled,
  remapRangesForTextEdit,
} from './lib/textRuns.ts';
import type { InlineStyleProp } from './lib/textRuns.ts';
import type {
  ContentBlock,
  DocumentMetadata,
  DocumentRecord,
  FontChoice,
  HighlightColor,
  HistorySnapshot,
  InsertBlockKind,
  ListBulletStyle,
  RecentDocEntry,
  StyleSettings,
  TextAlignment,
  TextHighlight,
  TextStyleMark,
  ToolMode,
} from './types.ts';

const MAX_HISTORY = 40;

interface ToastState {
  message: string;
  canUndo?: boolean;
}

function makeSnapshot(doc: DocumentRecord): HistorySnapshot {
  const clone = <T,>(value: T): T => {
    try {
      return structuredClone(value);
    } catch {
      return JSON.parse(JSON.stringify(value)) as T;
    }
  };
  return {
    metadata: clone(doc.metadata),
    blocks: clone(doc.blocks),
    highlights: clone(doc.highlights),
    textStyles: clone(doc.textStyles ?? []),
  };
}

function sanitizePdfBasename(title: string): string {
  const cleaned = String(title || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
  return cleaned || 'ampersand-document';
}

function findNaturalSplitOffset(sourceText: string): number {
  const mid = Math.floor(sourceText.length / 2);
  // Prefer blank line nearest the middle
  const blankMatches = Array.from(sourceText.matchAll(/\n[ \t]*\n/g));
  if (blankMatches.length > 0) {
    let bestPos = -1;
    let bestDist = Infinity;
    for (const m of blankMatches) {
      const pos = (m.index ?? 0) + m[0].length;
      if (pos > 0 && pos < sourceText.length) {
        const dist = Math.abs((m.index ?? 0) - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = pos;
        }
      }
    }
    if (bestPos > 0) return bestPos;
  }
  // Then single newline nearest the middle
  const nlMatches = Array.from(sourceText.matchAll(/\n/g));
  if (nlMatches.length > 0) {
    let bestPos = -1;
    let bestDist = Infinity;
    for (const m of nlMatches) {
      const pos = (m.index ?? 0) + 1;
      if (pos > 0 && pos < sourceText.length) {
        const dist = Math.abs((m.index ?? 0) - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = pos;
        }
      }
    }
    if (bestPos > 0) return bestPos;
  }
  // Then sentence boundary nearest the middle
  const sentenceMatches = Array.from(sourceText.matchAll(/[.!?]\s+/g));
  if (sentenceMatches.length > 0) {
    let bestPos = -1;
    let bestDist = Infinity;
    for (const m of sentenceMatches) {
      const pos = (m.index ?? 0) + m[0].length;
      if (pos > 0 && pos < sourceText.length) {
        const dist = Math.abs(pos - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestPos = pos;
        }
      }
    }
    if (bestPos > 0) return bestPos;
  }
  // Finally word boundary nearest the middle
  const leftSpace = sourceText.lastIndexOf(' ', mid);
  const rightSpace = sourceText.indexOf(' ', mid);
  if (leftSpace > 0 && rightSpace > 0) {
    return mid - leftSpace <= rightSpace - mid ? leftSpace + 1 : rightSpace + 1;
  }
  if (leftSpace > 0) return leftSpace + 1;
  if (rightSpace > 0) return rightSpace + 1;
  return sourceText.length;
}

function remapTargetRanges<T extends { blockId: string; itemIndex?: number; start: number; end: number; quote: string }>(
  items: T[],
  blockId: string,
  itemIndex: number | undefined,
  prevText: string,
  nextText: string
): T[] {
  if (prevText === nextText) return items;
  const others = items.filter((it) => it.blockId !== blockId || it.itemIndex !== itemIndex);
  const matching = items.filter((it) => it.blockId === blockId && it.itemIndex === itemIndex);
  if (matching.length === 0) return items;
  return [...others, ...remapRangesForTextEdit(prevText, nextText, matching)];
}

export default function App() {
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const docRef = useRef<DocumentRecord | null>(null);
  docRef.current = doc;
  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);
  const [settings, setSettings] = useState<StyleSettings>(() => loadStyleSettings());
  const [recentDocs, setRecentDocs] = useState<RecentDocEntry[]>(() => loadRecentDocs());
  const [toolMode, setToolMode] = useState<ToolMode>('delete');
  const [activeHighlightColor, setActiveHighlightColor] = useState<HighlightColor>('moss');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, canUndo = false) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, canUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, canUndo ? 4500 : 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const persistTimerRef = useRef<number | null>(null);
  const pendingPersistDocRef = useRef<DocumentRecord | null>(null);
  const settingsTimerRef = useRef<number | null>(null);

  // Debounce localStorage settings writes so sliders stay silky smooth
  useEffect(() => {
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      saveStyleSettings(settings);
      settingsTimerRef.current = null;
    }, 150);
    return () => {
      if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    };
  }, [settings]);

  // Keep @page letter margins and discrete page numbers in sync with the on-screen 8.5x11 sheet
  useEffect(() => {
    const rawMargin = Number.isFinite(settings.pageMarginIn) ? settings.pageMarginIn : 0.6;
    const safeMargin = Math.min(1.5, Math.max(0.25, rawMargin));
    const styleId = 'ampersand-print-page-style';
    let el = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
    }
    const pageNumCss =
      settings.pageNumberPlacement === 'header'
        ? `@top-right { content: counter(page) " / " counter(pages); font-family: "Geist Mono", ui-monospace, monospace; font-size: 8.5pt; color: #52606E; vertical-align: bottom; padding-bottom: 0.14in; }`
        : settings.pageNumberPlacement === 'footer'
          ? `@bottom-center { content: counter(page) " / " counter(pages); font-family: "Geist Mono", ui-monospace, monospace; font-size: 8.5pt; color: #52606E; vertical-align: top; padding-top: 0.14in; }`
          : '';
    el.textContent = `@page { size: letter; margin: ${safeMargin}in; ${pageNumCss} }`;
  }, [settings.pageMarginIn, settings.pageNumberPlacement]);

  const flushPersistDoc = useCallback((override?: DocumentRecord) => {
    if (persistTimerRef.current) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const toSave = override ?? pendingPersistDocRef.current;
    pendingPersistDocRef.current = null;
    if (toSave) {
      setRecentDocs(saveRecentDoc(toSave));
    }
  }, []);

  // Debounce localStorage serialization so typing, formatting, and spacing nudges stay instant
  const persistDocSnapshot = useCallback((next: DocumentRecord) => {
    pendingPersistDocRef.current = next;
    if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      const target = pendingPersistDocRef.current;
      pendingPersistDocRef.current = null;
      persistTimerRef.current = null;
      if (target) {
        setRecentDocs(saveRecentDoc(target));
      }
    }, 350);
  }, []);

  useEffect(() => {
    const onBeforeUnload = () => flushPersistDoc();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      flushPersistDoc();
    };
  }, [flushPersistDoc]);

  const openDocument = useCallback(
    (nextDoc: DocumentRecord, notice?: string) => {
      if (pendingPersistDocRef.current && pendingPersistDocRef.current.id !== nextDoc.id) {
        flushPersistDoc();
      }
      docRef.current = nextDoc;
      setDoc(nextDoc);
      setPast([]);
      setFuture([]);
      setError(null);
      setMobileControlsOpen(false);
      flushPersistDoc(nextDoc);
      if (notice) showToast(notice);
    },
    [flushPersistDoc, showToast]
  );

  const mutateDoc = useCallback(
    (updater: (current: DocumentRecord) => DocumentRecord, recordHistory = true) => {
      const current = docRef.current;
      if (!current) return;
      const nextRaw = updater(current);
      if (nextRaw === current) return;
      if (recordHistory) {
        const snap = makeSnapshot(current);
        setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
        setFuture([]);
      }
      const updated: DocumentRecord = {
        ...nextRaw,
        updatedAt: Date.now(),
      };
      docRef.current = updated;
      setDoc(updated);
      persistDocSnapshot(updated);
    },
    [persistDocSnapshot]
  );

  const handleUndo = useCallback(() => {
    const current = docRef.current;
    if (!current || past.length === 0) return;
    const previous = past[past.length - 1];
    const currentSnap = makeSnapshot(current);
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [currentSnap, ...prev.slice(0, MAX_HISTORY - 1)]);
    const restored: DocumentRecord = {
      ...current,
      metadata: previous.metadata,
      blocks: previous.blocks,
      highlights: previous.highlights,
      textStyles: previous.textStyles ?? [],
      updatedAt: Date.now(),
    };
    docRef.current = restored;
    setDoc(restored);
    persistDocSnapshot(restored);
    setToast(null);
  }, [past, persistDocSnapshot]);

  const handleRedo = useCallback(() => {
    const current = docRef.current;
    if (!current || future.length === 0) return;
    const nextSnap = future[0];
    const currentSnap = makeSnapshot(current);
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), currentSnap]);
    const restored: DocumentRecord = {
      ...current,
      metadata: nextSnap.metadata,
      blocks: nextSnap.blocks,
      highlights: nextSnap.highlights,
      textStyles: nextSnap.textStyles ?? [],
      updatedAt: Date.now(),
    };
    docRef.current = restored;
    setDoc(restored);
    persistDocSnapshot(restored);
  }, [future, persistDocSnapshot]);

  const handleRestoreAll = useCallback(() => {
    mutateDoc((current) => ({
      ...current,
      blocks: current.blocks.map((b) => (b.hidden ? { ...b, hidden: false } : b)),
    }));
    showToast('All removed sections restored.');
  }, [mutateDoc, showToast]);

  const handlePrint = useCallback(() => {
    if (!docRef.current) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.requestAnimationFrame(() => {
      const latest = docRef.current;
      if (!latest) return;
      flushPersistDoc(latest);
      const printTitle = sanitizePdfBasename(latest.metadata?.title ?? '');

      const desktopSavePdf = window.ampersandDesktop?.savePdf;
      if (desktopSavePdf) {
        void desktopSavePdf(printTitle)
          .then((res) => {
            if (res?.ok && !res.canceled) {
              showToast(`Saved ${res.filename || `${printTitle}.pdf`}.`);
            } else if (res && !res.ok) {
              showToast(res.error || 'Could not save PDF.');
            }
          })
          .catch(() => {
            showToast('Could not save PDF.');
          });
        return;
      }

      const previousTitle = document.title;
      document.title = printTitle;

      let restored = false;
      const restoreTitle = () => {
        if (restored) return;
        restored = true;
        document.title = previousTitle;
        window.removeEventListener('afterprint', restoreTitle);
      };
      window.addEventListener('afterprint', restoreTitle, { once: true });
      try {
        window.print();
      } catch {
        showToast('Unable to open the print dialog in this browser.');
      } finally {
        window.setTimeout(restoreTitle, 1000);
      }
    });
  }, [flushPersistDoc, showToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        if (doc) {
          e.preventDefault();
          handlePrint();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isTyping) {
        if (!doc) return;
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (!isTyping && doc && !shortcutsOpen && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '1') setToolMode('delete');
        else if (e.key === '2') setToolMode('edit');
        else if (e.key === '3') setToolMode('highlight');
        else if (e.key === '4') setToolMode('format');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, handlePrint, handleRedo, handleUndo, shortcutsOpen]);

  const handleFetchUrl = useCallback(
    async (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) return;
      const hasExplicitScheme =
        /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ||
        /^(javascript|vbscript|data|file|about|blob):/i.test(trimmed);
      const normalized = hasExplicitScheme ? trimmed : `https://${trimmed}`;

      try {
        const parsed = new URL(normalized);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          setError('Only http:// and https:// web addresses are supported.');
          return;
        }
      } catch {
        setError('Please enter a valid web address starting with https:// or http://.');
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const response = await fetch('/api/fetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: normalized }),
        });

        const payload = (await response.json().catch(() => ({}))) as {
          html?: string;
          finalUrl?: string;
          contentType?: string;
          error?: string;
        };

        if (!response.ok || !payload.html) {
          throw new Error(
            payload.error ||
              'Unable to fetch that web page. You can copy and paste the article content instead.'
          );
        }

        const isPlainText =
          payload.contentType === 'text/plain' || payload.contentType === 'text/markdown';

        const cleaned = isPlainText
          ? parseMarkdownOrTextToDocument(payload.html, 'auto')
          : cleanHtmlToDocument(payload.html, payload.finalUrl || normalized, 'url');

        openDocument(cleaned, 'Page cleaned locally.');
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch that page. Try pasting the HTML or text instead.'
        );
      } finally {
        setLoading(false);
      }
    },
    [openDocument]
  );

  const handleParsePaste = useCallback(
    (content: string, mode: 'auto' | 'html' | 'markdown' | 'text', title?: string) => {
      setError(null);
      const useHtml = mode === 'html' || (mode === 'auto' && looksLikeHtml(content));
      const parsed = useHtml
        ? cleanHtmlToDocument(content, '', 'html')
        : parseMarkdownOrTextToDocument(
            content,
            mode === 'auto' ? 'auto' : mode,
            title
          );

      if (title?.trim()) {
        parsed.metadata.title = title.trim();
      }
      openDocument(parsed, 'Content cleaned locally.');
    },
    [openDocument]
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      setError(null);
      const lowerName = file.name.toLowerCase();
      const isAmpersand = lowerName.endsWith('.ampersand');
      const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
      const maxBytes = isPdf ? 25 * 1024 * 1024 : 16 * 1024 * 1024;
      if (file.size > maxBytes) {
        setError(
          isPdf
            ? 'That PDF is larger than 25 MB. Try a smaller file or paste the text you need.'
            : 'That file is larger than 16 MB. Try a smaller file.'
        );
        return;
      }
      if (isAmpersand) {
        try {
          const text = await file.text();
          const { document: importedDoc, settings: importedSettings } = parseProjectFile(text);
          if (importedSettings) {
            setSettings((prev) => ({
              ...prev,
              ...importedSettings,
              fontSizePx:
                typeof importedSettings.fontSizePx === 'number' &&
                Number.isFinite(importedSettings.fontSizePx)
                  ? Math.min(24, Math.max(12, importedSettings.fontSizePx))
                  : prev.fontSizePx,
              pageMarginIn:
                typeof importedSettings.pageMarginIn === 'number' &&
                Number.isFinite(importedSettings.pageMarginIn)
                  ? Math.round(Math.min(1.5, Math.max(0.25, importedSettings.pageMarginIn)) * 100) / 100
                  : prev.pageMarginIn,
              pageNumberPlacement:
                importedSettings.pageNumberPlacement === 'header' ||
                importedSettings.pageNumberPlacement === 'footer' ||
                importedSettings.pageNumberPlacement === 'none'
                  ? importedSettings.pageNumberPlacement
                  : prev.pageNumberPlacement,
              imageScale:
                typeof importedSettings.imageScale === 'number' &&
                Number.isFinite(importedSettings.imageScale)
                  ? Math.min(100, Math.max(0, importedSettings.imageScale))
                  : prev.imageScale,
            }));
          }
          openDocument(importedDoc, `Opened ${file.name}`);
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not open that .ampersand file.'
          );
        }
        return;
      }
      if (isPdf) {
        setLoading(true);
        try {
          const parsed = await parsePdfFileToDocument(file);
          openDocument(parsed, `Loaded ${file.name}`);
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not read that PDF. Make sure it contains selectable text.'
          );
        } finally {
          setLoading(false);
        }
        return;
      }
      try {
        const text = await file.text();
        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
        if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
          const parsed = cleanHtmlToDocument(text, '', 'html');
          if (!parsed.metadata.title || parsed.metadata.title === 'Untitled Document') {
            parsed.metadata.title = baseTitle;
          }
          openDocument(parsed, `Loaded ${file.name}`);
        } else {
          const mode = lowerName.endsWith('.md') || lowerName.endsWith('.markdown') ? 'markdown' : 'auto';
          const parsed = parseMarkdownOrTextToDocument(text, mode, baseTitle);
          openDocument(parsed, `Loaded ${file.name}`);
        }
      } catch {
        setError('Could not read that file. Please select an .ampersand, .pdf, .html, .md, or .txt file.');
      }
    },
    [openDocument]
  );

  const handleRemoveBlock = useCallback(
    (blockId: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) => (b.id === blockId ? { ...b, hidden: true } : b)),
      }));
      showToast('Section removed.', true);
    },
    [mutateDoc, showToast]
  );

  const handleEditTitle = useCallback(
    (title: string) => {
      mutateDoc((current) => ({
        ...current,
        metadata: { ...current.metadata, title: title || 'Untitled Document' },
      }));
    },
    [mutateDoc]
  );

  const handleEditBlockText = useCallback(
    (blockId: string, nextText: string, itemIndex?: number) => {
      mutateDoc((current) => {
        const prevBlock = current.blocks.find((b) => b.id === blockId);
        let prevText = nextText;
        if (prevBlock) {
          if (prevBlock.type === 'heading' || prevBlock.type === 'paragraph' || prevBlock.type === 'blockquote') {
            prevText = prevBlock.text;
          } else if (prevBlock.type === 'list' && itemIndex !== undefined) {
            prevText = prevBlock.items[itemIndex] ?? nextText;
          }
        }
        const blocks = current.blocks.map((b) => {
          if (b.id !== blockId) return b;
          if (b.type === 'heading' || b.type === 'paragraph' || b.type === 'blockquote') {
            return { ...b, text: nextText };
          }
          if (b.type === 'list' && itemIndex !== undefined) {
            const nextItems = [...b.items];
            nextItems[itemIndex] = nextText;
            return { ...b, items: nextItems };
          }
          return b;
        });
        // Re-align highlights and inline styles via prefix/suffix diff so
        // duplicate words and edits inside styled spans never jump or disappear
        const highlights = remapTargetRanges(
          current.highlights,
          blockId,
          itemIndex,
          prevText,
          nextText
        );
        const textStyles = remapTargetRanges(
          current.textStyles ?? [],
          blockId,
          itemIndex,
          prevText,
          nextText
        );

        return { ...current, blocks, highlights, textStyles };
      });
    },
    [mutateDoc]
  );

  const handleEditBlockAttribution = useCallback(
    (blockId: string, attribution: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) =>
          b.id === blockId && b.type === 'blockquote'
            ? { ...b, attribution: attribution.replace(/^—\s*/, '') || undefined }
            : b
        ),
      }));
    },
    [mutateDoc]
  );

  const handleEditBlockCaption = useCallback(
    (blockId: string, caption: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) =>
          b.id === blockId && b.type === 'image' ? { ...b, caption } : b
        ),
      }));
    },
    [mutateDoc]
  );

  const handleEditTableCell = useCallback(
    (blockId: string, rowIdx: number, colIdx: number, value: string, isHeader: boolean) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) => {
          if (b.id !== blockId || b.type !== 'table') return b;
          if (isHeader) {
            const headers = [...b.headers];
            headers[colIdx] = value;
            return { ...b, headers };
          }
          const rows = b.rows.map((r, ri) =>
            ri === rowIdx ? r.map((c, ci) => (ci === colIdx ? value : c)) : r
          );
          return { ...b, rows };
        }),
      }));
    },
    [mutateDoc]
  );

  const handleAddHighlight = useCallback(
    (
      blockId: string,
      start: number,
      end: number,
      quote: string,
      color: HighlightColor,
      note: string,
      itemIndex?: number
    ) => {
      const id = `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const entry: TextHighlight = {
        id,
        blockId,
        itemIndex,
        start,
        end,
        color,
        quote,
        note,
      };
      mutateDoc((current) => ({
        ...current,
        highlights: [...current.highlights, entry],
      }));
      showToast(note ? 'Highlight and note saved.' : 'Highlight saved.');
    },
    [mutateDoc, showToast]
  );

  const handleUpdateHighlightNote = useCallback(
    (id: string, note: string) => {
      mutateDoc(
        (current) => ({
          ...current,
          highlights: current.highlights.map((h) => (h.id === id ? { ...h, note } : h)),
        }),
        false
      );
    },
    [mutateDoc]
  );

  const handleDeleteHighlight = useCallback(
    (id: string) => {
      mutateDoc((current) => ({
        ...current,
        highlights: current.highlights.filter((h) => h.id !== id),
      }));
      showToast('Highlight removed.');
    },
    [mutateDoc, showToast]
  );

  const handleJumpToHighlight = useCallback((hl: TextHighlight) => {
    const el = document.querySelector(`[data-hl-id="${hl.id}"]`) ||
      document.querySelector(`[data-block-id="${hl.blockId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setMobileControlsOpen(false);
  }, []);

  const handleUpdateMetadata = useCallback(
    (patch: Partial<DocumentMetadata>) => {
      mutateDoc(
        (current) => ({
          ...current,
          metadata: { ...current.metadata, ...patch },
        }),
        false
      );
    },
    [mutateDoc]
  );

  const handleUpdateSettings = useCallback((patch: Partial<StyleSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRemoveStructuralDivider = useCallback(
    (which: 'header' | 'title' | 'footer') => {
      mutateDoc((current) => ({
        ...current,
        metadata: {
          ...current.metadata,
          showHeaderDivider: which === 'header' ? false : current.metadata.showHeaderDivider,
          showTitleDivider: which === 'title' ? false : current.metadata.showTitleDivider,
          showFooterDivider: which === 'footer' ? false : current.metadata.showFooterDivider,
        },
      }));
      showToast('Line separator removed.', true);
    },
    [mutateDoc, showToast]
  );

  const handleSetBlockAlign = useCallback(
    (blockId: string, align: TextAlignment | undefined) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) => {
          if (b.id !== blockId) return b;
          if (
            b.type === 'heading' ||
            b.type === 'paragraph' ||
            b.type === 'blockquote' ||
            b.type === 'list' ||
            b.type === 'image'
          ) {
            return { ...b, align };
          }
          return b;
        }),
      }));
    },
    [mutateDoc]
  );

  const handleSetImageCaptionAlign = useCallback(
    (blockId: string, captionAlign: TextAlignment | undefined) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) =>
          b.id === blockId && b.type === 'image' ? { ...b, captionAlign } : b
        ),
      }));
    },
    [mutateDoc]
  );

  const handleSetBlockFont = useCallback(
    (blockId: string, font: FontChoice | undefined) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) => {
          if (b.id !== blockId) return b;
          if (
            b.type === 'heading' ||
            b.type === 'paragraph' ||
            b.type === 'blockquote' ||
            b.type === 'list' ||
            b.type === 'table'
          ) {
            return { ...b, font };
          }
          return b;
        }),
      }));
    },
    [mutateDoc]
  );

  const handleToggleBlockBold = useCallback(
    (blockId: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b): ContentBlock => {
          if (b.id !== blockId) return b;
          if (
            b.type === 'heading' ||
            b.type === 'paragraph' ||
            b.type === 'blockquote' ||
            b.type === 'list' ||
            b.type === 'table'
          ) {
            const currentBold = b.bold ?? (b.type === 'heading');
            return { ...b, bold: !currentBold };
          }
          return b;
        }),
      }));
    },
    [mutateDoc]
  );

  const handleToggleBlockItalic = useCallback(
    (blockId: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b): ContentBlock => {
          if (b.id !== blockId) return b;
          if (
            b.type === 'heading' ||
            b.type === 'paragraph' ||
            b.type === 'blockquote' ||
            b.type === 'list' ||
            b.type === 'table'
          ) {
            const currentItalic = b.italic ?? (b.type === 'blockquote');
            return { ...b, italic: !currentItalic };
          }
          return b;
        }),
      }));
    },
    [mutateDoc]
  );

  const handleToggleInlineStyle = useCallback(
    (
      blockId: string,
      start: number,
      end: number,
      prop: InlineStyleProp,
      itemIndex?: number,
      liveText?: string
    ) => {
      mutateDoc((current) => {
        let nextBlocks = current.blocks;
        const target = current.blocks.find((b) => b.id === blockId);
        if (!target) return current;
        if (
          target.type !== 'heading' &&
          target.type !== 'paragraph' &&
          target.type !== 'blockquote' &&
          target.type !== 'list'
        ) {
          return current;
        }

        let prevText = '';
        let text = '';
        if (target.type === 'list') {
          if (itemIndex === undefined || target.items[itemIndex] === undefined) return current;
          prevText = target.items[itemIndex];
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) => {
              if (b.id !== blockId || b.type !== 'list') return b;
              const items = [...b.items];
              items[itemIndex] = liveText;
              return { ...b, items };
            });
          }
        } else {
          prevText = target.text;
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId &&
              (b.type === 'heading' || b.type === 'paragraph' || b.type === 'blockquote')
                ? { ...b, text: liveText }
                : b
            );
          }
        }

        // Remap existing marks & highlights first when liveText differs from saved text
        const remappedHighlights = remapTargetRanges(
          current.highlights,
          blockId,
          itemIndex,
          prevText,
          text
        );
        const remappedStyles = remapTargetRanges(
          current.textStyles ?? [],
          blockId,
          itemIndex,
          prevText,
          text
        );

        const resolvedHeadingFont: FontChoice =
          settings.headingFont === 'match' ? settings.fontFamily : settings.headingFont;
        const effectiveFont: FontChoice =
          target.font ?? (target.type === 'heading' ? resolvedHeadingFont : settings.fontFamily);
        const baseBold = target.bold ?? target.type === 'heading';
        const baseItalic = target.italic ?? target.type === 'blockquote';
        const baseMono = effectiveFont === 'mono';
        const baseVal =
          prop === 'bold' ? baseBold : prop === 'italic' ? baseItalic : baseMono;

        const sameMarks = remappedStyles.filter(
          (m) => m.blockId === blockId && m.itemIndex === itemIndex
        );
        const alreadyAll = isRangeFullyStyled(sameMarks, start, end, prop, baseVal);
        const nextStyles = applyInlineStyleToRange(
          remappedStyles,
          blockId,
          itemIndex,
          text,
          start,
          end,
          prop,
          !alreadyAll,
          baseBold,
          baseItalic,
          baseMono
        );

        return {
          ...current,
          blocks: nextBlocks,
          highlights: remappedHighlights,
          textStyles: nextStyles,
        };
      });
    },
    [mutateDoc, settings.fontFamily, settings.headingFont]
  );

  const handleSetInlineLink = useCallback(
    (
      blockId: string,
      start: number,
      end: number,
      url: string | null,
      itemIndex?: number,
      liveText?: string
    ) => {
      mutateDoc((current) => {
        const target = current.blocks.find((b) => b.id === blockId);
        if (
          !target ||
          (target.type !== 'heading' &&
            target.type !== 'paragraph' &&
            target.type !== 'blockquote' &&
            target.type !== 'list')
        ) {
          return current;
        }
        let prevText = '';
        let text = '';
        let nextBlocks = current.blocks;
        if (target.type === 'list') {
          if (itemIndex === undefined) return current;
          prevText = target.items[itemIndex] ?? '';
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId && b.type === 'list'
                ? { ...b, items: b.items.map((it, i) => (i === itemIndex ? liveText : it)) }
                : b
            );
          }
        } else {
          prevText = target.text;
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId &&
              (b.type === 'heading' || b.type === 'paragraph' || b.type === 'blockquote')
                ? { ...b, text: liveText }
                : b
            );
          }
        }

        const remappedHighlights = remapTargetRanges(
          current.highlights,
          blockId,
          itemIndex,
          prevText,
          text
        );
        const remappedStyles = remapTargetRanges(
          current.textStyles ?? [],
          blockId,
          itemIndex,
          prevText,
          text
        );

        const resolvedHeadingFont: FontChoice =
          settings.headingFont === 'match' ? settings.fontFamily : settings.headingFont;
        const effectiveFont: FontChoice =
          target.font ?? (target.type === 'heading' ? resolvedHeadingFont : settings.fontFamily);
        const baseBold = target.bold ?? target.type === 'heading';
        const baseItalic = target.italic ?? target.type === 'blockquote';
        const baseMono = effectiveFont === 'mono';

        const nextStyles = applyLinkToRange(
          remappedStyles,
          blockId,
          itemIndex,
          text,
          start,
          end,
          url,
          baseBold,
          baseItalic,
          baseMono
        );

        return {
          ...current,
          blocks: nextBlocks,
          highlights: remappedHighlights,
          textStyles: nextStyles,
        };
      });
      showToast(url ? 'Link applied.' : 'Link removed.', true);
    },
    [mutateDoc, settings.fontFamily, settings.headingFont, showToast]
  );

  const handleClearInlineStyle = useCallback(
    (blockId: string, start: number, end: number, itemIndex?: number, liveText?: string) => {
      mutateDoc((current) => {
        const target = current.blocks.find((b) => b.id === blockId);
        if (!target) return current;
        let prevText = '';
        let text = '';
        let nextBlocks = current.blocks;
        if (target.type === 'list') {
          if (itemIndex === undefined) return current;
          prevText = target.items[itemIndex] ?? '';
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId && b.type === 'list'
                ? { ...b, items: b.items.map((it, i) => (i === itemIndex ? liveText : it)) }
                : b
            );
          }
        } else if (
          target.type === 'heading' ||
          target.type === 'paragraph' ||
          target.type === 'blockquote'
        ) {
          prevText = target.text;
          text = liveText !== undefined ? liveText : prevText;
          if (liveText !== undefined && liveText !== prevText) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId &&
              (b.type === 'heading' || b.type === 'paragraph' || b.type === 'blockquote')
                ? { ...b, text: liveText }
                : b
            );
          }
        } else {
          return current;
        }
        const remappedHighlights = remapTargetRanges(
          current.highlights,
          blockId,
          itemIndex,
          prevText,
          text
        );
        const remappedStyles = remapTargetRanges(
          current.textStyles ?? [],
          blockId,
          itemIndex,
          prevText,
          text
        );
        const nextStyles = clearInlineStyleInRange(
          remappedStyles,
          blockId,
          itemIndex,
          text,
          start,
          end
        );
        return {
          ...current,
          blocks: nextBlocks,
          highlights: remappedHighlights,
          textStyles: nextStyles,
        };
      });
      showToast('Inline formatting cleared.', true);
    },
    [mutateDoc, showToast]
  );

  const handleToggleBlockQuote = useCallback(
    (blockId: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b): ContentBlock => {
          if (b.id !== blockId) return b;
          if (b.type === 'paragraph') {
            return {
              id: b.id,
              type: 'blockquote',
              text: b.text,
              font: b.font,
              bold: b.bold,
              italic: b.italic,
              align: b.align,
              columnGroup: b.columnGroup,
              hidden: b.hidden,
            };
          }
          if (b.type === 'blockquote') {
            return {
              id: b.id,
              type: 'paragraph',
              text: b.text,
              font: b.font,
              bold: b.bold,
              italic: b.italic,
              align: b.align,
              columnGroup: b.columnGroup,
              hidden: b.hidden,
            };
          }
          if (b.type === 'list') {
            return { ...b, quoteStyle: !b.quoteStyle };
          }
          return b;
        }),
      }));
      showToast('Quote style updated.', true);
    },
    [mutateDoc, showToast]
  );

  const handleSetBlockHeading = useCallback(
    (blockId: string, level: 2 | 3 | null) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b): ContentBlock => {
          if (b.id !== blockId) return b;
          if (level === null) {
            if (b.type === 'heading') {
              return {
                id: b.id,
                type: 'paragraph',
                text: b.text,
                font: b.font,
                italic: b.italic,
                align: b.align,
                columnGroup: b.columnGroup,
                hidden: b.hidden,
              };
            }
            return b;
          }
          if (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'heading') {
            return {
              id: b.id,
              type: 'heading',
              level,
              text: b.text,
              font: b.font,
              italic: b.type === 'heading' ? b.italic : undefined,
              align: b.align,
              columnGroup: b.columnGroup,
              hidden: b.hidden,
            };
          }
          return b;
        }),
      }));
      showToast(
        level === 2
          ? 'Formatted as heading.'
          : level === 3
            ? 'Formatted as subheading.'
            : 'Converted back to body text.',
        true
      );
    },
    [mutateDoc, showToast]
  );

  const handleReorderBlock = useCallback(
    (draggedId: string, targetId: string, position: 'before' | 'after') => {
      if (!draggedId || !targetId || draggedId === targetId) return;
      mutateDoc((current) => {
        const fromIdx = current.blocks.findIndex((b) => b.id === draggedId);
        const targetIdx = current.blocks.findIndex((b) => b.id === targetId);
        if (fromIdx === -1 || targetIdx === -1 || fromIdx === targetIdx) return current;

        const nextBlocks = [...current.blocks];
        const [item] = nextBlocks.splice(fromIdx, 1);
        const adjustedTargetIdx = nextBlocks.findIndex((b) => b.id === targetId);
        if (adjustedTargetIdx === -1) return current;
        const insertAt = position === 'before' ? adjustedTargetIdx : adjustedTargetIdx + 1;
        if (insertAt === fromIdx) return current;
        nextBlocks.splice(insertAt, 0, item);
        // Detach orphaned columnGroup tags if moving broke an adjacent pair
        const cleaned = nextBlocks.map((b, idx) => {
          if (!('columnGroup' in b) || !b.columnGroup) return b;
          const prev = nextBlocks[idx - 1];
          const next = nextBlocks[idx + 1];
          const matchesPrev = prev && 'columnGroup' in prev && prev.columnGroup === b.columnGroup;
          const matchesNext = next && 'columnGroup' in next && next.columnGroup === b.columnGroup;
          if (!matchesPrev && !matchesNext) {
            return { ...b, columnGroup: undefined };
          }
          return b;
        });
        return { ...current, blocks: cleaned };
      });
      showToast('Section moved.', true);
    },
    [mutateDoc, showToast]
  );

  const handleBatchListFormat = useCallback(
    (blockIds: string[], format: 'none' | 'bullet' | 'numbered') => {
      if (blockIds.length === 0) return;
      const selectedSet = new Set(blockIds);

      mutateDoc((current) => {
        const eligibleCount = current.blocks.filter(
          (b) =>
            !b.hidden &&
            selectedSet.has(b.id) &&
            (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list')
        ).length;
        if (eligibleCount === 0) return current;

        if (format === 'none') {
          const nextBlocks: ContentBlock[] = [];
          let nextHighlights = [...current.highlights];
          let nextStyles = [...(current.textStyles ?? [])];

          for (const b of current.blocks) {
            if (!selectedSet.has(b.id) || b.hidden || b.type !== 'list') {
              nextBlocks.push(b);
              continue;
            }
            const items = b.items.length > 0 ? b.items : [''];
            const created = items.map((text, idx): ContentBlock => ({
              id:
                idx === 0
                  ? b.id
                  : `p-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              type: 'paragraph',
              text,
              font: b.font,
              bold: b.bold,
              italic: b.italic,
              align: b.align,
              hidden: b.hidden,
            }));
            nextBlocks.push(...created);
            nextHighlights = nextHighlights.map((hl) => {
              if (hl.blockId !== b.id) return hl;
              const itemIdx = hl.itemIndex ?? 0;
              const targetBlock = created[itemIdx] ?? created[0];
              return { ...hl, blockId: targetBlock.id, itemIndex: undefined };
            });
            nextStyles = nextStyles.map((m) => {
              if (m.blockId !== b.id) return m;
              const itemIdx = m.itemIndex ?? 0;
              const targetBlock = created[itemIdx] ?? created[0];
              return { ...m, blockId: targetBlock.id, itemIndex: undefined };
            });
          }

          return { ...current, blocks: nextBlocks, highlights: nextHighlights, textStyles: nextStyles };
        }

        const ordered = format === 'numbered';
        type EligibleBlock = Extract<ContentBlock, { type: 'paragraph' | 'blockquote' | 'list' }>;
        type Run = {
          mergedListId: string;
          sources: EligibleBlock[];
          hiddenBetween: ContentBlock[];
          startNumber: number;
        };

        const runs: Run[] = [];
        let currentRun: Run | null = null;
        let pendingHidden: ContentBlock[] = [];
        let runningCount = 1;

        const finalizeRun = (run: Run) => {
          const count = run.sources.reduce((acc, s) => {
            if (s.type === 'list') return acc + s.items.length;
            const parts = s.text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
            return acc + (parts.length > 0 ? parts.length : 1);
          }, 0);
          runningCount += count;
        };

        for (const b of current.blocks) {
          if (b.hidden) {
            if (currentRun) pendingHidden.push(b);
            continue;
          }
          const isSelectedEligible =
            selectedSet.has(b.id) &&
            (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list');
          if (isSelectedEligible) {
            if (!currentRun) {
              currentRun = {
                mergedListId: b.id,
                sources: [b],
                hiddenBetween: [],
                startNumber: runningCount,
              };
              runs.push(currentRun);
              pendingHidden = [];
            } else {
              if (pendingHidden.length > 0) {
                currentRun.hiddenBetween.push(...pendingHidden);
                pendingHidden = [];
              }
              currentRun.sources.push(b);
            }
          } else if (currentRun) {
            finalizeRun(currentRun);
            currentRun = null;
            pendingHidden = [];
          }
        }
        if (currentRun) finalizeRun(currentRun);

        const runByFirstId = new Map<string, Run>();
        const absorbedIds = new Set<string>();
        const deferredHiddenIds = new Set<string>();
        for (const run of runs) {
          runByFirstId.set(run.mergedListId, run);
          for (let i = 1; i < run.sources.length; i++) {
            absorbedIds.add(run.sources[i].id);
          }
          for (const h of run.hiddenBetween) {
            deferredHiddenIds.add(h.id);
          }
        }

        const nextBlocks: ContentBlock[] = [];
        let nextHighlights = [...current.highlights];
        let nextStyles = [...(current.textStyles ?? [])];

        for (const b of current.blocks) {
          if (absorbedIds.has(b.id) || deferredHiddenIds.has(b.id)) continue;
          const run = runByFirstId.get(b.id);
          if (!run) {
            nextBlocks.push(b);
            continue;
          }

          const mergedItems: string[] = [];
          const hlRemap = new Map<string, { baseIndex: number; itemCount: number }>();

          for (const src of run.sources) {
            const baseIndex = mergedItems.length;
            if (src.type === 'list') {
              mergedItems.push(...src.items);
              hlRemap.set(src.id, { baseIndex, itemCount: src.items.length });
            } else {
              const parts = src.text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
              const items = parts.length > 0 ? parts : [src.text];
              mergedItems.push(...items);
              hlRemap.set(src.id, { baseIndex, itemCount: items.length });
            }
          }

          const first = run.sources[0];
          const allQuoted = run.sources.every(
            (s) => s.type === 'blockquote' || (s.type === 'list' && Boolean(s.quoteStyle))
          );

          nextBlocks.push({
            id: first.id,
            type: 'list',
            ordered,
            start: ordered && run.startNumber > 1 ? run.startNumber : undefined,
            items: mergedItems,
            font: first.font,
            bold: first.bold,
            italic: first.italic,
            align: first.align,
            quoteStyle: allQuoted ? true : undefined,
            bulletStyle: !ordered && first.type === 'list' ? first.bulletStyle : undefined,
            bulletCode: !ordered && first.type === 'list' ? first.bulletCode : undefined,
            hidden: first.hidden,
          });

          if (run.hiddenBetween.length > 0) {
            nextBlocks.push(...run.hiddenBetween);
          }

          nextHighlights = nextHighlights
            .map((hl) => {
              const info = hlRemap.get(hl.blockId);
              if (!info) return hl;
              if (hl.itemIndex === undefined && info.itemCount > 1) return null;
              return {
                ...hl,
                blockId: first.id,
                itemIndex: info.baseIndex + (hl.itemIndex ?? 0),
              };
            })
            .filter((h): h is TextHighlight => h !== null);

          nextStyles = nextStyles
            .map((m) => {
              const info = hlRemap.get(m.blockId);
              if (!info) return m;
              if (m.itemIndex === undefined && info.itemCount > 1) return null;
              return {
                ...m,
                blockId: first.id,
                itemIndex: info.baseIndex + (m.itemIndex ?? 0),
              };
            })
            .filter((m): m is TextStyleMark => m !== null);
        }

        return { ...current, blocks: nextBlocks, highlights: nextHighlights, textStyles: nextStyles };
      });

      const count = blockIds.length;
      showToast(
        format === 'none'
          ? count > 1
            ? 'Converted selected lists to paragraphs.'
            : 'Converted list to paragraphs.'
          : format === 'numbered'
            ? count > 1
              ? `Numbered ${count} selected blocks in sequence.`
              : 'Formatted as numbered list.'
            : count > 1
              ? `Formatted ${count} selected blocks as a bullet list.`
              : 'Formatted as bullet list.',
        true
      );
    },
    [mutateDoc, showToast]
  );

  const handleSetBlockListFormat = useCallback(
    (blockId: string, format: 'none' | 'bullet' | 'numbered') => {
      handleBatchListFormat([blockId], format);
    },
    [handleBatchListFormat]
  );

  const handleSplitBlock = useCallback(
    (blockId: string, splitOffset?: number, liveText?: string) => {
      mutateDoc((current) => {
        const idx = current.blocks.findIndex((b) => b.id === blockId);
        if (idx === -1) return current;
        const target = current.blocks[idx];
        if (
          target.type !== 'paragraph' &&
          target.type !== 'blockquote' &&
          target.type !== 'heading'
        ) {
          return current;
        }

        const sourceText = liveText !== undefined ? liveText : target.text;
        const makeId = (prefix: string, n: number) =>
          `${prefix}-${Date.now().toString(36)}-${n}-${Math.random().toString(36).slice(2, 6)}`;

        let parts: string[] = [];
        let exactRanges: Array<{ start: number; end: number }> | null = null;

        if (typeof splitOffset === 'number') {
          const safeOffset = Math.max(0, Math.min(sourceText.length, splitOffset));
          parts = [sourceText.slice(0, safeOffset), sourceText.slice(safeOffset)];
          exactRanges = [
            { start: 0, end: safeOffset },
            { start: safeOffset, end: sourceText.length },
          ];
        } else if (/\n\s*\n/.test(sourceText)) {
          parts = sourceText.split(/\n[ \t]*\n/).filter((p) => p.length > 0);
          if (parts.length < 2) parts = [sourceText, ''];
        } else if (sourceText.includes('\n')) {
          parts = sourceText.split('\n');
          if (parts.length < 2) parts = [sourceText, ''];
        } else {
          // Split at the sentence boundary nearest the middle, or word boundary if single sentence
          const mid = Math.floor(sourceText.length / 2);
          const sentenceMatches = Array.from(sourceText.matchAll(/[.!?]\s+/g));
          let cut = -1;
          if (sentenceMatches.length > 0) {
            let bestDist = Infinity;
            for (const m of sentenceMatches) {
              const pos = (m.index ?? 0) + m[0].length;
              if (pos <= 0 || pos >= sourceText.length) continue;
              const dist = Math.abs(pos - mid);
              if (dist < bestDist) {
                bestDist = dist;
                cut = pos;
              }
            }
          }
          if (cut === -1) {
            const leftSpace = sourceText.lastIndexOf(' ', mid);
            const rightSpace = sourceText.indexOf(' ', mid);
            if (leftSpace > 0 && rightSpace > 0) {
              cut = mid - leftSpace <= rightSpace - mid ? leftSpace + 1 : rightSpace + 1;
            } else if (leftSpace > 0) {
              cut = leftSpace + 1;
            } else if (rightSpace > 0) {
              cut = rightSpace + 1;
            }
          }
          if (cut > 0 && cut < sourceText.length) {
            parts = [sourceText.slice(0, cut), sourceText.slice(cut)];
            exactRanges = [
              { start: 0, end: cut },
              { start: cut, end: sourceText.length },
            ];
          } else {
            parts = [sourceText, ''];
            exactRanges = [
              { start: 0, end: sourceText.length },
              { start: sourceText.length, end: sourceText.length },
            ];
          }
        }

        const prefix = target.type === 'blockquote' ? 'q' : target.type === 'heading' ? 'h' : 'p';
        const created: ContentBlock[] = parts.map((text, pIdx): ContentBlock => {
          const id = pIdx === 0 ? target.id : makeId(prefix, pIdx);
          if (target.type === 'blockquote') {
            return {
              id,
              type: 'blockquote',
              text,
              attribution: pIdx === parts.length - 1 ? target.attribution : undefined,
              font: target.font,
              bold: target.bold,
              italic: target.italic,
              align: target.align,
              hidden: target.hidden,
            };
          }
          if (target.type === 'heading') {
            if (pIdx === 0) {
              return { ...target, id, text };
            }
            return {
              id,
              type: 'paragraph',
              text,
              font: target.font,
              bold: target.bold,
              italic: target.italic,
              align: target.align,
              hidden: target.hidden,
            };
          }
          return {
            id,
            type: 'paragraph',
            text,
            font: target.font,
            bold: target.bold,
            italic: target.italic,
            align: target.align,
            hidden: target.hidden,
          };
        });

        const prevText = target.text;
        const baseHighlights = remapTargetRanges(
          current.highlights,
          target.id,
          undefined,
          prevText,
          sourceText
        );
        const baseStyles = remapTargetRanges(
          current.textStyles ?? [],
          target.id,
          undefined,
          prevText,
          sourceText
        );

        const nextBlocks = [...current.blocks];
        nextBlocks.splice(idx, 1, ...created);

        const nextHighlights = baseHighlights
          .map((hl) => {
            if (hl.blockId !== target.id || hl.itemIndex !== undefined) return hl;
            if (exactRanges) {
              for (let i = 0; i < exactRanges.length; i++) {
                const r = exactRanges[i];
                if (hl.start >= r.start && hl.end <= r.end) {
                  return {
                    ...hl,
                    blockId: created[i].id,
                    start: hl.start - r.start,
                    end: hl.end - r.start,
                  };
                }
              }
              return null;
            }
            for (let i = 0; i < parts.length; i++) {
              const found = parts[i].indexOf(hl.quote);
              if (found >= 0) {
                return {
                  ...hl,
                  blockId: created[i].id,
                  start: found,
                  end: found + hl.quote.length,
                };
              }
            }
            return null;
          })
          .filter((h): h is TextHighlight => h !== null);

        const nextStyles: TextStyleMark[] = [];
        for (const m of baseStyles) {
          if (m.blockId !== target.id || m.itemIndex !== undefined) {
            nextStyles.push(m);
            continue;
          }
          if (exactRanges) {
            for (let i = 0; i < exactRanges.length; i++) {
              const r = exactRanges[i];
              const overlapStart = Math.max(m.start, r.start);
              const overlapEnd = Math.min(m.end, r.end);
              if (overlapEnd > overlapStart) {
                const s = overlapStart - r.start;
                const e = overlapEnd - r.start;
                nextStyles.push({
                  ...m,
                  id: i === 0 ? m.id : makeId('ts', i),
                  blockId: created[i].id,
                  start: s,
                  end: e,
                  quote: parts[i].slice(s, e),
                });
              }
            }
          } else {
            for (let i = 0; i < parts.length; i++) {
              const found = parts[i].indexOf(m.quote);
              if (found >= 0) {
                nextStyles.push({
                  ...m,
                  blockId: created[i].id,
                  start: found,
                  end: found + m.quote.length,
                });
                break;
              }
            }
          }
        }

        return { ...current, blocks: nextBlocks, highlights: nextHighlights, textStyles: nextStyles };
      });
      showToast('Split into separate text boxes.', true);
    },
    [mutateDoc, showToast]
  );

  const handleSplitIntoColumns = useCallback(
    (blockId: string, splitOffset?: number, liveText?: string) => {
      mutateDoc((current) => {
        const idx = current.blocks.findIndex((b) => b.id === blockId);
        if (idx === -1) return current;
        const target = current.blocks[idx];
        if (
          target.type !== 'paragraph' &&
          target.type !== 'blockquote' &&
          target.type !== 'heading'
        ) {
          return current;
        }
        // If already paired in a column group, unstack cleanly instead
        if (target.columnGroup) {
          const group = target.columnGroup;
          return {
            ...current,
            blocks: current.blocks.map((b) =>
              'columnGroup' in b && b.columnGroup === group
                ? { ...b, columnGroup: undefined }
                : b
            ),
          };
        }

        const prevText = target.text;
        const sourceText = liveText !== undefined ? liveText : prevText;
        const rawCut =
          typeof splitOffset === 'number'
            ? Math.max(0, Math.min(sourceText.length, splitOffset))
            : findNaturalSplitOffset(sourceText);

        const leftRaw = sourceText.slice(0, rawCut);
        const rightRaw = sourceText.slice(rawCut);
        const leftText = leftRaw.replace(/[ \t\n]+$/, '');
        const leadingTrim = rightRaw.length - rightRaw.replace(/^[ \t\n]+/, '').length;
        const rightText = rightRaw.slice(leadingTrim);
        const rightStart = rawCut + leadingTrim;

        const makeId = (prefix: string) =>
          `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const groupId = makeId('col');
        const rightId = makeId(target.type === 'blockquote' ? 'q' : target.type === 'heading' ? 'h' : 'p');

        const leftBlock: ContentBlock = {
          ...target,
          text: leftText,
          columnGroup: groupId,
        };
        const rightBlock: ContentBlock =
          target.type === 'blockquote'
            ? {
                id: rightId,
                type: 'blockquote',
                text: rightText,
                attribution: target.attribution,
                font: target.font,
                bold: target.bold,
                italic: target.italic,
                align: target.align,
                columnGroup: groupId,
                hidden: target.hidden,
              }
            : target.type === 'heading'
              ? {
                  id: rightId,
                  type: 'paragraph',
                  text: rightText,
                  font: target.font,
                  bold: target.bold,
                  italic: target.italic,
                  align: target.align,
                  columnGroup: groupId,
                  hidden: target.hidden,
                }
              : {
                  id: rightId,
                  type: 'paragraph',
                  text: rightText,
                  font: target.font,
                  bold: target.bold,
                  italic: target.italic,
                  align: target.align,
                  columnGroup: groupId,
                  hidden: target.hidden,
                };

        if (target.type === 'blockquote' && target.attribution) {
          (leftBlock as typeof target).attribution = undefined;
        }

        const baseHighlights = remapTargetRanges(
          current.highlights,
          target.id,
          undefined,
          prevText,
          sourceText
        );
        const baseStyles = remapTargetRanges(
          current.textStyles ?? [],
          target.id,
          undefined,
          prevText,
          sourceText
        );

        const nextBlocks = [...current.blocks];
        nextBlocks.splice(idx, 1, leftBlock, rightBlock);

        const sliceRanges = [
          { id: leftBlock.id, start: 0, end: leftText.length, text: leftText },
          { id: rightBlock.id, start: rightStart, end: sourceText.length, text: rightText },
        ];

        const nextHighlights = baseHighlights
          .map((hl) => {
            if (hl.blockId !== target.id || hl.itemIndex !== undefined) return hl;
            for (const r of sliceRanges) {
              if (hl.start >= r.start && hl.end <= r.end) {
                return {
                  ...hl,
                  blockId: r.id,
                  start: hl.start - r.start,
                  end: hl.end - r.start,
                };
              }
            }
            return null;
          })
          .filter((h): h is TextHighlight => h !== null);

        const nextStyles: TextStyleMark[] = [];
        for (const m of baseStyles) {
          if (m.blockId !== target.id || m.itemIndex !== undefined) {
            nextStyles.push(m);
            continue;
          }
          sliceRanges.forEach((r, rIdx) => {
            const overlapStart = Math.max(m.start, r.start);
            const overlapEnd = Math.min(m.end, r.end);
            if (overlapEnd > overlapStart) {
              const s = overlapStart - r.start;
              const e = overlapEnd - r.start;
              nextStyles.push({
                ...m,
                id: rIdx === 0 ? m.id : makeId('ts'),
                blockId: r.id,
                start: s,
                end: e,
                quote: r.text.slice(s, e),
              });
            }
          });
        }

        return { ...current, blocks: nextBlocks, highlights: nextHighlights, textStyles: nextStyles };
      });
      showToast('Split into two columns.', true);
    },
    [mutateDoc, showToast]
  );

  const handleUnstackColumns = useCallback(
    (columnGroup: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) =>
          'columnGroup' in b && b.columnGroup === columnGroup
            ? { ...b, columnGroup: undefined }
            : b
        ),
      }));
      showToast('Columns stacked into full-width boxes.', true);
    },
    [mutateDoc, showToast]
  );

  const handleSetListBullet = useCallback(
    (blockId: string, bulletStyle: ListBulletStyle | undefined, bulletCode?: string) => {
      mutateDoc(
        (current) => ({
          ...current,
          blocks: current.blocks.map((b) =>
            b.id === blockId && b.type === 'list'
              ? {
                  ...b,
                  bulletStyle,
                  bulletCode: bulletCode !== undefined ? bulletCode : b.bulletCode,
                }
              : b
          ),
        }),
        false
      );
    },
    [mutateDoc]
  );

  const handleInsertDivider = useCallback(
    (targetBlockId: string, position: 'before' | 'after') => {
      const divider: ContentBlock = {
        id: `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'divider',
      };
      mutateDoc((current) => {
        const idx = current.blocks.findIndex((b) => b.id === targetBlockId);
        if (idx === -1) return { ...current, blocks: [...current.blocks, divider] };
        const insertAt = position === 'before' ? idx : idx + 1;
        const nextBlocks = [...current.blocks];
        nextBlocks.splice(insertAt, 0, divider);
        return { ...current, blocks: nextBlocks };
      });
      showToast('Line separator added.', true);
    },
    [mutateDoc, showToast]
  );

  const handleAppendDivider = useCallback(() => {
    const divider: ContentBlock = {
      id: `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'divider',
    };
    mutateDoc((current) => ({
      ...current,
      blocks: [...current.blocks, divider],
    }));
    showToast('Line separator added at end.', true);
  }, [mutateDoc, showToast]);

  const handleSetBlockSpacing = useCallback(
    (blockId: string, patch: { fontSizeScale?: number; spaceAfterPx?: number }) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) => {
          if (b.id !== blockId || b.type === 'divider' || b.type === 'pageBreak') return b;
          const nextScale =
            'fontSizeScale' in patch
              ? patch.fontSizeScale === undefined
                ? undefined
                : Math.round(Math.min(1.8, Math.max(0.75, patch.fontSizeScale)) * 100) / 100
              : b.fontSizeScale;
          const nextSpace =
            'spaceAfterPx' in patch
              ? patch.spaceAfterPx === undefined
                ? undefined
                : Math.round(Math.min(64, Math.max(0, patch.spaceAfterPx)))
              : b.spaceAfterPx;
          return {
            ...b,
            fontSizeScale: nextScale === 1 ? undefined : nextScale,
            spaceAfterPx: nextSpace,
          };
        }),
      }));
    },
    [mutateDoc]
  );

  const handleEditCode = useCallback(
    (blockId: string, code: string) => {
      mutateDoc((current) => ({
        ...current,
        blocks: current.blocks.map((b) =>
          b.id === blockId && b.type === 'code' ? { ...b, code } : b
        ),
      }));
    },
    [mutateDoc]
  );

  const handleInsertBlock = useCallback(
    (kind: InsertBlockKind, afterBlockId?: string) => {
      const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      let block: ContentBlock;
      let label = 'Block added.';
      switch (kind) {
        case 'heading2':
          block = { id: `h-${uid}`, type: 'heading', level: 2, text: 'Section Heading' };
          label = 'Heading added.';
          break;
        case 'heading3':
          block = { id: `h-${uid}`, type: 'heading', level: 3, text: 'Subheading' };
          label = 'Subheading added.';
          break;
        case 'blockquote':
          block = { id: `q-${uid}`, type: 'blockquote', text: 'Quoted passage…' };
          label = 'Quote added.';
          break;
        case 'list':
          block = { id: `l-${uid}`, type: 'list', ordered: false, items: ['List item'] };
          label = 'List added.';
          break;
        case 'code':
          block = { id: `c-${uid}`, type: 'code', language: '', code: '// code' };
          label = 'Code block added.';
          break;
        case 'divider':
          block = { id: `d-${uid}`, type: 'divider' };
          label = 'Line separator added.';
          break;
        case 'pageBreak':
          block = { id: `pb-${uid}`, type: 'pageBreak' };
          label = 'Page break added.';
          break;
        case 'paragraph':
        default:
          block = { id: `p-${uid}`, type: 'paragraph', text: 'New paragraph…' };
          label = 'Paragraph added.';
          break;
      }
      mutateDoc((current) => {
        if (!afterBlockId) {
          return { ...current, blocks: [...current.blocks, block] };
        }
        const idx = current.blocks.findIndex((b) => b.id === afterBlockId);
        if (idx === -1) return { ...current, blocks: [...current.blocks, block] };
        const nextBlocks = [...current.blocks];
        nextBlocks.splice(idx + 1, 0, block);
        return { ...current, blocks: nextBlocks };
      });
      if (kind !== 'divider' && kind !== 'pageBreak') {
        setToolMode('edit');
      }
      showToast(label, true);
    },
    [mutateDoc, showToast]
  );

  const handleInsertImage = useCallback(
    (file: File, afterBlockId?: string) => {
      if (!file.type.startsWith('image/')) {
        showToast('Please choose an image file (PNG, JPG, WebP, or SVG).');
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        showToast('That image is larger than 8 MB. Try a smaller file.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (!docRef.current) return;
        const src = typeof reader.result === 'string' ? reader.result : '';
        if (!src) return;
        const alt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
        const imgBlock: ContentBlock = {
          id: `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'image',
          src,
          alt,
          caption: '',
        };
        mutateDoc((current) => {
          if (!afterBlockId) {
            return { ...current, blocks: [...current.blocks, imgBlock] };
          }
          const idx = current.blocks.findIndex((b) => b.id === afterBlockId);
          if (idx === -1) return { ...current, blocks: [...current.blocks, imgBlock] };
          const nextBlocks = [...current.blocks];
          nextBlocks.splice(idx + 1, 0, imgBlock);
          return { ...current, blocks: nextBlocks };
        });
        showToast(`Inserted ${file.name}.`, true);
      };
      reader.onerror = () => {
        showToast('Could not read that image file.');
      };
      reader.readAsDataURL(file);
    },
    [mutateDoc, showToast]
  );

  const handleSaveProject = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const current = docRef.current;
    if (!current) return;
    flushPersistDoc(current);
    const filename = exportProjectFile(current, settings);
    showToast(`Saved ${filename}.`);
  }, [flushPersistDoc, settings, showToast]);

  const removedCount = useMemo(
    () => (doc ? doc.blocks.filter((b) => b.hidden).length : 0),
    [doc]
  );

  const wordCount = useMemo(() => (doc ? countDocumentWords(doc) : 0), [doc]);

  return (
    <div
      className="print-shell flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--background)' }}
    >
      <TopBar
        hasDocument={Boolean(doc)}
        onNewDocument={() => {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          const latest = docRef.current;
          flushPersistDoc(latest ?? undefined);
          docRef.current = null;
          setDoc(null);
          setPast([]);
          setFuture([]);
          setError(null);
          setMobileControlsOpen(false);
        }}
        onPrint={handlePrint}
        onToggleMobileControls={
          doc ? () => setMobileControlsOpen((prev) => !prev) : undefined
        }
        mobileControlsOpen={mobileControlsOpen}
      />

      {!doc ? (
        <main className="flex-1">
          <IntakeView
            loading={loading}
            error={error}
            recentDocs={recentDocs}
            onFetchUrl={handleFetchUrl}
            onParsePaste={handleParsePaste}
            onUploadFile={handleUploadFile}
            onOpenRecent={(entry) => openDocument(entry.record, `Opened “${entry.title}”.`)}
            onDeleteRecent={(id) => setRecentDocs(deleteRecentDoc(id))}
            onClearRecent={() => {
              clearRecentDocs();
              setRecentDocs([]);
              showToast('Local history cleared.');
            }}
            onDismissError={() => setError(null)}
          />
        </main>
      ) : (
        <main className="print-shell flex flex-1 min-h-[calc(100vh-3.5rem)]">
          <ControlSidebar
            toolMode={toolMode}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            removedCount={removedCount}
            wordCount={wordCount}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onRestoreAll={handleRestoreAll}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            metadata={doc.metadata}
            onUpdateMetadata={handleUpdateMetadata}
            activeHighlightColor={activeHighlightColor}
            onChangeHighlightColor={setActiveHighlightColor}
            highlights={doc.highlights}
            onUpdateHighlightNote={handleUpdateHighlightNote}
            onDeleteHighlight={handleDeleteHighlight}
            onJumpToHighlight={handleJumpToHighlight}
            onAddDivider={handleAppendDivider}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            mobileOpen={mobileControlsOpen}
            onCloseMobile={() => setMobileControlsOpen(false)}
          />

          <PaperStage
            doc={doc}
            settings={settings}
            toolMode={toolMode}
            onChangeToolMode={setToolMode}
            activeHighlightColor={activeHighlightColor}
            onRemoveBlock={handleRemoveBlock}
            onRemoveStructuralDivider={handleRemoveStructuralDivider}
            onEditTitle={handleEditTitle}
            onEditBlockText={handleEditBlockText}
            onEditBlockAttribution={handleEditBlockAttribution}
            onEditBlockCaption={handleEditBlockCaption}
            onEditTableCell={handleEditTableCell}
            onEditCode={handleEditCode}
            onAddHighlight={handleAddHighlight}
            onSelectColor={setActiveHighlightColor}
            onDeleteHighlight={handleDeleteHighlight}
            onSetBlockFont={handleSetBlockFont}
            onToggleBlockBold={handleToggleBlockBold}
            onToggleBlockItalic={handleToggleBlockItalic}
            onToggleInlineStyle={handleToggleInlineStyle}
            onSetInlineLink={handleSetInlineLink}
            onClearInlineStyle={handleClearInlineStyle}
            onSetBlockAlign={handleSetBlockAlign}
            onSetBlockSpacing={handleSetBlockSpacing}
            onSetImageCaptionAlign={handleSetImageCaptionAlign}
            onToggleBlockQuote={handleToggleBlockQuote}
            onSetBlockHeading={handleSetBlockHeading}
            onReorderBlock={handleReorderBlock}
            onSetBlockListFormat={handleSetBlockListFormat}
            onBatchListFormat={handleBatchListFormat}
            onSplitBlock={handleSplitBlock}
            onSplitIntoColumns={handleSplitIntoColumns}
            onUnstackColumns={handleUnstackColumns}
            onSetListBullet={handleSetListBullet}
            onInsertDivider={handleInsertDivider}
            onInsertBlock={handleInsertBlock}
            onInsertImage={handleInsertImage}
            onSaveProject={handleSaveProject}
          />
        </main>
      )}

      {/* Subtle status / undo toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-md border px-4 py-2.5 text-sm shadow-lg"
          style={{
            backgroundColor: 'var(--sidebar)',
            borderColor: 'var(--border)',
            color: 'var(--foreground)',
          }}
        >
          <span>{toast.message}</span>
          {toast.canUndo && past.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
            >
              <Undo2 className="h-3 w-3" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 transition-colors hover:bg-[#393F3F] cursor-pointer"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
