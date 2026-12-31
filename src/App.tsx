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
import { exportDocumentToPdf, sanitizePdfBasename } from './lib/pdfExport.ts';
import { parsePdfFileToDocument } from './lib/pdfImport.ts';
import { createSampleDocument } from './lib/sampleDoc.ts';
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
  clearInlineStyleInRange,
  isRangeFullyStyled,
} from './lib/textRuns.ts';
import type {
  ContentBlock,
  DocumentMetadata,
  DocumentRecord,
  FontChoice,
  HighlightColor,
  HistorySnapshot,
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
  return {
    metadata: structuredClone(doc.metadata),
    blocks: structuredClone(doc.blocks),
    highlights: structuredClone(doc.highlights),
    textStyles: structuredClone(doc.textStyles ?? []),
  };
}

export default function App() {
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [past, setPast] = useState<HistorySnapshot[]>([]);
  const [future, setFuture] = useState<HistorySnapshot[]>([]);
  const [settings, setSettings] = useState<StyleSettings>(() => loadStyleSettings());
  const [recentDocs, setRecentDocs] = useState<RecentDocEntry[]>(() => loadRecentDocs());
  const [toolMode, setToolMode] = useState<ToolMode>('delete');
  const [activeHighlightColor, setActiveHighlightColor] = useState<HighlightColor>('moss');
  const [loading, setLoading] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);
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

  // Persist style settings strictly in localStorage
  useEffect(() => {
    saveStyleSettings(settings);
  }, [settings]);

  // Persist active document changes into recent local documents
  const persistDocSnapshot = useCallback((next: DocumentRecord) => {
    setRecentDocs(saveRecentDoc(next));
  }, []);

  const openDocument = useCallback(
    (nextDoc: DocumentRecord, notice?: string) => {
      setDoc(nextDoc);
      setPast([]);
      setFuture([]);
      setError(null);
      setMobileControlsOpen(false);
      persistDocSnapshot(nextDoc);
      if (notice) showToast(notice);
    },
    [persistDocSnapshot, showToast]
  );

  const mutateDoc = useCallback(
    (updater: (current: DocumentRecord) => DocumentRecord, recordHistory = true) => {
      setDoc((current) => {
        if (!current) return current;
        if (recordHistory) {
          const snap = makeSnapshot(current);
          setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
          setFuture([]);
        }
        const updated: DocumentRecord = {
          ...updater(current),
          updatedAt: Date.now(),
        };
        persistDocSnapshot(updated);
        return updated;
      });
    },
    [persistDocSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (!doc || past.length === 0) return;
    const previous = past[past.length - 1];
    const currentSnap = makeSnapshot(doc);
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [currentSnap, ...prev.slice(0, MAX_HISTORY - 1)]);
    const restored: DocumentRecord = {
      ...doc,
      metadata: previous.metadata,
      blocks: previous.blocks,
      highlights: previous.highlights,
      textStyles: previous.textStyles ?? [],
      updatedAt: Date.now(),
    };
    setDoc(restored);
    persistDocSnapshot(restored);
    setToast(null);
  }, [doc, past, persistDocSnapshot]);

  const handleRedo = useCallback(() => {
    if (!doc || future.length === 0) return;
    const nextSnap = future[0];
    const currentSnap = makeSnapshot(doc);
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), currentSnap]);
    const restored: DocumentRecord = {
      ...doc,
      metadata: nextSnap.metadata,
      blocks: nextSnap.blocks,
      highlights: nextSnap.highlights,
      textStyles: nextSnap.textStyles ?? [],
      updatedAt: Date.now(),
    };
    setDoc(restored);
    persistDocSnapshot(restored);
  }, [doc, future, persistDocSnapshot]);

  const handleRestoreAll = useCallback(() => {
    mutateDoc((current) => ({
      ...current,
      blocks: current.blocks.map((b) => (b.hidden ? { ...b, hidden: false } : b)),
    }));
    showToast('All removed sections restored.');
  }, [mutateDoc, showToast]);

  const handleSavePdf = useCallback(async () => {
    if (!doc || savingPdf) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSavingPdf(true);
    try {
      const filename = await exportDocumentToPdf(doc, settings);
      showToast(`Saved ${filename}`);
    } catch {
      showToast('Could not generate PDF. Try using Print and selecting Save as PDF.');
    } finally {
      setSavingPdf(false);
    }
  }, [doc, savingPdf, settings, showToast]);

  const handlePrint = useCallback(() => {
    if (!doc) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const previousTitle = document.title;
    const printTitle = sanitizePdfBasename(doc.metadata.title);
    document.title = printTitle;

    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = previousTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };

    window.addEventListener('afterprint', restoreTitle, { once: true });
    window.setTimeout(() => {
      window.print();
      window.setTimeout(restoreTitle, 1500);
    }, 60);
  }, [doc]);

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

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        if (doc) {
          e.preventDefault();
          void handleSavePdf();
        }
        return;
      }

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

      if (!isTyping && doc && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '1') setToolMode('delete');
        else if (e.key === '2') setToolMode('edit');
        else if (e.key === '3') setToolMode('highlight');
        else if (e.key === '4') setToolMode('format');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, handlePrint, handleRedo, handleSavePdf, handleUndo]);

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
      const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
      const maxBytes = isPdf ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
      if (file.size > maxBytes) {
        setError(
          isPdf
            ? 'That PDF is larger than 25 MB. Try a smaller file or paste the text you need.'
            : 'That file is larger than 8 MB. Paste the article section you need instead.'
        );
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
        setError('Could not read that file. Please select a .pdf, .html, .md, or .txt file.');
      }
    },
    [openDocument]
  );

  const handleLoadSample = useCallback(() => {
    openDocument(createSampleDocument(), 'Sample folio opened.');
  }, [openDocument]);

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
        // Re-align highlights whose quote still matches cleanly, or drop invalidated offsets
        const highlights = current.highlights
          .map((hl) => {
            if (hl.blockId !== blockId || hl.itemIndex !== itemIndex) return hl;
            const exactSlice = nextText.slice(hl.start, hl.end);
            if (exactSlice === hl.quote) return hl;
            const relocated = nextText.indexOf(hl.quote);
            if (relocated >= 0) {
              return { ...hl, start: relocated, end: relocated + hl.quote.length };
            }
            return null;
          })
          .filter((h): h is TextHighlight => h !== null);

        const textStyles = (current.textStyles ?? [])
          .map((m) => {
            if (m.blockId !== blockId || m.itemIndex !== itemIndex) return m;
            const exactSlice = nextText.slice(m.start, m.end);
            if (exactSlice === m.quote) return m;
            const relocated = nextText.indexOf(m.quote);
            if (relocated >= 0) {
              return { ...m, start: relocated, end: relocated + m.quote.length };
            }
            return null;
          })
          .filter((m): m is TextStyleMark => m !== null);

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
      prop: 'bold' | 'italic',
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

        let text = '';
        if (target.type === 'list') {
          if (itemIndex === undefined || !target.items[itemIndex]) return current;
          text = liveText !== undefined ? liveText : target.items[itemIndex];
          if (liveText !== undefined && liveText !== target.items[itemIndex]) {
            nextBlocks = current.blocks.map((b) => {
              if (b.id !== blockId || b.type !== 'list') return b;
              const items = [...b.items];
              items[itemIndex] = liveText;
              return { ...b, items };
            });
          }
        } else {
          text = liveText !== undefined ? liveText : target.text;
          if (liveText !== undefined && liveText !== target.text) {
            nextBlocks = current.blocks.map((b) =>
              b.id === blockId &&
              (b.type === 'heading' || b.type === 'paragraph' || b.type === 'blockquote')
                ? { ...b, text: liveText }
                : b
            );
          }
        }

        const baseBold = target.bold ?? target.type === 'heading';
        const baseItalic = target.italic ?? target.type === 'blockquote';
        const baseVal = prop === 'bold' ? baseBold : baseItalic;
        const existingMarks = current.textStyles ?? [];
        const sameMarks = existingMarks.filter(
          (m) => m.blockId === blockId && m.itemIndex === itemIndex
        );
        const alreadyAll = isRangeFullyStyled(sameMarks, start, end, prop, baseVal);
        const nextStyles = applyInlineStyleToRange(
          existingMarks,
          blockId,
          itemIndex,
          text,
          start,
          end,
          prop,
          !alreadyAll,
          baseBold,
          baseItalic
        );

        return { ...current, blocks: nextBlocks, textStyles: nextStyles };
      });
    },
    [mutateDoc]
  );

  const handleClearInlineStyle = useCallback(
    (blockId: string, start: number, end: number, itemIndex?: number) => {
      mutateDoc((current) => {
        const target = current.blocks.find((b) => b.id === blockId);
        if (!target) return current;
        const text =
          target.type === 'list'
            ? itemIndex !== undefined
              ? target.items[itemIndex] ?? ''
              : ''
            : target.type === 'heading' || target.type === 'paragraph' || target.type === 'blockquote'
              ? target.text
              : '';
        const nextStyles = clearInlineStyleInRange(
          current.textStyles ?? [],
          blockId,
          itemIndex,
          text,
          start,
          end
        );
        return { ...current, textStyles: nextStyles };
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
        return { ...current, blocks: nextBlocks };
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

        const nextBlocks = [...current.blocks];
        nextBlocks.splice(idx, 1, ...created);

        const nextHighlights = current.highlights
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
        for (const m of current.textStyles ?? []) {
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

  const removedCount = useMemo(
    () => (doc ? doc.blocks.filter((b) => b.hidden).length : 0),
    [doc]
  );

  const wordCount = useMemo(() => (doc ? countDocumentWords(doc) : 0), [doc]);

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--background)' }}
    >
      <TopBar
        hasDocument={Boolean(doc)}
        savingPdf={savingPdf}
        onNewDocument={() => {
          setDoc(null);
          setError(null);
          setMobileControlsOpen(false);
        }}
        onLoadSample={handleLoadSample}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSavePdf={() => void handleSavePdf()}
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
            onLoadSample={handleLoadSample}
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
        <main className="flex flex-1 min-h-[calc(100vh-3.5rem)]">
          <ControlSidebar
            toolMode={toolMode}
            onChangeToolMode={setToolMode}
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
            mobileOpen={mobileControlsOpen}
            onCloseMobile={() => setMobileControlsOpen(false)}
          />

          <PaperStage
            doc={doc}
            settings={settings}
            toolMode={toolMode}
            activeHighlightColor={activeHighlightColor}
            onRemoveBlock={handleRemoveBlock}
            onRemoveStructuralDivider={handleRemoveStructuralDivider}
            onEditTitle={handleEditTitle}
            onEditBlockText={handleEditBlockText}
            onEditBlockAttribution={handleEditBlockAttribution}
            onEditBlockCaption={handleEditBlockCaption}
            onEditTableCell={handleEditTableCell}
            onAddHighlight={handleAddHighlight}
            onSelectColor={setActiveHighlightColor}
            onDeleteHighlight={handleDeleteHighlight}
            onSetBlockFont={handleSetBlockFont}
            onToggleBlockBold={handleToggleBlockBold}
            onToggleBlockItalic={handleToggleBlockItalic}
            onToggleInlineStyle={handleToggleInlineStyle}
            onClearInlineStyle={handleClearInlineStyle}
            onSetBlockAlign={handleSetBlockAlign}
            onSetImageCaptionAlign={handleSetImageCaptionAlign}
            onToggleBlockQuote={handleToggleBlockQuote}
            onSetBlockHeading={handleSetBlockHeading}
            onReorderBlock={handleReorderBlock}
            onSetBlockListFormat={handleSetBlockListFormat}
            onBatchListFormat={handleBatchListFormat}
            onSplitBlock={handleSplitBlock}
            onSetListBullet={handleSetListBullet}
            onInsertDivider={handleInsertDivider}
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
