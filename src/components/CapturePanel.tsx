import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  FileUp,
  Globe,
  Loader2,
  Lock,
  NotebookPen,
  PlayCircle,
  Upload,
  X,
} from 'lucide-react';
import type { SourceType, VaultDocument } from '../lib/db';
import {
  extractDocxDocument,
  extractPdfDocument,
  extractTextDocument,
  inspectUrlMetadata,
  PdfExtractionCancelledError,
  PdfPasswordRequiredError,
  type ExtractedPdfResult,
  type ExtractedStructuredDocument,
  type PdfExtractionProgress,
} from '../lib/ingest';
import { countWords } from '../lib/semanticLocal';
import { ingestDocument, type IngestProgress } from '../lib/vaultEngine';

export type CaptureTab = 'text' | 'file' | 'url';

export interface PrefillCapture {
  tab?: CaptureTab;
  title?: string;
  url?: string;
  content?: string;
  file?: File;
}

interface CapturePanelProps {
  prefill?: PrefillCapture | null;
  onSaved: (doc: VaultDocument) => void;
  onCancel?: () => void;
}

const LARGE_FILE_BLOB_THRESHOLD_BYTES = 15 * 1024 * 1024; // 15 MB
const LARGE_TEXT_EDITOR_THRESHOLD_CHARS = 45_000;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const CapturePanel: React.FC<CapturePanelProps> = ({
  prefill,
  onSaved,
  onCancel,
}) => {
  const [activeTab, setActiveTab] = useState<CaptureTab>(prefill?.tab ?? 'text');
  const [title, setTitle] = useState(prefill?.title ?? '');
  const [sourceType, setSourceType] = useState<SourceType>('article');
  const [author, setAuthor] = useState('');
  const [url, setUrl] = useState(prefill?.url ?? '');
  const [tagsInput, setTagsInput] = useState('');
  const [content, setContent] = useState(prefill?.content ?? '');
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(undefined);

  // Uploaded file state (PDF, DOCX, or TXT/MD)
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [extractedPdf, setExtractedPdf] = useState<ExtractedPdfResult | null>(null);
  const [extractedStructured, setExtractedStructured] =
    useState<ExtractedStructuredDocument | null>(null);
  const [extractProgress, setExtractProgress] = useState<PdfExtractionProgress | null>(null);
  const [extractingLabel, setExtractingLabel] = useState<string | null>(null);
  const [keepOriginalBlob, setKeepOriginalBlob] = useState(true);
  const [showRawLargeText, setShowRawLargeText] = useState(false);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Async feedback states
  const [isExtracting, setIsExtracting] = useState(false);
  const [isInspectingUrl, setIsInspectingUrl] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [ingestProgress, setIngestProgress] = useState<IngestProgress | null>(null);
  const [urlHint, setUrlHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.tab) setActiveTab(prefill.tab);
    if (prefill.title) setTitle(prefill.title);
    if (prefill.url) {
      setUrl(prefill.url);
      void handleInspectUrl(prefill.url);
    }
    if (prefill.content) setContent(prefill.content);
    if (prefill.file) {
      void handleFileSelection(prefill.file);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const runPdfExtraction = async (file: File, password?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setActiveTab('file');
    setPendingFile(file);
    setExtractedPdf(null);
    setExtractedStructured(null);
    setShowRawLargeText(false);
    setNeedsPassword(false);
    setError(null);
    setIsExtracting(true);
    setExtractingLabel(null);
    setExtractProgress({
      phase: 'opening',
      currentPage: 0,
      totalPages: 0,
      extractedPages: 0,
      emptyPages: 0,
      failedPages: 0,
      wordsSoFar: 0,
      percent: 2,
    });

    try {
      const result = await extractPdfDocument(file, {
        password,
        signal: controller.signal,
        onProgress: (prog) => setExtractProgress(prog),
      });

      setTitle(result.title);
      setContent(result.content);
      setSourceType('pdf');
      setAuthor(result.author || 'Local PDF Document');
      setExtractedPdf(result);
      setKeepOriginalBlob(file.size <= LARGE_FILE_BLOB_THRESHOLD_BYTES);
      setPdfPassword('');
    } catch (err) {
      if (err instanceof PdfExtractionCancelledError) {
        setError('PDF extraction cancelled.');
      } else if (err instanceof PdfPasswordRequiredError) {
        setNeedsPassword(true);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to extract text from this PDF file.'
        );
      }
    } finally {
      setIsExtracting(false);
      setExtractProgress(null);
    }
  };

  const runStructuredFileExtraction = async (
    file: File,
    kind: 'docx' | 'txt'
  ) => {
    abortRef.current?.abort();
    setActiveTab('file');
    setPendingFile(file);
    setExtractedPdf(null);
    setExtractedStructured(null);
    setExtractProgress(null);
    setShowRawLargeText(false);
    setNeedsPassword(false);
    setError(null);
    setIsExtracting(true);
    setExtractingLabel(
      kind === 'docx'
        ? `Parsing Word document "${file.name}" locally…`
        : `Reading text file "${file.name}" locally…`
    );

    try {
      const result =
        kind === 'docx'
          ? await extractDocxDocument(file)
          : await extractTextDocument(file);

      setTitle(result.title);
      setContent(result.content);
      setSourceType(result.sourceType);
      setAuthor(kind === 'docx' ? 'Local Word Document' : 'Local Text File');
      setExtractedStructured(result);
      setKeepOriginalBlob(file.size <= LARGE_FILE_BLOB_THRESHOLD_BYTES);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Unable to extract text from this ${kind.toUpperCase()} file.`
      );
    } finally {
      setIsExtracting(false);
      setExtractingLabel(null);
    }
  };

  const handleFileSelection = async (file: File) => {
    setError(null);
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
      await runPdfExtraction(file);
      return;
    }

    if (
      lower.endsWith('.docx') ||
      file.type ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      await runStructuredFileExtraction(file, 'docx');
      return;
    }

    if (lower.endsWith('.doc')) {
      setActiveTab('file');
      setError(
        'Legacy binary .doc files cannot be parsed directly in the browser. Save the document as .docx or .pdf and upload it here.'
      );
      return;
    }

    if (
      lower.endsWith('.txt') ||
      lower.endsWith('.md') ||
      lower.endsWith('.markdown') ||
      lower.endsWith('.csv') ||
      lower.endsWith('.log') ||
      file.type.startsWith('text/')
    ) {
      await runStructuredFileExtraction(file, 'txt');
      return;
    }

    setError(
      'Supported file formats: PDF (.pdf), Word (.docx), Plain Text (.txt), and Markdown (.md).'
    );
  };

  const handleCancelActiveWork = () => {
    abortRef.current?.abort();
  };

  const handleUnlockPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || !pdfPassword) return;
    await runPdfExtraction(pendingFile, pdfPassword);
  };

  const handleInspectUrl = async (targetUrl?: string) => {
    const raw = (targetUrl ?? url).trim();
    if (!raw) return;
    setError(null);
    setUrlHint(null);
    setIsInspectingUrl(true);

    try {
      const result = await inspectUrlMetadata(raw);
      setUrl(result.normalizedUrl);
      setSourceType(result.sourceType);
      if (!title.trim() || title.startsWith('YouTube Video')) {
        setTitle(result.title);
      }
      if (result.author) setAuthor(result.author);
      setThumbnailUrl(result.thumbnailUrl);

      if (result.sourceType === 'youtube') {
        setUrlHint(
          'Video details loaded. Paste the transcript, chapters, or your key takeaways below so semantic search and Q&A can recall specific concepts from this talk.'
        );
      } else {
        setUrlHint(
          'Link recognized. Because websites restrict cross-origin scraping from local browsers, paste the article text or key excerpts below to index it for offline search.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please enter a valid http or https URL.');
    } finally {
      setIsInspectingUrl(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedContent = content.trim();
    const trimmedTitle = title.trim();

    if (!trimmedContent && !trimmedTitle) {
      setError('Paste some text, upload a PDF/DOCX/TXT file, or add notes before saving.');
      return;
    }

    const inferredTitle =
      trimmedTitle ||
      trimmedContent.split('\n')[0].replace(/^#+\s*/, '').slice(0, 78).trim() ||
      'Saved Note';

    const effectiveContent =
      trimmedContent || `${inferredTitle}${author ? ` by ${author}` : ''}${url ? ` (${url})` : ''}`;

    const parsedTags = tagsInput
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSaving(true);
    setIngestProgress({ phase: 'chunking', done: 0, total: 1 });

    try {
      const usingUneditedPdfPages =
        extractedPdf && !showRawLargeText ? extractedPdf.pages : undefined;
      const usingUneditedSections =
        extractedStructured && !showRawLargeText
          ? extractedStructured.sections
          : undefined;

      const activeFileMeta = extractedPdf ?? extractedStructured;

      const { document: saved } = await ingestDocument(
        {
          title: inferredTitle,
          content: effectiveContent,
          sourceType,
          url: url.trim() || undefined,
          author: author.trim() || undefined,
          tags: parsedTags,
          pageCount: extractedPdf?.pageCount,
          extractedPageCount: extractedPdf?.extractedPageCount,
          pages: usingUneditedPdfPages,
          sections: usingUneditedSections,
          thumbnailUrl,
          pdfFileName: activeFileMeta?.fileName,
          pdfSizeBytes: activeFileMeta?.sizeBytes,
          pdfBlob:
            activeFileMeta && pendingFile && keepOriginalBlob
              ? pendingFile
              : undefined,
        },
        undefined,
        {
          signal: controller.signal,
          onProgress: (prog) => setIngestProgress(prog),
        }
      );
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to IndexedDB.');
    } finally {
      setIsSaving(false);
      setIngestProgress(null);
    }
  };

  const activeFileSummary = extractedPdf ?? extractedStructured;
  const wordCount =
    extractedPdf && !showRawLargeText
      ? extractedPdf.wordCount
      : extractedStructured && !showRawLargeText
        ? extractedStructured.wordCount
        : countWords(content);
  const isVeryLargeContent = content.length > LARGE_TEXT_EDITOR_THRESHOLD_CHARS;

  return (
    <div className="neu-raised rounded-3xl p-6 sm:p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[var(--neu-ink)]">
            Add to Local Vault
          </h2>
          <p className="mt-1 text-sm text-[var(--neu-ink-muted)]">
            Upload PDF, DOCX, or TXT files, paste articles, or save links. Text and 384-dimensional vectors are stored locally in IndexedDB for offline search and Q&amp;A.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Capture source type"
          className="neu-inset-sm inline-flex items-center gap-1 rounded-2xl p-1.5"
        >
          {(
            [
              { id: 'text', label: 'Paste Text', icon: NotebookPen },
              { id: 'file', label: 'Upload File', icon: FileUp },
              { id: 'url', label: 'Share URL', icon: Globe },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(id);
                  setError(null);
                  if (id === 'text' && (sourceType === 'pdf' || sourceType === 'docx')) {
                    setSourceType('article');
                  }
                }}
                className={`neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'neu-raised-sm text-[var(--neu-accent)]'
                    : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="neu-divider my-6" />

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Unified File Upload Drop Zone (PDF, DOCX, TXT, MD) */}
        {activeTab === 'file' && (
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.txt,.md,.markdown,.csv,text/plain,text/markdown"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileSelection(f);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFileSelection(f);
              }}
              onClick={() => {
                if (!isExtracting) fileInputRef.current?.click();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (!isExtracting && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`neu-inset neu-focus flex flex-col items-center justify-center rounded-2xl px-6 py-9 text-center transition-all ${
                isExtracting ? 'cursor-default' : 'cursor-pointer'
              } ${isDragging ? 'ring-2 ring-[var(--neu-accent)]' : ''}`}
            >
              {isExtracting && extractProgress ? (
                <div className="w-full max-w-md space-y-3">
                  <div className="flex items-center justify-center gap-2.5">
                    <Loader2 className="w-5 h-5 animate-spin text-[var(--neu-accent)]" />
                    <span className="text-sm font-semibold text-[var(--neu-ink)]">
                      {extractProgress.phase === 'opening'
                        ? 'Streaming PDF index (low-memory mode)…'
                        : extractProgress.phase === 'outline'
                          ? 'Reading table of contents & bookmarks…'
                          : extractProgress.phase === 'cleaning'
                            ? 'Stripping running headers & normalizing paragraphs…'
                            : `Extracting page ${extractProgress.currentPage.toLocaleString()} of ${extractProgress.totalPages.toLocaleString()}`}
                    </span>
                  </div>

                  <div className="neu-raised-sm h-3 w-full rounded-full overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full bg-[var(--neu-accent)] transition-all duration-150"
                      style={{ width: `${Math.max(4, extractProgress.percent)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--neu-ink-muted)]">
                    <span>
                      {pendingFile ? formatFileSize(pendingFile.size) : ''} ·{' '}
                      {extractProgress.wordsSoFar.toLocaleString()} words
                    </span>
                    <span>{extractProgress.percent}%</span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancelActiveWork();
                    }}
                    className="neu-btn neu-focus inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel Extraction</span>
                  </button>
                </div>
              ) : isExtracting ? (
                <div className="flex flex-col items-center gap-3 py-2">
                  <Loader2 className="w-7 h-7 animate-spin text-[var(--neu-accent)]" />
                  <p className="text-sm font-semibold text-[var(--neu-ink)]">
                    {extractingLabel || 'Extracting document locally…'}
                  </p>
                </div>
              ) : extractedPdf ? (
                <div className="space-y-2 max-w-xl">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-semibold text-[var(--neu-ink)]">
                    {extractedPdf.fileName}
                  </p>
                  <p className="font-mono text-xs tabular-nums text-[var(--neu-ink-muted)]">
                    PDF · {formatFileSize(extractedPdf.sizeBytes)} ·{' '}
                    {extractedPdf.extractedPageCount.toLocaleString()} of{' '}
                    {extractedPdf.pageCount.toLocaleString()} pages ·{' '}
                    {extractedPdf.wordCount.toLocaleString()} words
                  </p>
                  <p className="text-xs text-[var(--neu-ink-subtle)]">
                    {extractedPdf.outlineCount > 0
                      ? `${extractedPdf.outlineCount} chapters mapped · `
                      : ''}
                    {extractedPdf.strippedRunningHeaders > 0
                      ? `${extractedPdf.strippedRunningHeaders} running headers cleaned · `
                      : ''}
                    {extractedPdf.emptyOrImagePageCount > 0
                      ? `${extractedPdf.emptyOrImagePageCount} image-only pages skipped · `
                      : ''}
                    Reading order &amp; columns preserved
                  </p>
                  <span className="inline-block pt-1 text-xs font-medium text-[var(--neu-accent)]">
                    Click or drop another PDF, DOCX, or TXT file to replace
                  </span>
                </div>
              ) : extractedStructured ? (
                <div className="space-y-2 max-w-xl">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-semibold text-[var(--neu-ink)]">
                    {extractedStructured.fileName}
                  </p>
                  <p className="font-mono text-xs tabular-nums text-[var(--neu-ink-muted)]">
                    {extractedStructured.sourceType.toUpperCase()} ·{' '}
                    {formatFileSize(extractedStructured.sizeBytes)} ·{' '}
                    {extractedStructured.sectionCount}{' '}
                    {extractedStructured.sectionCount === 1 ? 'section' : 'sections'} ·{' '}
                    {extractedStructured.wordCount.toLocaleString()} words
                  </p>
                  <p className="text-xs text-[var(--neu-ink-subtle)]">
                    Headings, lists, and tables preserved for precise semantic search &amp; Q&amp;A
                  </p>
                  <span className="inline-block pt-1 text-xs font-medium text-[var(--neu-accent)]">
                    Click or drop another PDF, DOCX, or TXT file to replace
                  </span>
                </div>
              ) : (
                <>
                  <div className="neu-raised-sm flex h-14 w-14 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
                    <Upload className="w-6 h-6" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-[var(--neu-ink)]">
                    Drop a PDF, Word (.docx), Text (.txt), or Markdown (.md) file
                  </p>
                  <p className="mt-1 text-xs text-[var(--neu-ink-muted)]">
                    Parsed 100% inside your browser — supports large 50 MB+ PDFs, Word tables &amp; headings, and UTF-8 / UTF-16 text files
                  </p>
                </>
              )}
            </div>

            {/* Password Unlock Box for Encrypted PDFs */}
            {needsPassword && pendingFile && (
              <div className="neu-raised-sm rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--neu-ink)] shrink-0">
                  <Lock className="w-4 h-4 text-[var(--neu-accent)]" />
                  <span>PDF Password</span>
                </div>
                <input
                  type="password"
                  value={pdfPassword}
                  onChange={(e) => setPdfPassword(e.target.value)}
                  placeholder="Enter password to unlock locally"
                  className="neu-inset neu-focus flex-1 rounded-xl px-3.5 py-2 text-sm text-[var(--neu-ink)]"
                />
                <button
                  type="button"
                  onClick={(e) => void handleUnlockPdf(e)}
                  disabled={!pdfPassword}
                  className="neu-btn-accent neu-focus rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  Unlock &amp; Extract
                </button>
              </div>
            )}

            {/* Binary Storage Option with Quota-Safe Default for Large Files */}
            {activeFileSummary && (
              <div className="space-y-1">
                <label className="inline-flex items-center gap-2.5 text-xs text-[var(--neu-ink-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={keepOriginalBlob}
                    onChange={(e) => setKeepOriginalBlob(e.target.checked)}
                    className="h-4 w-4 rounded accent-[var(--neu-accent)]"
                  />
                  <span>
                    Store original {formatFileSize(activeFileSummary.sizeBytes)} file in IndexedDB for offline download
                  </span>
                </label>
                {activeFileSummary.sizeBytes > LARGE_FILE_BLOB_THRESHOLD_BYTES &&
                  !keepOriginalBlob && (
                    <p className="text-[11px] text-[var(--neu-ink-subtle)] pl-6">
                      Unchecked automatically for files over 15 MB to protect browser storage quota — all extracted text, sections, and semantic vectors are still saved locally.
                    </p>
                  )}
              </div>
            )}
          </div>
        )}

        {/* URL / YouTube Inspector */}
        {activeTab === 'url' && (
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--neu-ink-muted)]">
              Article or YouTube URL
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or article link"
                className="neu-inset neu-focus flex-1 rounded-xl px-4 py-3 text-sm text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)]"
              />
              <button
                type="button"
                onClick={() => void handleInspectUrl()}
                disabled={isInspectingUrl || !url.trim()}
                className="neu-btn neu-focus inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {isInspectingUrl ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <PlayCircle className="w-4 h-4 text-[var(--neu-accent)]" />
                )}
                <span>Fetch Details</span>
              </button>
            </div>
            {urlHint && (
              <p className="text-xs leading-relaxed text-[var(--neu-ink-muted)]">{urlHint}</p>
            )}
          </div>
        )}

        {/* Title & Metadata Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="capture-title"
              className="block text-xs font-semibold text-[var(--neu-ink-muted)] mb-2"
            >
              Title
            </label>
            <input
              id="capture-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Cold-Climate Heat Pump Field Notes"
              className="neu-inset neu-focus w-full rounded-xl px-4 py-3 text-sm text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="capture-type"
                className="block text-xs font-semibold text-[var(--neu-ink-muted)] mb-2"
              >
                Category
              </label>
              <select
                id="capture-type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="neu-inset neu-focus w-full rounded-xl px-3.5 py-3 text-sm text-[var(--neu-ink)] cursor-pointer"
              >
                <option value="article">Article</option>
                <option value="pdf">PDF Manual</option>
                <option value="docx">Word (.docx)</option>
                <option value="txt">Text (.txt)</option>
                <option value="youtube">YouTube</option>
                <option value="note">Note</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="capture-author"
                className="block text-xs font-semibold text-[var(--neu-ink-muted)] mb-2"
              >
                Author / Source
              </label>
              <input
                id="capture-author"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Optional"
                className="neu-inset neu-focus w-full rounded-xl px-3.5 py-3 text-sm text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)]"
              />
            </div>
          </div>
        </div>

        {/* Tags & Optional URL */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="capture-tags"
              className="block text-xs font-semibold text-[var(--neu-ink-muted)] mb-2"
            >
              Topics (comma-separated)
            </label>
            <input
              id="capture-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="hvac, contracts, specs"
              className="neu-inset neu-focus w-full rounded-xl px-4 py-3 text-sm text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)]"
            />
          </div>

          {activeTab !== 'url' && (
            <div>
              <label
                htmlFor="capture-optional-url"
                className="block text-xs font-semibold text-[var(--neu-ink-muted)] mb-2"
              >
                Source URL (optional)
              </label>
              <input
                id="capture-optional-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="neu-inset neu-focus w-full rounded-xl px-4 py-3 text-sm text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)]"
              />
            </div>
          )}
        </div>

        {/* Main Body Textarea or Fast Large-Document Preview */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label
              htmlFor="capture-content"
              className="text-xs font-semibold text-[var(--neu-ink-muted)]"
            >
              {activeTab === 'file'
                ? 'Extracted Document Text'
                : activeTab === 'url'
                  ? 'Article Text, Transcript, or Key Takeaways'
                  : 'Article Text, Excerpt, or Notes'}
            </label>
            <div className="flex items-center gap-3">
              {isVeryLargeContent && (
                <button
                  type="button"
                  onClick={() => setShowRawLargeText((prev) => !prev)}
                  className="text-xs font-medium text-[var(--neu-accent)] hover:underline cursor-pointer"
                >
                  {showRawLargeText ? 'Switch to Fast Preview' : 'Edit Full Raw Text'}
                </button>
              )}
              <span className="font-mono text-xs tabular-nums text-[var(--neu-ink-subtle)]">
                {wordCount.toLocaleString()} words
              </span>
            </div>
          </div>

          {isVeryLargeContent && !showRawLargeText ? (
            <div className="neu-inset rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--neu-ink-muted)]">
                <span className="font-semibold text-[var(--neu-ink)]">
                  Large Document Preview (fast non-blocking view)
                </span>
                <span className="font-mono tabular-nums">
                  {extractedPdf
                    ? `${extractedPdf.extractedPageCount.toLocaleString()} pages · ${content.length.toLocaleString()} chars`
                    : `${content.length.toLocaleString()} chars`}
                </span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--neu-ink-muted)] max-h-56 overflow-y-auto pr-2">
                {content.slice(0, 3500)}
                {content.length > 3500
                  ? `\n\n… ${(content.length - 3500).toLocaleString()} additional characters ready for vector indexing.`
                  : ''}
              </pre>
            </div>
          ) : (
            <textarea
              id="capture-content"
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste full article text, technical notes, or video transcript here. Recall Vault splits long entries into overlapping semantic passages so concept search and context Q&A find exact answers."
              className="neu-inset neu-focus w-full rounded-2xl p-4 text-sm leading-relaxed text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)] resize-y"
            />
          )}
        </div>

        {/* Live Batch Indexing & IndexedDB Write Progress */}
        {isSaving && ingestProgress && (
          <div className="neu-inset-sm rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--neu-ink-muted)]">
              <span className="font-medium text-[var(--neu-ink)]">
                {ingestProgress.phase === 'chunking'
                  ? 'Building structured semantic passages…'
                  : ingestProgress.phase === 'embedding'
                    ? `Generating 384-dim vectors (${ingestProgress.done.toLocaleString()} / ${ingestProgress.total.toLocaleString()} passages)`
                    : `Writing vectors to IndexedDB (${ingestProgress.done.toLocaleString()} / ${ingestProgress.total.toLocaleString()})`}
              </span>
              <span className="font-mono tabular-nums">
                {ingestProgress.total > 0
                  ? `${Math.round((ingestProgress.done / ingestProgress.total) * 100)}%`
                  : ''}
              </span>
            </div>
            <div className="neu-raised-sm h-2.5 w-full rounded-full overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-[var(--neu-accent)] transition-all duration-150"
                style={{
                  width: `${
                    ingestProgress.total > 0
                      ? Math.max(5, Math.round((ingestProgress.done / ingestProgress.total) * 100))
                      : 15
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-xl bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Form Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <p className="text-xs text-[var(--neu-ink-subtle)]">
            Stored locally in IndexedDB · Zero API keys required
          </p>
          <div className="flex items-center gap-3">
            {isSaving ? (
              <button
                type="button"
                onClick={handleCancelActiveWork}
                className="neu-btn neu-focus rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
            ) : (
              onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="neu-btn neu-focus rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
                >
                  Cancel
                </button>
              )
            )}
            <button
              type="submit"
              disabled={isSaving || isExtracting}
              className="neu-btn-accent neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-6 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Indexing Vectors…</span>
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4" />
                  <span>Save &amp; Index Locally</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
