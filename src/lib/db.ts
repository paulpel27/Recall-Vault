import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type SourceType = 'article' | 'pdf' | 'docx' | 'txt' | 'youtube' | 'note';
export type EmbeddingModelId =
  | 'minilm-l6-v2'
  | 'multilingual-minilm-l12-v2'
  | 'local-semantic-v1';

export interface VaultDocument {
  id: string;
  title: string;
  sourceType: SourceType;
  url?: string;
  author?: string;
  summary: string;
  content: string;
  tags: string[];
  wordCount: number;
  pageCount?: number;
  extractedPageCount?: number;
  videoDuration?: string;
  thumbnailUrl?: string;
  createdAt: number;
  updatedAt: number;
  embeddingModel: EmbeddingModelId;
  chunkCount: number;
  isFavorite: boolean;
  isSample?: boolean;
  pdfFileName?: string;
  pdfSizeBytes?: number;
  hasPdfBlob?: boolean;
  /** @deprecated Legacy v1 field; v2 stores binary PDFs in the dedicated `blobs` store. */
  pdfBlob?: Blob;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  chunkIndex: number;
  text: string;
  vector: Float32Array;
  embeddingModel: EmbeddingModelId;
  pageNumber?: number;
  sectionTitle?: string;
}

export interface StoredBlobRecord {
  documentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
}

interface MetaEntry {
  key: string;
  value: unknown;
}

interface RecallVaultDB extends DBSchema {
  documents: {
    key: string;
    value: VaultDocument;
    indexes: {
      'by-created': number;
      'by-type': SourceType;
    };
  };
  chunks: {
    key: string;
    value: DocumentChunk;
    indexes: {
      'by-doc': string;
    };
  };
  blobs: {
    key: string;
    value: StoredBlobRecord;
  };
  meta: {
    key: string;
    value: MetaEntry;
  };
}

const DB_NAME = 'recall-vault-db';
const DB_VERSION = 2;
const CHUNK_WRITE_BATCH_SIZE = 200;

