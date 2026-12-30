import { Download, Printer, SlidersHorizontal } from 'lucide-react';

interface TopBarProps {
  hasDocument: boolean;
  savingPdf?: boolean;
  onNewDocument: () => void;
  onLoadSample: () => void;
  onOpenShortcuts: () => void;
  onSavePdf: () => void;
  onPrint: () => void;
  onToggleMobileControls?: () => void;
  mobileControlsOpen?: boolean;
}

export function TopBar({
  hasDocument,
  savingPdf,
  onNewDocument,
  onLoadSample,
  onOpenShortcuts,
  onSavePdf,
  onPrint,
  onToggleMobileControls,
  mobileControlsOpen,
}: TopBarProps) {
  return (
    <header
      className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-8 border-b px-4 md:px-6"
      style={{
        backgroundColor: 'var(--sidebar)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Zone 1: Single wordmark */}
      <div className="flex items-center gap-3 shrink-0">
        {hasDocument && onToggleMobileControls && (
          <button
            type="button"
            onClick={onToggleMobileControls}
            aria-label={mobileControlsOpen ? 'Close controls panel' : 'Open controls panel'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors lg:hidden"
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
          aria-label="ampersand home"
          title="ampersand"
          className="font-serif-display whitespace-nowrap shrink-0 text-[1.8rem] leading-none font-semibold tracking-tight transition-opacity hover:opacity-85 cursor-pointer"
          style={{ color: 'var(--foreground)' }}
        >
          &amp;
        </button>
      </div>

      {/* Zone 2: Clean single-line navigation links */}
      <nav
        aria-label="Primary"
        className="hidden items-center gap-6 text-sm sm:flex"
        style={{ color: 'var(--muted-foreground)' }}
      >
        <button
          type="button"
          onClick={onNewDocument}
          className="whitespace-nowrap shrink-0 underline-offset-4 transition-colors hover:text-[#d6dad6] hover:underline"
        >
          New Document
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="whitespace-nowrap shrink-0 underline-offset-4 transition-colors hover:text-[#d6dad6] hover:underline"
        >
          Sample
        </button>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="whitespace-nowrap shrink-0 underline-offset-4 transition-colors hover:text-[#d6dad6] hover:underline"
        >
          Shortcuts
        </button>
      </nav>

      {/* Zone 3: Separate Print and Save PDF actions */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onPrint}
          disabled={!hasDocument}
          title="Open browser print dialog (filename defaults to document title)"
          className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-3 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 hover:bg-[#393F3F]"
          style={{
            borderColor: 'var(--border)',
            color: 'var(--foreground)',
          }}
        >
          <Printer className="h-4 w-4" />
          <span className="hidden sm:inline">Print</span>
        </button>
        <button
          type="button"
          onClick={onSavePdf}
          disabled={!hasDocument || savingPdf}
          title="Download directly as a PDF file without opening the print dialog"
          className="inline-flex h-9 items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-4 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 bg-[#77817F] text-[#000000] hover:bg-[#5E6467] hover:text-[#F4F6F4]"
        >
          <Download className="h-4 w-4" />
          <span>{savingPdf ? 'Saving…' : 'Save PDF'}</span>
        </button>
      </div>
    </header>
  );
}
