import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Code2,
  Download,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minus,
  MousePointerClick,
  Pencil,
  Pilcrow,
  Plus,
  Quote,
  RemoveFormatting,
  SeparatorHorizontal,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { InlineStyleProp } from '../lib/textRuns.ts';
import { normalizeUnicodeHex } from '../lib/unicode.ts';
import type { FontChoice, InsertBlockKind, TextAlignment, ToolMode } from '../types.ts';

export interface ActiveFormatBlockToolbarInfo {
  id: string;
  supportsFont: boolean;
  effectiveFont: FontChoice;
  blockFont?: FontChoice;
  supportsHeading: boolean;
  headingLevel: 2 | 3 | null;
  supportsAlign: boolean;
  effectiveAlign: TextAlignment;
  blockAlign?: TextAlignment;
  isImage: boolean;
  hasCaption: boolean;
  captionAlign: TextAlignment;
  rawCaptionAlign?: TextAlignment;
  supportsList: boolean;
  isBulletList: boolean;
  isNumberedList: boolean;
  effectiveBulletStyle: 'disc' | 'unicode';
  effectiveBulletCode: string;
  isMultiSelected: boolean;
  multiSelectedCount: number;
}

interface PinnedToolbarProps {
  toolMode: ToolMode;
  onChangeToolMode: (mode: ToolMode) => void;
  hasSelection: boolean;
  canToggleBlockStyle: boolean;
  isBoldActive: boolean;
  isItalicActive: boolean;
  isMonoActive: boolean;
  activeLink?: string;
  onToggleStyle: (prop: InlineStyleProp) => void;
  onPrepareLink?: () => void;
  onApplyLink: (url: string | null) => void;
  onClearStyle: () => void;
  onInsertBlock: (kind: InsertBlockKind) => void;
  onInsertImage: (file: File) => void;
  onSaveProject: () => void;
  zoom: number;
  fitMode: boolean;
  onZoomChange: (nextZoom: number) => void;
  onFitToggle: () => void;
  activeFormatBlock: ActiveFormatBlockToolbarInfo | null;
  onSetBlockFont: (font: FontChoice | undefined) => void;
  onSetBlockHeading: (level: 2 | 3 | null) => void;
  onSetBlockAlign: (align: TextAlignment | undefined) => void;
  onSetImageCaptionAlign: (align: TextAlignment | undefined) => void;
  onSetBlockListFormat: (format: 'none' | 'bullet' | 'numbered') => void;
  onSetListBullet: (style: 'disc' | 'unicode', code: string) => void;
}

const INSERT_OPTIONS: Array<{
  kind: InsertBlockKind;
  label: string;
  Icon: typeof Pilcrow;
}> = [
  { kind: 'paragraph', label: 'Paragraph', Icon: Pilcrow },
  { kind: 'heading2', label: 'Heading (H2)', Icon: Heading2 },
  { kind: 'heading3', label: 'Subheading (H3)', Icon: Heading3 },
  { kind: 'blockquote', label: 'Quote', Icon: Quote },
  { kind: 'list', label: 'Bullet list', Icon: List },
  { kind: 'code', label: 'Code block', Icon: Code2 },
  { kind: 'divider', label: 'Line separator', Icon: Minus },
  { kind: 'pageBreak', label: 'Page break', Icon: SeparatorHorizontal },
];

const MODE_OPTIONS: Array<{
  mode: ToolMode;
  label: string;
  title: string;
  Icon: typeof Pencil;
}> = [
  { mode: 'delete', label: 'Delete', title: 'Click any block to remove it', Icon: MousePointerClick },
  { mode: 'edit', label: 'Edit', title: 'Edit text inline', Icon: Pencil },
  { mode: 'highlight', label: 'Highlight', title: 'Highlight passages and add notes', Icon: Highlighter },
  { mode: 'format', label: 'Format', title: 'Format blocks, sizing, spacing, and columns', Icon: Type },
];

