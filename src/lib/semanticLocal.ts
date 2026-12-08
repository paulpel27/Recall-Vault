/**
 * Multilingual text chunking, Unicode/diacritic-aware tokenization, cosine similarity,
 * and deterministic 384-dimensional local semantic projection engine supporting
 * English, Dutch, French, German, Spanish, Portuguese, Polish, Danish, Norwegian,
 * Finnish, Swedish, and Italian completely offline.
 */

export const VECTOR_DIM = 384;

/**
 * Stopwords across English, Dutch, French, German, Spanish, Portuguese,
 * Polish, Danish, Norwegian, Finnish, Swedish, and Italian.
 */
export const MULTILINGUAL_STOP_WORDS = new Set([
  // English
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and',
  'any', 'are', 'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below',
  'between', 'both', 'but', 'by', 'can', 'did', 'do', 'does', 'doing', 'down',
  'during', 'each', 'few', 'for', 'from', 'further', 'had', 'has', 'have',
  'having', 'he', 'her', 'here', 'hers', 'him', 'his', 'how', 'if', 'in',
  'into', 'is', 'it', 'its', 'just', 'me', 'more', 'most', 'my', 'no', 'nor',
  'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'out',
  'over', 'own', 'same', 'she', 'should', 'so', 'some', 'such', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'while', 'who', 'why', 'will', 'with', 'you',
  'your', 'article', 'video', 'document',
  // Dutch
  'de', 'het', 'een', 'van', 'op', 'voor', 'met', 'zijn', 'wordt', 'worden',
  'niet', 'ook', 'maar', 'als', 'bij', 'naar', 'uit', 'aan', 'over', 'dit',
  'dat', 'deze', 'die', 'hoe', 'wat', 'waarom', 'welke', 'door', 'tot', 'om',
  'kan', 'kunnen', 'heeft', 'hebben', 'werd', 'waren', 'nog', 'wel', 'meer',
  'dan', 'geen', 'zoals', 'hier', 'daar', 'waar', 'wanneer', 'wie', 'al', 'alle',
  // French
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'et', 'en', 'est', 'sont', 'pour',
  'dans', 'par', 'sur', 'avec', 'pas', 'plus', 'mais', 'qui', 'que', 'quoi',
  'comment', 'pourquoi', 'quand', 'ou', 'où', 'aux', 'au', 'ce', 'cet', 'cette',
  'ces', 'son', 'sa', 'ses', 'leur', 'leurs', 'nous', 'vous', 'ils', 'elles',
  'etre', 'être', 'avoir', 'fait', 'peut', 'aussi', 'comme', 'tout', 'tous',
  // German
  'der', 'das', 'ein', 'eine', 'einen', 'einem', 'einer', 'und', 'zu', 'den',
  'von', 'ist', 'sind', 'fur', 'für', 'auf', 'nicht', 'auch', 'bei', 'nach',
  'wie', 'warum', 'wieso', 'wann', 'wo', 'wer', 'welche', 'welcher', 'dem',
  'des', 'im', 'am', 'zum', 'zur', 'mit', 'oder', 'aber', 'wenn', 'dann',
  'wird', 'werden', 'kann', 'konnen', 'können', 'hat', 'haben', 'war', 'waren',
  'noch', 'nur', 'sehr', 'uber', 'über', 'unter', 'durch', 'aus', 'sich', 'sie',
  // Spanish
  'el', 'los', 'las', 'unos', 'unas', 'del', 'al', 'es', 'por', 'para', 'con',
  'mas', 'más', 'pero', 'como', 'cómo', 'que', 'qué', 'cual', 'cuál', 'cuando',
  'cuándo', 'donde', 'dónde', 'quien', 'quién', 'porque', 'sus', 'su', 'este',
  'esta', 'estos', 'estas', 'ese', 'esa', 'son', 'fue', 'ser', 'estar', 'hay',
  'puede', 'entre', 'sin', 'sobre', 'desde', 'hasta', 'todo', 'todos', 'muy',
  // Portuguese
  'os', 'as', 'um', 'uma', 'uns', 'umas', 'do', 'da', 'dos', 'das', 'em', 'no',
  'na', 'nos', 'nas', 'ao', 'aos', 'nao', 'não', 'mais', 'qual', 'quais',
  'quem', 'onde', 'seu', 'sua', 'seus', 'suas', 'esse', 'essa', 'isso', 'isto',
  'sao', 'são', 'foi', 'pode', 'podem', 'tambem', 'também', 'muito', 'pelo', 'pela',
  // Polish
  'na', 'do', 'nie', 'sie', 'się', 'jest', 'sa', 'są', 'ze', 'że', 'od', 'po',
  'za', 'przez', 'jak', 'co', 'dlaczego', 'kiedy', 'gdzie', 'kto', 'ktory',
  'który', 'ktora', 'która', 'ktore', 'które', 'oraz', 'ale', 'lub', 'czy',
  'ten', 'ta', 'te', 'tym', 'tego', 'tej', 'dla', 'przy', 'bez', 'pod', 'nad',
  'moze', 'może', 'bardzo', 'tylko', 'juz', 'już', 'tez', 'też', 'bedzie', 'będzie',
  // Danish & Norwegian
  'og', 'er', 'det', 'et', 'til', 'pa', 'på', 'som', 'af', 'av', 'ikke', 'fra',
  'ved', 'hva', 'hvad', 'hvordan', 'hvorfor', 'hvor', 'hvem', 'nar', 'når',
  'eller', 'men', 'kan', 'skal', 'vil', 'har', 'var', 'blir', 'bliver', 'blev',
  'denne', 'dette', 'disse', 'alle', 'meget', 'mye', 'ogsaa', 'også', 'bare',
  // Finnish
  'ja', 'ei', 'etta', 'että', 'se', 'oli', 'kuin', 'myos', 'myös', 'mutta',
  'kun', 'jos', 'tai', 'mita', 'mitä', 'miten', 'miksi', 'missa', 'missä',
  'milloin', 'kuka', 'joka', 'ovat', 'olla', 'voi', 'voidaan', 'sekä', 'seka',
  'tama', 'tämä', 'nama', 'nämä', 'hän', 'han', 'niin', 'vain', 'paljon',
  // Swedish
  'och', 'att', 'ett', 'ar', 'är', 'inte', 'hur', 'vad', 'varfor', 'varför',
  'nar', 'när', 'vem', 'vilken', 'vilket', 'vilka', 'eller', 'ska', 'har',
  'hade', 'blev', 'blir', 'vara', 'ocksa', 'också', 'bara', 'mycket', 'fran',
  'från', 'vid', 'utan', 'efter', 'mellan', 'under', 'over', 'över',
  // Italian
  'il', 'lo', 'gli', 'degli', 'della', 'delle', 'dello', 'dei', 'nel', 'nella',
  'nelle', 'nello', 'nei', 'negli', 'sul', 'sulla', 'per', 'non', 'piu', 'più',
  'ma', 'come', 'cosa', 'perche', 'perché', 'quando', 'dove', 'chi', 'quale',
  'quali', 'questo', 'questa', 'questi', 'queste', 'quello', 'quella', 'sono',
  'essere', 'puo', 'può', 'anche', 'molto', 'tutto', 'tutti', 'tra', 'fra',
]);

