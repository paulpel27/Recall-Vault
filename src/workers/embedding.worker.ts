import { pipeline, env } from '@huggingface/transformers';

// Fetch remote quantized weights once and persist them in browser cache for offline execution
env.allowLocalModels = false;
env.useBrowserCache = true;

type NeuralModelId = 'minilm-l6-v2' | 'multilingual-minilm-l12-v2';

const MODEL_MAP: Record<NeuralModelId, string> = {
  'minilm-l6-v2': 'Xenova/all-MiniLM-L6-v2',
  'multilingual-minilm-l12-v2': 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
};

type ExtractorPipeline = (
  input: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean }
) => Promise<{ data: Float32Array; dims: number[] }>;

let activeModelId: NeuralModelId | null = null;
let extractorPromise: Promise<ExtractorPipeline> | null = null;

function resolveModelId(raw: unknown): NeuralModelId {
  if (raw === 'minilm-l6-v2' || raw === 'multilingual-minilm-l12-v2') {
    return raw;
  }
  return 'multilingual-minilm-l12-v2';
}

async function getExtractor(modelId: NeuralModelId): Promise<ExtractorPipeline> {
  if (activeModelId === modelId && extractorPromise) {
    return extractorPromise;
  }

  activeModelId = modelId;
  const hfModel = MODEL_MAP[modelId];
  const fileProgress = new Map<string, { loaded: number; total: number }>();

  extractorPromise = (pipeline('feature-extraction', hfModel, {
    dtype: 'q8',
    progress_callback: (info: {
      status?: string;
      file?: string;
      progress?: number;
      loaded?: number;
      total?: number;
    }) => {
      if (activeModelId !== modelId) return;

      if (
        info.file &&
        typeof info.loaded === 'number' &&
        typeof info.total === 'number' &&
        info.total > 0
      ) {
        fileProgress.set(info.file, { loaded: info.loaded, total: info.total });
      }

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileProgress.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }
      const overall =
        sumTotal > 0
          ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100))
          : Math.round(info.progress ?? 0);

      self.postMessage({
        type: 'progress',
        modelId,
        status: info.status ?? 'downloading',
        file: info.file ?? '',
        progress: overall,
        loaded: sumLoaded,
        total: sumTotal,
      });
    },
  }) as unknown) as Promise<ExtractorPipeline>;

  return extractorPromise;
}

self.addEventListener('message', async (event: MessageEvent) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'init') {
    const modelId = resolveModelId(msg.modelId);
    try {
      await getExtractor(modelId);
      if (activeModelId === modelId) {
        self.postMessage({
          type: 'ready',
          modelId,
          hfModel: MODEL_MAP[modelId],
        });
      }
    } catch (err) {
      if (activeModelId === modelId) {
        extractorPromise = null;
        activeModelId = null;
      }
      self.postMessage({
        type: 'error',
        modelId,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to initialize Transformers.js model',
      });
    }
    return;
  }

  if (msg.type === 'embed') {
    const requestId: string = msg.id;
    const modelId = resolveModelId(msg.modelId ?? activeModelId);
    const texts: string[] = Array.isArray(msg.texts) ? msg.texts : [];
    try {
      const extractor = await getExtractor(modelId);
      const vectors: Float32Array[] = [];
      const transferables: ArrayBuffer[] = [];

      for (const text of texts) {
        const output = await extractor(text, { pooling: 'mean', normalize: true });
        const copy = new Float32Array(output.data);
        vectors.push(copy);
        transferables.push(copy.buffer);
      }

      (
        self as unknown as {
          postMessage: (msg: unknown, transfer?: Transferable[]) => void;
        }
      ).postMessage(
        { type: 'embed-result', id: requestId, modelId, vectors },
        transferables
      );
    } catch (err) {
      self.postMessage({
        type: 'embed-error',
        id: requestId,
        modelId,
        error: err instanceof Error ? err.message : 'Embedding failed',
      });
    }
  }
});
