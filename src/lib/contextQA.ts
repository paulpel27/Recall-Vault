import {
  getAllChunks,
  getAllDocuments,
  getChunksForDocument,
  getDocument,
  type DocumentChunk,
  type EmbeddingModelId,
  type SourceType,
  type VaultDocument,
} from './db';
import { embeddingService, isNeuralModelId } from './embeddingService';
import {
  MULTILINGUAL_STOP_WORDS,
  cosineSimilarity,
  embedTextLocal,
  foldDiacritics,
  simpleStem,
  tokenizeUnicode,
} from './semanticLocal';

export interface AnswerCitation {
  index: number;
  documentId: string;
  documentTitle: string;
  sourceType: SourceType;
  pageNumber?: number;
  sectionTitle?: string;
  chunkIndex: number;
  excerpt: string;
  highlightedSentence: string;
  confidence: number; // 0..1
}

export interface ContextAnswer {
  id: string;
  question: string;
  answerText: string;
  keyPoints: Array<{ text: string; citationIndex: number }>;
  citations: AnswerCitation[];
  foundEvidence: boolean;
  engineUsed: EmbeddingModelId;
  elapsedMs: number;
  scopeLabel: string;
}

const QUESTION_META_STOP = new Set([
  // English
  'tell', 'explain', 'describe', 'document', 'file', 'article', 'text', 'context', 'say', 'says',
  // Dutch
  'vertel', 'uitleggen', 'beschrijf', 'bestand', 'tekst', 'artikel', 'zegt', 'document',
  // French
  'expliquer', 'explique', 'decrire', 'decris', 'fichier', 'texte', 'contexte', 'dit',
  // German
  'erklare', 'erklaren', 'beschreibe', 'datei', 'dokument', 'artikel', 'kontext', 'sagt',
  // Spanish
  'explica', 'explicar', 'describe', 'archivo', 'documento', 'articulo', 'texto', 'contexto', 'dice',
  // Portuguese
  'explique', 'explicar', 'descreva', 'arquivo', 'documento', 'artigo', 'texto', 'contexto', 'diz',
  // Polish
  'wyjasnij', 'opisz', 'plik', 'dokument', 'artykul', 'tekst', 'kontekst', 'mowi',
  // Danish / Norwegian / Swedish
  'forklar', 'beskriv', 'fil', 'dokument', 'artikel', 'artikkel', 'tekst', 'text', 'kontekst', 'siger', 'sier', 'sager',
  // Finnish
  'selita', 'kuvaile', 'tiedosto', 'asiakirja', 'artikkeli', 'teksti', 'konteksti', 'sanoo',
  // Italian
  'spiega', 'spiegare', 'descrivi', 'file', 'documento', 'articolo', 'testo', 'contesto', 'dice',
]);

function extractContentTerms(text: string): string[] {
  return tokenizeUnicode(text)
    .filter(
      (w) =>
        w.length >= 2 &&
        !MULTILINGUAL_STOP_WORDS.has(w) &&
        !QUESTION_META_STOP.has(w)
    )
    .map(simpleStem);
}

/**
 * Removes synthetic [Page N] / [Page N — Chapter] markers so Q&A always quotes real prose.
 */