/**
 * Cross-lingual concept clusters mapping English and European equivalents
 * (Dutch, French, German, Spanish, Portuguese, Polish, Danish, Norwegian,
 * Finnish, Swedish, Italian) onto shared conceptual axes.
 */
const CONCEPT_CLUSTERS: Record<string, string[]> = {
  thermal_hvac: [
    // EN
    'heat', 'pump', 'heatpump', 'hvac', 'cop', 'coefficient', 'performance',
    'efficiency', 'efficient', 'winter', 'cold', 'subzero', 'freezing', 'frost',
    'defrost', 'compressor', 'inverter', 'refrigerant', 'vapor', 'injection',
    'furnace', 'heating', 'thermal', 'radiant', 'btu', 'celsius', 'climate',
    'minisplit', 'insulation', 'thermostat', 'condenser',
    // NL / DE / FR / ES / PT / PL / DA / NO / FI / SV / IT
    'warmtepomp', 'rendement', 'verwarming', 'vorst', 'koud', 'isolatie', 'ontdooien',
    'warmepumpe', 'effizienz', 'heizung', 'kalt', 'kalte', 'dammung', 'abtauen',
    'pompe', 'chaleur', 'efficacite', 'chauffage', 'hiver', 'froid', 'givre', 'degivrage',
    'bomba', 'calor', 'eficiencia', 'calefaccion', 'invierno', 'frio', 'aislamiento',
    'aquecimento', 'inverno', 'isolamento',
    'pompa', 'ciepla', 'wydajnosc', 'ogrzewanie', 'zima', 'mroz', 'izolacja',
    'varmepumpe', 'effektivitet', 'opvarmning', 'oppvarming', 'vinter', 'kulde', 'kyla',
    'lampopumppu', 'hyotysuhde', 'lammitys', 'talvi', 'pakkanen', 'eristys',
    'varmepump', 'uppvarmning', 'isolering',
    'efficienza', 'riscaldamento', 'inverno', 'freddo', 'sbrinamento',
  ],
  energy_storage: [
    'battery', 'batteries', 'lfp', 'lithium', 'lifepo4', 'phosphate', 'cell',
    'solar', 'photovoltaic', 'inverter', 'grid', 'backup', 'outage', 'kwh',
    'storage', 'charge', 'discharge', 'cycle', 'degradation', 'renewable',
    'electricity', 'voltage',
    // Multilingual
    'batterij', 'accu', 'zonnepanelen', 'energieopslag', 'stroom', 'opladen', 'omvormer',
    'batterie', 'speicher', 'solaranlage', 'strom', 'laden', 'wechselrichter',
    'solaire', 'stockage', 'reseau', 'electricite', 'onduleur',
    'bateria', 'energia', 'almacenamiento', 'armazenamento', 'red', 'eletricidade',
    'akumulator', 'magazyn', 'fotowoltaika', 'prad', 'ladowanie', 'falownik',
    'solceller', 'lagring', 'stromnett', 'akku', 'aurinkopaneeli', 'sahko',
    'accumulo', 'fotovoltaico', 'ricarica', 'rete',
  ],
  local_first_software: [
    'local', 'offline', 'crdt', 'sync', 'indexeddb', 'browser', 'client', 'wasm',
    'webassembly', 'sqlite', 'database', 'vector', 'embedding', 'semantic',
    'privacy', 'private', 'subscription', 'cloud', 'latency', 'merge', 'conflict',
    'architecture', 'pwa', 'worker', 'cache', 'storage', 'encryption', 'ownership',
    'software',
    // Multilingual
    'lokaal', 'abonnement', 'gegevens', 'opslag', 'versleuteling', 'zoeken', 'semantisch',
    'lokal', 'datenbank', 'datenschutz', 'privat', 'abo', 'suche', 'semantisch',
    'horsligne', 'confidentialite', 'abonnement', 'donnees', 'recherche', 'semantique',
    'sinconexion', 'privacidad', 'suscripcion', 'datos', 'busqueda', 'semantica',
    'privacidade', 'assinatura', 'pesquisa', 'banco',
    'lokalnie', 'prywatnosc', 'subskrypcja', 'baza', 'danych', 'wyszukiwanie',
    'privatliv', 'personvern', 'tietosuoja', 'integritet', 'sokning', 'tietokanta',
    'riservatezza', 'abbonamento', 'ricerca', 'locale',
  ],
  fermentation_baking: [
    'sourdough', 'bread', 'fermentation', 'yeast', 'lactobacilli', 'starter',
    'levain', 'gluten', 'hydration', 'flour', 'dough', 'crumb', 'crust', 'oven',
    'steam', 'proofing', 'fridge', 'acid', 'lactic', 'acetic', 'baking', 'recipe',
    // Multilingual
    'zuurdesem', 'brood', 'gisting', 'deeg', 'meel', 'bakken', 'koelkast', 'zuur',
    'sauerteig', 'brot', 'garung', 'teig', 'mehl', 'backen', 'hefe', 'kuhlschrank',
    'pain', 'levure', 'farine', 'pate', 'cuisson', 'boulangerie',
    'masamadre', 'pan', 'fermentacion', 'levadura', 'harina', 'horno', 'receta',
    'pao', 'fermentacao', 'farinha', 'massa', 'forno', 'receita',
    'zakwas', 'chleb', 'fermentacja', 'ciasto', 'maka', 'pieczenie', 'drozdze',
    'surdej', 'surdeig', 'surdeg', 'hapanjuuri', 'brod', 'leipa', 'taikina', 'jauho',
    'lievito', 'pane', 'impasto', 'farina', 'forno', 'cottura',
  ],
  induction_appliances: [
    'induction', 'cooktop', 'range', 'stove', 'bosch', 'magnetic', 'ferromagnetic',
    'coil', 'cookware', 'skillet', 'pan', 'simmer', 'boil', 'bridge', 'manual',
    'error', 'fault', 'ventilation', 'clearance', 'breaker', 'circuit', 'wiring',
    'maintenance', 'cleaning', 'ceramic', 'glass', 'appliance', 'troubleshooting',
    // Multilingual
    'inductie', 'kookplaat', 'handleiding', 'foutcode', 'ventilatie', 'onderhoud', 'storing',
    'induktion', 'kochfeld', 'handbuch', 'fehlercode', 'beluftung', 'wartung', 'sicherung',
    'plaque', 'manuel', 'erreur', 'panne', 'entretien', 'nettoyage', 'disjoncteur',
    'induccion', 'cocina', 'error', 'averia', 'mantenimiento', 'limpieza', 'ventilacion',
    'inducao', 'fogao', 'manutencao', 'limpeza', 'falha',
    'indukcja', 'plyta', 'instrukcja', 'blad', 'wentylacja', 'konserwacja', 'czyszczenie',
    'induktion', 'induksjon', 'induktio', 'komfur', 'spis', 'liesi', 'feil', 'fel', 'virhe',
    'induzione', 'piano', 'cottura', 'manuale', 'guasto', 'manutenzione', 'pulizia',
  ],
  acoustics_audio: [
    'acoustic', 'acoustics', 'room', 'sound', 'audio', 'studio', 'bass', 'trap',
    'absorber', 'diffuser', 'reflection', 'reverb', 'rt60', 'modal', 'standing',
    'wave', 'frequency', 'hertz', 'decibel', 'speaker', 'monitor', 'microphone',
    'mineral', 'wool', 'rockwool', 'panel', 'corner', 'echo', 'resonance',
    // Multilingual
    'akoestiek', 'geluid', 'kamer', 'galm', 'bas', 'absorptie', 'luidspreker', 'hoek',
    'akustik', 'raum', 'schall', 'nachhall', 'bassfalle', 'lautsprecher', 'frequenz',
    'acoustique', 'salle', 'son', 'reverberation', 'grave', 'enceinte', 'frequence',
    'acustica', 'sala', 'sonido', 'som', 'reverberacion', 'graves', 'altavoz', 'frecuencia',
    'akustyka', 'dzwiek', 'pokoj', 'poglos', 'bas', 'glosnik', 'czestotliwosc',
    'akustik', 'akustikk', 'akustiikka', 'lyd', 'ljud', 'aani', 'huone', 'kaiku',
    'stanza', 'suono', 'riverbero', 'bassi', 'diffusore', 'frequenza',
  ],
};