let dbPromise: Promise<IDBPDatabase<RecallVaultDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<RecallVaultDB>> {
  if (!dbPromise) {
    dbPromise = openDB<RecallVaultDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) {
          const docStore = db.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('by-created', 'createdAt');
          docStore.createIndex('by-type', 'sourceType');
        }
        if (!db.objectStoreNames.contains('chunks')) {
          const chunkStore = db.createObjectStore('chunks', { keyPath: 'id' });
          chunkStore.createIndex('by-doc', 'documentId');
        }
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'documentId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function getAllDocuments(): Promise<VaultDocument[]> {
  const db = await getDB();
  const docs = await db.getAll('documents');
  return docs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getDocument(id: string): Promise<VaultDocument | undefined> {
  const db = await getDB();
  return db.get('documents', id);
}

export async function getDocumentBlob(documentId: string): Promise<StoredBlobRecord | undefined> {
  const db = await getDB();
  const stored = await db.get('blobs', documentId);
  if (stored) return stored;

  // Fallback for legacy v1 records that stored pdfBlob inline
  const doc = await db.get('documents', documentId);
  if (doc?.pdfBlob) {
    return {
      documentId,
      fileName: doc.pdfFileName || `${doc.title}.pdf`,
      mimeType: doc.pdfBlob.type || 'application/pdf',
      sizeBytes: doc.pdfBlob.size,
      blob: doc.pdfBlob,
    };
  }
  return undefined;
}

export async function saveDocumentBlob(record: StoredBlobRecord): Promise<boolean> {
  const db = await getDB();
  try {
    await db.put('blobs', record);
    return true;
  } catch (err) {
    // Gracefully handle storage quota exhaustion when attempting to persist huge raw PDF blobs
    if (
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      return false;
    }
    throw err;
  }
}

export async function saveDocumentWithChunks(
  doc: VaultDocument,
  chunks: DocumentChunk[],
  options?: {
    pdfBlob?: Blob;
    onWriteProgress?: (written: number, total: number) => void;
  }
): Promise<{ blobSaved: boolean }> {
  const db = await getDB();

  // Never keep raw binary Blob inline on the documents record so listings remain lightweight
  const { pdfBlob: _inlineBlob, ...cleanDoc } = doc;

  // 1. Delete stale chunks if updating an existing document
  const existingKeys = await db.getAllKeysFromIndex('chunks', 'by-doc', cleanDoc.id);
  for (let i = 0; i < existingKeys.length; i += CHUNK_WRITE_BATCH_SIZE) {
    const batch = existingKeys.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
    const tx = db.transaction('chunks', 'readwrite');
    for (const key of batch) {
      await tx.store.delete(key);
    }
    await tx.done;
  }

  // 2. Optionally store the raw PDF binary in the isolated `blobs` store first
  let blobSaved = false;
  if (options?.pdfBlob) {
    blobSaved = await saveDocumentBlob({
      documentId: cleanDoc.id,
      fileName: cleanDoc.pdfFileName || `${cleanDoc.title}.pdf`,
      mimeType: options.pdfBlob.type || 'application/pdf',
      sizeBytes: options.pdfBlob.size,
      blob: options.pdfBlob,
    });
  }

  const finalDoc: VaultDocument = {
    ...cleanDoc,
    hasPdfBlob: blobSaved || cleanDoc.hasPdfBlob,
    pdfSizeBytes: blobSaved
      ? options?.pdfBlob?.size ?? cleanDoc.pdfSizeBytes
      : cleanDoc.pdfSizeBytes,
  };

  // 3. Persist the lightweight document metadata & text record
  await db.put('documents', finalDoc);

  // 4. Persist vector chunks in bounded transactions so 1,000+ passage PDFs never time out
  const totalChunks = chunks.length;
  for (let i = 0; i < totalChunks; i += CHUNK_WRITE_BATCH_SIZE) {
    const batch = chunks.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
    const tx = db.transaction('chunks', 'readwrite');
    for (const chunk of batch) {
      await tx.store.put(chunk);
    }
    await tx.done;
    options?.onWriteProgress?.(Math.min(totalChunks, i + batch.length), totalChunks);
  }

  return { blobSaved };
}

export async function updateDocumentChunksOnly(
  docId: string,
  chunks: DocumentChunk[],
  embeddingModel: EmbeddingModelId
): Promise<void> {
  const db = await getDB();
  const existingDoc = await db.get('documents', docId);
  if (!existingDoc) return;

  const existingKeys = await db.getAllKeysFromIndex('chunks', 'by-doc', docId);
  for (let i = 0; i < existingKeys.length; i += CHUNK_WRITE_BATCH_SIZE) {
    const batch = existingKeys.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
    const tx = db.transaction('chunks', 'readwrite');
    for (const key of batch) {
      await tx.store.delete(key);
    }
    await tx.done;
  }

  for (let i = 0; i < chunks.length; i += CHUNK_WRITE_BATCH_SIZE) {
    const batch = chunks.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
    const tx = db.transaction('chunks', 'readwrite');
    for (const chunk of batch) {
      await tx.store.put(chunk);
    }
    await tx.done;
  }

  existingDoc.embeddingModel = embeddingModel;
  existingDoc.chunkCount = chunks.length;
  existingDoc.updatedAt = Date.now();
  await db.put('documents', existingDoc);
}

export async function toggleDocumentFavorite(id: string): Promise<VaultDocument | null> {
  const db = await getDB();
  const doc = await db.get('documents', id);
  if (!doc) return null;
  doc.isFavorite = !doc.isFavorite;
  doc.updatedAt = Date.now();
  await db.put('documents', doc);
  return doc;
}

export async function updateDocumentMetadata(
  id: string,
  patch: Partial<Pick<VaultDocument, 'title' | 'author' | 'url' | 'tags' | 'summary'>>
): Promise<VaultDocument | null> {
  const db = await getDB();
  const doc = await db.get('documents', id);
  if (!doc) return null;
  const updated: VaultDocument = {
    ...doc,
    ...patch,
    updatedAt: Date.now(),
  };
  await db.put('documents', updated);
  return updated;
}

export async function deleteDocument(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('documents', id);
  await db.delete('blobs', id);

  const chunkKeys = await db.getAllKeysFromIndex('chunks', 'by-doc', id);
  for (let i = 0; i < chunkKeys.length; i += CHUNK_WRITE_BATCH_SIZE) {
    const batch = chunkKeys.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
    const tx = db.transaction('chunks', 'readwrite');
    for (const key of batch) {
      await tx.store.delete(key);
    }
    await tx.done;
  }
}

export async function deleteSampleDocuments(): Promise<number> {
  const db = await getDB();
  const docs = await db.getAll('documents');
  const samples = docs.filter((d) => d.isSample);
  for (const s of samples) {
    await deleteDocument(s.id);
  }
  return samples.length;
}

export async function getAllChunks(): Promise<DocumentChunk[]> {
  const db = await getDB();
  return db.getAll('chunks');
}

export async function getChunksForDocument(docId: string): Promise<DocumentChunk[]> {
  const db = await getDB();
  const chunks = await db.getAllFromIndex('chunks', 'by-doc', docId);
  return chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
}

export async function clearVaultDatabase(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['documents', 'chunks', 'blobs'], 'readwrite');
  await tx.objectStore('documents').clear();
  await tx.objectStore('chunks').clear();
  await tx.objectStore('blobs').clear();
  await tx.done;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await getDB();
  const entry = await db.get('meta', key);
  return entry?.value as T | undefined;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  const db = await getDB();
  await db.put('meta', { key, value });
}