function stripPageMarkers(text: string): string {
  return text
    .replace(/^\s*\[Page\s+\d+(?:\s*[—–-]\s*[^\]]+)?\]\s*/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Detects PDF Table-of-Contents / index reference lines (e.g. "3.2 Heat Pump Sizing ...... 42")
 * so real explanatory paragraphs are strongly preferred over bare page-number links.
 */
function isLikelyTocOrPageRef(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  // Dot-leader or dash-leader lines ending in a page number
  if (/(\.\s*){3,}\s*\d{1,5}\s*$/.test(t)) return true;
  if (/(\.{2,}|…)\s*\d{1,5}\s*$/.test(t)) return true;
  // Multiple page references packed into a TOC entry (e.g. "2.1 Safety 12  2.2 Wiring 15")
  if (/(?:\b\d+\.\d+\s+[A-ZÀ-Ý][^\n]{2,40}\s+\d{1,4}\b.*){2,}/.test(t)) return true;
  // Bare "See page 14" / "Page 14" / "p. 14"
  if (/^(?:see\s+)?(?:page|pages|pagina|seite|p\.|pp\.|blz\.?|s\.)\s*\d+(?:\s*[-–]\s*\d+)?\.?$/i.test(t)) {
    return true;
  }
  // Short heading ending with a trailing page number and no verb/sentence punctuation
  if (t.length < 95 && !/[.!?]$/.test(t) && /\s{2,}\d{1,4}\s*$/.test(t)) return true;
  return false;
}

/**
 * Splits a passage into clean, readable sentences without breaking on decimals
 * (e.g. 2.4, Section 4.2) or common European abbreviations.
 */
function splitIntoSentences(passage: string): string[] {
  const cleaned = stripPageMarkers(passage);
  const normalized = cleaned.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const rawLines = cleaned
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sentences: string[] = [];
  for (const line of rawLines) {
    if (line.includes(' | ') || line.startsWith('• ')) {
      if (line.length >= 16) sentences.push(line);
      continue;
    }

    const parts = line
      .replace(
        /\b(Mr|Mrs|Ms|Dr|Prof|Fig|Eq|Sec|No|Nr|St|vs|etc|e\.g|i\.e|bijv|b\.v|d\.w\.z|z\.B|u\.a|bzw|ca|p\.ex|np|tzn|esim|mm)\./gi,
        '$1<DOT>'
      )
      .replace(/(\d)\.(\d)/g, '$1<DOT>$2')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.replace(/<DOT>/g, '.').trim())
      .filter((s) => s.length >= 22);

    sentences.push(...parts);
  }

  const substantive = sentences.filter((s) => !isLikelyTocOrPageRef(s));
  if (substantive.length > 0) return substantive;
  if (sentences.length > 0) return sentences;
  return [normalized];
}

type QuestionIntent = 'quantitative' | 'causal' | 'procedural' | 'summary' | 'general';

function detectQuestionIntent(question: string): QuestionIntent {
  const q = foldDiacritics(question.toLowerCase().trim());

  if (
    /\b(summarize|summary|overview|main points|key takeaways|tl;dr|what is this about|samenvat\w*|overzicht|hoofdpunten|kernpunten|waar gaat dit over|resum\w*|apercu|points cles|essentiel|de quoi parle|zusammenfass\w*|uberblick|hauptpunkte|kernpunkte|worum geht|puntos clave|ideas principales|de que trata|pontos principais|visao geral|sobre o que|podsum\w*|glowne punkty|streszczenie|o czym jest|opsummer\w*|oppsummer\w*|sammendrag|hovedpunkter|oversigt|oversikt|hva handler|tiivist\w*|yhteenveto|paakohdat|mista tama kertoo|sammanfatt\w*|huvudpunkter|vad handlar|riassum\w*|riassunto|panoramica|punti chiave|punti principali|di cosa parla)\b/.test(
      q
    )
  ) {
    return 'summary';
  }

  if (
    /\b(how much|how many|how long|how far|what temperature|what voltage|what size|what percentage|what clearance|how thick|what rate|number of|hoeveel|hoe lang|hoe groot|welke temperatuur|welk percentage|welke afstand|hoe dik|aantal|combien|quelle duree|quelle temperature|quelle taille|quel pourcentage|quelle distance|nombre de|wie viel|wie viele|wie lange|welche temperatur|welche grosse|welcher prozentsatz|wie dick|anzahl|cuanto|cuantos|cuantas|que temperatura|que tamano|que porcentaje|numero de|quanto|quantos|quantas|qual temperatura|qual tamanho|qual porcentagem|ile|jak dlugo|jaka temperatura|jaki rozmiar|jaki procent|liczba|hvor meget|hvor mye|hvor mange|hvor lenge|hvor laenge|hvilken temperatur|hvor stor|antall|antal|kuinka paljon|kuinka monta|kuinka kauan|mika lampotila|mika koko|prosentti|maara|hur mycket|hur manga|hur lange|vilken temperatur|vilken storlek|quanti|quante|quale temperatura|quale dimensione|quale percentuale)\b/.test(
      q
    )
  ) {
    return 'quantitative';
  }

  if (
    /\b(why|cause|causes|reason|reasons|fail|fails|problem|trigger|triggers|waarom|oorzaak|oorzaken|reden|redenen|probleem|faalt|mislukt|pourquoi|raison|raisons|echoue|probleme|warum|weshalb|wieso|ursache|ursachen|grund|grunde|versagt|scheitert|por que|porque|causa|causas|razon|razones|razao|motivo|falla|falha|problema|dlaczego|czemu|przyczyna|przyczyny|powod|zawodzi|hvorfor|arsag|arsak|grunn|feiler|fejler|miksi|syy|syyt|aiheuttaa|ongelma|epaonnistuu|varfor|orsak|orsaker|anledning|misslyckas|perche|ragione|fallisce)\b/.test(
      q
    )
  ) {
    return 'causal';
  }

  if (
    /\b(how to|how do|how can|steps|fix|solve|prevent|install|clean|setup|configure|avoid|manage|hoe kan|hoe moet|hoe werkt|stappen|oplossen|voorkomen|installeren|schoonmaken|instellen|vermijden|comment|etapes|reparer|resoudre|eviter|installer|nettoyer|configurer|wie kann|wie muss|wie funktioniert|schritte|beheben|losen|vermeiden|installieren|reinigen|einrichten|konfigurieren|como puedo|como se|como posso|como fazer|pasos|passos|solucionar|reparar|resolver|evitar|instalar|limpiar|limpar|configurar|jak zrobic|jak mozna|kroki|naprawic|rozwiazac|uniknac|zainstalowac|wyczyscic|skonfigurowac|hvordan|trin|trinn|steg|lose|loese|undga|unnga|installere|rengore|rengjore|konfigurere|miten|kuinka|vaiheet|korjata|ratkaista|valttaa|asentaa|puhdistaa|maarittaa|hur gor|hur kan|losa|undvika|installera|rengora|konfigurera|come fare|come posso|passaggi|passi|risolvere|evitare|installare|pulire|configurare)\b/.test(
      q
    )
  ) {
    return 'procedural';
  }

  return 'general';
}