/**
 * Folds Latin diacritics and special European ligatures into plain ASCII equivalents
 * so queries work reliably with or without accents (e.g. "warmepumpe" matches "Wärmepumpe",
 * "wydajnosc" matches "wydajność", "varmeokonomi" matches "varmeøkonomi").
 */
export function foldDiacritics(input: string): string {
  return input
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .replace(/đ/g, 'd')
    .replace(/þ/g, 'th')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const TOKEN_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, words] of Object.entries(CONCEPT_CLUSTERS)) {
  for (const w of words) {
    const folded = foldDiacritics(w);
    const stem = simpleStem(folded);
    for (const key of [folded, stem]) {
      const list = TOKEN_TO_CONCEPTS.get(key) ?? [];
      if (!list.includes(concept)) list.push(concept);
      TOKEN_TO_CONCEPTS.set(key, list);
    }
  }
}

export function simpleStem(word: string): string {
  const w = foldDiacritics(word);
  if (w.length <= 3) return w;
  // Common English & European inflectional suffixes
  if (w.endsWith('ations') && w.length > 8) return w.slice(0, -6);
  if (w.endsWith('ation') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('ingen') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('ungen') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('iteit') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('heden') && w.length > 7) return w.slice(0, -5);
  if (w.endsWith('ment') && w.length > 7) return w.slice(0, -4);
  if (w.endsWith('tion') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('sion') && w.length > 6) return w.slice(0, -4);
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ung') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('het') && w.length > 6) return w.slice(0, -3);
  if (w.endsWith('hed') && w.length > 6) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('en') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('er') && w.length > 5) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('ly') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

