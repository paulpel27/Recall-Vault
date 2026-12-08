import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  MessageSquareText,
  Trash2,
  X,
} from 'lucide-react';
import {
  askContextQuestion,
  suggestQuestionsForDocument,
  type AnswerCitation,
  type ContextAnswer,
} from '../lib/contextQA';
import type { SourceType, VaultDocument } from '../lib/db';
import { formatShortModelLabel } from '../lib/embeddingService';

interface ContextQAPanelProps {
  /** If provided, answers are strictly grounded in this single document. Otherwise queries the entire vault (filtered by sourceType). */
  document?: VaultDocument;
  sourceTypeFilter?: SourceType | 'all' | 'favorites';
  onOpenCitation?: (citation: AnswerCitation) => void;
}

const VAULT_EXAMPLE_QUESTIONS = [
  'Why do modern heat pumps maintain efficiency in freezing winter weather?',
  'What electrical breaker and clearance does the induction cooktop require?',
  'Why do thin foam panels fail to fix muddy bass in small rooms?',
  'How does bulk fermentation temperature change sourdough flavor?',
];

const SOURCE_LABELS: Record<SourceType, string> = {
  article: 'Article',
  pdf: 'PDF',
  docx: 'DOCX',
  txt: 'TXT',
  youtube: 'YouTube',
  note: 'Note',
};

/**
 * Renders the full supporting passage text with the best-matching sentence gently highlighted
 * so users immediately read the real document content without having to expand anything.
 */
function renderHighlightedExcerpt(excerpt: string, highlightedSentence: string): React.ReactNode {
  const cleanExcerpt = excerpt.trim();
  const needle = highlightedSentence.trim();
  if (!needle || needle.length < 12) return cleanExcerpt;

  const idx = cleanExcerpt.toLowerCase().indexOf(needle.toLowerCase());
  if (idx === -1) return cleanExcerpt;

  const before = cleanExcerpt.slice(0, idx);
  const match = cleanExcerpt.slice(idx, idx + needle.length);
  const after = cleanExcerpt.slice(idx + needle.length);

  return (
    <>
      {before}
      <mark className="rounded bg-[var(--neu-accent-soft)] px-1 py-0.5 text-[var(--neu-ink)] font-medium">
        {match}
      </mark>
      {after}
    </>
  );
}