function intentBonus(sentence: string, intent: QuestionIntent): number {
  const s = foldDiacritics(sentence.toLowerCase());
  if (intent === 'quantitative') {
    const hasNumbers =
      /\b\d+([.,]\d+)?\s*(%|°c|°f|hz|khz|v|a|w|kw|kwh|awg|mm|cm|m|km|in|inch|inches|ft|ms|sec|min|uur|uren|heures|stunden|horas|godzin|timer|tuntia|timmar|ore|hours|days|dagen|jours|tage|dias|dni|dager|paivaa|dagar|giorni|years|jaar|ans|jahre|anos|lat|ar|vuotta|anni|cycles|pages|mb|kb|gb|eur|usd)?\b/i.test(
        sentence
      );
    return hasNumbers ? 0.14 : 0;
  }
  if (intent === 'causal') {
    return /\b(because|due to|causes|forcing|triggers|prevents|results in|leads to|unlike|since|therefore|so that|while|omdat|doordat|daardoor|vanwege|veroorzaakt|leidt tot|daarom|parce que|car|donc|provoque|entraine|puisque|weil|da|deshalb|dadurch|fuhrt zu|verursacht|porque|debido a|provoca|por lo tanto|por isso|pois|poniewaz|dlatego|powoduje|ponadto|fordi|derfor|forarsaker|forarsager|koska|siksi|aiheuttaa|johtaa|darfor|orsakar|leder till|perche|poiche|quindi|causa|porta a)\b/.test(
      s
    )
      ? 0.12
      : 0;
  }
  if (intent === 'procedural') {
    return /\b(requires|maintain|mount|press|clean|build|start|pair|test|measure|use|avoid|reduce|keep|check|install|set|gebruik|plaats|reinig|controleer|vermijd|stel in|installeer|utilisez|nettoyez|verifiez|evitez|installez|verwenden|reinigen|prufen|vermeiden|installieren|einstellen|utilice|limpie|verifique|evite|instale|use|limpe|evite|uzyj|wyczysc|sprawdz|unikaj|zainstaluj|brug|bruk|rengor|rengjor|sjekk|unnga|undga|kayta|puhdista|tarkista|valta|asenna|anvand|rengor|kontrollera|undvik|installera|usa|pulisci|controlla|evita|installa)\b/.test(
      s
    )
      ? 0.11
      : 0;
  }
  return 0;
}

