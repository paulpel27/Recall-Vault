import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CircleHelp,
  Cpu,
  Database,
  FileText,
  HardDrive,
  Loader2,
  MessageSquareText,
  Moon,
  NotebookPen,
  PlayCircle,
  Plus,
  Search,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PrefillCapture } from './components/CapturePanel';
const CapturePanel = lazy(() =>
  import('./components/CapturePanel').then((m) => ({ default: m.CapturePanel }))
);
import { ContextQAPanel } from './components/ContextQAPanel';
import { DocumentReader } from './components/DocumentReader';
import { HelpPanel } from './components/HelpPanel';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { StartupWalkthrough } from './components/StartupWalkthrough';
import { StoragePanel } from './components/StoragePanel';
import type { AnswerCitation } from './lib/contextQA';
import {
  deleteDocument,
  getAllDocuments,
  getMeta,
  getVaultStorageStats,
  setMeta,
  toggleDocumentFavorite,
  updateDocumentMetadata,
  type SourceType,
  type VaultDocument,
  type VaultStorageStats,
} from './lib/db';
import {
  embeddingService,
  formatShortModelLabel,
  isNeuralModelId,
  NEURAL_MODELS,
  type EmbeddingEngineState,
  type NeuralModelId,
} from './lib/embeddingService';
import {
  ensureSeededVault,
  reindexVaultWithNeural,
  semanticSearchVault,
  type SemanticSearchResult,
} from './lib/vaultEngine';

type NavView = 'search' | 'library' | 'capture' | 'storage' | 'help';
type FilterScope = 'all' | SourceType | 'favorites';

const EXAMPLE_QUERIES = [
  'that article about heat pump efficiency in winter',
  'why thin foam panels fail for muddy room bass',
  'induction stove ventilation and error code E2',
  'owning personal knowledge without cloud subscriptions',
];

const SOURCE_LABELS: Record<SourceType, string> = {
  article: 'Article',
  pdf: 'PDF Manual',
  docx: 'Word (.docx)',
  txt: 'Text (.txt)',
  youtube: 'YouTube',
  note: 'Note',
};

function formatRelativeDate(ts: number): string {
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(ts));
}

