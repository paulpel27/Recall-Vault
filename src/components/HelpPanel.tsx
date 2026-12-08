import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  FileUp,
  Globe,
  HardDrive,
  Info,
  Mail,
  MessageSquareText,
  NotebookPen,
  Search,
  ShieldAlert,
} from 'lucide-react';

interface GuideSection {
  id: string;
  number: string;
  title: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
  steps: Array<{
    heading: string;
    detail: string;
  }>;
  tip?: string;
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'guide-search',
    number: '01.',
    title: 'Semantic Search — Finding Items by Concept',
    summary:
      'Search across everything you have saved using natural descriptions instead of exact keywords.',
    icon: Search,
    steps: [
      {
        heading: 'Describe the idea you remember',
        detail:
          'Open the Search view and type a natural phrase or half-remembered concept (for example, "that article about heat pump efficiency in winter" or "why thin foam fails for low bass"). You can also press the forward-slash key (/) anywhere in the app to jump straight into the search bar.',
      },
      {
        heading: 'Filter by source category',
        detail:
          'Use the segmented filter bar above the search console to narrow results to All, Articles, PDFs, DOCX, TXT, YouTube, Notes, or Starred memories. Filters update both semantic search results and your recent list instantly.',
      },
      {
        heading: 'Read exact matched passages and page citations',
        detail:
          'Each matching card shows a calibrated relevance percentage and the exact passage excerpt that best matches your concept. Click any result to open it in the reader, where the closest passage is highlighted along with its page number (for PDFs) or section heading (for DOCX and Markdown files).',
      },
    ],
    tip: 'If you remember a technical code or number (such as "Error Code E2" or "6 AWG"), semantic search blends conceptual similarity with exact-term weighting so both broad ideas and precise lookups surface at the top.',
  },
  {
    id: 'guide-qa',
    number: '02.',
    title: 'Asking Questions About Your Context (Offline Q&A)',
    summary:
      'Interrogate your entire local library or a single uploaded PDF, Word, or text file with grounded citations.',
    icon: MessageSquareText,
    steps: [
      {
        heading: 'Ask across your entire vault',
        detail:
          'In the main Search workspace, switch the segmented mode toggle from Semantic Search to Ask Context. Type a direct question—such as "What electrical breaker and clearance does the induction cooktop require?"—and click Ask Context. The engine retrieves the highest-scoring passages in IndexedDB, scores candidate sentences by semantic match and question intent (numbers, causes, steps, or summaries), and synthesizes a grounded answer with bracketed citations ([1], [2]).',
      },
      {
        heading: 'Ask questions inside one specific document',
        detail:
          'Open any PDF, DOCX, TXT file, article, or note in the reader panel and select the Ask Questions tab next to Read Document. Every answer is strictly scoped to that single document, making it ideal for querying long manuals, contracts, or study notes.',
      },
      {
        heading: 'Verify evidence and jump to sources',
        detail:
          'Every answer lists its Supporting Passages with confidence scores, page numbers, and section names. Click Context on any citation to expand the surrounding paragraph, or click the document title (in vault-wide mode) to open that source directly in the reader.',
      },
    ],
    tip: 'All question answering runs 100% locally in your browser without sending your text to external AI servers—so it works on airplanes, behind strict firewalls, and with zero API costs.',
  },
  {
    id: 'guide-files',
    number: '03.',
    title: 'Uploading PDF, Word (.docx), and Text (.txt / .md) Files',
    summary:
      'Import large manuals (45 MB+), Word documents with tables, and UTF-8 or UTF-16 text files directly into IndexedDB.',
    icon: FileUp,
    steps: [
      {
        heading: 'Upload via Capture or Drag-and-Drop anywhere',
        detail:
          'Click Add Memory in the top bar and open the Upload File tab, or simply drag any .pdf, .docx, .txt, or .md file from your computer and drop it anywhere on the Recall Vault window.',
      },
      {
        heading: 'High-precision streaming for large PDFs (45 MB+)',
        detail:
          'PDF files are read using 256 KB on-demand byte ranges directly from disk so large manuals do not exhaust browser memory. The extractor automatically detects two-column page layouts, fixes hyphenated line wraps, strips repeating running headers and footers, maps PDF chapter bookmarks, and releases each page immediately after reading. You can cancel a long extraction at any time, and password-protected PDFs will prompt inline for a password to unlock locally.',
      },
      {
        heading: 'Structured Word (.docx) and Text (.txt / .md) parsing',
        detail:
          'Word .docx documents are parsed locally in your browser while preserving headings as searchable sections, bullet lists, and pipe-formatted tables. Plain text and Markdown files automatically detect UTF-8, UTF-16LE, and UTF-16BE encodings and map Markdown headings into semantic sections. Note: legacy binary .doc files must be saved as .docx or .pdf first.',
      },
      {
        heading: 'Quota-safe binary storage option',
        detail:
          'For files under 15 MB, Recall Vault offers to keep the original binary file in an isolated IndexedDB blob store so you can download it offline later. For files over 15 MB, raw binary storage is unchecked by default to protect your browser storage quota—while 100% of the extracted text, chapter/page citations, and semantic vectors are saved locally.',
      },
    ],
    tip: 'Scanned image-only PDFs contain no selectable text layer. If the extractor reports 0 text pages, run OCR on the PDF first or paste your summary notes using the Paste Text tab.',
  },
  {
    id: 'guide-capture',
    number: '04.',
    title: 'Saving Articles, Personal Notes, and YouTube Links',
    summary:
      'Build a searchable archive of web reading, video lectures, and your own study notes.',
    icon: NotebookPen,
    steps: [
      {
        heading: 'Paste Text or Notes',
        detail:
          'In Capture → Paste Text, paste any article body, research excerpt, or personal note. Choose a category (Article, Note, etc.), add an optional author and comma-separated topics, and click Save & Index Locally. If you leave the title blank, Recall Vault automatically derives one from the opening line.',
      },
      {
        heading: 'Save YouTube & Web URLs',
        detail:
          'In Capture → Share URL, paste a YouTube or web link and click Fetch Details. For YouTube links, Recall Vault automatically loads the video title and channel name when online. Because browsers block cross-origin scraping of external websites, paste the video transcript, chapters, or article text into the body field so semantic search and Q&A can index every detail.',
      },
      {
        heading: 'Organize, edit, star, and inspect vectors',
        detail:
          'In the reader panel, use the toolbar icons to star important items, edit titles/authors/topics inline, copy full text, download stored original files, or delete entries. Expand Inspect IndexedDB Vector Embeddings at the bottom of any document to view the actual stored passage chunks and 384-dimensional float vectors.',
      },
    ],
  },
  {
    id: 'guide-model',
    number: '05.',
    title: 'In-Browser Neural Embedding Models (Transformers.js)',
    summary:
      'Choose between the Multilingual MiniLM-L12 model (50+ languages) or the compact English MiniLM-L6 model—both cached offline.',
    icon: Cpu,
    steps: [
      {
        heading: 'Instant local multilingual search out of the box',
        detail:
          'Immediately upon opening Recall Vault, an instant 384-dimensional local semantic engine is active with zero download delay. It handles accents, compound words, and stopwords across 12 languages completely offline from the very first second.',
      },
      {
        heading: 'Multilingual MiniLM-L12 (~118 MB) or English Compact MiniLM-L6 (~23 MB)',
        detail:
          'Open the Storage tab to pick your preferred Transformers.js model: Xenova/paraphrase-multilingual-MiniLM-L12-v2 (~118 MB quantized INT8) for 50+ languages and cross-language search, or Xenova/all-MiniLM-L6-v2 (~23 MB) for a lighter English-only footprint. The selected model downloads once into browser cache inside a Web Worker and wakes automatically offline on future visits.',
      },
      {
        heading: 'Upgrade existing items whenever you switch models',
        detail:
          'Once a neural model is active, new items are embedded with it automatically. Whenever you enable or switch models, click the Upgrade button in the Storage tab to re-embed previously saved documents into the active model’s vector space while preserving all page and section metadata.',
      },
    ],
  },
  {
    id: 'guide-storage',
    number: '06.',
    title: 'Local Storage, JSON Backups, and Installing as a PWA',
    summary:
      'Keep full ownership of your archive, back it up safely, and install Recall Vault like a native offline app.',
    icon: HardDrive,
    steps: [
      {
        heading: 'Export and import portable JSON backups',
        detail:
          'Open the Storage view and click Export Vault (.json) to download a single file containing all saved documents, metadata, and precomputed 384-dimensional vectors. Use Import Backup to restore your vault or move it to another browser or computer at any time.',
      },
      {
        heading: 'Manage browser storage and sample items',
        detail:
          'The Storage view displays real IndexedDB counts, vector memory size, cached ONNX weight size, and browser storage quota. You can remove the starter sample articles whenever you are ready, clear cached model weights, or wipe the local database completely.',
      },
      {
        heading: 'Install as a standalone offline PWA',
        detail:
          'Click Install App in the toolbar or Storage tab (or on iPhone/iPad, tap Share → Add to Home Screen in Safari). Once installed, Recall Vault launches in standalone mode without browser chrome, works completely offline via its Service Worker, and registers as a Share Target for saving links.',
      },
    ],
    tip: 'Because all data resides locally inside your browser profile, clearing site data or uninstalling your browser can erase IndexedDB storage. Export a JSON backup periodically for peace of mind.',
  },
  {
    id: 'guide-multilingual',
    number: '07.',
    title: 'Multilingual Support (12 European Languages & Cross-Language Search)',
    summary:
      'Store, search, and ask questions about texts in Dutch, French, German, Spanish, Portuguese, Polish, Danish, Norwegian, Finnish, Swedish, Italian, and English.',
    icon: Globe,
    steps: [
      {
        heading: 'Supported languages with full Unicode & diacritic handling',
        detail:
          'Recall Vault natively indexes and searches text in English, Dutch (Nederlands), French (Français), German (Deutsch), Spanish (Español), Portuguese (Português), Polish (Polski), Danish (Dansk), Norwegian (Norsk), Finnish (Suomi), Swedish (Svenska), and Italian (Italiano). Accented and special characters—such as é, è, ü, ö, ä, ß, ñ, ç, ł, ą, ę, å, ø, and æ—are preserved cleanly while searches remain forgiving even if you omit accents.',
      },
      {
        heading: 'Instant offline multilingual indexing (zero download)',
        detail:
          'The built-in instant semantic engine applies 12-language stopword filtering, diacritic folding, cross-lingual concept clusters, and character subword n-grams so long compound words (common in Dutch, German, Nordic languages, and Finnish) match reliably even before downloading any neural weights.',
      },
      {
        heading: 'True cross-language search with Multilingual MiniLM-L12',
        detail:
          'For the highest conceptual accuracy across European languages—and true cross-language retrieval—open the Storage tab and activate Multilingual MiniLM-L12 (Xenova/paraphrase-multilingual-MiniLM-L12-v2, ~118 MB cached once offline). With this model active, you can even search or ask a question in Dutch, German, or French and retrieve relevant passages from an English, Spanish, or Italian document.',
      },
      {
        heading: 'Asking context questions in your own language',
        detail:
          'Offline Q&A (Ask Context and per-document Ask Questions) detects summary, numerical, causal ("why / waarom / warum / pourquoi"), and procedural ("how to / hoe / wie / comment") question intent across all 12 supported languages and returns grounded, cited passages straight from your saved files.',
      },
    ],
    tip: 'If you have previously indexed documents with English MiniLM-L6 and later switch to Multilingual MiniLM-L12, open the Storage tab and click Upgrade Items so all documents share the same multilingual vector space.',
  },
];

