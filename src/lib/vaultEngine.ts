import {
  getAllChunks,
  getAllDocuments,
  getChunksForDocument,
  getMeta,
  saveDocumentWithChunks,
  setMeta,
  updateDocumentChunksOnly,
  type DocumentChunk,
  type EmbeddingModelId,
  type SourceType,
  type VaultDocument,
} from './db';
import { embeddingService, isNeuralModelId } from './embeddingService';
import type { ExtractedDocumentSection, ExtractedPdfPage } from './ingest';
import { SAMPLE_DOCUMENTS } from './seedData';
import {
  chunkText,
  cosineSimilarity,
  countWords,
  embedTextLocal,
  extractAutoSummary,
  foldDiacritics,
  tokenizeUnicode,
} from './semanticLocal';

export interface IngestDocumentInput {
  id?: string;
  title: string;
  content: string;
  sourceType: SourceType;
  url?: string;
  author?: string;
  tags?: string[];
  pageCount?: number;
  extractedPageCount?: number;
  pages?: ExtractedPdfPage[];
  sections?: ExtractedDocumentSection[];
  videoDuration?: string;
  thumbnailUrl?: string;
  createdAt?: number;
  isFavorite?: boolean;
  isSample?: boolean;
  pdfFileName?: string;
  pdfSizeBytes?: number;
  pdfBlob?: Blob;
}

export interface IngestProgress {
  phase: 'chunking' | 'embedding' | 'saving';
  done: number;
  total: number;
}

export interface IngestResult {
  document: VaultDocument;
  blobSaved: boolean;
}

export interface SemanticSearchResult {
  document: VaultDocument;
  score: number; // 0..1 calibrated similarity
  rawCosine: number;
  matchedPassage: string;
  matchedChunkIndex: number;
  matchedPageNumber?: number;
  matchedSectionTitle?: string;
  totalChunks: number;
  matchedByModel: EmbeddingModelId;
}

interface PreparedChunk {
  text: string;
  pageNumber?: number;
  sectionTitle?: string;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Adaptive chunking for both normal text and huge 45 MB PDFs.
 * When page-structured PDF pages are provided, every chunk preserves exact
 * pageNumber and sectionTitle provenance without bleeding text across unrelated chapters.
 */
function buildPreparedChunks(
  cleanTitle: string,
  cleanContent: string,
  pages?: ExtractedPdfPage[],
  sections?: ExtractedDocumentSection[]
): PreparedChunk[] {
  if (pages && pages.length > 0) {
    const totalWords = pages.reduce((acc, p) => acc + p.wordCount, 0);
    const maxWords = totalWords > 80_000 ? 185 : totalWords > 25_000 ? 145 : 115;
    const overlapWords = totalWords > 80_000 ? 25 : 20;

    const prepared: PreparedChunk[] = [];
    for (const page of pages) {
      const pageChunks = chunkText(page.text, maxWords, overlapWords);
      for (const piece of pageChunks) {
        prepared.push({
          text: piece,
          pageNumber: page.pageNumber,
          sectionTitle: page.sectionTitle,
        });
      }
    }
    if (prepared.length > 0) return prepared;
  }

  if (sections && sections.length > 0) {
    const totalWords = sections.reduce((acc, s) => acc + s.wordCount, 0);
    const maxWords = totalWords > 80_000 ? 185 : totalWords > 25_000 ? 145 : 115;
    const overlapWords = totalWords > 80_000 ? 25 : 20;

    const prepared: PreparedChunk[] = [];
    for (const sec of sections) {
      const secChunks = chunkText(sec.text, maxWords, overlapWords);
      for (const piece of secChunks) {
        prepared.push({
          text: piece,
          sectionTitle: sec.sectionTitle,
        });
      }
    }
    if (prepared.length > 0) return prepared;
  }

  const rawChunks = chunkText(cleanContent);
  if (rawChunks.length === 0) {
    return [{ text: cleanTitle }];
  }
  return rawChunks.map((text) => ({ text }));
}

export async function ingestDocument(
  input: IngestDocumentInput,
  preferredModel?: EmbeddingModelId,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: IngestProgress) => void;
  }
): Promise<IngestResult> {
  const id = input.id || generateId();
  const cleanContent = input.content.trim();
  const cleanTitle = input.title.trim() || 'Untitled Note';
  const tags = (input.tags ?? [])
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  options?.onProgress?.({ phase: 'chunking', done: 0, total: 1 });
  const preparedChunks = buildPreparedChunks(
    cleanTitle,
    cleanContent,
    input.pages,
    input.sections
  );

  // Prefix each chunk's embedding input with title & section context for precision
  const embedInputs = preparedChunks.map((chunk, idx) => {
    const sectionPrefix = chunk.sectionTitle ? ` (${chunk.sectionTitle})` : '';
    if (idx === 0) {
      return `${cleanTitle}${sectionPrefix}. ${tags.join(' ')}. ${chunk.text}`;
    }
    return `${cleanTitle}${sectionPrefix}: ${chunk.text}`;
  });

  // For massive PDFs (> 250 chunks), avoid stalling on CPU-heavy MiniLM during initial save
  // unless explicitly requested; users can upgrade to MiniLM in background anytime in Storage.
  const effectivePreferred: EmbeddingModelId | undefined =
    preferredModel ??
    (preparedChunks.length > 250 ? 'local-semantic-v1' : undefined);

  const { vectors, model } = await embeddingService.embedTexts(
    embedInputs,
    effectivePreferred,
    {
      signal: options?.signal,
      onProgress: (done, total) => {
        options?.onProgress?.({ phase: 'embedding', done, total });
      },
    }
  );

  const now = Date.now();
  const doc: VaultDocument = {
    id,
    title: cleanTitle,
    sourceType: input.sourceType,
    url: input.url?.trim() || undefined,
    author: input.author?.trim() || undefined,
    summary: extractAutoSummary(
      input.pages?.[0]?.text || cleanContent || cleanTitle
    ),
    content: cleanContent,
    tags,
    wordCount: countWords(cleanContent),
    pageCount: input.pageCount,
    extractedPageCount: input.extractedPageCount,
    videoDuration: input.videoDuration,
    thumbnailUrl: input.thumbnailUrl,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    embeddingModel: model,
    chunkCount: preparedChunks.length,
    isFavorite: input.isFavorite ?? false,
    isSample: input.isSample ?? false,
    pdfFileName: input.pdfFileName,
    pdfSizeBytes: input.pdfSizeBytes,
    hasPdfBlob: false,
  };

  const chunks: DocumentChunk[] = preparedChunks.map((item, idx) => ({
    id: `${id}::${idx}`,
    documentId: id,
    chunkIndex: idx,
    text: item.text,
    vector: vectors[idx],
    embeddingModel: model,
    pageNumber: item.pageNumber,
    sectionTitle: item.sectionTitle,
  }));

  options?.onProgress?.({ phase: 'saving', done: 0, total: chunks.length });

  const { blobSaved } = await saveDocumentWithChunks(doc, chunks, {
    pdfBlob: input.pdfBlob,
    onWriteProgress: (written, total) => {
      options?.onProgress?.({ phase: 'saving', done: written, total });
    },
  });

  doc.hasPdfBlob = blobSaved;
  return { document: doc, blobSaved };
}

