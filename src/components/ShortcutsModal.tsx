import { X } from 'lucide-react';
import { useEffect } from 'react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_ITEMS = [
  { keys: '1', action: 'Switch to Delete mode' },
  { keys: '2', action: 'Switch to Edit Text mode' },
  { keys: '3', action: 'Switch to Highlight mode' },
  { keys: '4', action: 'Switch to Format mode (fonts, headings, lists, quotes, lines)' },
  { keys: 'Drag grip handle', action: 'Reorder text boxes or sections (in Format mode)' },
  { keys: 'Shift / Ctrl + Click', action: 'Select multiple blocks in Format mode' },
  { keys: 'Enter (in Edit mode)', action: 'Insert line break without collapsing' },
  { keys: 'Ctrl / Cmd + Enter', action: 'Split text box at cursor (in Edit mode)' },
  { keys: 'Ctrl / Cmd + B / I', action: 'Bold or italicize selected words (Edit/Format)' },
  { keys: 'Ctrl / Cmd + Shift + M', action: 'Monospace selected words (Edit/Format)' },
  { keys: 'Ctrl / Cmd + Z', action: 'Undo last change' },
  { keys: 'Ctrl / Cmd + Shift + Z', action: 'Redo change' },
  { keys: 'Ctrl / Cmd + P', action: 'Open Print / Save as PDF dialog' },
  { keys: 'Esc', action: 'Close popover or finish editing text' },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(18, 24, 24, 0.72)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
    >
      <div
        className="w-full max-w-md rounded-lg border p-6"
        style={{
          backgroundColor: 'var(--sidebar)',
          borderColor: 'var(--border)',
          color: 'var(--foreground)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <h2 id="shortcuts-title" className="font-serif-display text-xl font-semibold">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded-md p-1.5 transition-colors hover:bg-[#393F3F]"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <dl className="mt-4 divide-y" style={{ borderColor: 'var(--border)' }}>
          {SHORTCUT_ITEMS.map((item) => (
            <div
              key={item.keys}
              className="flex items-center justify-between gap-4 py-3 text-sm border-b last:border-b-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <dt style={{ color: 'var(--foreground)' }}>{item.action}</dt>
              <dd
                className="font-mono-tabular whitespace-nowrap shrink-0 text-xs"
                style={{ color: 'var(--muted-foreground)' }}
              >
                {item.keys}
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-5 text-xs leading-relaxed" style={{ color: 'var(--muted-foreground)' }}>
          Single-key mode shortcuts pause automatically while you are typing in an input field or editing article text.
        </p>
      </div>
    </div>
  );
}