interface HelpPanelProps {
  onNavigate?: (view: 'search' | 'library' | 'capture' | 'storage') => void;
  onReplayWalkthrough?: () => void;
}

export const HelpPanel: React.FC<HelpPanelProps> = ({
  onNavigate,
  onReplayWalkthrough,
}) => {
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    'guide-search': true,
    'guide-qa': true,
    'guide-files': true,
    'guide-capture': false,
    'guide-model': false,
    'guide-storage': false,
    'guide-multilingual': true,
  });

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    for (const s of GUIDE_SECTIONS) next[s.id] = true;
    setOpenSections(next);
  };

  const collapseAll = () => {
    const next: Record<string, boolean> = {};
    for (const s of GUIDE_SECTIONS) next[s.id] = false;
    setOpenSections(next);
  };

  const scrollToSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: true }));
    setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Hero Overview: What This App Is For */}
      <section className="neu-raised rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--neu-ink)] leading-[1.15]">
              Help &amp; User Guide
            </h1>
            <p className="mt-2.5 text-sm sm:text-base text-[var(--neu-ink-muted)] leading-relaxed">
              <strong className="font-semibold text-[var(--neu-ink)]">Recall Vault</strong> is a local-first personal
              &ldquo;Second Brain&rdquo; Progressive Web App designed to store and search everything you read and watch—articles,
              large PDF manuals, Word (<span className="font-mono text-xs">.docx</span>) files, plain text (
              <span className="font-mono text-xs">.txt</span> / <span className="font-mono text-xs">.md</span>) files, notes, and
              YouTube talks—completely offline inside your browser&rsquo;s IndexedDB database.
            </p>
          </div>

          {(onNavigate || onReplayWalkthrough) && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {onReplayWalkthrough && (
                <button
                  type="button"
                  onClick={onReplayWalkthrough}
                  className="neu-btn neu-focus whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Replay Walkthrough
                </button>
              )}
              {onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('capture')}
                    className="neu-btn-accent neu-focus whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Upload a File
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('search')}
                    className="neu-btn neu-focus whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Go to Search
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="neu-divider" />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm leading-relaxed text-[var(--neu-ink-muted)]">
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--neu-ink)]">
              Why it exists
            </h2>
            <p>
              People save hundreds of articles, PDF handbooks, Word documents, and videos in bookmarks and folders, then fail to find them later because keyword search breaks whenever you only remember the concept.
            </p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--neu-ink)]">
              How it works privately
            </h2>
            <p>
              Every document is split into structured passages, converted into 384-dimensional semantic vectors directly inside your browser, and saved in local IndexedDB so you can search by meaning and ask context questions offline.
            </p>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-bold text-[var(--neu-ink)]">
              Zero subscriptions, zero API keys
            </h2>
            <p>
              There are no user accounts, no cloud servers hoovering up your reading history, no monthly fees, and no external API keys required. Your knowledge archive belongs strictly to your device.
            </p>
          </div>
        </div>
      </section>

      {/* Quick Jump Index */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {GUIDE_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className="neu-btn neu-focus rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--neu-ink-muted)] hover:text-[var(--neu-accent)] whitespace-nowrap cursor-pointer"
            >
              {sec.number} {sec.title.split('—')[0].trim()}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={expandAll}
            className="neu-focus font-medium text-[var(--neu-accent)] hover:underline cursor-pointer"
          >
            Expand all
          </button>
          <span aria-hidden="true" className="text-[var(--neu-ink-subtle)]">
            ·
          </span>
          <button
            type="button"
            onClick={collapseAll}
            className="neu-focus font-medium text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)] hover:underline cursor-pointer"
          >
            Collapse all
          </button>
        </div>
      </section>

      {/* Detailed Feature Guides */}
      <section className="space-y-5" aria-label="Detailed instructions">
        {GUIDE_SECTIONS.map((section) => {
          const Icon = section.icon;
          const isOpen = !!openSections[section.id];
          return (
            <article
              key={section.id}
              id={section.id}
              className="neu-raised rounded-3xl p-6 sm:p-7 scroll-mt-24"
            >
              <button
                type="button"
                onClick={() => toggleSection(section.id)}
                aria-expanded={isOpen}
                className="neu-focus w-full flex items-start justify-between gap-4 text-left cursor-pointer"
              >
                <div className="flex items-start gap-4">
                  <div className="neu-inset-sm flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--neu-accent)] shrink-0 mt-0.5">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-[var(--neu-ink)]">
                      {section.number} {section.title}
                    </h2>
                    <p className="mt-1 text-sm text-[var(--neu-ink-muted)]">
                      {section.summary}
                    </p>
                  </div>
                </div>
                <span className="neu-btn flex h-9 w-9 items-center justify-center rounded-xl shrink-0 mt-0.5">
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {isOpen && (
                <div className="mt-6 space-y-5">
                  <div className="neu-divider" />

                  <div className="space-y-4">
                    {section.steps.map((step, idx) => (
                      <div key={step.heading} className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-5">
                        <div className="sm:col-span-4 flex items-baseline gap-2.5">
                          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--neu-accent)] shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <h3 className="text-sm font-bold text-[var(--neu-ink)]">
                            {step.heading}
                          </h3>
                        </div>
                        <p className="sm:col-span-8 text-sm leading-[1.7] text-[var(--neu-ink-muted)]">
                          {step.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  {section.tip && (
                    <div className="neu-inset rounded-2xl p-4 flex items-start gap-3 text-xs leading-relaxed text-[var(--neu-ink-muted)]">
                      <Info className="w-4 h-4 text-[var(--neu-accent)] shrink-0 mt-0.5" />
                      <p>
                        <strong className="font-semibold text-[var(--neu-ink)]">Tip:</strong>{' '}
                        {section.tip}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* Legal Disclaimer ("As Is" / No Liability) + Creator Information */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Disclaimer & No Liability */}
        <div className="neu-raised rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="neu-inset-sm flex h-10 w-10 items-center justify-center rounded-xl text-amber-600 dark:text-amber-400 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-bold text-[var(--neu-ink)]">
                Disclaimer &amp; No Liability
              </h2>
            </div>

            <p className="text-sm leading-[1.7] text-[var(--neu-ink-muted)]">
              This app is created and provided{' '}
              <strong className="font-semibold text-[var(--neu-ink)]">as is</strong>, without
              warranty of any kind, express or implied, including but not limited to accuracy,
              completeness, availability, or fitness for a particular purpose.
            </p>

            <p className="text-sm leading-[1.7] text-[var(--neu-ink-muted)]">
              <strong className="font-semibold text-[var(--neu-ink)]">
                No liability is accepted for any damage
              </strong>{' '}
              of any kind—including data loss, browser storage clearing, extraction omissions,
              or decisions made based on search results or answers—arising from the use of or
              inability to use this software.
            </p>
          </div>

          <div className="neu-inset-sm rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-[var(--neu-ink-subtle)]">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              Always maintain independent copies of critical files and periodically export JSON backups from the Storage section.
            </span>
          </div>
        </div>

        {/* About Peltagsoftware & Contact */}
        <div className="neu-raised rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="neu-inset-sm flex h-10 w-10 items-center justify-center rounded-xl text-[var(--neu-accent)] shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[var(--neu-ink)]">
                  About the Developer
                </h2>
                <p className="text-xs text-[var(--neu-ink-muted)]">
                  Independent software crafted in the Netherlands
                </p>
              </div>
            </div>

            <p className="text-sm leading-[1.7] text-[var(--neu-ink-muted)]">
              This software is created by{' '}
              <strong className="font-semibold text-[var(--neu-ink)]">Peltagsoftware</strong> in
              the Netherlands. Questions, feedback, or bug reports are always welcome via email,
              and you can explore other software projects online.
            </p>
          </div>

          <div className="space-y-3">
            <div className="neu-divider" />

            <div className="flex flex-col sm:flex-row flex-wrap gap-3 pt-1">
              <a
                href="mailto:peltagsoftware@gmail.com"
                className="neu-btn neu-focus inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-[var(--neu-ink)] hover:text-[var(--neu-accent)]"
              >
                <Mail className="w-4 h-4 text-[var(--neu-accent)] shrink-0" />
                <span>peltagsoftware@gmail.com</span>
              </a>

              <a
                href="https://info.pelsoft.org"
                target="_blank"
                rel="noopener noreferrer"
                className="neu-btn neu-focus inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-[var(--neu-ink)] hover:text-[var(--neu-accent)]"
              >
                <ExternalLink className="w-4 h-4 text-[var(--neu-accent)] shrink-0" />
                <span>info.pelsoft.org</span>
              </a>

              <a
                href="./privacy.html"
                target="_blank"
                rel="noopener noreferrer"
                className="neu-btn neu-focus inline-flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-[var(--neu-ink)] hover:text-[var(--neu-accent)]"
              >
                <ShieldAlert className="w-4 h-4 text-[var(--neu-accent)] shrink-0" />
                <span>Privacy Policy</span>
              </a>
            </div>

            <p className="text-xs text-[var(--neu-ink-subtle)]">
              Peltagsoftware · The Netherlands · Other projects at{' '}
              <a
                href="https://info.pelsoft.org"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--neu-accent)] hover:underline"
              >
                info.pelsoft.org
              </a>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
