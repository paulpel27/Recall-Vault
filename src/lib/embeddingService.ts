import type { EmbeddingModelId } from './db';
import { embedTextLocal } from './semanticLocal';

export type ModelStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export type NeuralModelId = 'minilm-l6-v2' | 'multilingual-minilm-l12-v2';

export interface NeuralModelInfo {
  id: NeuralModelId;
  hfId: string;
  label: string;
  shortLabel: string;
  approxSize: string;
  dimensions: number;
  languages: string;
  description: string;
}

export const NEURAL_MODELS: Record<NeuralModelId, NeuralModelInfo> = {
  'multilingual-minilm-l12-v2': {
    id: 'multilingual-minilm-l12-v2',
    hfId: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    label: 'Multilingual MiniLM-L12',
    shortLabel: 'Multilingual MiniLM',
    approxSize: '~118 MB',
    dimensions: 384,
    languages: '50+ languages (EN, NL, FR, DE, ES, PT, PL, DA, NO, FI, SV, IT)',
    description:
      'True multilingual & cross-language semantic search. Search in Dutch, German, French, or any supported language—even across notes written in another language.',
  },
  'minilm-l6-v2': {
    id: 'minilm-l6-v2',
    hfId: 'Xenova/all-MiniLM-L6-v2',
    label: 'English MiniLM-L6 (Compact)',
    shortLabel: 'English MiniLM',
    approxSize: '~23 MB',
    dimensions: 384,
    languages: 'English optimized',
    description:
      'Ultra-compact quantized English neural model with fast first-time download and low RAM usage.',
  },
};

export function isNeuralModelId(id: EmbeddingModelId): id is NeuralModelId {
  return id === 'minilm-l6-v2' || id === 'multilingual-minilm-l12-v2';
}

export function formatModelLabel(id: EmbeddingModelId): string {
  if (id === 'multilingual-minilm-l12-v2') return 'Multilingual MiniLM-L12 (384d)';
  if (id === 'minilm-l6-v2') return 'English MiniLM-L6 (384d)';
  return 'Local Semantic (384d)';
}

export function formatShortModelLabel(id: EmbeddingModelId): string {
  if (id === 'multilingual-minilm-l12-v2') return 'Multilingual MiniLM';
  if (id === 'minilm-l6-v2') return 'English MiniLM';
  return 'Local Semantic';
}

export interface EmbeddingEngineState {
  status: ModelStatus;
  activeModel: EmbeddingModelId;
  selectedNeuralModel: NeuralModelId;
  cachedModels: Record<NeuralModelId, boolean>;
  progress: number;
  currentFile: string;
  loadedBytes: number;
  totalBytes: number;
  errorMessage: string | null;
  isCachedOffline: boolean;
}

type StateListener = (state: EmbeddingEngineState) => void;

interface PendingEmbed {
  resolve: (vectors: Float32Array[]) => void;
  reject: (err: Error) => void;
}

class EmbeddingService {
  private worker: Worker | null = null;
  private listeners = new Set<StateListener>();
  private pending = new Map<string, PendingEmbed>();
  private initPromise: Promise<boolean> | null = null;
  private initTargetModel: NeuralModelId | null = null;

  private state: EmbeddingEngineState = {
    status: 'idle',
    activeModel: 'local-semantic-v1',
    selectedNeuralModel: 'multilingual-minilm-l12-v2',
    cachedModels: {
      'multilingual-minilm-l12-v2': false,
      'minilm-l6-v2': false,
    },
    progress: 0,
    currentFile: '',
    loadedBytes: 0,
    totalBytes: 0,
    errorMessage: null,
    isCachedOffline: false,
  };

  constructor() {
    void this.detectCachedWeights();
  }

  public async detectCachedWeights(): Promise<Record<NeuralModelId, boolean>> {
    const detected: Record<NeuralModelId, boolean> = {
      'multilingual-minilm-l12-v2': false,
      'minilm-l6-v2': false,
    };

    if (typeof caches === 'undefined') return detected;

    try {
      const names = await caches.keys();
      for (const name of names) {
        if (name.includes('transformers')) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          for (const k of keys) {
            if (!k.url.includes('.onnx')) continue;
            if (k.url.includes('paraphrase-multilingual-MiniLM-L12-v2')) {
              detected['multilingual-minilm-l12-v2'] = true;
            }
            if (k.url.includes('all-MiniLM-L6-v2')) {
              detected['minilm-l6-v2'] = true;
            }
          }
        }
      }

      this.updateState({
        cachedModels: detected,
        isCachedOffline: detected[this.state.selectedNeuralModel],
      });
    } catch {
      // Cache inspection unavailable
    }

