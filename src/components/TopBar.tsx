import { Plus, Printer, SlidersHorizontal } from 'lucide-react';

interface TopBarProps {
  hasDocument: boolean;
  onNewDocument: () => void;
  onPrint: () => void;
  onToggleMobileControls?: () => void;
  mobileControlsOpen?: boolean;
}

export function TopBar({
  hasDocument,
  onNewDocument,
  onPrint,
  onToggleMobileControls,
  mobileControlsOpen,
}: TopBarProps) {
  return (
    <header
      className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b px-4"
      style={{
        backgroundColor: 'var(--sidebar)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Left: optional mobile controls toggle + New Document (+) icon + ampersand logo */}
      <div className="flex items-center gap-2.5 shrink-0">
        {hasDocument && onToggleMobileControls && (
          <button
            type="button"
            onClick={onToggleMobileControls}
            aria-label={mobileControlsOpen ? 'Close controls panel' : 'Open controls panel'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors lg:hidden cursor-pointer hover:bg-[#393F3F]"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--foreground)',
            }}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onNewDocument}
          aria-label="New document"
          title="New document"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer hover:bg-[#393F3F]"
          style={{
            borderColor: 'var(--border)',
            color: 'var(--foreground)',
          }}
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onNewDocument}
          aria-label="ampersand home"
          title="ampersand"
          className="font-serif-display whitespace-nowrap shrink-0 text-[1.8rem] leading-none font-semibold tracking-tight transition-opacity hover:opacity-85 cursor-pointer"
          style={{ color: 'var(--foreground)' }}
        >
          &amp;
        </button>
      </div>

      {/* Right: Print / Save PDF action */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onPrint}
          disabled={!hasDocument}
          title="Open print dialog to print or save as PDF with exact fonts"
          className="inline-flex h-9 items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-4 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
        >
          <Printer className="h-4 w-4" />
          <span>Print / Save PDF</span>
        </button>
      </div>
    </header>
  );
}
