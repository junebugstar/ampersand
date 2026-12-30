import { useRef, useState } from 'react';
import { ArrowRight, BookOpen, FileUp, Globe, Trash2, Upload } from 'lucide-react';
import type { RecentDocEntry } from '../types.ts';

type IntakeTab = 'url' | 'paste' | 'upload';

interface IntakeViewProps {
  loading: boolean;
  error: string | null;
  recentDocs: RecentDocEntry[];
  onFetchUrl: (url: string) => void;
  onParsePaste: (content: string, mode: 'auto' | 'html' | 'markdown' | 'text', title?: string) => void;
  onUploadFile: (file: File) => void;
  onLoadSample: () => void;
  onOpenRecent: (entry: RecentDocEntry) => void;
  onDeleteRecent: (id: string) => void;
  onClearRecent: () => void;
  onDismissError: () => void;
}

export function IntakeView({
  loading,
  error,
  recentDocs,
  onFetchUrl,
  onParsePaste,
  onUploadFile,
  onLoadSample,
  onOpenRecent,
  onDeleteRecent,
  onClearRecent,
  onDismissError,
}: IntakeViewProps) {
  const [tab, setTab] = useState<IntakeTab>('url');
  const [urlInput, setUrlInput] = useState('');
  const [pasteInput, setPasteInput] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteFormat, setPasteFormat] = useState<'auto' | 'html' | 'markdown' | 'text'>('auto');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || loading) return;
    onFetchUrl(urlInput.trim());
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteInput.trim()) return;
    onParsePaste(pasteInput, pasteFormat, pasteTitle.trim() || undefined);
  };

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    onUploadFile(file);
  };

  const formatTimestamp = (ts: number) => {
    try {
      return new Date(ts).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col items-center justify-start px-4 py-10 sm:px-8 sm:py-14">
      <div
        className="w-full max-w-2xl rounded-sm px-6 py-10 sm:px-12 sm:py-12 paper-sheet"
      >
        <div className="border-b pb-6" style={{ borderColor: 'rgba(82, 96, 110, 0.25)' }}>
          <h1
            className="font-serif-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl"
            style={{ color: '#000000', textWrap: 'balance' }}
          >
            Clean reading copies, prepared locally.
          </h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed" style={{ color: '#52606E' }}>
            Remove navigation clutter, ads, and trackers from any article. Edit text, highlight passages with notes, and save crisp PDFs directly from your browser.
          </p>
        </div>

        {/* Mode Tabs */}
        <div
          className="mt-6 flex flex-wrap items-center gap-1 rounded-md p-1"
          style={{ backgroundColor: '#EEF1F0' }}
          role="tablist"
          aria-label="Document input method"
        >
          {(
            [
              { id: 'url', label: 'Fetch URL' },
              { id: 'paste', label: 'Paste Content' },
              { id: 'upload', label: 'Upload File' },
            ] as Array<{ id: IntakeTab; label: string }>
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(item.id);
                  onDismissError();
                }}
                className={`flex-1 whitespace-nowrap rounded px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-[#FFFFFF] text-[#000000] shadow-xs' : 'text-[#52606E] hover:text-[#000000]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Error notice with recovery suggestion */}
        {error && (
          <div
            className="mt-5 rounded-md border px-4 py-3 text-sm leading-relaxed"
            style={{
              backgroundColor: '#F3F4F4',
              borderColor: '#52606E',
              color: '#000000',
            }}
            role="alert"
          >
            <p>{error}</p>
            {tab === 'url' && (
              <button
                type="button"
                onClick={() => {
                  setTab('paste');
                  onDismissError();
                }}
                className="mt-2 inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4 cursor-pointer"
                style={{ color: '#252F2F' }}
              >
                Switch to Paste Content instead
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Loading skeleton */}
        {loading ? (
          <div className="mt-8 space-y-4" aria-live="polite" aria-busy="true">
            <p className="text-sm" style={{ color: '#52606E' }}>
              Reading and cleaning locally…
            </p>
            <div className="skeleton-line h-6 w-3/4 rounded-sm" style={{ backgroundColor: '#DCE1DF' }} />
            <div className="skeleton-line h-4 w-full rounded-sm" style={{ backgroundColor: '#E6EAE8' }} />
            <div className="skeleton-line h-4 w-11/12 rounded-sm" style={{ backgroundColor: '#E6EAE8' }} />
            <div className="skeleton-line h-4 w-4/5 rounded-sm" style={{ backgroundColor: '#E6EAE8' }} />
          </div>
        ) : (
          <div className="mt-6">
            {tab === 'url' && (
              <form onSubmit={handleUrlSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="article-url-input"
                    className="block text-sm font-medium"
                    style={{ color: '#000000' }}
                  >
                    Web page address
                  </label>
                  <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <Globe
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                        style={{ color: '#52606E' }}
                      />
                      <input
                        id="article-url-input"
                        type="text"
                        inputMode="url"
                        autoComplete="off"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="https://example.org/essay"
                        className="h-11 w-full rounded-md border bg-white pl-10 pr-3 text-sm outline-none transition-colors focus:border-[#252F2F]"
                        style={{ borderColor: '#B6B9BC', color: '#000000' }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!urlInput.trim()}
                      className="h-11 whitespace-nowrap shrink-0 rounded-md px-5 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 bg-[#252F2F] text-[#d6dad6] hover:bg-[#393F3F]"
                    >
                      Fetch Page
                    </button>
                  </div>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: '#52606E' }}>
                  Fetched through your local server without cookies or browser history. Some sites block automated downloads—for those, copy the page HTML or text into Paste Content.
                </p>
              </form>
            )}

            {tab === 'paste' && (
              <form onSubmit={handlePasteSubmit} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="paste-title-input"
                      className="block text-sm font-medium"
                      style={{ color: '#000000' }}
                    >
                      Title (optional)
                    </label>
                    <input
                      id="paste-title-input"
                      type="text"
                      value={pasteTitle}
                      onChange={(e) => setPasteTitle(e.target.value)}
                      placeholder="Detected automatically if blank"
                      className="mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-sm outline-none focus:border-[#252F2F]"
                      style={{ borderColor: '#B6B9BC', color: '#000000' }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="paste-format-select"
                      className="block text-sm font-medium"
                      style={{ color: '#000000' }}
                    >
                      Format
                    </label>
                    <select
                      id="paste-format-select"
                      value={pasteFormat}
                      onChange={(e) =>
                        setPasteFormat(e.target.value as 'auto' | 'html' | 'markdown' | 'text')
                      }
                      className="mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-sm outline-none focus:border-[#252F2F]"
                      style={{ borderColor: '#B6B9BC', color: '#000000' }}
                    >
                      <option value="auto">Auto-detect</option>
                      <option value="html">HTML source</option>
                      <option value="markdown">Markdown</option>
                      <option value="text">Plain text</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="paste-content-textarea"
                    className="block text-sm font-medium"
                    style={{ color: '#000000' }}
                  >
                    Paste HTML, Markdown, or article text
                  </label>
                  <textarea
                    id="paste-content-textarea"
                    value={pasteInput}
                    onChange={(e) => setPasteInput(e.target.value)}
                    rows={7}
                    placeholder="Paste page source (<article>…</article>), Markdown notes, or copied text here…"
                    className="mt-1.5 w-full rounded-md border bg-white p-3 font-mono-tabular text-xs leading-relaxed outline-none focus:border-[#252F2F]"
                    style={{ borderColor: '#B6B9BC', color: '#000000' }}
                  />
                </div>

                <div className="flex items-center justify-between gap-4">
                  <p className="text-xs" style={{ color: '#52606E' }}>
                    Processed entirely inside your browser—nothing leaves your device.
                  </p>
                  <button
                    type="submit"
                    disabled={!pasteInput.trim()}
                    className="h-10 whitespace-nowrap shrink-0 rounded-md px-5 text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 bg-[#252F2F] text-[#d6dad6] hover:bg-[#393F3F]"
                  >
                    Clean &amp; Open
                  </button>
                </div>
              </form>
            )}

            {tab === 'upload' && (
              <div>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleFilePick(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-6 py-10 text-center transition-colors"
                  style={{
                    borderColor: isDragging ? '#252F2F' : '#B6B9BC',
                    backgroundColor: isDragging ? '#EEF1F0' : '#FAFBFB',
                  }}
                >
                  {isDragging ? (
                    <FileUp className="h-7 w-7" style={{ color: '#252F2F' }} />
                  ) : (
                    <Upload className="h-7 w-7" style={{ color: '#52606E' }} />
                  )}
                  <p className="mt-3 text-sm font-medium" style={{ color: '#000000' }}>
                    Drop a PDF, saved web page, or text file here
                  </p>
                  <p className="mt-1 text-xs" style={{ color: '#52606E' }}>
                    Supports .pdf, .html, .htm, .md, and .txt files — read locally on your device
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.html,.htm,.md,.markdown,.txt,application/pdf,text/html,text/plain,text/markdown"
                    className="hidden"
                    onChange={(e) => {
                      handleFilePick(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quiet sample trigger */}
        <div
          className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5"
          style={{ borderColor: 'rgba(82, 96, 110, 0.25)' }}
        >
          <span className="text-sm" style={{ color: '#52606E' }}>
            Want to try the editing, highlighting, and print controls first?
          </span>
          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-medium underline underline-offset-4 transition-opacity hover:opacity-75 cursor-pointer"
            style={{ color: '#000000' }}
          >
            <BookOpen className="h-4 w-4" />
            Load Sample Article
          </button>
        </div>

        {/* Recent local documents stored strictly in browser localStorage */}
        {recentDocs.length > 0 && (
          <div className="mt-8 border-t pt-6" style={{ borderColor: 'rgba(82, 96, 110, 0.25)' }}>
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-sans-ui text-sm font-bold" style={{ color: '#000000' }}>
                Recent Local Documents
              </h2>
              <button
                type="button"
                onClick={onClearRecent}
                className="text-xs underline underline-offset-4 transition-opacity hover:opacity-75 cursor-pointer"
                style={{ color: '#52606E' }}
              >
                Clear History
              </button>
            </div>
            <ul className="mt-3 divide-y" style={{ borderColor: 'rgba(82, 96, 110, 0.18)' }}>
              {recentDocs.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-3 py-2.5 border-b last:border-b-0"
                  style={{ borderColor: 'rgba(82, 96, 110, 0.16)' }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenRecent(entry)}
                    className="min-w-0 flex-1 text-left transition-opacity hover:opacity-70 cursor-pointer"
                  >
                    <div className="truncate text-sm font-medium" style={{ color: '#000000' }}>
                      {entry.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs" style={{ color: '#52606E' }}>
                      <span>{entry.siteName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{entry.wordCount} words</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{formatTimestamp(entry.updatedAt)}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecent(entry.id)}
                    aria-label={`Remove ${entry.title} from history`}
                    className="shrink-0 rounded p-1.5 transition-colors hover:bg-[#EEF1F0] cursor-pointer"
                    style={{ color: '#52606E' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