    return detected;
  }

  public getState(): EmbeddingEngineState {
    return {
      ...this.state,
      cachedModels: { ...this.state.cachedModels },
    };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(patch: Partial<EmbeddingEngineState>): void {
    this.state = { ...this.state, ...patch };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  public selectNeuralModel(modelId: NeuralModelId): void {
    const isAlreadyActive =
      this.state.status === 'ready' && this.state.activeModel === modelId;
    this.updateState({
      selectedNeuralModel: modelId,
      isCachedOffline: this.state.cachedModels[modelId],
      errorMessage: null,
      ...(isAlreadyActive
        ? {}
        : this.state.status === 'fallback'
          ? { status: 'idle', progress: 0 }
          : {}),
    });
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../workers/embedding.worker.ts', import.meta.url),
        { type: 'module' }
      );

      this.worker.addEventListener('message', (event: MessageEvent) => {
        const msg = event.data;
        if (!msg) return;

        if (msg.type === 'progress') {
          this.updateState({
            status: 'loading',
            progress:
              typeof msg.progress === 'number' ? msg.progress : this.state.progress,
            currentFile:
              typeof msg.file === 'string' ? msg.file : this.state.currentFile,
            loadedBytes:
              typeof msg.loaded === 'number' ? msg.loaded : this.state.loadedBytes,
            totalBytes:
              typeof msg.total === 'number' ? msg.total : this.state.totalBytes,
          });
        } else if (msg.type === 'ready') {
          const readyModel: NeuralModelId =
            msg.modelId === 'minilm-l6-v2' ||
            msg.modelId === 'multilingual-minilm-l12-v2'
              ? msg.modelId
              : this.state.selectedNeuralModel;
          const nextCached = {
            ...this.state.cachedModels,
            [readyModel]: true,
          };
          this.updateState({
            status: 'ready',
            activeModel: readyModel,
            selectedNeuralModel: readyModel,
            cachedModels: nextCached,
            progress: 100,
            currentFile: '',
            errorMessage: null,
            isCachedOffline: true,
          });
        } else if (msg.type === 'error') {
          this.updateState({
            status: 'fallback',
            activeModel: 'local-semantic-v1',
            errorMessage:
              msg.error || 'Offline — using instant local multilingual semantic engine.',
          });
        } else if (msg.type === 'embed-result') {
          const req = this.pending.get(msg.id);
          if (req) {
            this.pending.delete(msg.id);
            req.resolve(msg.vectors);
          }
        } else if (msg.type === 'embed-error') {
          const req = this.pending.get(msg.id);
          if (req) {
            this.pending.delete(msg.id);
            req.reject(new Error(msg.error || 'Embedding failed'));
          }
        }
      });

      this.worker.addEventListener('error', () => {
        this.updateState({
          status: 'fallback',
          activeModel: 'local-semantic-v1',
          errorMessage:
            'Neural worker unavailable — using instant local multilingual semantic engine.',
        });
      });
    }
    return this.worker;
  }

  public async loadNeuralModel(modelId?: NeuralModelId): Promise<boolean> {
    const target: NeuralModelId = modelId ?? this.state.selectedNeuralModel;

    if (this.state.status === 'ready' && this.state.activeModel === target) {
      return true;
    }

    if (this.initPromise && this.initTargetModel === target) {
      return this.initPromise;
    }

    // If switching models mid-load, reset worker cleanly
    if (this.initPromise && this.initTargetModel !== target && this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.initPromise = null;
      this.initTargetModel = null;
      for (const req of this.pending.values()) {
        req.reject(new Error('Switched embedding model'));
      }
      this.pending.clear();
    }

    this.initTargetModel = target;
    this.updateState({
      selectedNeuralModel: target,
      isCachedOffline: this.state.cachedModels[target],
      status: 'loading',
      progress: 2,
      currentFile: '',
      loadedBytes: 0,
      totalBytes: 0,
      errorMessage: null,
    });

    this.initPromise = new Promise<boolean>((resolve) => {
      try {
        const worker = this.ensureWorker();
        const onMessage = (event: MessageEvent) => {
          if (event.data?.type === 'ready' && event.data?.modelId === target) {
            worker.removeEventListener('message', onMessage);
            this.initPromise = null;
            this.initTargetModel = null;
            resolve(true);
          } else if (event.data?.type === 'error' && event.data?.modelId === target) {
            worker.removeEventListener('message', onMessage);
            this.initPromise = null;
            this.initTargetModel = null;
            resolve(false);
          }
        };
        worker.addEventListener('message', onMessage);
        worker.postMessage({ type: 'init', modelId: target });
      } catch {
        this.updateState({
          status: 'fallback',
          activeModel: 'local-semantic-v1',
          errorMessage: 'Using instant local multilingual semantic engine.',
        });
        this.initPromise = null;
        this.initTargetModel = null;
        resolve(false);
      }
    });

    return this.initPromise;
  }

  public async embedTexts(
    texts: string[],
    preferredModel?: EmbeddingModelId,
    options?: {
      batchSize?: number;
      signal?: AbortSignal;
      onProgress?: (done: number, total: number) => void;
    }
  ): Promise<{ vectors: Float32Array[]; model: EmbeddingModelId }> {
    const total = texts.length;
    if (total === 0) {
      return { vectors: [], model: this.state.activeModel };
    }

    const activeNeural: NeuralModelId | null =
      this.state.status === 'ready' && isNeuralModelId(this.state.activeModel)
        ? this.state.activeModel
        : null;

    const shouldUseNeural =
      preferredModel === 'local-semantic-v1'
        ? false
        : preferredModel && isNeuralModelId(preferredModel)
          ? activeNeural === preferredModel
          : activeNeural !== null;

    if (shouldUseNeural && activeNeural && this.worker) {
      const batchSize = options?.batchSize ?? 24;
      const allVectors: Float32Array[] = [];
      try {
        for (let i = 0; i < total; i += batchSize) {
          if (options?.signal?.aborted) {
            throw new Error('Indexing cancelled.');
          }
          const slice = texts.slice(i, i + batchSize);
          const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
          const batchVecs = await new Promise<Float32Array[]>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.worker!.postMessage({
              type: 'embed',
              id,
              modelId: activeNeural,
              texts: slice,
            });
          });
          allVectors.push(...batchVecs);
          options?.onProgress?.(Math.min(total, i + slice.length), total);
        }
        return { vectors: allVectors, model: activeNeural };
      } catch (err) {
        if (options?.signal?.aborted) throw err;
        // Fall back seamlessly to instant local multilingual semantic vectors
      }
    }

    const batchSize = options?.batchSize ?? 120;
    const localVectors: Float32Array[] = new Array(total);
    for (let i = 0; i < total; i += batchSize) {
      if (options?.signal?.aborted) {
        throw new Error('Indexing cancelled.');
      }
      const end = Math.min(total, i + batchSize);
      for (let j = i; j < end; j++) {
        localVectors[j] = embedTextLocal(texts[j]);
      }
      options?.onProgress?.(end, total);
      if (end < total) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    return {
      vectors: localVectors,
      model: 'local-semantic-v1',
    };
  }

  public async clearCachedModelWeights(): Promise<void> {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      for (const name of names) {
        if (name.includes('transformers')) {
          await caches.delete(name);
        }
      }
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.initPromise = null;
    this.initTargetModel = null;
    for (const req of this.pending.values()) {
      req.reject(new Error('Model cache cleared'));
    }
    this.pending.clear();
    this.updateState({
      status: 'idle',
      activeModel: 'local-semantic-v1',
      cachedModels: {
        'multilingual-minilm-l12-v2': false,
        'minilm-l6-v2': false,
      },
      progress: 0,
      currentFile: '',
      loadedBytes: 0,
      totalBytes: 0,
      errorMessage: null,
      isCachedOffline: false,
    });
  }
}

export const embeddingService = new EmbeddingService();