export async function ensureSeededVault(): Promise<boolean> {
  const alreadySeeded = await getMeta<boolean>('seeded_v1');
  if (alreadySeeded) return false;

  const existing = await getAllDocuments();
  if (existing.length > 0) {
    await setMeta('seeded_v1', true);
    return false;
  }

  const now = Date.now();
  for (const seed of SAMPLE_DOCUMENTS) {
    await ingestDocument(
      {
        id: seed.id,
        title: seed.title,
        content: seed.content,
        sourceType: seed.sourceType,
        url: seed.url,
        author: seed.author,
        tags: seed.tags,
        pageCount: seed.pageCount,
        videoDuration: seed.videoDuration,
        createdAt: now - seed.createdAtOffsetDays * 24 * 60 * 60 * 1000,
        isSample: true,
      },
      'local-semantic-v1'
    );
  }

  await setMeta('seeded_v1', true);
  return true;
}

export async function reindexVaultWithNeural(
  onProgress?: (done: number, total: number, docTitle: string) => void
): Promise<number> {
  const state = embeddingService.getState();
  if (state.status !== 'ready' || !isNeuralModelId(state.activeModel)) return 0;

  const targetModel = state.activeModel;
  const docs = await getAllDocuments();
  const pendingDocs = docs.filter((d) => d.embeddingModel !== targetModel);
  if (pendingDocs.length === 0) return 0;

  let completed = 0;
  for (const doc of pendingDocs) {
    onProgress?.(completed, pendingDocs.length, doc.title);

    // Preserve exact pageNumber & sectionTitle from existing chunks when upgrading to neural vectors
    const existingChunks = await getChunksForDocument(doc.id);
    const prepared: PreparedChunk[] =
      existingChunks.length > 0
        ? existingChunks.map((c) => ({
            text: c.text,
            pageNumber: c.pageNumber,
            sectionTitle: c.sectionTitle,
          }))
        : buildPreparedChunks(doc.title, doc.content);

    const embedInputs = prepared.map((chunk, idx) => {
      const sectionPrefix = chunk.sectionTitle ? ` (${chunk.sectionTitle})` : '';
      return idx === 0
        ? `${doc.title}${sectionPrefix}. ${doc.tags.join(' ')}. ${chunk.text}`
        : `${doc.title}${sectionPrefix}: ${chunk.text}`;
    });

    const { vectors, model } = await embeddingService.embedTexts(embedInputs, targetModel);
    if (model !== targetModel) break;

    const chunks: DocumentChunk[] = prepared.map((item, idx) => ({
      id: `${doc.id}::${idx}`,
      documentId: doc.id,
      chunkIndex: idx,
      text: item.text,
      vector: vectors[idx],
      embeddingModel: targetModel,
      pageNumber: item.pageNumber,
      sectionTitle: item.sectionTitle,
    }));

    await updateDocumentChunksOnly(doc.id, chunks, targetModel);
    completed++;
    onProgress?.(completed, pendingDocs.length, doc.title);
  }

  return completed;
}

