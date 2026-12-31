import {
  Keyboard,
  Minus,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { isValidUnicodeHexInput, normalizeUnicodeHex, resolveUnicodeBullet } from '../lib/unicode.ts';
import { HIGHLIGHT_SWATCHES } from '../types.ts';
import type {
  DocumentMetadata,
  FontChoice,
  HeadingFontChoice,
  HighlightColor,
  LineSpacingChoice,
  ListBulletStyle,
  NotesPlacement,
  PageNumberPlacement,
  StyleSettings,
  TextAlignment,
  TextHighlight,
  ToolMode,
} from '../types.ts';

interface ControlSidebarProps {
  toolMode: ToolMode;
  canUndo: boolean;
  canRedo: boolean;
  removedCount: number;
  wordCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onRestoreAll: () => void;
  settings: StyleSettings;
  onUpdateSettings: (patch: Partial<StyleSettings>) => void;
  metadata: DocumentMetadata;
  onUpdateMetadata: (patch: Partial<DocumentMetadata>) => void;
  activeHighlightColor: HighlightColor;
  onChangeHighlightColor: (color: HighlightColor) => void;
  highlights: TextHighlight[];
  onUpdateHighlightNote: (id: string, note: string) => void;
  onDeleteHighlight: (id: string) => void;
  onJumpToHighlight: (highlight: TextHighlight) => void;
  onAddDivider: () => void;
  onOpenShortcuts: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SWATCH_ORDER: HighlightColor[] = ['mauve', 'moss', 'mist', 'stone'];

function SectionHeading({ title, right }: { title: string; right?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-2">
      <h2 className="text-xs font-bold tracking-wide" style={{ color: 'var(--foreground)' }}>
        {title}
      </h2>
      {right && (
        <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
          {right}
        </span>
      )}
    </div>
  );
}

function SegmentedRow<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (val: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      className="grid gap-1 rounded-md p-1"
      style={{
        backgroundColor: '#1B2323',
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-[#77817F] text-[#000000]'
                : 'text-[#a6aea8] hover:text-[#d6dad6]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-xs">
      <span style={{ color: 'var(--foreground)' }}>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer accent-[#77817F]"
      />
    </label>
  );
}

export function ControlSidebar({
  toolMode,
  canUndo,
  canRedo,
  removedCount,
  wordCount,
  onUndo,
  onRedo,
  onRestoreAll,
  settings,
  onUpdateSettings,
  metadata,
  onUpdateMetadata,
  activeHighlightColor,
  onChangeHighlightColor,
  highlights,
  onUpdateHighlightNote,
  onDeleteHighlight,
  onJumpToHighlight,
  onAddDivider,
  onOpenShortcuts,
  mobileOpen,
  onCloseMobile,
}: ControlSidebarProps) {
  const readMinutes = Math.max(1, Math.round(wordCount / 220));

  const sidebarContent = (
    <div className="flex h-full flex-col overflow-y-auto px-4 py-5 text-sm">
      {/* Mobile drawer close header */}
      <div
        className="mb-4 flex items-center justify-between border-b pb-3 lg:hidden"
        style={{ borderColor: 'var(--border)' }}
      >
        <span className="font-serif-display text-base font-semibold" style={{ color: 'var(--foreground)' }}>
          Document Controls
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close controls panel"
          className="rounded p-1 transition-colors hover:bg-[#393F3F]"
          style={{ color: 'var(--muted-foreground)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Document Summary (unboxed metadata) */}
      <div
        className="flex items-center gap-2 pb-4 border-b text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--muted-foreground)' }}
      >
        <span className="font-mono-tabular">{wordCount} words</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tabular">{readMinutes} min read</span>
        {removedCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{removedCount} removed</span>
          </>
        )}
      </div>

      {/* 1. Active tool tip & History */}
      <section className="py-5 border-b" style={{ borderColor: 'var(--border)' }}>
        <SectionHeading
          title="Actions"
          right={
            toolMode === 'delete'
              ? 'Delete'
              : toolMode === 'edit'
                ? 'Edit'
                : toolMode === 'highlight'
                  ? 'Highlight'
                  : 'Format'
          }
        />

        <p className="text-xs leading-relaxed" style={{ color: 'var(--muted-foreground)' }}>
          {toolMode === 'delete' && 'Click any paragraph, heading, image, or table on the page to remove it.'}
          {toolMode === 'edit' && 'Click any text to edit inline. Select words to style live, press Enter for line breaks, or Ctrl/Cmd+Enter to split into a new box.'}
          {toolMode === 'highlight' && 'Select text inside a paragraph, quote, or list item to highlight and add a note.'}
          {toolMode === 'format' && 'Hover any block for font, bold/italic, headings, quotes, 2-column split, sizing, and spacing. Drag the left grip to reorder.'}
        </p>

        <button
          type="button"
          onClick={onAddDivider}
          className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
          style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
        >
          <Minus className="h-3.5 w-3.5" />
          <span>Add line separator</span>
        </button>

        {/* History Actions */}
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 hover:bg-[#393F3F]"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 hover:bg-[#393F3F]"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span>Redo</span>
          </button>
        </div>

        {removedCount > 0 && (
          <button
            type="button"
            onClick={onRestoreAll}
            className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restore all removed ({removedCount})</span>
          </button>
        )}
      </section>

      {/* 2. Typography & Layout */}
      <section className="space-y-4 py-5 border-b" style={{ borderColor: 'var(--border)' }}>
        <SectionHeading title="Typography & Layout" />

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Body typeface
          </span>
          <SegmentedRow<FontChoice>
            ariaLabel="Body typeface"
            value={settings.fontFamily}
            onChange={(fontFamily) => onUpdateSettings({ fontFamily })}
            options={[
              { value: 'serif', label: 'Serif' },
              { value: 'sans', label: 'Sans' },
              { value: 'mono', label: 'Mono' },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Headings typeface
          </span>
          <SegmentedRow<HeadingFontChoice>
            ariaLabel="Headings typeface"
            value={settings.headingFont}
            onChange={(headingFont) => onUpdateSettings({ headingFont })}
            options={[
              { value: 'match', label: 'Match' },
              { value: 'serif', label: 'Serif' },
              { value: 'sans', label: 'Sans' },
              { value: 'mono', label: 'Mono' },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Header &amp; metadata font
          </span>
          <SegmentedRow<FontChoice>
            ariaLabel="Header and metadata typeface"
            value={settings.metaFont}
            onChange={(metaFont) => onUpdateSettings({ metaFont })}
            options={[
              { value: 'sans', label: 'Sans' },
              { value: 'serif', label: 'Serif' },
              { value: 'mono', label: 'Mono' },
            ]}
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor="font-size-slider" style={{ color: 'var(--muted-foreground)' }}>
              Font size
            </label>
            <span className="font-mono-tabular" style={{ color: 'var(--foreground)' }}>
              {settings.fontSizePx} px
            </span>
          </div>
          <input
            id="font-size-slider"
            type="range"
            min={12}
            max={24}
            step={1}
            value={settings.fontSizePx}
            onChange={(e) => onUpdateSettings({ fontSizePx: Number(e.target.value) })}
            className="studio-slider"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Line spacing
          </span>
          <SegmentedRow<LineSpacingChoice>
            ariaLabel="Line spacing"
            value={settings.lineHeight}
            onChange={(lineHeight) => onUpdateSettings({ lineHeight })}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'normal', label: 'Normal' },
              { value: 'relaxed', label: 'Relaxed' },
            ]}
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor="page-margin-slider" style={{ color: 'var(--muted-foreground)' }}>
              Page margins
            </label>
            <span className="font-mono-tabular" style={{ color: 'var(--foreground)' }}>
              {(Number.isFinite(settings.pageMarginIn) ? settings.pageMarginIn : 0.6).toFixed(2)} in
            </span>
          </div>
          <input
            id="page-margin-slider"
            type="range"
            min={0.25}
            max={1.5}
            step={0.05}
            value={Number.isFinite(settings.pageMarginIn) ? settings.pageMarginIn : 0.6}
            onChange={(e) =>
              onUpdateSettings({
                pageMarginIn: Math.round(Number(e.target.value) * 100) / 100,
              })
            }
            className="studio-slider"
          />
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <span className="font-mono-tabular" style={{ color: 'var(--muted-foreground)' }}>
              US Letter · 8.5 × 11 in
            </span>
            {Math.abs(settings.pageMarginIn - 0.6) > 0.001 && (
              <button
                type="button"
                onClick={() => onUpdateSettings({ pageMarginIn: 0.6 })}
                className="cursor-pointer transition-colors hover:text-[#d6dad6]"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Body text alignment
          </span>
          <SegmentedRow<TextAlignment>
            ariaLabel="Body text alignment"
            value={settings.bodyAlignment}
            onChange={(bodyAlignment) => onUpdateSettings({ bodyAlignment })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Image alignment
          </span>
          <SegmentedRow<TextAlignment>
            ariaLabel="Image alignment"
            value={settings.imageAlignment}
            onChange={(imageAlignment) => onUpdateSettings({ imageAlignment })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Caption alignment
          </span>
          <SegmentedRow<TextAlignment>
            ariaLabel="Caption alignment"
            value={settings.captionAlignment}
            onChange={(captionAlignment) => onUpdateSettings({ captionAlignment })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            List bullet marker
          </span>
          <SegmentedRow<ListBulletStyle>
            ariaLabel="List bullet marker"
            value={settings.listBulletStyle}
            onChange={(listBulletStyle) => onUpdateSettings({ listBulletStyle })}
            options={[
              { value: 'disc', label: 'Circle' },
              { value: 'unicode', label: 'Unicode' },
            ]}
          />
          {settings.listBulletStyle === 'unicode' && (() => {
            const resolved = resolveUnicodeBullet(settings.listBulletCode);
            const valid = isValidUnicodeHexInput(settings.listBulletCode);
            return (
              <div className="mt-2.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <div
                    className="flex flex-1 items-center rounded border px-2.5"
                    style={{
                      backgroundColor: '#1B2323',
                      borderColor: valid ? 'var(--border)' : '#ACA7AD',
                    }}
                  >
                    <span
                      className="font-mono-tabular select-none pr-1 text-xs"
                      style={{ color: 'var(--muted-foreground)' }}
                    >
                      U+
                    </span>
                    <input
                      id="global-unicode-bullet"
                      type="text"
                      value={settings.listBulletCode}
                      onChange={(e) =>
                        onUpdateSettings({
                          listBulletCode: normalizeUnicodeHex(e.target.value),
                        })
                      }
                      placeholder="273F"
                      aria-label="Unicode hex code for list bullet symbol"
                      className="h-8 w-full bg-transparent font-mono-tabular text-xs outline-none"
                      style={{ color: 'var(--foreground)' }}
                    />
                  </div>
                  <div
                    className="flex h-8 w-9 shrink-0 items-center justify-center rounded border text-sm"
                    style={{
                      backgroundColor: '#FCFDFB',
                      borderColor: 'var(--border)',
                      color: '#000000',
                    }}
                    title={resolved ? `Preview: ${resolved}` : 'Fallback: •'}
                  >
                    {resolved || '•'}
                  </div>
                </div>
                {!valid && (
                  <p className="text-[11px]" style={{ color: '#ACA7AD' }}>
                    Enter a valid hex code (e.g. 25C6, 273F, 2767, 2618).
                  </p>
                )}
              </div>
            );
          })()}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor="image-scale-slider" style={{ color: 'var(--muted-foreground)' }}>
              Image scale
            </label>
            <span className="font-mono-tabular" style={{ color: 'var(--foreground)' }}>
              {settings.hideImages || settings.imageScale === 0 ? 'Hidden' : `${settings.imageScale}%`}
            </span>
          </div>
          <input
            id="image-scale-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            disabled={settings.hideImages}
            value={settings.hideImages ? 0 : settings.imageScale}
            onChange={(e) => {
              const nextScale = Number(e.target.value);
              onUpdateSettings({ imageScale: nextScale, hideImages: nextScale === 0 });
            }}
            className="studio-slider disabled:opacity-45"
          />
          <div className="mt-2">
            <ToggleRow
              label="Hide all images"
              checked={settings.hideImages}
              onChange={(hideImages) =>
                onUpdateSettings({
                  hideImages,
                  imageScale: !hideImages && settings.imageScale === 0 ? 100 : settings.imageScale,
                })
              }
            />
          </div>
        </div>
      </section>

      {/* 3. Highlights & Notes */}
      <section className="space-y-4 py-5 border-b" style={{ borderColor: 'var(--border)' }}>
        <SectionHeading
          title="Highlights & Notes"
          right={highlights.length > 0 ? `${highlights.length}` : undefined}
        />

        <div>
          <span className="mb-2 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Active highlighter shade
          </span>
          <div className="grid grid-cols-4 gap-2">
            {SWATCH_ORDER.map((colorKey) => {
              const swatch = HIGHLIGHT_SWATCHES[colorKey];
              const active = activeHighlightColor === colorKey;
              return (
                <button
                  key={colorKey}
                  type="button"
                  onClick={() => onChangeHighlightColor(colorKey)}
                  title={swatch.label}
                  aria-label={`Use ${swatch.label} highlighter`}
                  aria-pressed={active}
                  className="h-8 rounded transition-transform cursor-pointer hover:scale-[1.04]"
                  style={{
                    backgroundColor: swatch.hex,
                    outline: active ? '2px solid #d6dad6' : '1px solid #393F3F',
                    outlineOffset: active ? '2px' : '0px',
                  }}
                />
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
            {(HIGHLIGHT_SWATCHES[activeHighlightColor] ?? HIGHLIGHT_SWATCHES.moss).label} · {(HIGHLIGHT_SWATCHES[activeHighlightColor] ?? HIGHLIGHT_SWATCHES.moss).hex}
          </p>
        </div>

        <div>
          <span className="mb-1.5 block text-xs" style={{ color: 'var(--muted-foreground)' }}>
            Note placement
          </span>
          <SegmentedRow<NotesPlacement>
            ariaLabel="Note placement"
            value={settings.notesPlacement}
            onChange={(notesPlacement) => onUpdateSettings({ notesPlacement })}
            options={[
              { value: 'margin', label: 'Margin' },
              { value: 'footnotes', label: 'Endnotes' },
              { value: 'hidden', label: 'Hidden' },
            ]}
          />
        </div>

        {highlights.length > 0 ? (
          <ul className="space-y-3 pt-1">
            {highlights.map((hl, index) => (
              <li
                key={hl.id}
                className="border-t pt-3 first:border-t-0 first:pt-0"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onJumpToHighlight(hl)}
                    className="min-w-0 flex-1 text-left transition-opacity hover:opacity-80 cursor-pointer"
                  >
                    <span
                      className="inline-block rounded-xs px-1 py-0.5 text-[11px] leading-snug line-clamp-2 text-[#000000]"
                      style={{ backgroundColor: (HIGHLIGHT_SWATCHES[hl.color] ?? HIGHLIGHT_SWATCHES.moss).hex }}
                    >
                      {index + 1}. “{hl.quote}”
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteHighlight(hl.id)}
                    aria-label="Delete highlight"
                    className="shrink-0 rounded p-1 transition-colors hover:bg-[#393F3F] cursor-pointer"
                    style={{ color: 'var(--muted-foreground)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <textarea
                  value={hl.note}
                  onChange={(e) => onUpdateHighlightNote(hl.id, e.target.value)}
                  placeholder="Add optional note…"
                  rows={2}
                  className="mt-2 w-full resize-none rounded border px-2.5 py-1.5 text-xs outline-none focus:border-[#d6dad6]"
                  style={{
                    backgroundColor: '#1B2323',
                    borderColor: 'var(--border)',
                    color: 'var(--foreground)',
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--muted-foreground)' }}>
            No highlights yet. Switch to Highlight and drag across any passage on the page.
          </p>
        )}
      </section>

      {/* 4. Header, Footer & Print Metadata */}
      <section className="space-y-3 py-5">
        <SectionHeading title="Header & Footer" />

        <div className="space-y-0.5">
          <ToggleRow
            label="Show article title"
            checked={metadata.showTitle}
            onChange={(showTitle) => onUpdateMetadata({ showTitle })}
          />
          <ToggleRow
            label="Show author / byline"
            checked={metadata.showByline}
            onChange={(showByline) => onUpdateMetadata({ showByline })}
          />
          <ToggleRow
            label="Show date"
            checked={metadata.showDate}
            onChange={(showDate) => onUpdateMetadata({ showDate })}
          />
          <ToggleRow
            label="Show source URL"
            checked={metadata.showSourceUrl}
            onChange={(showSourceUrl) => onUpdateMetadata({ showSourceUrl })}
          />
          <ToggleRow
            label="Show custom header"
            checked={metadata.showCustomHeader}
            onChange={(showCustomHeader) => onUpdateMetadata({ showCustomHeader })}
          />
          <ToggleRow
            label="Show custom footer"
            checked={metadata.showCustomFooter}
            onChange={(showCustomFooter) => onUpdateMetadata({ showCustomFooter })}
          />
          <ToggleRow
            label="Line under custom header"
            checked={metadata.showHeaderDivider !== false}
            onChange={(showHeaderDivider) => onUpdateMetadata({ showHeaderDivider })}
          />
          <ToggleRow
            label="Line under title header"
            checked={metadata.showTitleDivider !== false}
            onChange={(showTitleDivider) => onUpdateMetadata({ showTitleDivider })}
          />
          <ToggleRow
            label="Line above custom footer"
            checked={metadata.showFooterDivider !== false}
            onChange={(showFooterDivider) => onUpdateMetadata({ showFooterDivider })}
          />
        </div>

        <div className="space-y-2.5 pt-2">
          <div>
            <label
              htmlFor="meta-header-align"
              className="mb-1.5 block text-xs"
              style={{ color: 'var(--muted-foreground)' }}
            >
              Header alignment
            </label>
            <div id="meta-header-align">
              <SegmentedRow<'left' | 'center' | 'right'>
                ariaLabel="Header alignment"
                value={settings.headerAlignment}
                onChange={(headerAlignment) => onUpdateSettings({ headerAlignment })}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'center', label: 'Center' },
                  { value: 'right', label: 'Right' },
                ]}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="meta-page-numbers"
              className="mb-1.5 block text-xs"
              style={{ color: 'var(--muted-foreground)' }}
            >
              Page numbers
            </label>
            <div id="meta-page-numbers">
              <SegmentedRow<PageNumberPlacement>
                ariaLabel="Page numbers placement"
                value={settings.pageNumberPlacement}
                onChange={(pageNumberPlacement) => onUpdateSettings({ pageNumberPlacement })}
                options={[
                  { value: 'none', label: 'Off' },
                  { value: 'header', label: 'Header' },
                  { value: 'footer', label: 'Footer' },
                ]}
              />
            </div>
          </div>

          {metadata.showCustomHeader && (
            <div>
              <label
                htmlFor="meta-custom-header"
                className="block text-xs mb-1"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Header line
              </label>
              <input
                id="meta-custom-header"
                type="text"
                value={metadata.customHeader}
                onChange={(e) => onUpdateMetadata({ customHeader: e.target.value })}
                className="h-8 w-full rounded border px-2.5 text-xs outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
            </div>
          )}

          {metadata.showByline && (
            <div>
              <label
                htmlFor="meta-author"
                className="block text-xs mb-1"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Author / Byline
              </label>
              <input
                id="meta-author"
                type="text"
                value={metadata.author}
                onChange={(e) => onUpdateMetadata({ author: e.target.value })}
                placeholder="Author name"
                className="h-8 w-full rounded border px-2.5 text-xs outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
            </div>
          )}

          {metadata.showDate && (
            <div>
              <label
                htmlFor="meta-date"
                className="block text-xs mb-1"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Date
              </label>
              <input
                id="meta-date"
                type="text"
                value={metadata.publishedDate}
                onChange={(e) => onUpdateMetadata({ publishedDate: e.target.value })}
                placeholder="Date"
                className="h-8 w-full rounded border px-2.5 text-xs outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
            </div>
          )}

          {metadata.showSourceUrl && (
            <div>
              <label
                htmlFor="meta-source-url"
                className="block text-xs mb-1"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Source URL
              </label>
              <input
                id="meta-source-url"
                type="text"
                value={metadata.sourceUrl}
                onChange={(e) => onUpdateMetadata({ sourceUrl: e.target.value })}
                placeholder="https://…"
                className="h-8 w-full rounded border px-2.5 font-mono-tabular text-[11px] outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
            </div>
          )}

          {metadata.showCustomFooter && (
            <div>
              <label
                htmlFor="meta-custom-footer"
                className="block text-xs mb-1"
                style={{ color: 'var(--muted-foreground)' }}
              >
                Footer note
              </label>
              <input
                id="meta-custom-footer"
                type="text"
                value={metadata.customFooter}
                onChange={(e) => onUpdateMetadata({ customFooter: e.target.value })}
                className="h-8 w-full rounded border px-2.5 text-xs outline-none focus:border-[#d6dad6]"
                style={{
                  backgroundColor: '#1B2323',
                  borderColor: 'var(--border)',
                  color: 'var(--foreground)',
                }}
              />
            </div>
          )}
        </div>
      </section>

      {/* Shortcuts guide button */}
      <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border)' }}>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="inline-flex h-8 w-full items-center justify-center gap-2 rounded-md border text-xs font-medium transition-colors cursor-pointer hover:bg-[#393F3F]"
          style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
        >
          <Keyboard className="h-3.5 w-3.5" />
          <span>Keyboard shortcuts</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent left rail */}
      <aside
        className="no-print hidden h-[calc(100vh-3.5rem)] w-[296px] shrink-0 border-r lg:block sticky top-14"
        style={{
          backgroundColor: 'var(--sidebar)',
          borderColor: 'var(--border)',
        }}
        aria-label="Document controls"
      >
        {sidebarContent}
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden"
          style={{ backgroundColor: 'rgba(18, 24, 24, 0.65)' }}
          onClick={onCloseMobile}
        >
          <aside
            className="h-full w-[min(310px,88vw)] border-r shadow-2xl"
            style={{
              backgroundColor: 'var(--sidebar)',
              borderColor: 'var(--border)',
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label="Document controls"
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