function sentenceWordOverlap(a: string, b: string): number {
  const setA = new Set(extractContentTerms(a));
  const setB = new Set(extractContentTerms(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const t of setA) {
    if (setB.has(t)) shared++;
  }
  return shared / Math.min(setA.size, setB.size);
}

interface CandidateChunk {
  doc: VaultDocument;
  chunk: DocumentChunk;
  chunkScore: number;
  usedModel: EmbeddingModelId;
}

export async function askContextQuestion(
  question: string,
  options?: {
    documentId?: string;
    sourceType?: SourceType | 'all' | 'favorites';
    conversationHint?: string;
  }
): Promise<ContextAnswer> {
  const t0 = performance.now();
  const cleanQuestion = question.trim();
  const id = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const queryForRetrieval = options?.conversationHint
    ? `${cleanQuestion} ${options.conversationHint}`
    : cleanQuestion;

  const docsMap = new Map<string, VaultDocument>();
  let chunks: DocumentChunk[] = [];
  let scopeLabel = 'Entire Local Vault';

  if (options?.documentId) {
    const [doc, docChunks] = await Promise.all([
      getDocument(options.documentId),
      getChunksForDocument(options.documentId),
    ]);
    if (doc) {
      docsMap.set(doc.id, doc);
      chunks = docChunks;
      scopeLabel = doc.title;
    }
  } else {
    const [allDocs, allChunks] = await Promise.all([
      getAllDocuments(),
      getAllChunks(),
    ]);
    for (const d of allDocs) {
      if (options?.sourceType === 'favorites' && !d.isFavorite) continue;
      if (
        options?.sourceType &&
        options.sourceType !== 'all' &&
        options.sourceType !== 'favorites' &&
        d.sourceType !== options.sourceType
      ) {
        continue;
      }
      docsMap.set(d.id, d);
    }
    chunks = allChunks.filter((c) => docsMap.has(c.documentId));
  }

  const intent = detectQuestionIntent(cleanQuestion);
  const engineState = embeddingService.getState();
  const activeNeural =
    engineState.status === 'ready' && isNeuralModelId(engineState.activeModel)
      ? engineState.activeModel
      : null;

  if (chunks.length === 0) {
    return {
      id,
      question: cleanQuestion,
      answerText:
        'There are no indexed documents in this scope yet. Upload a PDF, DOCX, or TXT file—or paste text—to start asking questions locally.',
      keyPoints: [],
      citations: [],
      foundEvidence: false,
      engineUsed: engineState.activeModel,
      elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
      scopeLabel,
    };
  }

  // Special fast path for whole-document summary requests
  if (intent === 'summary' && options?.documentId) {
    const doc = docsMap.get(options.documentId)!;
    const step = Math.max(1, Math.floor(chunks.length / 4));
    const sampled: DocumentChunk[] = [];
    for (let i = 0; i < chunks.length && sampled.length < 4; i += step) {
      sampled.push(chunks[i]);
    }

    const citations: AnswerCitation[] = [];
    const keyPoints: Array<{ text: string; citationIndex: number }> = [];

    sampled.forEach((c, idx) => {
      const cleanedExcerpt = stripPageMarkers(c.text) || c.text;
      const sents = splitIntoSentences(cleanedExcerpt);
      const lead = sents[0] || cleanedExcerpt.slice(0, 260);
      citations.push({
        index: idx + 1,
        documentId: doc.id,
        documentTitle: doc.title,
        sourceType: doc.sourceType,
        pageNumber: c.pageNumber,
        sectionTitle: c.sectionTitle,
        chunkIndex: c.chunkIndex,
        excerpt: cleanedExcerpt,
        highlightedSentence: lead,
        confidence: 0.92,
      });
      keyPoints.push({ text: lead, citationIndex: idx + 1 });
    });

    const summaryLead = keyPoints
      .slice(0, 2)
      .map((kp) => `${kp.text} [${kp.citationIndex}]`)
      .join(' ');

    return {
      id,
      question: cleanQuestion,
      answerText: summaryLead,
      keyPoints,
      citations,
      foundEvidence: true,
      engineUsed: doc.embeddingModel,
      elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
      scopeLabel,
    };
  }

  // Embed query using active neural worker (strictly matched by model ID) and/or local multilingual engine
  const hasMatchingNeuralChunks =
    activeNeural !== null && chunks.some((c) => c.embeddingModel === activeNeural);
  const hasNonMatchingChunks = chunks.some((c) => c.embeddingModel !== activeNeural);

  let neuralQueryVec: Float32Array | null = null;
  if (hasMatchingNeuralChunks && activeNeural) {
    const res = await embeddingService.embedTexts([queryForRetrieval], activeNeural);
    if (res.model === activeNeural) {
      neuralQueryVec = res.vectors[0];
    }
  }

  const localQueryVec: Float32Array | null =
    hasNonMatchingChunks || !neuralQueryVec ? embedTextLocal(queryForRetrieval) : null;

  const qTerms = extractContentTerms(cleanQuestion);

  const scoredChunks: CandidateChunk[] = [];
  for (const chunk of chunks) {
    const doc = docsMap.get(chunk.documentId);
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
      rawCos = cosineSimilarity(localQueryVec, embedTextLocal(`${doc.title}: ${chunk.text}`));
      usedModel = 'local-semantic-v1';
    }

    const hayFolded = foldDiacritics(
      `${doc.title} ${chunk.sectionTitle ?? ''} ${chunk.text}`
    ).toLowerCase();
    let termHits = 0;
    for (const term of qTerms) {
      if (hayFolded.includes(term)) termHits++;
    }
    const lexicalRatio = qTerms.length > 0 ? termHits / qTerms.length : 0;

    const cleanedChunk = stripPageMarkers(chunk.text);
    const chunkLines = cleanedChunk.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const tocLineCount = chunkLines.filter(isLikelyTocOrPageRef).length;
    const isMostlyToc =
      chunkLines.length > 0 && tocLineCount / chunkLines.length >= 0.5;
    const tocPenalty = isMostlyToc ? 0.24 : 0;

    const calibratedBase = isNeuralModelId(usedModel)
      ? (rawCos + lexicalRatio * 0.16 - 0.11) / 0.65
      : (rawCos + lexicalRatio * 0.18 - 0.05) / 0.56;
    const calibrated = Math.max(0, Math.min(0.99, calibratedBase - tocPenalty));

    scoredChunks.push({
      doc,
      chunk,
      chunkScore: calibrated,
      usedModel,
    });
  }

  scoredChunks.sort((a, b) => b.chunkScore - a.chunkScore);
  const topCandidates = scoredChunks.slice(0, 8).filter((c) => c.chunkScore >= 0.14);

  if (topCandidates.length === 0) {
    return {
      id,
      question: cleanQuestion,
      answerText:
        'I could not find strong supporting evidence for that question in the selected local context. Try rephrasing with different terms, switch to the Multilingual MiniLM model for cross-language search, or expand the scope to your Entire Local Vault.',
      keyPoints: [],
      citations: [],
      foundEvidence: false,
      engineUsed: neuralQueryVec && activeNeural ? activeNeural : 'local-semantic-v1',
      elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
      scopeLabel,
    };
  }

  // Sentence-level precision extraction across top retrieved passages
  interface ScoredSentence {
    sentence: string;
    candidate: CandidateChunk;
    score: number;
  }

  const rawSentencePairs: Array<{ sentence: string; candidate: CandidateChunk }> = [];
  for (const cand of topCandidates) {
    const sents = splitIntoSentences(cand.chunk.text);
    for (const s of sents) {
      if (rawSentencePairs.length < 48) {
        rawSentencePairs.push({ sentence: s, candidate: cand });
      }
    }
  }

  // Embed candidate sentences using active neural worker when available, else local vectors
  let sentVectors: Float32Array[];
  let usedNeuralModelForSentences: EmbeddingModelId | null = null;

  if (neuralQueryVec && activeNeural) {
    const res = await embeddingService.embedTexts(
      rawSentencePairs.map((p) => p.sentence),
      activeNeural
    );
    sentVectors = res.vectors;
    if (res.model === activeNeural) {
      usedNeuralModelForSentences = activeNeural;
    }
  } else {
    sentVectors = rawSentencePairs.map((p) => embedTextLocal(p.sentence));
  }

  const queryVecForSent = usedNeuralModelForSentences
    ? neuralQueryVec!
    : localQueryVec ?? embedTextLocal(cleanQuestion);

  const scoredSentences: ScoredSentence[] = rawSentencePairs.map((pair, idx) => {
    const cos = cosineSimilarity(queryVecForSent, sentVectors[idx]);
    const sFolded = foldDiacritics(pair.sentence).toLowerCase();

    let hitWeight = 0;
    let totalWeight = 0;
    for (const term of qTerms) {
      const w = term.length >= 6 || /\d/.test(term) ? 1.5 : 1.0;
      totalWeight += w;
      if (sFolded.includes(term)) hitWeight += w;
    }
    const lexScore = totalWeight > 0 ? hitWeight / totalWeight : 0;

    const lengthBonus =
      pair.sentence.length >= 55 && pair.sentence.length <= 360
        ? 0.06
        : pair.sentence.length >= 35
          ? 0.02
          : -0.04;
    const tocSentPenalty = isLikelyTocOrPageRef(pair.sentence) ? -0.35 : 0;

    const combined =
      cos * 0.5 +
      pair.candidate.chunkScore * 0.25 +
      lexScore * 0.28 +
      intentBonus(pair.sentence, intent) +
      lengthBonus +
      tocSentPenalty;

    return {
      sentence: pair.sentence,
      candidate: pair.candidate,
      score: Math.max(0, Math.min(0.99, combined)),
    };
  });

  scoredSentences.sort((a, b) => b.score - a.score);

  // Select top 3-4 diverse, non-redundant evidence sentences
  const selected: ScoredSentence[] = [];
  for (const item of scoredSentences) {
    if (selected.length >= 4) break;
    const isDuplicate = selected.some(
      (prev) => sentenceWordOverlap(prev.sentence, item.sentence) > 0.65
    );
    if (!isDuplicate) {
      selected.push(item);
    }
  }

  // Deduplicate citations by chunk ID while preserving citation numbering [1], [2], ...
  const chunkToCitationIdx = new Map<string, number>();
  const citations: AnswerCitation[] = [];
  const keyPoints: Array<{ text: string; citationIndex: number }> = [];

  for (const item of selected) {
    const chunkId = item.candidate.chunk.id;
    let citationIndex = chunkToCitationIdx.get(chunkId);
    if (!citationIndex) {
      citationIndex = citations.length + 1;
      chunkToCitationIdx.set(chunkId, citationIndex);
      const cleanedExcerpt =
        stripPageMarkers(item.candidate.chunk.text) || item.candidate.chunk.text;
      citations.push({
        index: citationIndex,
        documentId: item.candidate.doc.id,
        documentTitle: item.candidate.doc.title,
        sourceType: item.candidate.doc.sourceType,
        pageNumber: item.candidate.chunk.pageNumber,
        sectionTitle: item.candidate.chunk.sectionTitle,
        chunkIndex: item.candidate.chunk.chunkIndex,
        excerpt: cleanedExcerpt,
        highlightedSentence: item.sentence,
        confidence: Math.max(item.candidate.chunkScore, Math.min(0.98, item.score * 1.15)),
      });
    }
    keyPoints.push({
      text: item.sentence,
      citationIndex,
    });
  }

  const answerLead = keyPoints
    .slice(0, 2)
    .map((kp) => `${kp.text} [${kp.citationIndex}]`)
    .join(' ');

  return {
    id,
    question: cleanQuestion,
    answerText: answerLead,
    keyPoints,
    citations,
    foundEvidence: true,
    engineUsed: usedNeuralModelForSentences ?? 'local-semantic-v1',
    elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
    scopeLabel,
  };
}

/**
 * Generates contextual starter questions tailored to the open document.
 */
export function suggestQuestionsForDocument(doc: VaultDocument): string[] {
  const suggestions: string[] = ['Summarize the key takeaways of this document'];

  if (doc.sourceType === 'pdf' || doc.sourceType === 'docx') {
    suggestions.push('What specific requirements, numbers, or limits are mentioned?');
  }

  const sectionMatch = doc.content.match(/\[Page \d+\s+—\s+([^\]]+)\]/);
  if (sectionMatch && sectionMatch[1]) {
    suggestions.push(`What does "${sectionMatch[1].slice(0, 48)}" explain?`);
  } else if (doc.tags.length > 0) {
    suggestions.push(`What are the main recommendations regarding ${doc.tags[0]}?`);
  } else {
    suggestions.push('What problems or failure modes are warned about here?');
  }

  return suggestions.slice(0, 3);
}