export const ContextQAPanel: React.FC<ContextQAPanelProps> = ({
  document: scopedDoc,
  sourceTypeFilter = 'all',
  onOpenCitation,
}) => {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<ContextAnswer[]>([]);
  const [isAnswering, setIsAnswering] = useState(false);
  // Citations are OPEN by default so users always see the real text content immediately
  const [collapsedCitations, setCollapsedCitations] = useState<Record<string, boolean>>({});
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Reset thread when switching to a different single document
  useEffect(() => {
    setHistory([]);
    setQuestion('');
    setCollapsedCitations({});
  }, [scopedDoc?.id]);

  const suggestedQuestions = useMemo(() => {
    if (scopedDoc) return suggestQuestionsForDocument(scopedDoc);
    return VAULT_EXAMPLE_QUESTIONS;
  }, [scopedDoc]);

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || isAnswering) return;

    setIsAnswering(true);
    try {
      // Carry light topic hint from previous question for natural follow-ups
      const prevHint =
        history.length > 0 && trimmed.split(/\s+/).length <= 7
          ? history[0].question
          : undefined;

      const result = await askContextQuestion(trimmed, {
        documentId: scopedDoc?.id,
        sourceType: scopedDoc ? undefined : sourceTypeFilter,
        conversationHint: prevHint,
      });
      setHistory((prev) => [result, ...prev]);
      setQuestion('');
    } finally {
      setIsAnswering(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuestion(question);
    }
  };

  const handleDeleteEntry = (entryId: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== entryId));
  };

  const handleClearAll = () => {
    setHistory([]);
    setCollapsedCitations({});
    textareaRef.current?.focus();
  };

  const toggleExcerpt = (key: string) => {
    setCollapsedCitations((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      {/* Scope header & Delete All */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-[var(--neu-ink-muted)]">
          <MessageSquareText className="w-4 h-4 text-[var(--neu-accent)] shrink-0" />
          <span>
            {scopedDoc ? (
              <>
                Asking <strong className="font-semibold text-[var(--neu-ink)]">this document</strong> ·{' '}
                {scopedDoc.chunkCount.toLocaleString()} indexed passages · 100% offline
              </>
            ) : (
              <>
                Asking your <strong className="font-semibold text-[var(--neu-ink)]">local IndexedDB vault</strong> · grounded citations · zero API keys
              </>
            )}
          </span>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="neu-btn neu-focus inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete All Questions &amp; Results ({history.length})</span>
          </button>
        )}
      </div>

      {/* Spacious Multi-Line Question Input Console */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="relative">
          <textarea
            ref={textareaRef}
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              scopedDoc
                ? `Ask a detailed question about "${scopedDoc.title.slice(0, 56)}"…`
                : 'Ask a detailed question across your saved PDFs, Word (.docx), text files, and articles…'
            }
            aria-label="Ask a question about the saved context"
            className="neu-inset neu-focus w-full min-h-[112px] sm:min-h-[124px] rounded-2xl px-5 py-4 pr-14 text-base leading-relaxed text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)] resize-y"
          />
          {question && (
            <button
              type="button"
              onClick={() => {
                setQuestion('');
                textareaRef.current?.focus();
              }}
              aria-label="Clear question text"
              className="neu-btn neu-focus absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-[var(--neu-ink-subtle)]">
            Press <kbd className="font-mono font-semibold text-[var(--neu-ink-muted)]">Enter</kbd> to ask ·{' '}
            <kbd className="font-mono font-semibold text-[var(--neu-ink-muted)]">Shift+Enter</kbd> for a new line
          </span>

          <button
            type="submit"
            disabled={isAnswering || !question.trim()}
            className="neu-btn-accent neu-focus inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 h-11 rounded-xl px-6 text-sm font-semibold disabled:opacity-55 cursor-pointer"
          >
            {isAnswering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Analyzing…</span>
              </>
            ) : (
              <>
                <span>Ask Context</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Contextual Starter Questions (when thread is empty) */}
      {history.length === 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--neu-ink-subtle)] font-medium mr-1">
            Try asking:
          </span>
          {suggestedQuestions.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void submitQuestion(prompt)}
              className="neu-btn neu-focus rounded-xl px-3.5 py-2 text-xs font-medium text-[var(--neu-ink-muted)] hover:text-[var(--neu-accent)] cursor-pointer text-left"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Grounded Q&A Thread (Newest First) */}
      {history.length > 0 && (
        <div className="space-y-6 pt-1">
          {history.map((item) => (
            <div key={item.id} className="space-y-3.5">
              {/* Question Header + Delete Single Q&A Button */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-base sm:text-lg font-bold leading-snug text-[var(--neu-ink)]">
                    {item.question}
                  </h3>
                  <div className="font-mono text-[11px] tabular-nums text-[var(--neu-ink-subtle)]">
                    {item.elapsedMs} ms · {formatShortModelLabel(item.engineUsed)} · {item.citations.length}{' '}
                    {item.citations.length === 1 ? 'passage' : 'passages'}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteEntry(item.id)}
                  aria-label="Delete this question and answer"
                  title="Delete this question and its result"
                  className="neu-btn neu-focus inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-2 text-xs font-medium text-[var(--neu-ink-muted)] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              </div>

              {/* Synthesized Grounded Answer + Full Visible Source Passages */}
              <div className="neu-inset rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="space-y-3">
                  <p className="text-[15px] leading-[1.72] text-[var(--neu-ink)]">
                    {item.answerText}
                  </p>

                  {item.keyPoints.length > 2 && (
                    <ul className="space-y-2.5 pt-1 text-sm leading-[1.68] text-[var(--neu-ink-muted)]">
                      {item.keyPoints.slice(2).map((kp, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="font-mono text-xs font-semibold text-[var(--neu-accent)] mt-0.5 shrink-0">
                            [{kp.citationIndex}]
                          </span>
                          <span>{kp.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Grounded Evidence Passages — Real Text Shown Immediately */}
                {item.citations.length > 0 && (
                  <div className="pt-4 border-t border-[var(--neu-groove-dark)]/40 space-y-3">
                    <div className="text-xs font-semibold text-[var(--neu-ink-muted)]">
                      Supporting Passages From Your Documents ({item.citations.length})
                    </div>

                    <div className="space-y-3">
                      {item.citations.map((cit) => {
                        const key = `${item.id}-${cit.index}`;
                        const isCollapsed = !!collapsedCitations[key];
                        return (
                          <div key={key} className="neu-raised-sm rounded-2xl p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                <span className="font-mono font-bold text-[var(--neu-accent)]">
                                  [{cit.index}]
                                </span>
                                {onOpenCitation && !scopedDoc ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenCitation(cit)}
                                    className="neu-focus inline-flex items-center gap-1 font-semibold text-[var(--neu-ink)] hover:text-[var(--neu-accent)] hover:underline text-left cursor-pointer"
                                  >
                                    <span className="truncate max-w-[260px] sm:max-w-[380px]">
                                      {cit.documentTitle}
                                    </span>
                                    <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                                  </button>
                                ) : (
                                  <span className="font-semibold text-[var(--neu-ink)] truncate max-w-[260px] sm:max-w-[380px]">
                                    {cit.documentTitle}
                                  </span>
                                )}
                                <span aria-hidden="true" className="text-[var(--neu-ink-subtle)]">
                                  ·
                                </span>
                                <span className="text-[var(--neu-ink-muted)] font-mono tabular-nums">
                                  {SOURCE_LABELS[cit.sourceType]}
                                  {typeof cit.pageNumber === 'number'
                                    ? ` · Page ${cit.pageNumber}`
                                    : ''}
                                  {cit.sectionTitle ? ` · ${cit.sectionTitle}` : ''}
                                </span>
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-mono text-[11px] tabular-nums text-[var(--neu-accent)] font-semibold">
                                  {Math.round(cit.confidence * 100)}% match
                                </span>
                                <button
                                  type="button"
                                  onClick={() => toggleExcerpt(key)}
                                  aria-label={isCollapsed ? 'Show passage text' : 'Hide passage text'}
                                  className="neu-focus inline-flex items-center gap-1 text-[11px] font-medium text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)] cursor-pointer"
                                >
                                  <span>{isCollapsed ? 'Show text' : 'Hide text'}</span>
                                  {isCollapsed ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {!isCollapsed && (
                              <p className="text-sm leading-[1.7] text-[var(--neu-ink)] whitespace-pre-line">
                                {renderHighlightedExcerpt(cit.excerpt, cit.highlightedSentence)}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