function lexicalOverlapBoost(query: string, title: string, chunkTextStr: string): number {
  const qTerms = tokenizeUnicode(query).filter((w) => w.length >= 3);
  if (qTerms.length === 0) return 0;

  const hay = foldDiacritics(`${title} ${chunkTextStr}`).toLowerCase();
  let hits = 0;
  for (const t of qTerms) {
    if (hay.includes(t)) hits++;
  }
  return (hits / qTerms.length) * 0.14;
}

export async function semanticSearchVault(
  query: string,
  options?: {
    sourceType?: SourceType | 'all' | 'favorites';
    minScore?: number;
  }
): Promise<SemanticSearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const [docs, chunks] = await Promise.all([getAllDocuments(), getAllChunks()]);
  const docMap = new Map<string, VaultDocument>();
  for (const doc of docs) {
    if (options?.sourceType === 'favorites' && !doc.isFavorite) continue;
    if (
      options?.sourceType &&
      options.sourceType !== 'all' &&
      options.sourceType !== 'favorites' &&
      doc.sourceType !== options.sourceType
    ) {
      continue;
    }
    docMap.set(doc.id, doc);
  }

  if (docMap.size === 0) return [];

  const engineState = embeddingService.getState();
  const activeNeural =
    engineState.status === 'ready' && isNeuralModelId(engineState.activeModel)
      ? engineState.activeModel
      : null;

  const hasMatchingNeuralChunks =
    activeNeural !== null &&
    chunks.some((c) => docMap.has(c.documentId) && c.embeddingModel === activeNeural);

  const hasNonMatchingChunks = chunks.some(
    (c) => docMap.has(c.documentId) && c.embeddingModel !== activeNeural
  );

  let neuralQueryVec: Float32Array | null = null;
  if (hasMatchingNeuralChunks && activeNeural) {
    const res = await embeddingService.embedTexts([cleanQuery], activeNeural);
    if (res.model === activeNeural) {
      neuralQueryVec = res.vectors[0];
    }
  }

  const localQueryVec: Float32Array | null =
    hasNonMatchingChunks || !neuralQueryVec ? embedTextLocal(cleanQuery) : null;

  const bestByDoc = new Map<string, SemanticSearchResult>();

  for (const chunk of chunks) {
    const doc = docMap.get(chunk.documentId);
    if (!doc) continue;

    let rawCos = 0;
    let usedModel: EmbeddingModelId = chunk.embeddingModel;

    if (activeNeural && chunk.embeddingModel === activeNeural && neuralQueryVec) {
      rawCos = cosineSimilarity(neuralQueryVec, chunk.vector);
      usedModel = activeNeural;
    } else if (chunk.embeddingModel === 'local-semantic-v1' && localQueryVec) {
      rawCos = cosineSimilarity(localQueryVec, chunk.vector);
      usedModel = 'local-semantic-v1';
    } else if (localQueryVec) {
      // Chunk was indexed with an inactive neural model: compare safely in local semantic space
      rawCos = cosineSimilarity(localQueryVec, embedTextLocal(`${doc.title}: ${chunk.text}`));
      usedModel = 'local-semantic-v1';
    }

    const boost = lexicalOverlapBoost(cleanQuery, doc.title, chunk.text);
    const combined = rawCos + boost;

    const calibrated = isNeuralModelId(usedModel)
      ? Math.max(0, Math.min(0.99, (combined - 0.12) / 0.65))
      : Math.max(0, Math.min(0.99, (combined - 0.06) / 0.56));

    const prev = bestByDoc.get(doc.id);
    if (!prev || calibrated > prev.score) {
      bestByDoc.set(doc.id, {
        document: doc,
        score: calibrated,
        rawCosine: rawCos,
        matchedPassage: chunk.text,
        matchedChunkIndex: chunk.chunkIndex,
        matchedPageNumber: chunk.pageNumber,
        matchedSectionTitle: chunk.sectionTitle,
        totalChunks: doc.chunkCount,
        matchedByModel: usedModel,
      });
    }
  }

  const minScore = options?.minScore ?? 0.16;
  return Array.from(bestByDoc.values())
    .filter((r) => r.score >= minScore)
    .sort((a, b) => b.score - a.score);
}