export interface VaultStorageStats {
  documentCount: number;
  chunkCount: number;
  neuralDocCount: number;
  localDocCount: number;
  estimatedVectorBytes: number;
  estimatedTextBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  modelCacheBytes: number;
  modelCachedFiles: number;
}

export async function getVaultStorageStats(): Promise<VaultStorageStats> {
  const db = await getDB();
  const [docs, chunks] = await Promise.all([
    db.getAll('documents'),
    db.getAll('chunks'),
  ]);

  let neuralDocCount = 0;
  let localDocCount = 0;
  let estimatedTextBytes = 0;
  for (const d of docs) {
    if (d.embeddingModel === 'minilm-l6-v2' || d.embeddingModel === 'multilingual-minilm-l12-v2') {
      neuralDocCount++;
    } else {
      localDocCount++;
    }
    estimatedTextBytes += (d.content.length + d.title.length + d.summary.length) * 2;
    if (d.hasPdfBlob && d.pdfSizeBytes) {
      estimatedTextBytes += d.pdfSizeBytes;
    }
  }

  const estimatedVectorBytes = chunks.reduce((acc, c) => acc + (c.vector?.byteLength ?? 384 * 4), 0);

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = est.usage ?? null;
      browserQuotaBytes = est.quota ?? null;
    } catch {
      // Ignore storage estimate restrictions
    }
  }

  let modelCacheBytes = 0;
  let modelCachedFiles = 0;
  if (typeof caches !== 'undefined') {
    try {
      const cacheNames = await caches.keys();
      for (const name of cacheNames) {
        if (name.includes('transformers')) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          modelCachedFiles += keys.length;
          for (const req of keys) {
            const res = await cache.match(req);
            if (res) {
              const len = res.headers.get('content-length');
              if (len) {
                modelCacheBytes += Number(len) || 0;
              } else {
                const clone = res.clone();
                const buf = await clone.arrayBuffer();
                modelCacheBytes += buf.byteLength;
              }
            }
          }
        }
      }
    } catch {
      // Cache inspection unavailable
    }
  }

  return {
    documentCount: docs.length,
    chunkCount: chunks.length,
    neuralDocCount,
    localDocCount,
    estimatedVectorBytes,
    estimatedTextBytes,
    browserUsageBytes,
    browserQuotaBytes,
    modelCacheBytes,
    modelCachedFiles,
  };
}

export interface SerializedVaultBackup {
  version: 1;
  exportedAt: string;
  documents: Array<Omit<VaultDocument, 'pdfBlob'>>;
  chunks: Array<Omit<DocumentChunk, 'vector'> & { vector: number[] }>;
}

export async function exportVaultBackup(): Promise<SerializedVaultBackup> {
  const db = await getDB();
  const [docs, chunks] = await Promise.all([
    db.getAll('documents'),
    db.getAll('chunks'),
  ]);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    documents: docs.map(({ pdfBlob: _blob, ...rest }) => ({
      ...rest,
      hasPdfBlob: false,
    })),
    chunks: chunks.map((c) => ({
      ...c,
      vector: Array.from(c.vector),
    })),
  };
}

export async function importVaultBackup(backup: SerializedVaultBackup): Promise<number> {
  if (!backup || backup.version !== 1 || !Array.isArray(backup.documents)) {
    throw new Error('Invalid Recall Vault backup file.');
  }
  const db = await getDB();
  for (const doc of backup.documents) {
    await db.put('documents', doc);
  }
  if (Array.isArray(backup.chunks)) {
    for (let i = 0; i < backup.chunks.length; i += CHUNK_WRITE_BATCH_SIZE) {
      const batch = backup.chunks.slice(i, i + CHUNK_WRITE_BATCH_SIZE);
      const tx = db.transaction('chunks', 'readwrite');
      for (const chunk of batch) {
        await tx.store.put({
          ...chunk,
          vector: new Float32Array(chunk.vector),
        });
      }
      await tx.done;
    }
  }
  return backup.documents.length;
}