/**
 * Extracts Unicode-safe normalized word tokens from any European language.
 */
export function tokenizeUnicode(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(' ').filter((t) => t.length >= 2);
}

function fnv1a(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addHashedFeature(vec: Float32Array, feature: string, weight: number, projections = 4): void {
  for (let p = 0; p < projections; p++) {
    const h = fnv1a(feature, 2166136261 + p * 2654435761);
    const idx = h % VECTOR_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  }
}

export function embedTextLocal(text: string): Float32Array {
  const vec = new Float32Array(VECTOR_DIM);
  const rawTokens = tokenizeUnicode(text);
  if (rawTokens.length === 0) return vec;

  const stemmed: string[] = [];

  for (const raw of rawTokens) {
    const folded = foldDiacritics(raw);
    if (MULTILINGUAL_STOP_WORDS.has(raw) || MULTILINGUAL_STOP_WORDS.has(folded)) continue;
    const stem = simpleStem(folded);
    if (MULTILINGUAL_STOP_WORDS.has(stem) || stem.length < 2) continue;
    stemmed.push(stem);

    // Stemmed folded token feature (accent-tolerant across European languages)
    addHashedFeature(vec, `tok:${stem}`, 1.25, 4);

    // Character 3-grams and 4-grams excel on German/Dutch/Nordic/Finnish compound words
    // and Polish/Italian/Spanish/French morphological inflections
    if (folded.length >= 4) {
      for (let i = 0; i <= folded.length - 3; i++) {
        addHashedFeature(vec, `tri:${folded.slice(i, i + 3)}`, 0.24, 2);
      }
    }
    if (folded.length >= 6) {
      for (let i = 0; i <= folded.length - 4; i++) {
        addHashedFeature(vec, `quad:${folded.slice(i, i + 4)}`, 0.3, 2);
      }
    }

    // Cross-lingual concept cluster projection
    const concepts = TOKEN_TO_CONCEPTS.get(folded) ?? TOKEN_TO_CONCEPTS.get(stem);
    if (concepts) {
      for (const concept of concepts) {
        addHashedFeature(vec, `concept:${concept}`, 2.1, 8);
      }
    }
  }

  // Bigrams for multi-word phrase precision
  for (let i = 0; i < stemmed.length - 1; i++) {
    addHashedFeature(vec, `bi:${stemmed[i]}_${stemmed[i + 1]}`, 1.45, 4);
  }

  // L2 Normalize
  let normSq = 0;
  for (let i = 0; i < VECTOR_DIM; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < VECTOR_DIM; i++) {
      vec[i] /= norm;
    }
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Splits a document into readable overlapping semantic chunks so vector search
 * highlights the exact passage answering a user's conceptual query.
 */
export function chunkText(text: string, maxWords = 115, overlapWords = 20): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let currentWords: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(' ');

    if (currentWords.length + words.length <= maxWords) {
      currentWords.push(...words);
      continue;
    }

    if (currentWords.length > 0) {
      chunks.push(currentWords.join(' '));
      currentWords = currentWords.slice(-overlapWords);
    }

    if (words.length <= maxWords) {
      currentWords.push(...words);
    } else {
      const sentences = para.split(/(?<=[.!?])\s+/);
      for (const sentence of sentences) {
        const sWords = sentence.split(' ');
        if (currentWords.length + sWords.length <= maxWords) {
          currentWords.push(...sWords);
        } else {
          if (currentWords.length > 0) {
            chunks.push(currentWords.join(' '));
            currentWords = currentWords.slice(-overlapWords);
          }
          if (sWords.length > maxWords) {
            for (let i = 0; i < sWords.length; i += maxWords - overlapWords) {
              const slice = sWords.slice(i, i + maxWords);
              if (slice.length > 0) chunks.push(slice.join(' '));
            }
            currentWords = [];
          } else {
            currentWords.push(...sWords);
          }
        }
      }
    }
  }

  if (currentWords.length > 0) {
    const last = currentWords.join(' ');
    if (chunks.length === 0 || chunks[chunks.length - 1] !== last) {
      chunks.push(last);
    }
  }

  return chunks;
}

export function extractAutoSummary(text: string, maxChars = 190): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars);
  const lastPeriod = sliced.lastIndexOf('.');
  if (lastPeriod > maxChars * 0.55) {
    return sliced.slice(0, lastPeriod + 1);
  }
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced) + '…';
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