export function PinnedToolbar({
  toolMode,
  onChangeToolMode,
  hasSelection,
  canToggleBlockStyle,
  isBoldActive,
  isItalicActive,
  isMonoActive,
  activeLink,
  onToggleStyle,
  onPrepareLink,
  onApplyLink,
  onClearStyle,
  onInsertBlock,
  onInsertImage,
  onSaveProject,
  zoom,
  fitMode,
  onZoomChange,
  onFitToggle,
  activeFormatBlock,
  onSetBlockFont,
  onSetBlockHeading,
  onSetBlockAlign,
  onSetImageCaptionAlign,
  onSetBlockListFormat,
  onSetListBullet,
}: PinnedToolbarProps) {
  const [insertOpen, setInsertOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const linkRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (insertOpen && menuRef.current && !menuRef.current.contains(target)) {
        setInsertOpen(false);
      }
      if (linkOpen && linkRef.current && !linkRef.current.contains(target)) {
        setLinkOpen(false);
        setLinkError(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInsertOpen(false);
        setLinkOpen(false);
        setLinkError(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [insertOpen, linkOpen]);

  // Close stale popovers cleanly when switching modes
  useEffect(() => {
    setInsertOpen(false);
    setLinkOpen(false);
    setLinkError(false);
  }, [toolMode]);

  const styleBtnClass = (active: boolean) =>
    `inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
      active
        ? 'bg-[#77817F] text-[#000000]'
        : 'text-[#d6dad6] hover:bg-[#393F3F]'
    }`;

  const subBtnClass = (active: boolean) =>
    `inline-flex h-6 items-center justify-center gap-1 rounded px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
      active
        ? 'bg-[#77817F] text-[#000000]'
        : 'text-[#d6dad6] hover:bg-[#393F3F]'
    }`;

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      onApplyLink(null);
      setLinkOpen(false);
      setLinkError(false);
      return;
    }
    const looksValid =
      trimmed.startsWith('#') ||
      trimmed.startsWith('/') ||
      /^(https?:\/\/|mailto:)/i.test(trimmed) ||
      /^[^\s/]+\.[^\s/]+/.test(trimmed);
    if (!looksValid) {
      setLinkError(true);
      return;
    }
    onApplyLink(trimmed);
    setLinkOpen(false);
    setLinkError(false);
  };

  const bEnabled = hasSelection || canToggleBlockStyle;
  const blk = activeFormatBlock;

  return (
    <div
      className="no-print sticky top-14 z-20 border-b font-sans-ui text-xs"
      style={{
        backgroundColor: 'var(--sidebar)',
        borderColor: 'var(--border)',
        color: 'var(--foreground)',
      }}
    >
      {/* Row 1: Primary formatting, Insert, Mode switcher, Zoom, Save File */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5">
        {/* Left: Inline / block styling */}
        <div className="-ml-[8px] flex items-center gap-0.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onToggleStyle('bold')}
            disabled={!bEnabled}
            title={hasSelection ? 'Bold selected text (Ctrl/Cmd+B)' : 'Toggle bold for selected block'}
            aria-label="Bold"
            aria-pressed={isBoldActive}
            className={styleBtnClass(isBoldActive)}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onToggleStyle('italic')}
            disabled={!bEnabled}
            title={hasSelection ? 'Italicize selected text (Ctrl/Cmd+I)' : 'Toggle italic for selected block'}
            aria-label="Italic"
            aria-pressed={isItalicActive}
            className={styleBtnClass(isItalicActive)}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onToggleStyle('mono')}
            disabled={!bEnabled}
            title={hasSelection ? 'Monospace selected text (Ctrl/Cmd+Shift+M)' : 'Toggle monospace for selected block'}
            aria-label="Mono"
            aria-pressed={isMonoActive}
            className={styleBtnClass(isMonoActive)}
          >
            <span className="font-mono-tabular text-[11px] font-semibold leading-none">M</span>
          </button>

          {/* Inline link popover */}
          <div ref={linkRef} className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (!linkOpen) onPrepareLink?.();
                setLinkDraft(activeLink ?? '');
                setLinkError(false);
                setLinkOpen((prev) => !prev);
              }}
              disabled={!hasSelection && !linkOpen}
              title={activeLink ? `Edit link (${activeLink})` : 'Add link to selected text'}
              aria-label="Link"
              aria-pressed={Boolean(activeLink) || linkOpen}
              className={styleBtnClass(Boolean(activeLink) || linkOpen)}
            >
              <Link2 className="h-3.5 w-3.5" />
            </button>
            {linkOpen && (
              <form
                onSubmit={submitLink}
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute left-0 top-9 z-40 w-[264px] rounded-md border p-2.5 shadow-xl"
                style={{
                  backgroundColor: 'var(--sidebar)',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              >
                <label className="mb-1 block text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
                  Link URL
                </label>
                <input
                  type="text"
                  autoFocus
                  value={linkDraft}
                  onChange={(e) => {
                    setLinkDraft(e.target.value);
                    setLinkError(false);
                  }}
                  placeholder="https://example.org"
                  className="h-8 w-full rounded border px-2 font-mono-tabular text-[11px] outline-none focus:border-[#d6dad6]"
                  style={{
                    backgroundColor: '#1B2323',
                    borderColor: linkError ? '#ACA7AD' : 'var(--border)',
                    color: 'var(--foreground)',
                  }}
                />
                {linkError && (
                  <p className="mt-1 text-[10px]" style={{ color: '#ACA7AD' }}>
                    Enter a valid https://, mailto:, or # link.
                  </p>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                  {activeLink ? (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyLink(null);
                        setLinkOpen(false);
                        setLinkError(false);
                      }}
                      className="rounded px-2 py-1 text-[11px] text-[#a6aea8] hover:bg-[#393F3F] hover:text-[#d6dad6] cursor-pointer"
                    >
                      Remove
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setLinkOpen(false);
                        setLinkError(false);
                      }}
                      className="rounded px-2 py-1 text-[11px] text-[#a6aea8] hover:bg-[#393F3F] hover:text-[#d6dad6] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded px-2.5 py-1 text-[11px] font-medium cursor-pointer bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClearStyle}
            disabled={!hasSelection}
            title="Clear inline styles and links on selection"
            aria-label="Clear inline formatting"
            className={styleBtnClass(false)}
          >
            <RemoveFormatting className="h-3.5 w-3.5" />
          </button>

          <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-[#393F3F]" />

          {/* Insert dropdown */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setInsertOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded border px-2 text-xs font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
              style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
              aria-expanded={insertOpen}
              aria-haspopup="menu"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Insert</span>
              <ChevronDown className="h-3 w-3 opacity-75" />
            </button>

            {insertOpen && (
              <div
                role="menu"
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 top-9 z-40 w-48 rounded-md border py-1 shadow-xl"
                style={{
                  backgroundColor: 'var(--sidebar)',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              >
                {INSERT_OPTIONS.map(({ kind, label, Icon }) => (
                  <button
                    key={kind}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onInsertBlock(kind);
                      setInsertOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[#393F3F] cursor-pointer"
                  >
                    <Icon className="h-3.5 w-3.5 opacity-80" />
                    <span>{label}</span>
                  </button>
                ))}
                <div className="my-1 border-t" style={{ borderColor: 'var(--border)' }} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setInsertOpen(false);
                    imageInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[#393F3F] cursor-pointer"
                >
                  <ImagePlus className="h-3.5 w-3.5 opacity-80" />
                  <span>Image from file…</span>
                </button>
              </div>
            )}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onInsertImage(file);
                e.target.value = '';
              }}
            />
          </div>

          <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#393F3F]" />

          {/* Quick tool-mode switcher right next to Insert */}
          <div
            className="inline-flex items-center gap-0.5 rounded p-0.5"
            style={{ backgroundColor: '#1B2323' }}
            role="radiogroup"
            aria-label="Editing tool mode"
          >
            {MODE_OPTIONS.map(({ mode, label, title, Icon }) => {
              const active = toolMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={title}
                  onClick={() => onChangeToolMode(mode)}
                  className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#77817F] text-[#000000]'
                      : 'text-[#a6aea8] hover:text-[#d6dad6]'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Zoom / Fit + Save .ampersand */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded border px-0.5 py-0.5" style={{ borderColor: 'var(--border)' }}>
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(0.5, Math.round((zoom - 0.1) * 100) / 100))}
              title="Zoom out"
              aria-label="Zoom out"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span
              className="font-mono-tabular min-w-[40px] text-center text-[11px]"
              style={{ color: 'var(--foreground)' }}
            >
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(1.5, Math.round((zoom + 0.1) * 100) / 100))}
              title="Zoom in"
              aria-label="Zoom in"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[#d6dad6] transition-colors hover:bg-[#393F3F] cursor-pointer"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onFitToggle}
              title={fitMode ? 'Reset to 100% actual size' : 'Fit US Letter sheet to window'}
              className={`inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                fitMode
                  ? 'bg-[#77817F] text-[#000000]'
                  : 'text-[#a6aea8] hover:bg-[#393F3F] hover:text-[#d6dad6]'
              }`}
            >
              <Maximize2 className="h-2.5 w-2.5" />
              <span>Fit</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onSaveProject}
            title="Export editable .ampersand project file"
            className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded border px-2.5 text-xs font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Save File</span>
          </button>
        </div>
      </div>

      {/* Row 2: Block formatting strip (Format mode only) so floating block bar stays tiny and unobstructed */}
      {toolMode === 'format' && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-1"
          style={{ borderColor: 'var(--border)', backgroundColor: '#1E2727' }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex flex-wrap items-center gap-1">
            {/* Font family */}
            <div className="inline-flex items-center gap-0.5">
              {(['serif', 'sans', 'mono'] as FontChoice[]).map((font) => (
                <button
                  key={font}
                  type="button"
                  disabled={!blk?.supportsFont}
                  onClick={() =>
                    onSetBlockFont(blk?.blockFont === font ? undefined : font)
                  }
                  title={`Use ${font === 'serif' ? 'Serif (Libertinus Serif)' : font === 'sans' ? 'Sans (Hanken Grotesk)' : 'Mono (Geist Mono)'}`}
                  className={subBtnClass(Boolean(blk?.supportsFont && blk.effectiveFont === font))}
                >
                  {font === 'serif' ? 'Serif' : font === 'sans' ? 'Sans' : 'Mono'}
                </button>
              ))}
            </div>

            <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-[#393F3F]" />

            {/* Heading / Body */}
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                disabled={!blk?.supportsHeading}
                onClick={() =>
                  onSetBlockHeading(blk?.headingLevel === 2 ? null : 2)
                }
                title="Format as section heading (H2)"
                className={subBtnClass(Boolean(blk?.headingLevel === 2))}
              >
                H2
              </button>
              <button
                type="button"
                disabled={!blk?.supportsHeading}
                onClick={() =>
                  onSetBlockHeading(blk?.headingLevel === 3 ? null : 3)
                }
                title="Format as subheading (H3)"
                className={subBtnClass(Boolean(blk?.headingLevel === 3))}
              >
                H3
              </button>
            </div>

            <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-[#393F3F]" />

            {/* Alignment */}
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                disabled={!blk?.supportsAlign}
                onClick={() =>
                  onSetBlockAlign(blk?.blockAlign === 'left' ? undefined : 'left')
                }
                title="Align left"
                aria-label="Align left"
                className={subBtnClass(Boolean(blk?.supportsAlign && blk.effectiveAlign === 'left'))}
              >
                <AlignLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!blk?.supportsAlign}
                onClick={() =>
                  onSetBlockAlign(blk?.blockAlign === 'center' ? undefined : 'center')
                }
                title="Align center"
                aria-label="Align center"
                className={subBtnClass(Boolean(blk?.supportsAlign && blk.effectiveAlign === 'center'))}
              >
                <AlignCenter className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!blk?.supportsAlign}
                onClick={() =>
                  onSetBlockAlign(blk?.blockAlign === 'right' ? undefined : 'right')
                }
                title="Align right"
                aria-label="Align right"
                className={subBtnClass(Boolean(blk?.supportsAlign && blk.effectiveAlign === 'right'))}
              >
                <AlignRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Caption alignment when an image with caption is selected */}
            {blk?.isImage && blk.hasCaption && (
              <>
                <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-[#393F3F]" />
                <div className="inline-flex items-center gap-0.5">
                  <span className="px-1 text-[10px]" style={{ color: '#a6aea8' }}>
                    Cap
                  </span>
                  {(['left', 'center', 'right'] as TextAlignment[]).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() =>
                        onSetImageCaptionAlign(blk.rawCaptionAlign === dir ? undefined : dir)
                      }
                      title={`Align caption ${dir}`}
                      className={subBtnClass(blk.captionAlign === dir)}
                    >
                      {dir[0].toUpperCase()}
                    </button>
                  ))}
                </div>
              </>
            )}

            <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-[#393F3F]" />

            {/* Lists + custom Unicode bullet */}
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                disabled={!blk?.supportsList}
                onClick={() =>
                  onSetBlockListFormat(blk?.isBulletList ? 'none' : 'bullet')
                }
                title={
                  blk?.isMultiSelected && blk.multiSelectedCount > 1
                    ? `Format ${blk.multiSelectedCount} selected blocks as bullet list`
                    : blk?.isBulletList
                      ? 'Remove bullet list'
                      : 'Format as bullet list'
                }
                aria-label="Bullet list"
                className={subBtnClass(Boolean(blk?.isBulletList))}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!blk?.supportsList}
                onClick={() =>
                  onSetBlockListFormat(blk?.isNumberedList ? 'none' : 'numbered')
                }
                title={
                  blk?.isMultiSelected && blk.multiSelectedCount > 1
                    ? `Number ${blk.multiSelectedCount} selected blocks in sequence`
                    : blk?.isNumberedList
                      ? 'Remove numbered list'
                      : 'Format as numbered list'
                }
                aria-label="Numbered list"
                className={subBtnClass(Boolean(blk?.isNumberedList))}
              >
                <ListOrdered className="h-3.5 w-3.5" />
              </button>
              {blk?.isBulletList && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onSetListBullet(
                        blk.effectiveBulletStyle === 'unicode' ? 'disc' : 'unicode',
                        blk.effectiveBulletCode || '273F'
                      )
                    }
                    title={
                      blk.effectiveBulletStyle === 'unicode'
                        ? 'Switch back to circle bullet'
                        : 'Use custom Unicode symbol'
                    }
                    className={subBtnClass(blk.effectiveBulletStyle === 'unicode')}
                  >
                    U+
                  </button>
                  {blk.effectiveBulletStyle === 'unicode' && (
                    <input
                      type="text"
                      value={blk.effectiveBulletCode}
                      onMouseDown={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onSetListBullet('unicode', normalizeUnicodeHex(e.target.value))
                      }
                      placeholder="273F"
                      aria-label="Custom Unicode hex for this list"
                      className="h-6 w-14 rounded border px-1.5 font-mono-tabular text-[10px] outline-none focus:border-[#d6dad6]"
                      style={{
                        backgroundColor: '#161D1D',
                        borderColor: 'var(--border)',
                        color: 'var(--foreground)',
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </div>

          {!blk && (
            <span className="text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
              Click any block to format
            </span>
          )}
        </div>
      )}
    </div>
  );
}
