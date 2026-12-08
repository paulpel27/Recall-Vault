import React, { useRef, useState } from 'react';
import {
  Cpu,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { VaultStorageStats } from '../lib/db';
import {
  clearVaultDatabase,
  deleteSampleDocuments,
  exportVaultBackup,
  importVaultBackup,
  setMeta,
  type SerializedVaultBackup,
} from '../lib/db';
import type { EmbeddingEngineState, NeuralModelId } from '../lib/embeddingService';
import {
  embeddingService,
  formatShortModelLabel,
  isNeuralModelId,
  NEURAL_MODELS,
} from '../lib/embeddingService';
import { ensureSeededVault } from '../lib/vaultEngine';
import { PWAInstallButton } from './PWAInstallButton';

interface StoragePanelProps {
  stats: VaultStorageStats | null;
  engineState: EmbeddingEngineState;
  reindexProgress: { done: number; total: number; title: string } | null;
  hasSampleDocs: boolean;
  outdatedDocCount: number;
  onSelectNeuralModel: (modelId: NeuralModelId) => void;
  onLoadNeuralModel: (modelId?: NeuralModelId) => Promise<void>;
  onReindexNeural: () => Promise<void>;
  onRefreshVault: () => Promise<void>;
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const NEURAL_MODEL_LIST: NeuralModelId[] = [
  'multilingual-minilm-l12-v2',
  'minilm-l6-v2',
];

export const StoragePanel: React.FC<StoragePanelProps> = ({
  stats,
  engineState,
  reindexProgress,
  hasSampleDocs,
  outdatedDocCount,
  onSelectNeuralModel,
  onLoadNeuralModel,
  onReindexNeural,
  onRefreshVault,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const selectedModelInfo = NEURAL_MODELS[engineState.selectedNeuralModel];
  const isSelectedActive =
    engineState.status === 'ready' &&
    engineState.activeModel === engineState.selectedNeuralModel;
  const isSelectedCached = engineState.cachedModels[engineState.selectedNeuralModel];
  const hasAnyCached =
    engineState.cachedModels['multilingual-minilm-l12-v2'] ||
    engineState.cachedModels['minilm-l6-v2'];

  const handleExport = async () => {
    setNotice(null);
    try {
      const backup = await exportVaultBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `recall-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      setNotice({
        type: 'ok',
        text: `Exported ${backup.documents.length} memories and ${backup.chunks.length} vector chunks.`,
      });
    } catch {
      setNotice({ type: 'err', text: 'Unable to export backup.' });
    }
  };

  const handleImportFile = async (file: File) => {
    setNotice(null);
    setIsWorking(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SerializedVaultBackup;
      const count = await importVaultBackup(parsed);
      await onRefreshVault();
      setNotice({
        type: 'ok',
        text: `Imported ${count} memories with vectors into local IndexedDB.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Invalid backup JSON file.',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleClearSamples = async () => {
    setNotice(null);
    setIsWorking(true);
    try {
      const removed = await deleteSampleDocuments();
      await onRefreshVault();
      setNotice({ type: 'ok', text: `Removed ${removed} sample items.` });
    } finally {
      setIsWorking(false);
    }
  };

  const handleRestoreSamples = async () => {
    setNotice(null);
    setIsWorking(true);
    try {
      await setMeta('seeded_v1', false);
      await ensureSeededVault();
      await onRefreshVault();
      setNotice({ type: 'ok', text: 'Restored starter library to IndexedDB.' });
    } finally {
      setIsWorking(false);
    }
  };

  const handleClearModelCache = async () => {
    setNotice(null);
    setIsWorking(true);
    try {
      await embeddingService.clearCachedModelWeights();
      await onRefreshVault();
      setNotice({
        type: 'ok',
        text: 'Cleared cached ONNX weights. Instant local semantic search remains active.',
      });
    } finally {
      setIsWorking(false);
    }
  };

  const handleClearVault = async () => {
    setNotice(null);
    setIsWorking(true);
    try {
      await clearVaultDatabase();
      await setMeta('seeded_v1', true);
      setConfirmClear(false);
      await onRefreshVault();
      setNotice({ type: 'ok', text: 'Local IndexedDB database cleared.' });
    } finally {
      setIsWorking(false);
    }
  };

  const quotaPct =
    stats?.browserUsageBytes && stats?.browserQuotaBytes
      ? Math.min(100, (stats.browserUsageBytes / stats.browserQuotaBytes) * 100)
      : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--neu-ink)]">
          Local IndexedDB &amp; Offline Engine
        </h2>
        <p className="mt-1.5 text-sm text-[var(--neu-ink-muted)] max-w-2xl">
          Every document, 384-dimensional vector embedding, and downloaded Transformers.js model weight stays inside your browser storage — zero subscriptions, zero API keys, zero cloud tracking.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`neu-raised-sm flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm font-medium ${
            notice.type === 'ok'
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-red-700 dark:text-red-300'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Real Storage Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="neu-raised rounded-2xl p-5">
          <div className="text-xs font-medium text-[var(--neu-ink-muted)]">Saved Memories</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--neu-ink)]">
            {stats?.documentCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--neu-ink-subtle)] tabular-nums">
            {stats?.neuralDocCount ?? 0} neural · {stats?.localDocCount ?? 0} instant
          </div>
        </div>

        <div className="neu-raised rounded-2xl p-5">
          <div className="text-xs font-medium text-[var(--neu-ink-muted)]">Vector Passages</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--neu-ink)]">
            {stats?.chunkCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--neu-ink-subtle)] font-mono tabular-nums">
            {formatBytes(stats?.estimatedVectorBytes)} float32
          </div>
        </div>

        <div className="neu-raised rounded-2xl p-5">
          <div className="text-xs font-medium text-[var(--neu-ink-muted)]">Document Text &amp; PDFs</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--neu-ink)]">
            {formatBytes(stats?.estimatedTextBytes)}
          </div>
          <div className="mt-1 text-xs text-[var(--neu-ink-subtle)]">
            Stored in recall-vault-db
          </div>
        </div>

        <div className="neu-raised rounded-2xl p-5">
          <div className="text-xs font-medium text-[var(--neu-ink-muted)]">Cached Model Weights</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--neu-ink)]">
            {stats && stats.modelCacheBytes > 0 ? formatBytes(stats.modelCacheBytes) : 'Not Loaded'}
          </div>
          <div className="mt-1 text-xs text-[var(--neu-ink-subtle)] tabular-nums">
            {stats && stats.modelCachedFiles > 0
              ? `${stats.modelCachedFiles} cached files`
              : 'Optional ONNX (23–118 MB)'}
          </div>
        </div>
      </div>

      {/* Browser Embedding Engine Card */}
      <section className="neu-raised rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="neu-inset-sm flex h-12 w-12 items-center justify-center rounded-2xl text-[var(--neu-accent)] shrink-0">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[var(--neu-ink)]">
                Client-Side Embedding Model (Transformers.js)
              </h3>
              <p className="mt-1 text-sm text-[var(--neu-ink-muted)]">
                Selected:{' '}
                <span className="font-mono text-xs text-[var(--neu-ink)]">
                  {selectedModelInfo.hfId}
                </span>{' '}
                · {selectedModelInfo.dimensions} dimensions · Quantized INT8 ONNX
              </p>
            </div>
          </div>

          <div className="font-mono text-xs font-semibold text-[var(--neu-accent)]">
            {engineState.status === 'loading'
              ? `Downloading ${engineState.progress}%`
              : isSelectedActive
                ? 'Active · Offline Ready'
                : engineState.status === 'ready'
                  ? `Running ${formatShortModelLabel(engineState.activeModel)}`
                  : isSelectedCached
                    ? 'Cached Offline'
                    : 'Instant Local Multilingual Active'}
          </div>
        </div>

        {/* Multilingual vs English Compact Model Selector */}
        <div
          role="radiogroup"
          aria-label="Select Transformers.js neural embedding model"
          className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
        >
          {NEURAL_MODEL_LIST.map((id) => {
            const info = NEURAL_MODELS[id];
            const isSelected = engineState.selectedNeuralModel === id;
            const isActiveNow =
              engineState.status === 'ready' && engineState.activeModel === id;
            const isCachedNow = engineState.cachedModels[id];
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={engineState.status === 'loading'}
                onClick={() => onSelectNeuralModel(id)}
                className={`neu-focus rounded-2xl p-4 text-left transition-all cursor-pointer disabled:opacity-60 ${
                  isSelected ? 'neu-inset' : 'neu-raised-sm hover:translate-y-[-1px]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-bold ${
                      isSelected ? 'text-[var(--neu-accent)]' : 'text-[var(--neu-ink)]'
                    }`}
                  >
                    {info.label}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[var(--neu-ink-muted)] shrink-0">
                    {info.approxSize}
                  </span>
                </div>
                <div className="mt-1 text-xs font-medium text-[var(--neu-ink-muted)]">
                  {info.languages}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--neu-ink-subtle)]">
                  {info.description}
                </p>
                <div className="mt-2 font-mono text-[11px] text-[var(--neu-accent)]">
                  {isActiveNow
                    ? 'Active in Web Worker'
                    : isCachedNow
                      ? 'Cached offline on this device'
                      : 'Not downloaded yet'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Download or Re-index Progress Bar */}
        {(engineState.status === 'loading' || reindexProgress) && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--neu-ink-muted)]">
              <span className="truncate">
                {reindexProgress
                  ? `Re-indexing "${reindexProgress.title}"`
                  : engineState.currentFile
                    ? `Caching ${engineState.currentFile}`
                    : `Initializing ${selectedModelInfo.shortLabel} in Web Worker…`}
              </span>
              <span className="font-mono tabular-nums shrink-0 ml-3">
                {reindexProgress
                  ? `${reindexProgress.done} / ${reindexProgress.total}`
                  : `${engineState.progress}%`}
              </span>
            </div>
            <div className="neu-inset-sm h-3 w-full rounded-full overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-[var(--neu-accent)] transition-all duration-200"
                style={{
                  width: `${
                    reindexProgress
                      ? Math.max(8, Math.round((reindexProgress.done / Math.max(1, reindexProgress.total)) * 100))
                      : Math.max(4, engineState.progress)
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {engineState.errorMessage && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {engineState.errorMessage}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {!isSelectedActive && (
            <button
              type="button"
              disabled={engineState.status === 'loading'}
              onClick={() => void onLoadNeuralModel(selectedModelInfo.id)}
              className="neu-btn-accent neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>
                {isSelectedCached
                  ? `Activate Cached ${selectedModelInfo.shortLabel}`
                  : `Download ${selectedModelInfo.shortLabel} (${selectedModelInfo.approxSize})`}
              </span>
            </button>
          )}

          {engineState.status === 'ready' &&
            isNeuralModelId(engineState.activeModel) &&
            outdatedDocCount > 0 && (
              <button
                type="button"
                disabled={!!reindexProgress}
                onClick={() => void onReindexNeural()}
                className="neu-btn-accent neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${reindexProgress ? 'animate-spin' : ''}`} />
                <span>
                  Upgrade {outdatedDocCount} {outdatedDocCount === 1 ? 'Item' : 'Items'} to{' '}
                  {formatShortModelLabel(engineState.activeModel)}
                </span>
              </button>
            )}

          {(hasAnyCached || engineState.status === 'ready') && (
            <button
              type="button"
              disabled={isWorking}
              onClick={() => void handleClearModelCache()}
              className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Model Cache</span>
            </button>
          )}
        </div>
      </section>

      {/* Two-column Storage Quota + PWA & Portability */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Vault Backup & Portability */}
        <section className="neu-raised rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="neu-inset-sm flex h-10 w-10 items-center justify-center rounded-xl text-[var(--neu-accent)]">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--neu-ink)]">
                Portable JSON Vault Backup
              </h3>
              <p className="text-xs text-[var(--neu-ink-muted)]">
                Move your documents and precomputed vectors to any browser
              </p>
            </div>
          </div>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4 text-[var(--neu-accent)]" />
              <span>Export Vault (.json)</span>
            </button>

            <button
              type="button"
              disabled={isWorking}
              onClick={() => importInputRef.current?.click()}
              className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[var(--neu-accent)]" />
              <span>Import Backup</span>
            </button>
          </div>

          <div className="neu-divider" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            {hasSampleDocs ? (
              <button
                type="button"
                disabled={isWorking}
                onClick={() => void handleClearSamples()}
                className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Sample Articles</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isWorking}
                onClick={() => void handleRestoreSamples()}
                className="neu-btn neu-focus inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Starter Library</span>
              </button>
            )}

            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleClearVault()}
                  className="neu-focus rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  Confirm Wipe
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="neu-btn neu-focus rounded-xl px-3 py-2 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="neu-focus text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
              >
                Wipe Local Database
              </button>
            )}
          </div>
        </section>

        {/* Browser Quota & PWA Installability */}
        <section className="neu-raised rounded-3xl p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="neu-inset-sm flex h-10 w-10 items-center justify-center rounded-xl text-[var(--neu-accent)]">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--neu-ink)]">
                Device Quota &amp; Offline PWA
              </h3>
              <p className="text-xs text-[var(--neu-ink-muted)]">
                Install as a standalone app with OS link sharing
              </p>
            </div>
          </div>

          {stats?.browserQuotaBytes ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--neu-ink-muted)]">
                <span>Used: {formatBytes(stats.browserUsageBytes)}</span>
                <span>Quota: {formatBytes(stats.browserQuotaBytes)}</span>
              </div>
              <div className="neu-inset-sm h-2.5 w-full rounded-full overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-[var(--neu-accent)]"
                  style={{ width: `${Math.max(2, quotaPct)}%` }}
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--neu-ink-muted)]">
              Browser storage is managed locally via IndexedDB and Service Worker Cache.
            </p>
          )}

          <div className="neu-divider" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--neu-ink-muted)] max-w-xs">
              Install Recall Vault to your dock or home screen for instant offline launch and direct URL sharing.
            </p>
            <PWAInstallButton variant="panel" />
          </div>
        </section>
      </div>
    </div>
  );
};