export default function App() {
  const [view, setView] = useState<NavView>('search');
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [isLoadingVault, setIsLoadingVault] = useState(true);
  const [storageStats, setStorageStats] = useState<VaultStorageStats | null>(null);

  // Search, Q&A & filtering state
  const [consoleMode, setConsoleMode] = useState<'search' | 'ask'>('search');
  const [query, setQuery] = useState('');
  const [filterScope, setFilterScope] = useState<FilterScope>('all');
  const [searchResults, setSearchResults] = useState<SemanticSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchElapsedMs, setSearchElapsedMs] = useState<number | null>(null);
  const [activeCitationFocus, setActiveCitationFocus] = useState<AnswerCitation | null>(null);

  // Selected document for master-detail reader
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [mobileReaderOpen, setMobileReaderOpen] = useState(false);

  // Library sort
  const [librarySort, setLibrarySort] = useState<'recent' | 'words' | 'starred'>('recent');

  // Capture prefill (drag & drop or PWA Web Share Target)
  const [capturePrefill, setCapturePrefill] = useState<PrefillCapture | null>(null);
  const [isWindowDragging, setIsWindowDragging] = useState(false);

  // Neural embedding engine state
  const [engineState, setEngineState] = useState<EmbeddingEngineState>(() =>
    embeddingService.getState()
  );
  const [reindexProgress, setReindexProgress] = useState<{
    done: number;
    total: number;
    title: string;
  } | null>(null);

  // Light / Dark theme & Startup Walkthrough
  const [darkMode, setDarkMode] = useState(false);
  const [showWalkthrough, setShowWalkthrough] = useState(false);

  const searchInputRef = useRef<HTMLTextAreaElement | null>(null);

  const refreshVault = useCallback(async () => {
    const [docs, stats] = await Promise.all([
      getAllDocuments(),
      getVaultStorageStats(),
    ]);
    setDocuments(docs);
    setStorageStats(stats);
    setSelectedDocId((prev) => {
      if (prev && docs.some((d) => d.id === prev)) return prev;
      return docs[0]?.id ?? null;
    });
  }, []);

  // Bootstrap IndexedDB, starter library, theme, and Web Share Target params
  useEffect(() => {
    let mounted = true;

    async function init() {
      const savedTheme = await getMeta<'light' | 'dark'>('theme');
      if (mounted && savedTheme === 'dark') {
        setDarkMode(true);
        document.documentElement.classList.add('dark');
        document
          .querySelector('meta[name="theme-color"]')
          ?.setAttribute('content', '#1B2029');
      }

      const savedModel = await getMeta<NeuralModelId>('preferred_neural_model');
      if (
        mounted &&
        (savedModel === 'multilingual-minilm-l12-v2' || savedModel === 'minilm-l6-v2')
      ) {
        embeddingService.selectNeuralModel(savedModel);
      }

      const cached = await embeddingService.detectCachedWeights();
      if (mounted) {
        const currentPref = embeddingService.getState().selectedNeuralModel;
        if (cached[currentPref]) {
          void embeddingService.loadNeuralModel(currentPref);
        } else if (cached['multilingual-minilm-l12-v2']) {
          void embeddingService.loadNeuralModel('multilingual-minilm-l12-v2');
        } else if (cached['minilm-l6-v2']) {
          void embeddingService.loadNeuralModel('minilm-l6-v2');
        }
      }

      await ensureSeededVault();
      if (!mounted) return;
      await refreshVault();
      setIsLoadingVault(false);

      // Handle PWA Web Share Target (?title=...&text=...&url=...) and App Shortcuts (?view=...)
      const params = new URLSearchParams(window.location.search);
      const sharedTitle = params.get('title') || '';
      const sharedText = params.get('text') || '';
      const sharedUrl = params.get('url') || '';
      const shortcutView = params.get('view');

      if (sharedTitle || sharedText || sharedUrl) {
        const extractedUrl =
          sharedUrl ||
          (sharedText.match(/https?:\/\/[^\s]+/i)?.[0] ?? '');
        setCapturePrefill({
          tab: extractedUrl ? 'url' : 'text',
          title: sharedTitle,
          url: extractedUrl,
          content: sharedText,
        });
        setView('capture');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (shortcutView) {
        if (shortcutView === 'ask') {
          setView('search');
          setConsoleMode('ask');
        } else if (
          shortcutView === 'search' ||
          shortcutView === 'library' ||
          shortcutView === 'capture' ||
          shortcutView === 'storage' ||
          shortcutView === 'help'
        ) {
          setView(shortcutView);
        }
        window.history.replaceState({}, '', window.location.pathname);
      } else {
        const walkthroughSeen = await getMeta<boolean>('walkthrough_seen_v1');
        if (mounted && !walkthroughSeen) {
          setShowWalkthrough(true);
        }
      }

      // Handle OS File Handlers API (opening .pdf/.docx/.txt directly into the installed PWA)
      const launchQueue = (
        window as unknown as {
          launchQueue?: {
            setConsumer: (
              cb: (launchParams: {
                files?: Array<{ getFile: () => Promise<File> }>;
              }) => void
            ) => void;
          };
        }
      ).launchQueue;

      if (launchQueue) {
        launchQueue.setConsumer((launchParams) => {
          const handle = launchParams.files?.[0];
          if (!handle) return;
          void handle.getFile().then((file) => {
            setCapturePrefill({ tab: 'file', file });
            setView('capture');
          });
        });
      }
    }

    void init();
    return () => {
      mounted = false;
    };
  }, [refreshVault]);

  // Subscribe to Transformers.js worker state
  useEffect(() => {
    const unsubscribe = embeddingService.subscribe((next) => {
      setEngineState(next);
    });
    return unsubscribe;
  }, []);

  const handleSelectNeuralModel = useCallback((modelId: NeuralModelId) => {
    embeddingService.selectNeuralModel(modelId);
    void setMeta('preferred_neural_model', modelId);
  }, []);

  const handleLoadNeuralModel = useCallback(
    async (modelId?: NeuralModelId) => {
      const target = modelId ?? embeddingService.getState().selectedNeuralModel;
      void setMeta('preferred_neural_model', target);
      const ok = await embeddingService.loadNeuralModel(target);
      if (ok) {
        const updated = await reindexVaultWithNeural((done, total, title) => {
          setReindexProgress({ done, total, title });
        });
        setReindexProgress(null);
        if (updated > 0) {
          await refreshVault();
        } else {
          const stats = await getVaultStorageStats();
          setStorageStats(stats);
        }
      }
    },
    [refreshVault]
  );

  const handleReindexNeural = useCallback(async () => {
    const updated = await reindexVaultWithNeural((done, total, title) => {
      setReindexProgress({ done, total, title });
    });
    setReindexProgress(null);
    if (updated > 0) {
      await refreshVault();
    }
  }, [refreshVault]);

  // Live debounced semantic search across IndexedDB vectors
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchElapsedMs(null);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      const t0 = performance.now();
      const results = await semanticSearchVault(trimmed, {
        sourceType: filterScope,
        minScore: 0.14,
      });
      if (cancelled) return;
      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      setSearchResults(results);
      setSearchElapsedMs(elapsed);
      setIsSearching(false);
      if (results.length > 0) {
        setSelectedDocId(results[0].document.id);
      }
    }, 90);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, filterScope, documents, engineState.activeModel]);

  // Global "/" search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        setView('search');
        setTimeout(() => searchInputRef.current?.focus(), 20);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global drag-and-drop file capture
  useEffect(() => {
    let dragCounter = 0;
    const handleDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter++;
        setIsWindowDragging(true);
      }
    };
    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const handleDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setIsWindowDragging(false);
    };
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsWindowDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        setCapturePrefill({
          tab: 'file',
          file,
        });
        setView('capture');
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, []);

  const toggleTheme = async () => {
    const nextDark = !darkMode;
    setDarkMode(nextDark);
    document.documentElement.classList.toggle('dark', nextDark);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', nextDark ? '#1B2029' : '#E6EBF2');
    await setMeta('theme', nextDark ? 'dark' : 'light');
  };

  const handleToggleFavorite = async (id: string) => {
    await toggleDocumentFavorite(id);
    await refreshVault();
  };

  const handleDeleteDocument = async (id: string) => {
    await deleteDocument(id);
    setMobileReaderOpen(false);
    await refreshVault();
  };

  const handleUpdateDocumentMeta = async (
    id: string,
    patch: { title: string; author: string; tags: string[] }
  ) => {
    await updateDocumentMetadata(id, patch);
    await refreshVault();
  };

  const handleSavedDocument = async (doc: VaultDocument) => {
    setCapturePrefill(null);
    await refreshVault();
    setSelectedDocId(doc.id);
    setView('search');
    setQuery('');
    setMobileReaderOpen(true);
  };

  const filteredDocuments = useMemo(() => {
    let list = documents;
    if (filterScope === 'favorites') {
      list = list.filter((d) => d.isFavorite);
    } else if (filterScope !== 'all') {
      list = list.filter((d) => d.sourceType === filterScope);
    }

    if (view === 'library') {
      const copy = [...list];
      if (librarySort === 'words') {
        copy.sort((a, b) => b.wordCount - a.wordCount);
      } else if (librarySort === 'starred') {
        copy.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.createdAt - a.createdAt);
      } else {
        copy.sort((a, b) => b.createdAt - a.createdAt);
      }
      return copy;
    }
    return list;
  }, [documents, filterScope, librarySort, view]);

  const activeSearchMatch = useMemo(() => {
    if (!query.trim() || !selectedDocId) return null;
    return searchResults.find((r) => r.document.id === selectedDocId) ?? null;
  }, [query, searchResults, selectedDocId]);

  const selectedDocument = useMemo(() => {
    if (!selectedDocId) return null;
    return documents.find((d) => d.id === selectedDocId) ?? null;
  }, [documents, selectedDocId]);

  const hasSampleDocs = useMemo(
    () => documents.some((d) => d.isSample),
    [documents]
  );

  const outdatedDocCount = useMemo(() => {
    if (engineState.status !== 'ready' || !isNeuralModelId(engineState.activeModel)) {
      return 0;
    }
    return documents.filter((d) => d.embeddingModel !== engineState.activeModel).length;
  }, [documents, engineState.activeModel, engineState.status]);

  const navItems: Array<{ id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'Library', icon: BookOpen },
    { id: 'capture', label: 'Capture', icon: Plus },
    { id: 'storage', label: 'Storage', icon: HardDrive },
    { id: 'help', label: 'Help', icon: CircleHelp },
  ];

  const filterTabs: Array<{ id: FilterScope; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'article', label: 'Articles' },
    { id: 'pdf', label: 'PDFs' },
    { id: 'docx', label: 'DOCX' },
    { id: 'txt', label: 'TXT' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'note', label: 'Notes' },
    { id: 'favorites', label: 'Starred' },
  ];

  const handleOpenCitation = (citation: AnswerCitation) => {
    setSelectedDocId(citation.documentId);
    setActiveCitationFocus(citation);
    setMobileReaderOpen(true);
  };

  const handleCloseWalkthrough = () => {
    setShowWalkthrough(false);
    void setMeta('walkthrough_seen_v1', true);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--neu-bg)] text-[var(--neu-ink)] transition-colors duration-200">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[var(--neu-bg)]/92 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Clean single-line brand wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('search');
              setMobileReaderOpen(false);
            }}
            className="neu-focus flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="neu-raised-sm flex h-9 w-9 items-center justify-center rounded-xl text-[var(--neu-accent)]">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.1">
                <circle cx="12" cy="12" r="7.5" />
                <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
                <path d="M12 4.5V7.5M12 16.5V19.5M4.5 12H7.5M16.5 12H19.5" strokeLinecap="round" />
              </svg>
            </span>
            <span
              className="text-lg font-bold tracking-tight text-[var(--neu-ink)] whitespace-nowrap shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Recall Vault
            </span>
          </button>

          {/* Zone 2: 4 concise single-line text navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    setMobileReaderOpen(false);
                  }}
                  className={`neu-focus relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--neu-accent)] font-semibold'
                      : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[var(--neu-accent)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setCapturePrefill(null);
                setView('capture');
                setMobileReaderOpen(false);
              }}
              className="neu-btn-accent neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Memory</span>
            </button>
          </div>
        </div>
        <div className="neu-divider max-w-7xl mx-auto opacity-75" />
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 md:pb-12">
        {/* Workspace Utility Toolbar (below header, keeps top bar clean) */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          {/* Segmented Filter Control (shown on Search & Library) */}
          {view === 'search' || view === 'library' ? (
            <div
              role="group"
              aria-label="Filter by source type"
              className="neu-inset-sm inline-flex items-center gap-1 rounded-2xl p-1 overflow-x-auto max-w-full"
            >
              {filterTabs.map((tab) => {
                const active = filterScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterScope(tab.id)}
                    className={`neu-focus whitespace-nowrap shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'neu-raised-sm text-[var(--neu-accent)]'
                        : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="text-xs font-medium text-[var(--neu-ink-muted)] font-mono tabular-nums">
              IndexedDB · {documents.length} {documents.length === 1 ? 'memory' : 'memories'} ·{' '}
              {storageStats?.chunkCount ?? 0} vector chunks
            </div>
          )}

          {/* Utility Actions: Neural Model Toggle + PWA Install + Theme Toggle */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                if (engineState.status === 'idle' || engineState.status === 'fallback') {
                  void handleLoadNeuralModel();
                } else {
                  setView('storage');
                }
              }}
              className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-medium cursor-pointer"
              title="Manage Transformers.js in-browser embedding model"
            >
              {engineState.status === 'loading' || reindexProgress ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--neu-accent)]" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-[var(--neu-accent)]" />
              )}
              <span className="tabular-nums">
                {reindexProgress
                  ? `Indexing ${reindexProgress.done}/${reindexProgress.total}`
                  : engineState.status === 'loading'
                    ? `Loading ${NEURAL_MODELS[engineState.selectedNeuralModel].shortLabel} ${engineState.progress}%`
                    : engineState.status === 'ready'
                      ? `${formatShortModelLabel(engineState.activeModel)} Offline`
                      : `Enable ${NEURAL_MODELS[engineState.selectedNeuralModel].shortLabel}`}
              </span>
            </button>

            <PWAInstallButton variant="toolbar" />

            <button
              type="button"
              onClick={() => void toggleTheme()}
              aria-label={darkMode ? 'Switch to light alabaster theme' : 'Switch to dark obsidian theme'}
              className="neu-btn neu-focus flex h-9 w-9 items-center justify-center rounded-xl shrink-0 cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-[var(--neu-ink-muted)]" />
              )}
            </button>
          </div>
        </div>

        {/* VIEW 1: SEMANTIC SEARCH & ASK CONTEXT WORKSPACE */}
        {view === 'search' && (
          <div className="space-y-8">
            {/* Focal Anchor: Tactile Neomorphic Semantic Search & Ask Context Console */}
            <section className="neu-raised rounded-3xl p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[var(--neu-ink)] leading-[1.15]">
                    {consoleMode === 'search'
                      ? 'Search everything you read and watch by concept.'
                      : 'Ask questions directly across your local files.'}
                  </h1>
                  <p className="mt-2.5 text-sm sm:text-base text-[var(--neu-ink-muted)] leading-relaxed">
                    Upload PDFs, Word (.docx), or text (.txt) files, paste articles, or save YouTube talks. Search by meaning or ask questions with cited passages — completely offline in IndexedDB.
                  </p>
                </div>

                {/* Segmented Mode Switcher: Semantic Search vs Ask Context */}
                <div
                  role="tablist"
                  aria-label="Workspace query mode"
                  className="neu-inset-sm inline-flex items-center gap-1 rounded-2xl p-1.5 shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={consoleMode === 'search'}
                    onClick={() => setConsoleMode('search')}
                    className={`neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      consoleMode === 'search'
                        ? 'neu-raised-sm text-[var(--neu-accent)]'
                        : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span>Semantic Search</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={consoleMode === 'ask'}
                    onClick={() => setConsoleMode('ask')}
                    className={`neu-focus inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      consoleMode === 'ask'
                        ? 'neu-raised-sm text-[var(--neu-accent)]'
                        : 'text-[var(--neu-ink-muted)] hover:text-[var(--neu-ink)]'
                    }`}
                  >
                    <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                    <span>Ask Context</span>
                  </button>
                </div>
              </div>

              {consoleMode === 'search' ? (
                <>
                  {/* Spacious Recessed Neomorphic Search Box */}
                  <div className="mt-6 relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-5 top-5 w-5 h-5 text-[var(--neu-accent)]"
                    />
                    <textarea
                      ref={searchInputRef}
                      rows={2}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setActiveCitationFocus(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                        }
                      }}
                      placeholder='Describe the concept or passage you remember — e.g. "that article about heat pump efficiency in winter"…'
                      aria-label="Semantic search across local IndexedDB vault"
                      className="neu-inset neu-focus w-full min-h-[96px] sm:min-h-[112px] rounded-2xl pl-14 pr-20 py-4 text-base sm:text-lg leading-relaxed text-[var(--neu-ink)] placeholder:text-[var(--neu-ink-subtle)] resize-y"
                    />
                    <div className="absolute right-4 top-4 flex items-center gap-2">
                      {isSearching && (
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--neu-accent)]" />
                      )}
                      {query ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setActiveCitationFocus(null);
                            searchInputRef.current?.focus();
                          }}
                          aria-label="Clear search query and results"
                          title="Clear search and results"
                          className="neu-btn neu-focus flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : (
                        <kbd className="hidden sm:inline-flex items-center justify-center neu-raised-sm h-7 px-2 rounded-lg font-mono text-[11px] text-[var(--neu-ink-subtle)]">
                          /
                        </kbd>
                      )}
                    </div>
                  </div>

                  {/* Interactive Example Concept Prompts */}
                  <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs">
                    <span className="text-[var(--neu-ink-subtle)] font-medium mr-1">
                      Try a concept:
                    </span>
                    {EXAMPLE_QUERIES.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setQuery(sample);
                          setActiveCitationFocus(null);
                          setMobileReaderOpen(false);
                        }}
                        className="neu-btn neu-focus rounded-xl px-3 py-1.5 text-xs font-medium text-[var(--neu-ink-muted)] hover:text-[var(--neu-accent)] cursor-pointer text-left"
                      >
                        “{sample}”
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="mt-6">
                  <ContextQAPanel
                    sourceTypeFilter={filterScope}
                    onOpenCitation={handleOpenCitation}
                  />
                </div>
              )}
            </section>

            {/* Master-Detail Results & Reader Grid */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Semantic Results or Recent Vault List */}
              <div
                className={`lg:col-span-5 space-y-4 ${
                  mobileReaderOpen ? 'hidden lg:block' : 'block'
                }`}
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-sm font-bold text-[var(--neu-ink)]">
                    {query.trim()
                      ? `Semantic Matches (${searchResults.length})`
                      : `Recent in Local Vault (${filteredDocuments.length})`}
                  </h2>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs tabular-nums text-[var(--neu-ink-subtle)]">
                      {query.trim() && searchElapsedMs !== null
                        ? `${searchElapsedMs} ms · local`
                        : `${storageStats?.chunkCount ?? 0} vectors`}
                    </span>
                    {query.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setActiveCitationFocus(null);
                        }}
                        className="neu-btn neu-focus inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                        title="Delete query and clear search results"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>
                </div>

                {isLoadingVault ? (
                  <div className="space-y-4">
                    {[0, 1, 2].map((idx) => (
                      <div key={idx} className="neu-raised rounded-2xl p-5 animate-pulse space-y-3">
                        <div className="h-3 w-32 rounded bg-[var(--neu-surface-deep)]" />
                        <div className="h-5 w-4/5 rounded bg-[var(--neu-surface-deep)]" />
                        <div className="h-3 w-full rounded bg-[var(--neu-surface-deep)]" />
                      </div>
                    ))}
                  </div>
                ) : query.trim() ? (
                  searchResults.length > 0 ? (
                    <div className="space-y-4">
                      {searchResults.map((result) => {
                        const isSelected = selectedDocId === result.document.id;
                        const pct = Math.round(result.score * 100);
                        return (
                          <button
                            key={result.document.id}
                            type="button"
                            onClick={() => {
                              setSelectedDocId(result.document.id);
                              setMobileReaderOpen(true);
                            }}
                            className={`neu-focus w-full text-left rounded-2xl p-5 transition-all cursor-pointer ${
                              isSelected ? 'neu-inset' : 'neu-raised hover:translate-y-[-1px]'
                            }`}
                          >
                            {/* Clean unboxed metadata + tabular similarity score */}
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-[var(--neu-ink-muted)] truncate">
                                <span className="font-semibold text-[var(--neu-accent)]">
                                  {SOURCE_LABELS[result.document.sourceType]}
                                </span>
                                {result.document.author ? ` · ${result.document.author}` : ''}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-[var(--neu-accent)] shrink-0">
                                {pct}% match
                              </span>
                            </div>

                            <h3 className="mt-2 text-base font-bold leading-snug text-[var(--neu-ink)]">
                              {result.document.title}
                            </h3>

                            <p className="mt-2 text-xs leading-relaxed text-[var(--neu-ink-muted)] line-clamp-3">
                              “{result.matchedPassage}”
                            </p>

                            {/* Tactile similarity gauge */}
                            <div className="mt-3.5 flex items-center gap-3">
                              <div className="neu-inset-sm h-1.5 flex-1 rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--neu-accent)]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] tabular-nums text-[var(--neu-ink-subtle)] shrink-0">
                                {typeof result.matchedPageNumber === 'number'
                                  ? `Page ${result.matchedPageNumber}`
                                  : `Passage ${result.matchedChunkIndex + 1}/${result.totalChunks}`}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="neu-raised rounded-3xl p-8 text-center">
                      <p className="text-base font-semibold text-[var(--neu-ink)]">
                        No close semantic matches found
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-[var(--neu-ink-muted)]">
                        Try describing the broader concept, switch the category filter to All, or capture a new note or PDF on this topic.
                      </p>
                      <div className="mt-5 flex justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setFilterScope('all');
                          }}
                          className="neu-btn neu-focus rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Clear Search
                        </button>
                        <button
                          type="button"
                          onClick={() => setView('capture')}
                          className="neu-btn-accent neu-focus rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Add Memory
                        </button>
                      </div>
                    </div>
                  )
                ) : filteredDocuments.length > 0 ? (
                  <div className="space-y-4">
                    {filteredDocuments.map((doc) => {
                      const isSelected = selectedDocId === doc.id;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            setSelectedDocId(doc.id);
                            setMobileReaderOpen(true);
                          }}
                          className={`neu-focus w-full text-left rounded-2xl p-5 transition-all cursor-pointer ${
                            isSelected ? 'neu-inset' : 'neu-raised hover:translate-y-[-1px]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-[var(--neu-ink-muted)]">
                            <span className="truncate">
                              <span className="font-semibold text-[var(--neu-accent)]">
                                {SOURCE_LABELS[doc.sourceType]}
                              </span>
                              {doc.author ? ` · ${doc.author}` : ''}
                              {` · ${formatRelativeDate(doc.createdAt)}`}
                            </span>
                            {doc.isFavorite && (
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                            )}
                          </div>

                          <h3 className="mt-2 text-base font-bold leading-snug text-[var(--neu-ink)]">
                            {doc.title}
                          </h3>

                          <p className="mt-1.5 text-xs leading-relaxed text-[var(--neu-ink-muted)] line-clamp-2">
                            {doc.summary}
                          </p>

                          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--neu-ink-subtle)] font-mono tabular-nums">
                            <span className="truncate">
                              {doc.tags.length > 0
                                ? doc.tags.map((t) => `#${t}`).join(' · ')
                                : 'Untagged'}
                            </span>
                            <span className="shrink-0">{doc.wordCount} words</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="neu-raised rounded-3xl p-8 text-center">
                    <p className="text-base font-semibold text-[var(--neu-ink)]">
                      No memories in this view yet
                    </p>
                    <p className="mt-2 text-xs text-[var(--neu-ink-muted)]">
                      Drop any PDF manual, paste an article, or save a YouTube talk to index it locally.
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('capture')}
                      className="neu-btn-accent neu-focus mt-5 rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer"
                    >
                      Capture First Memory
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: Sticky Tactile Document Reader */}
              <div
                className={`lg:col-span-7 lg:sticky lg:top-20 ${
                  mobileReaderOpen ? 'block' : 'hidden lg:block'
                }`}
              >
                {selectedDocument ? (
                  <DocumentReader
                    document={selectedDocument}
                    matchedPassage={
                      activeSearchMatch?.matchedPassage ??
                      (activeCitationFocus?.documentId === selectedDocument.id
                        ? activeCitationFocus.excerpt
                        : undefined)
                    }
                    matchScore={
                      activeSearchMatch?.score ??
                      (activeCitationFocus?.documentId === selectedDocument.id
                        ? activeCitationFocus.confidence
                        : undefined)
                    }
                    matchedChunkIndex={
                      activeSearchMatch?.matchedChunkIndex ??
                      (activeCitationFocus?.documentId === selectedDocument.id
                        ? activeCitationFocus.chunkIndex
                        : undefined)
                    }
                    matchedPageNumber={
                      activeSearchMatch?.matchedPageNumber ??
                      (activeCitationFocus?.documentId === selectedDocument.id
                        ? activeCitationFocus.pageNumber
                        : undefined)
                    }
                    matchedSectionTitle={
                      activeSearchMatch?.matchedSectionTitle ??
                      (activeCitationFocus?.documentId === selectedDocument.id
                        ? activeCitationFocus.sectionTitle
                        : undefined)
                    }
                    onBack={() => setMobileReaderOpen(false)}
                    onToggleFavorite={(id) => void handleToggleFavorite(id)}
                    onDelete={(id) => void handleDeleteDocument(id)}
                    onUpdateMeta={handleUpdateDocumentMeta}
                  />
                ) : (
                  <div className="neu-raised rounded-3xl p-10 text-center">
                    <div className="neu-inset-sm mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
                      <Database className="w-6 h-6" />
                    </div>
                    <h3 className="mt-4 text-lg font-bold text-[var(--neu-ink)]">
                      Your Offline Knowledge Vault
                    </h3>
                    <p className="mt-2 text-sm text-[var(--neu-ink-muted)] max-w-md mx-auto">
                      Select an article, PDF manual, or video note to read full text and inspect its locally stored 384-dimensional vector embeddings.
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* VIEW 2: FULL LIBRARY CATALOG */}
        {view === 'library' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--neu-ink)]">
                  Saved Library
                </h1>
                <p className="mt-1 text-sm text-[var(--neu-ink-muted)] tabular-nums">
                  {filteredDocuments.length}{' '}
                  {filteredDocuments.length === 1 ? 'item' : 'items'} stored locally in IndexedDB
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="library-sort"
                  className="text-xs font-medium text-[var(--neu-ink-muted)]"
                >
                  Sort by
                </label>
                <select
                  id="library-sort"
                  value={librarySort}
                  onChange={(e) =>
                    setLibrarySort(e.target.value as 'recent' | 'words' | 'starred')
                  }
                  className="neu-inset-sm neu-focus rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--neu-ink)] cursor-pointer"
                >
                  <option value="recent">Newest Saved</option>
                  <option value="starred">Starred First</option>
                  <option value="words">Longest Reading</option>
                </select>
              </div>
            </div>

            {filteredDocuments.length === 0 ? (
              <div className="neu-raised rounded-3xl p-12 text-center">
                <p className="text-lg font-semibold text-[var(--neu-ink)]">
                  No matching items in your library
                </p>
                <p className="mt-2 text-sm text-[var(--neu-ink-muted)]">
                  Add a new article, PDF manual, or YouTube talk — or clear the active category filter.
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  {filterScope !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setFilterScope('all')}
                      className="neu-btn neu-focus rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
                    >
                      Show All Categories
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setView('capture')}
                    className="neu-btn-accent neu-focus rounded-xl px-5 py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    Add Memory
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredDocuments.map((doc) => {
                  const Icon =
                    doc.sourceType === 'pdf' || doc.sourceType === 'docx' || doc.sourceType === 'txt'
                      ? FileText
                      : doc.sourceType === 'youtube'
                        ? PlayCircle
                        : doc.sourceType === 'note'
                          ? NotebookPen
                          : BookOpen;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setSelectedDocId(doc.id);
                        setView('search');
                        setQuery('');
                        setMobileReaderOpen(true);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDocId(doc.id);
                          setView('search');
                          setQuery('');
                          setMobileReaderOpen(true);
                        }
                      }}
                      className="neu-raised neu-focus rounded-3xl p-6 flex flex-col justify-between gap-4 cursor-pointer hover:translate-y-[-2px] transition-transform"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-xs text-[var(--neu-ink-muted)] min-w-0">
                            <Icon className="w-4 h-4 text-[var(--neu-accent)] shrink-0" />
                            <span className="font-semibold text-[var(--neu-accent)]">
                              {SOURCE_LABELS[doc.sourceType]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate tabular-nums">
                              {formatRelativeDate(doc.createdAt)}
                            </span>
                          </div>

                          <button
                            type="button"
                            aria-label={doc.isFavorite ? 'Remove star' : 'Star memory'}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleFavorite(doc.id);
                            }}
                            className="neu-btn neu-focus flex h-9 w-9 items-center justify-center rounded-xl shrink-0 cursor-pointer"
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                doc.isFavorite
                                  ? 'fill-amber-500 text-amber-500'
                                  : 'text-[var(--neu-ink-muted)]'
                              }`}
                            />
                          </button>
                        </div>

                        <h3 className="mt-3 text-lg font-bold leading-snug text-[var(--neu-ink)]">
                          {doc.title}
                        </h3>

                        <p className="mt-2 text-sm leading-relaxed text-[var(--neu-ink-muted)] line-clamp-3">
                          {doc.summary}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-[var(--neu-groove-dark)]/35 flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[var(--neu-ink-subtle)]">
                        <span className="truncate">
                          {doc.tags.length > 0
                            ? doc.tags.slice(0, 3).map((t) => `#${t}`).join(' · ')
                            : doc.author || 'Local entry'}
                        </span>
                        <span className="shrink-0">
                          {doc.chunkCount} {doc.chunkCount === 1 ? 'chunk' : 'chunks'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: CAPTURE (PASTE TEXT, DROP PDF, SHARE URL) */}
        {view === 'capture' && (
          <Suspense
            fallback={
              <div className="neu-raised rounded-3xl p-10 flex items-center justify-center gap-3 text-sm text-[var(--neu-ink-muted)]">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--neu-accent)]" />
                <span>Loading file importer…</span>
              </div>
            }
          >
            <CapturePanel
              prefill={capturePrefill}
              onSaved={(doc) => void handleSavedDocument(doc)}
              onCancel={() => {
                setCapturePrefill(null);
                setView('search');
              }}
            />
          </Suspense>
        )}

        {/* VIEW 4: INDEXEDDB STORAGE & OFFLINE MODEL MANAGEMENT */}
        {view === 'storage' && (
          <StoragePanel
            stats={storageStats}
            engineState={engineState}
            reindexProgress={reindexProgress}
            hasSampleDocs={hasSampleDocs}
            outdatedDocCount={outdatedDocCount}
            onSelectNeuralModel={handleSelectNeuralModel}
            onLoadNeuralModel={handleLoadNeuralModel}
            onReindexNeural={handleReindexNeural}
            onRefreshVault={refreshVault}
          />
        )}

        {/* VIEW 5: HELP, USER GUIDE, DISCLAIMER & ABOUT */}
        {view === 'help' && (
          <HelpPanel
            onNavigate={(target) => {
              setView(target);
              setMobileReaderOpen(false);
            }}
            onReplayWalkthrough={() => setShowWalkthrough(true)}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation Bar (compact h-14, ≥44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--neu-bg)]/95 backdrop-blur-md border-t border-[var(--neu-groove-dark)]/40"
      >
        <div className="grid grid-cols-5 h-14">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setView(id);
                  setMobileReaderOpen(false);
                }}
                className={`neu-focus flex flex-col items-center justify-center min-h-[44px] gap-0.5 cursor-pointer transition-colors ${
                  active ? 'text-[var(--neu-accent)]' : 'text-[var(--neu-ink-muted)]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold tracking-tight">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global File Drop Overlay */}
      {isWindowDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--neu-bg)]/85 backdrop-blur-sm p-6 pointer-events-none">
          <div className="neu-raised rounded-3xl px-10 py-12 text-center max-w-md">
            <div className="neu-inset mx-auto flex h-16 w-16 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
              <Upload className="w-8 h-8" />
            </div>
            <h2 className="mt-5 text-xl font-bold text-[var(--neu-ink)]">
              Drop PDF, DOCX, or Text File
            </h2>
            <p className="mt-2 text-sm text-[var(--neu-ink-muted)]">
              Recall Vault will extract the text and generate 384-dimensional vectors locally into IndexedDB for search and Q&amp;A.
            </p>
          </div>
        </div>
      )}

      {/* Compact Startup Walkthrough Modal */}
      <StartupWalkthrough
        isOpen={showWalkthrough}
        onClose={handleCloseWalkthrough}
        onFinishToCapture={() => {
          setCapturePrefill({ tab: 'file' });
          setView('capture');
        }}
      />

      {/* Non-intrusive Offline Mode Toast */}
      <OfflineBanner />
    </div>
  );
}
