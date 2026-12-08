import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Database,
  FileUp,
  HardDrive,
  Search,
  X,
} from 'lucide-react';

interface StartupWalkthroughProps {
  isOpen: boolean;
  onClose: () => void;
  onFinishToCapture?: () => void;
}

interface WalkthroughStep {
  title: string;
  body: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STEPS: WalkthroughStep[] = [
  {
    title: 'Welcome to Recall Vault',
    body: 'Your local-first Second Brain for everything you read and watch—stored permanently inside your browser’s IndexedDB database.',
    detail:
      'No API keys, no accounts, and no monthly subscriptions. Everything stays private on your device and works offline.',
    icon: Database,
  },
  {
    title: 'Search by Concept & Ask Questions',
    body: 'Find half-remembered ideas—like "heat pump efficiency in winter"—even when your words do not match the title.',
    detail:
      'Switch to Ask Context in the main bar or open the Ask Questions tab inside any document for grounded offline answers with exact page and passage citations.',
    icon: Search,
  },
  {
    title: 'Upload PDF, DOCX, TXT, or Links',
    body: 'Drag and drop large PDFs (45 MB+), Word (.docx) documents, or plain text (.txt / .md) files anywhere onto the window.',
    detail:
      'You can also click Add Memory to paste articles, save YouTube links, or import files with full chapter, table, and page tracking.',
    icon: FileUp,
  },
  {
    title: 'Offline Model & Portable Backups',
    body: 'Instant local semantic search works immediately, and you can optionally cache the MiniLM-L6-v2 neural model (~23 MB) for offline AI embeddings.',
    detail:
      'Visit Storage anytime to export a JSON backup of your vault or install Recall Vault as a standalone offline app. Open Help whenever you need detailed guides.',
    icon: HardDrive,
  },
];

export const StartupWalkthrough: React.FC<StartupWalkthroughProps> = ({
  isOpen,
  onClose,
  onFinishToCapture,
}) => {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStepIndex((prev) => Math.min(STEPS.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const step = STEPS[stepIndex];
  const Icon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkthrough-title"
    >
      <div className="neu-raised w-full max-w-lg rounded-3xl p-6 sm:p-7 space-y-6">
        {/* Top Row: Step Counter + Skip/Close */}
        <div className="flex items-center justify-between gap-4">
          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--neu-accent)]">
            Step {stepIndex + 1} of {STEPS.length}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="neu-focus text-xs font-semibold text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)] px-2 py-1 cursor-pointer"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close walkthrough"
              className="neu-btn neu-focus flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step Body */}
        <div className="space-y-4">
          <div className="neu-inset-sm flex h-13 w-13 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
            <Icon className="w-6 h-6" />
          </div>

          <h2
            id="walkthrough-title"
            className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--neu-ink)]"
          >
            {step.title}
          </h2>

          <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--neu-ink)]">
            {step.body}
          </p>

          <p className="text-xs sm:text-sm leading-relaxed text-[var(--neu-ink-muted)]">
            {step.detail}
          </p>
        </div>

        {/* Interactive Progress Bars */}
        <div
          className="flex items-center gap-2"
          role="tablist"
          aria-label="Walkthrough steps"
        >
          {STEPS.map((s, idx) => {
            const active = idx === stepIndex;
            return (
              <button
                key={s.title}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
                onClick={() => setStepIndex(idx)}
                className={`neu-focus h-2 rounded-full transition-all cursor-pointer ${
                  active
                    ? 'w-10 bg-[var(--neu-accent)]'
                    : 'w-4 neu-inset-sm hover:opacity-80'
                }`}
              />
            );
          })}
        </div>

        <div className="neu-divider" />

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!isFirst ? (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                className="neu-btn neu-focus inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="neu-btn neu-focus whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold text-[var(--neu-ink-muted)] cursor-pointer"
              >
                Skip Tour
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {isLast && onFinishToCapture && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFinishToCapture();
                }}
                className="neu-btn neu-focus whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Upload a File
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={onClose}
                className="neu-btn-accent neu-focus inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-5 py-2 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <span>Get Started</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.min(STEPS.length - 1, prev + 1))}
                className="neu-btn-accent neu-focus inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-5 py-2 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
