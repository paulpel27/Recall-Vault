import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  MessageSquareText,
  Pencil,
  Star,
  Trash2,
} from 'lucide-react';
import {
  getChunksForDocument,
  getDocumentBlob,
  type DocumentChunk,
  type VaultDocument,
} from '../lib/db';
import { formatModelLabel } from '../lib/embeddingService';
import { ContextQAPanel } from './ContextQAPanel';

interface DocumentReaderProps {
  document: VaultDocument;
  matchedPassage?: string;
  matchScore?: number;
  matchedChunkIndex?: number;
  matchedPageNumber?: number;
  matchedSectionTitle?: string;
  onBack?: () => void;
  onToggleFavorite: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateMeta: (
    id: string,
    patch: { title: string; author: string; tags: string[] }
  ) => Promise<void>;
}

const SOURCE_LABELS: Record<VaultDocument['sourceType'], string> = {
  article: 'Article',
  pdf: 'PDF Manual',
  docx: 'Word (.docx)',
  txt: 'Text (.txt)',
  youtube: 'YouTube',
  note: 'Note',
};

const PARAGRAPHS_PER_BATCH = 60;
const CHUNKS_PREVIEW_BATCH = 24;

function formatDate(ts: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ts));
}

export const DocumentReader: React.FC<DocumentReaderProps> = ({
  document: doc,
  matchedPassage,
  matchScore,
  matchedChunkIndex,
  matchedPageNumber,
  matchedSectionTitle,
  onBack,
  onToggleFavorite,
  onDelete,
  onUpdateMeta,
}) => {
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showVectors, setShowVectors] = useState(false);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [visibleChunksCount, setVisibleChunksCount] = useState(CHUNKS_PREVIEW_BATCH);
  const [visibleParagraphs, setVisibleParagraphs] = useState(PARAGRAPHS_PER_BATCH);
  const [readerTab, setReaderTab] = useState<'read' | 'ask'>('read');
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(doc.title);
  const [editAuthor, setEditAuthor] = useState(doc.author ?? '');
  const [editTags, setEditTags] = useState(doc.tags.join(', '));

  useEffect(() => {
    setConfirmDelete(false);
    setShowVectors(false);
    setVisibleChunksCount(CHUNKS_PREVIEW_BATCH);
    setVisibleParagraphs(PARAGRAPHS_PER_BATCH);
    setReaderTab('read');
    setIsEditing(false);
    setEditTitle(doc.title);
    setEditAuthor(doc.author ?? '');
    setEditTags(doc.tags.join(', '));
  }, [doc.id, doc.title, doc.author, doc.tags]);

  useEffect(() => {
    if (!showVectors) return;
    let active = true;
    void getChunksForDocument(doc.id).then((list) => {
      if (active) setChunks(list);
    });
    return () => {
      active = false;
    };
  }, [doc.id, showVectors, doc.updatedAt]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${doc.title}\n\n${doc.content}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadPdf = async () => {
    const stored = await getDocumentBlob(doc.id);
    if (!stored?.blob) return;
    const blobUrl = URL.createObjectURL(stored.blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = stored.fileName || doc.pdfFileName || `${doc.title}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTags = editTags
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);
    await onUpdateMeta(doc.id, {
      title: editTitle.trim() || doc.title,
      author: editAuthor.trim(),
      tags: parsedTags,
    });
    setIsEditing(false);
  };

  const paragraphs = useMemo(
    () =>
      doc.content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean),
    [doc.content]
  );

  const displayedParagraphs = paragraphs.slice(0, visibleParagraphs);
  const remainingParagraphs = Math.max(0, paragraphs.length - visibleParagraphs);

  return (
    <article className="neu-raised rounded-3xl p-6 sm:p-8 flex flex-col">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="neu-btn neu-focus lg:hidden flex h-10 w-10 items-center justify-center rounded-xl shrink-0 cursor-pointer"
              aria-label="Back to results"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[var(--neu-ink-muted)]">
            <span className="text-[var(--neu-accent)] font-semibold">
              {SOURCE_LABELS[doc.sourceType]}
            </span>
            {doc.author && (
              <>
                <span aria-hidden="true">·</span>
                <span>{doc.author}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDate(doc.createdAt)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleFavorite(doc.id)}
            aria-label={doc.isFavorite ? 'Remove from starred' : 'Star this memory'}
            className={`neu-focus flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer ${
              doc.isFavorite ? 'neu-btn-pressed' : 'neu-btn'
            }`}
          >
            <Star
              className={`w-4 h-4 ${
                doc.isFavorite
                  ? 'fill-amber-500 text-amber-500'
                  : 'text-[var(--neu-ink-muted)]'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => setIsEditing((prev) => !prev)}
            aria-label="Edit details"
            className={`neu-focus flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer ${
              isEditing ? 'neu-btn-pressed' : 'neu-btn'
            }`}
          >
            <Pencil className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy text"
            className="neu-btn neu-focus flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>

          {(doc.hasPdfBlob || doc.pdfBlob) && (
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              aria-label="Download stored PDF"
              className="neu-btn neu-focus flex h-10 w-10 items-center justify-center rounded-xl cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
          )}

          {doc.url && (
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open original link"
              className="neu-btn neu-focus flex h-10 w-10 items-center justify-center rounded-xl"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}

          {confirmDelete ? (
            <div className="flex items-center gap-1.5 ml-1">
              <button
                type="button"
                onClick={() => onDelete(doc.id)}
                className="neu-focus rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer whitespace-nowrap"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="neu-btn neu-focus rounded-xl px-2.5 py-2 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete memory"
              className="neu-btn neu-focus flex h-10 w-10 items-center justify-center rounded-xl text-[var(--neu-ink-muted)] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Metadata Edit Form */}
      {isEditing ? (
        <form onSubmit={handleSaveEdit} className="mt-5 space-y-4">
          <input
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            className="neu-inset neu-focus w-full rounded-xl px-4 py-2.5 text-base font-semibold text-[var(--neu-ink)]"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={editAuthor}
              onChange={(e) => setEditAuthor(e.target.value)}
              placeholder="Author or channel"
              className="neu-inset neu-focus rounded-xl px-3.5 py-2 text-xs text-[var(--neu-ink)]"
            />
            <input
              type="text"
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="neu-inset neu-focus rounded-xl px-3.5 py-2 text-xs text-[var(--neu-ink)]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="neu-btn neu-focus rounded-xl px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="neu-btn-accent neu-focus rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Save Changes
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-4">
          <h2 className="text-xl sm:text-2xl font-bold leading-snug tracking-tight text-[var(--neu-ink)]">
            {doc.title}
          </h2>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--neu-ink-subtle)] font-mono tabular-nums">
            <span>{doc.wordCount.toLocaleString()} words</span>
            <span aria-hidden="true">·</span>
            <span>
              {doc.chunkCount.toLocaleString()} semantic {doc.chunkCount === 1 ? 'chunk' : 'chunks'}
            </span>
            {doc.pageCount && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {doc.extractedPageCount && doc.extractedPageCount !== doc.pageCount
                    ? `${doc.extractedPageCount}/${doc.pageCount} pages`
                    : `${doc.pageCount} pages`}
                </span>
              </>
            )}
            {doc.videoDuration && (
              <>
                <span aria-hidden="true">·</span>
                <span>{doc.videoDuration}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatModelLabel(doc.embeddingModel)}</span>
          </div>

          {doc.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--neu-ink-muted)]">
              {doc.tags.map((tag, i) => (
                <React.Fragment key={tag}>
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <span>#{tag}</span>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tactile Read vs Ask Document Mode Switcher */}
      <div className="mt-6 flex items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Document view mode"
          className="neu-inset-sm inline-flex items-center gap-1 rounded-2xl p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={readerTab === 'read'}
            onClick={() => setReaderTab('read')}
            className={`neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              readerTab === 'read'
                ? 'neu-raised-sm text-[var(--neu-accent)]'
                : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Read Document</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={readerTab === 'ask'}
            onClick={() => setReaderTab('ask')}
            className={`neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              readerTab === 'ask'
                ? 'neu-raised-sm text-[var(--neu-accent)]'
                : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
            <span>Ask Questions</span>
          </button>
        </div>
      </div>

      <div className="neu-divider my-5" />

      {readerTab === 'ask' ? (
        <ContextQAPanel document={doc} />
      ) : (
        <>
          {/* Semantic Match Callout with Exact Page & Section Citation */}
          {matchedPassage && typeof matchScore === 'number' && (
            <div className="mb-6 neu-inset rounded-2xl p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--neu-accent)]">
                  Closest Semantic Passage
                  {typeof matchedPageNumber === 'number'
                    ? ` · Page ${matchedPageNumber}`
                    : typeof matchedChunkIndex === 'number'
                      ? ` · Section ${matchedChunkIndex + 1} of ${doc.chunkCount}`
                      : ''}
                  {matchedSectionTitle ? ` · ${matchedSectionTitle}` : ''}
                </span>
                <span className="font-mono font-semibold tabular-nums text-[var(--neu-accent)]">
                  {Math.round(matchScore * 100)}% match
                </span>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--neu-ink)]">
                “{matchedPassage}”
              </p>
            </div>
          )}

          {/* Full Readable Prose (Progressive Windowing for Large Books/Manuals) */}
          <div className="space-y-4 text-[15px] leading-[1.72] text-[var(--neu-ink)] max-w-[68ch]">
            {displayedParagraphs.map((para, idx) => {
              const isPageMarker = /^\[Page \d+[^\]]*\]$/.test(para);
              if (isPageMarker) {
                return (
                  <div
                    key={idx}
                    className="pt-3 text-xs font-mono font-semibold text-[var(--neu-accent)] tabular-nums"
                  >
                    {para.slice(1, -1)}
                  </div>
                );
              }
              return <p key={idx}>{para}</p>;
            })}

            {remainingParagraphs > 0 && (
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleParagraphs((prev) => prev + PARAGRAPHS_PER_BATCH)
                  }
                  className="neu-btn neu-focus rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Load Next {Math.min(PARAGRAPHS_PER_BATCH, remainingParagraphs)} Paragraphs (
                  {remainingParagraphs.toLocaleString()} remaining)
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Inspect Local IndexedDB Vector Chunks */}
      <div className="mt-8 pt-5 border-t border-[var(--neu-groove-dark)]/40">
        <button
          type="button"
          onClick={() => setShowVectors((prev) => !prev)}
          className="neu-focus flex w-full items-center justify-between text-xs font-semibold text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)] cursor-pointer py-1"
        >
          <span>
            Inspect IndexedDB Vector Embeddings ({doc.chunkCount.toLocaleString()}{' '}
            {doc.chunkCount === 1 ? 'chunk' : 'chunks'} × 384 floats)
          </span>
          {showVectors ? (
            <ChevronUp className="w-4 h-4 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0" />
          )}
        </button>

        {showVectors && (
          <div className="mt-4 space-y-3">
            {chunks.slice(0, visibleChunksCount).map((chunk) => {
              const previewDims = Array.from(chunk.vector.slice(0, 6))
                .map((n) => n.toFixed(3))
                .join(', ');
              const bars = Array.from(chunk.vector.slice(0, 32));
              return (
                <div key={chunk.id} className="neu-inset-sm rounded-2xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[var(--neu-ink-muted)]">
                    <span>
                      Chunk #{chunk.chunkIndex + 1}
                      {typeof chunk.pageNumber === 'number' ? ` · Page ${chunk.pageNumber}` : ''}
                      {chunk.sectionTitle ? ` · ${chunk.sectionTitle}` : ''}
                    </span>
                    <span>
                      {chunk.embeddingModel} · {(chunk.vector.byteLength / 1024).toFixed(2)} KB
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--neu-ink)] line-clamp-3">
                    {chunk.text}
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <div
                      className="flex items-end gap-[2px] h-6"
                      aria-label="Vector embedding fingerprint"
                    >
                      {bars.map((v, i) => {
                        const heightPct = Math.max(14, Math.min(100, Math.abs(v) * 420));
                        return (
                          <span
                            key={i}
                            className={`w-[3px] rounded-full ${
                              v >= 0
                                ? 'bg-[var(--neu-accent)]/85'
                                : 'bg-[var(--neu-ink-subtle)]/55'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        );
                      })}
                    </div>
                    <span className="font-mono text-[11px] text-[var(--neu-ink-subtle)] truncate">
                      [{previewDims}, …]
                    </span>
                  </div>
                </div>
              );
            })}

            {chunks.length > visibleChunksCount && (
              <button
                type="button"
                onClick={() => setVisibleChunksCount((prev) => prev + CHUNKS_PREVIEW_BATCH)}
                className="neu-btn neu-focus rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Show More Vector Chunks ({(chunks.length - visibleChunksCount).toLocaleString()} remaining)
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
