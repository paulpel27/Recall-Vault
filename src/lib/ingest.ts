import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Vite bundles and serves this worker asset cleanly in both dev and offline PWA builds
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
  wordCount: number;
  sectionTitle?: string;
}

export interface PdfExtractionProgress {
  phase: 'opening' | 'outline' | 'extracting' | 'cleaning';
  currentPage: number;
  totalPages: number;
  extractedPages: number;
  emptyPages: number;
  failedPages: number;
  wordsSoFar: number;
  percent: number;
}

export interface ExtractedPdfResult {
  title: string;
  author?: string;
  content: string;
  pages: ExtractedPdfPage[];
  pageCount: number;
  extractedPageCount: number;
  emptyOrImagePageCount: number;
  failedPageNumbers: number[];
  outlineCount: number;
  wordCount: number;
  fileName: string;
  sizeBytes: number;
  strippedRunningHeaders: number;
}

export class PdfPasswordRequiredError extends Error {
  public readonly incorrectPassword: boolean;
  constructor(incorrectPassword: boolean) {
    super(
      incorrectPassword
        ? 'Incorrect PDF password. Please try again.'
        : 'This PDF is password-protected. Enter the password to extract its text locally.'
    );
    this.name = 'PdfPasswordRequiredError';
    this.incorrectPassword = incorrectPassword;
  }
}

export class PdfExtractionCancelledError extends Error {
  constructor() {
    super('PDF extraction was cancelled.');
    this.name = 'PdfExtractionCancelledError';
  }
}

/**
 * Streaming byte-range transport backed by File.slice().
 * Prevents loading a 45 MB+ PDF into a contiguous JS ArrayBuffer in RAM;
 * PDF.js reads only the 256 KB slices it needs for the xref table and active page.
 */
class LocalFileRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private readonly file: File;
  private aborted = false;

  constructor(file: File, initialData: Uint8Array | null = null) {
    super(file.size, initialData, false, file.name);
    this.file = file;
  }

  override requestDataRange(begin: number, end: number): void {
    if (this.aborted) return;
    const clampedEnd = Math.min(end, this.file.size);
    const clampedBegin = Math.max(0, Math.min(begin, clampedEnd));
    void this.file
      .slice(clampedBegin, clampedEnd)
      .arrayBuffer()
      .then((buf) => {
        if (!this.aborted) {
          this.onDataRange(clampedBegin, new Uint8Array(buf));
        }
      })
      .catch(() => {
        if (!this.aborted) {
          this.onDataRange(clampedBegin, null);
        }
      });
  }

  override abort(): void {
    this.aborted = true;
  }
}

interface PositionedSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  hasEOL: boolean;
}

interface ReconstructedLine {
  y: number;
  xMin: number;
  xMax: number;
  fontSize: number;
  text: string;
}

function normalizePdfText(str: string): string {
  return str
    .normalize('NFKC')
    .replace(/\u00AD/g, '') // soft hyphen
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // zero-width characters
    .replace(/\u00A0/g, ' '); // non-breaking space
}

function buildLinesFromSpans(spans: PositionedSpan[]): ReconstructedLine[] {
  if (spans.length === 0) return [];

  // Sort top-to-bottom (PDF Y decreases downward), then left-to-right
  const sorted = [...spans].sort((a, b) => {
    const tol = Math.max(2, Math.min(a.fontSize, b.fontSize) * 0.45);
    if (Math.abs(a.y - b.y) > tol) return b.y - a.y;
    return a.x - b.x;
  });

  const groups: PositionedSpan[][] = [];
  for (const span of sorted) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup) {
      groups.push([span]);
      continue;
    }
    const ref = lastGroup[0];
    const tol = Math.max(2.2, Math.min(ref.fontSize, span.fontSize) * 0.48);
    if (Math.abs(span.y - ref.y) <= tol) {
      lastGroup.push(span);
    } else {
      groups.push([span]);
    }
  }

  const lines: ReconstructedLine[] = [];
  for (const group of groups) {
    group.sort((a, b) => a.x - b.x);
    let lineText = '';
    let prevEnd = group[0].x;
    let maxFont = group[0].fontSize;
    let xMax = group[0].x + group[0].width;

    for (let i = 0; i < group.length; i++) {
      const item = group[i];
      if (item.fontSize > maxFont) maxFont = item.fontSize;
      if (item.x + item.width > xMax) xMax = item.x + item.width;

      if (i === 0) {
        lineText = item.str;
        prevEnd = item.x + item.width;
        continue;
      }

      const gap = item.x - prevEnd;
      const spaceThreshold = Math.max(1.2, item.fontSize * 0.17);
      const tabThreshold = Math.max(16, item.fontSize * 2.2);

      const alreadySeparated =
        lineText.endsWith(' ') ||
        item.str.startsWith(' ') ||
        /^[.,;:!?)\]}%]/.test(item.str);

      if (gap > tabThreshold && !lineText.endsWith('  ')) {
        lineText += '  ' + item.str.trimStart();
      } else if (gap > spaceThreshold && !alreadySeparated) {
        lineText += ' ' + item.str;
      } else {
        lineText += item.str;
      }

      prevEnd = Math.max(prevEnd, item.x + item.width);
    }

    const cleaned = lineText.replace(/[ \t]{3,}/g, '  ').trim();
    if (cleaned) {
      lines.push({
        y: group[0].y,
        xMin: group[0].x,
        xMax,
        fontSize: maxFont,
        text: cleaned,
      });
    }
  }

  return lines;
}

function linesToParagraphs(lines: ReconstructedLine[]): string[] {
  if (lines.length === 0) return [];

  // Calculate median line gap and median body font size for adaptive paragraph breaks
  const gaps: number[] = [];
  const fonts: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    fonts.push(lines[i].fontSize);
    if (i > 0) {
      const g = lines[i - 1].y - lines[i].y;
      if (g > 1 && g < lines[i].fontSize * 4) gaps.push(g);
    }
  }
  gaps.sort((a, b) => a - b);
  fonts.sort((a, b) => a - b);

  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 14;
  const medianFont = fonts.length > 0 ? fonts[Math.floor(fonts.length / 2)] : 11;

  const paragraphs: string[] = [];
  let current = lines[0].text;

  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1];
    const curr = lines[i];
    const verticalGap = prev.y - curr.y;

    const isHeadingTransition =
      prev.fontSize >= medianFont * 1.22 || curr.fontSize >= medianFont * 1.22;
    const isBulletStart = /^([•●◦▪▸–—-]|\d{1,3}[.)]|[a-zA-Z][.)])\s+/.test(curr.text);
    const isLargeGap = verticalGap > medianGap * 1.48;

    if (isLargeGap || isHeadingTransition || isBulletStart) {
      if (current.trim()) paragraphs.push(current.trim());
      current = curr.text;
    } else if (/[A-Za-z]-$/.test(current) && /^[a-z]/.test(curr.text)) {
      // Cleanly de-hyphenate wrapped line-break words ("effi-\nciency" -> "efficiency")
      current = current.slice(0, -1) + curr.text;
    } else {
      current += ' ' + curr.text;
    }
  }

  if (current.trim()) paragraphs.push(current.trim());
  return paragraphs;
}

/**
 * Reconstructs reading-order text on a page, automatically detecting two-column
 * layouts (common in academic papers and engineering manuals) so columns are read
 * top-to-bottom instead of interleaved across the gutter.
 */
function reconstructPageText(
  items: Array<unknown>,
  pageWidth: number
): { lines: string[]; fullText: string } {
  const spans: PositionedSpan[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || !('str' in raw)) continue;
    const item = raw as {
      str: string;
      transform?: number[];
      width?: number;
      height?: number;
      hasEOL?: boolean;
    };
    const str = normalizePdfText(item.str);
    if (!str.trim()) continue;

    const tx = item.transform;
    const x = tx ? tx[4] : 0;
    const y = tx ? tx[5] : 0;
    const scaleX = tx ? Math.hypot(tx[0], tx[1]) : 11;
    const scaleY = tx ? Math.hypot(tx[2], tx[3]) : 11;
    const fontSize = Math.max(5, item.height || scaleY || scaleX || 11);
    const width = typeof item.width === 'number' && item.width >= 0 ? item.width : str.length * fontSize * 0.5;

    spans.push({
      str,
      x,
      y,
      width,
      fontSize,
      hasEOL: Boolean(item.hasEOL),
    });
  }

  if (spans.length === 0) return { lines: [], fullText: '' };

  // Detect two-column layout via center-gutter check
  const midX = pageWidth * 0.5;
  const gutterHalf = Math.max(8, pageWidth * 0.025);
  let leftCount = 0;
  let rightCount = 0;
  let crossingCount = 0;

  for (const s of spans) {
    const endX = s.x + s.width;
    if (endX <= midX + gutterHalf) {
      leftCount++;
    } else if (s.x >= midX - gutterHalf) {
      rightCount++;
    } else {
      crossingCount++;
    }
  }

  const total = spans.length;
  const isTwoColumn =
    total >= 24 &&
    leftCount >= 8 &&
    rightCount >= 8 &&
    crossingCount / total < 0.14;

  let orderedLines: ReconstructedLine[];
  if (isTwoColumn) {
    // Keep wide full-width headers/titles above the columns in order, then left col, then right col
    const fullWidthSpans: PositionedSpan[] = [];
    const leftSpans: PositionedSpan[] = [];
    const rightSpans: PositionedSpan[] = [];

    for (const s of spans) {
      const endX = s.x + s.width;
      if (endX <= midX + gutterHalf) leftSpans.push(s);
      else if (s.x >= midX - gutterHalf) rightSpans.push(s);
      else fullWidthSpans.push(s);
    }

    const colTopY = Math.max(
      leftSpans.reduce((m, s) => Math.max(m, s.y), -Infinity),
      rightSpans.reduce((m, s) => Math.max(m, s.y), -Infinity)
    );
    const topHeaders = fullWidthSpans.filter((s) => s.y >= colTopY - 8);
    const bottomFooters = fullWidthSpans.filter((s) => s.y < colTopY - 8);

    orderedLines = [
      ...buildLinesFromSpans(topHeaders),
      ...buildLinesFromSpans(leftSpans),
      ...buildLinesFromSpans(rightSpans),
      ...buildLinesFromSpans(bottomFooters),
    ];
  } else {
    orderedLines = buildLinesFromSpans(spans);
  }

  const paragraphs = linesToParagraphs(orderedLines);
  return {
    lines: orderedLines.map((l) => l.text),
    fullText: paragraphs.join('\n\n'),
  };
}

function normalizeHeaderKey(line: string): string {
  return line
    .toLowerCase()
    .replace(/\b\d+\b/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function isStandalonePageNumber(line: string): boolean {
  const t = line.trim();
  return (
    /^\d{1,5}$/.test(t) ||
    /^[-–—]\s*\d{1,5}\s*[-–—]$/.test(t) ||
    /^page\s+\d{1,5}(\s+(of|\/)\s+\d{1,5})?$/i.test(t) ||
    /^p\.\s*\d{1,5}$/i.test(t)
  );
}

/**
 * Strips repeating running headers, footers, and bare page numbers that appear
 * identically across many pages of a long manual or book.
 */
function stripRunningHeadersAndFooters(
  rawPages: Array<{ pageNumber: number; lines: string[]; text: string }>
): { cleanedTexts: Map<number, string>; strippedCount: number } {
  const result = new Map<number, string>();
  if (rawPages.length < 5) {
    for (const p of rawPages) result.set(p.pageNumber, p.text);
    return { cleanedTexts: result, strippedCount: 0 };
  }

  const topFreq = new Map<string, number>();
  const bottomFreq = new Map<string, number>();

  for (const p of rawPages) {
    if (p.lines.length >= 3) {
      const topKey = normalizeHeaderKey(p.lines[0]);
      const botKey = normalizeHeaderKey(p.lines[p.lines.length - 1]);
      if (topKey.length > 0 && topKey.length < 110) {
        topFreq.set(topKey, (topFreq.get(topKey) ?? 0) + 1);
      }
      if (botKey.length > 0 && botKey.length < 110) {
        bottomFreq.set(botKey, (bottomFreq.get(botKey) ?? 0) + 1);
      }
    }
  }

  const threshold = Math.max(3, Math.floor(rawPages.length * 0.35));
  const repeatingTop = new Set<string>();
  const repeatingBottom = new Set<string>();

  for (const [k, count] of topFreq) {
    if (count >= threshold) repeatingTop.add(k);
  }
  for (const [k, count] of bottomFreq) {
    if (count >= threshold) repeatingBottom.add(k);
  }

  let strippedCount = 0;

  for (const p of rawPages) {
    let text = p.text;
    const paragraphs = text.split(/\n{2,}/);

    if (paragraphs.length > 1) {
      const first = paragraphs[0].trim();
      if (
        first.length < 120 &&
        (isStandalonePageNumber(first) || repeatingTop.has(normalizeHeaderKey(first)))
      ) {
        paragraphs.shift();
        strippedCount++;
      }
    }

    if (paragraphs.length > 1) {
      const last = paragraphs[paragraphs.length - 1].trim();
      if (
        last.length < 120 &&
        (isStandalonePageNumber(last) || repeatingBottom.has(normalizeHeaderKey(last)))
      ) {
        paragraphs.pop();
        strippedCount++;
      }
    }

    result.set(p.pageNumber, paragraphs.join('\n\n').trim());
  }

  return { cleanedTexts: result, strippedCount };
}

/**
 * Extracts PDF Outline / Table of Contents bookmarks to map each page to its
 * chapter or section heading.
 */
async function buildPageSectionMap(
  pdf: pdfjsLib.PDFDocumentProxy
): Promise<{ pageToSection: Map<number, string>; outlineCount: number }> {
  const pageToSection = new Map<number, string>();
  let outlineCount = 0;

  try {
    const outline = await pdf.getOutline();
    if (!outline || outline.length === 0) {
      return { pageToSection, outlineCount: 0 };
    }

    type OutlineItem = { title?: string; dest?: string | unknown[] | null; items?: OutlineItem[] };
    const entries: Array<{ page: number; title: string }> = [];

    const walk = async (nodes: OutlineItem[], depth: number) => {
      for (const node of nodes) {
        if (entries.length >= 250) return;
        const cleanTitle = node.title?.replace(/\s+/g, ' ').trim();
        if (cleanTitle && node.dest) {
          try {
            const explicitDest =
              typeof node.dest === 'string'
                ? await pdf.getDestination(node.dest)
                : node.dest;
            if (Array.isArray(explicitDest) && explicitDest[0]) {
              const pageIdx = await pdf.getPageIndex(explicitDest[0] as Parameters<typeof pdf.getPageIndex>[0]);
              entries.push({ page: pageIdx + 1, title: cleanTitle });
              outlineCount++;
            }
          } catch {
            // Skip unresolvable bookmark target
          }
        }
        if (depth < 2 && Array.isArray(node.items) && node.items.length > 0) {
          await walk(node.items, depth + 1);
        }
      }
    };

    await walk(outline as OutlineItem[], 0);
    entries.sort((a, b) => a.page - b.page);

    for (const entry of entries) {
      if (!pageToSection.has(entry.page)) {
        pageToSection.set(entry.page, entry.title);
      }
    }
  } catch {
    // Outline unavailable on this PDF
  }

  return { pageToSection, outlineCount };
}

async function openPdfStreaming(
  file: File,
  password?: string
): Promise<{ pdf: pdfjsLib.PDFDocumentProxy; cleanup: () => Promise<void> }> {
  // Quick magic-byte verification (first 1024 bytes must contain %PDF-)
  const headerBuf = await file.slice(0, Math.min(1024, file.size)).arrayBuffer();
  const headerStr = new TextDecoder('latin1').decode(headerBuf);
  if (!headerStr.includes('%PDF-')) {
    throw new Error(
      'This file does not appear to be a valid PDF document (missing %PDF header).'
    );
  }

  const commonParams = {
    password,
    disableAutoFetch: true,
    disableStream: false,
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: true,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
    rangeChunkSize: 262144, // 256 KB on-demand byte ranges
  };

  // Strategy 1: Streaming LocalFileRangeTransport (zero-copy, low RAM for 45 MB - 500 MB PDFs)
  try {
    const initialSize = Math.min(65536, file.size);
    const initialBytes = new Uint8Array(await file.slice(0, initialSize).arrayBuffer());
    const transport = new LocalFileRangeTransport(file, initialBytes);
    const loadingTask = pdfjsLib.getDocument({
      ...commonParams,
      range: transport,
    });
    const pdf = await loadingTask.promise;
    return {
      pdf,
      cleanup: async () => {
        try {
          await pdf.cleanup(false);
        } catch {
          // Ignore cleanup errors
        }
        try {
          await loadingTask.destroy();
        } catch {
          // Ignore destroy errors
        }
        transport.abort();
      },
    };
  } catch (err) {
    // Surface password errors immediately without retrying
    if (
      err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name: string }).name === 'PasswordException'
    ) {
      const code = (err as { code?: number }).code;
      throw new PdfPasswordRequiredError(
        code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
      );
    }

    // Strategy 2: Fallback to browser Object URL streaming (avoids copying 45 MB into JS heap)
    const objectUrl = URL.createObjectURL(file);
    try {
      const fallbackTask = pdfjsLib.getDocument({
        ...commonParams,
        url: objectUrl,
      });
      const pdf = await fallbackTask.promise;
      return {
        pdf,
        cleanup: async () => {
          try {
            await pdf.cleanup(false);
          } catch {
            // Ignore cleanup errors
          }
          try {
            await fallbackTask.destroy();
          } catch {
            // Ignore destroy errors
          }
          URL.revokeObjectURL(objectUrl);
        },
      };
    } catch (fallbackErr) {
      URL.revokeObjectURL(objectUrl);
      if (
        fallbackErr &&
        typeof fallbackErr === 'object' &&
        'name' in fallbackErr &&
        (fallbackErr as { name: string }).name === 'PasswordException'
      ) {
        const code = (fallbackErr as { code?: number }).code;
        throw new PdfPasswordRequiredError(
          code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
        );
      }
      throw fallbackErr;
    }
  }
}

export async function extractPdfDocument(
  file: File,
  options?: {
    password?: string;
    signal?: AbortSignal;
    onProgress?: (progress: PdfExtractionProgress) => void;
  }
): Promise<ExtractedPdfResult> {
  if (file.size === 0) {
    throw new Error('The selected PDF file is empty (0 bytes).');
  }

  options?.onProgress?.({
    phase: 'opening',
    currentPage: 0,
    totalPages: 0,
    extractedPages: 0,
    emptyPages: 0,
    failedPages: 0,
    wordsSoFar: 0,
    percent: 2,
  });

  const { pdf, cleanup } = await openPdfStreaming(file, options?.password);

  try {
    if (options?.signal?.aborted) {
      throw new PdfExtractionCancelledError();
    }

    const totalPages = pdf.numPages;

    // Resolve Title & Author from PDF metadata
    let title = file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();
    let author: string | undefined;
    try {
      const meta = await pdf.getMetadata();
      const info = meta.info as Record<string, unknown> | undefined;
      if (info && typeof info.Title === 'string' && info.Title.trim().length > 2) {
        title = info.Title.trim();
      }
      if (info && typeof info.Author === 'string' && info.Author.trim().length > 1) {
        author = info.Author.trim();
      }
    } catch {
      // Metadata optional
    }

    options?.onProgress?.({
      phase: 'outline',
      currentPage: 0,
      totalPages,
      extractedPages: 0,
      emptyPages: 0,
      failedPages: 0,
      wordsSoFar: 0,
      percent: 5,
    });

    const { pageToSection, outlineCount } = await buildPageSectionMap(pdf);

    const rawPages: Array<{ pageNumber: number; lines: string[]; text: string }> = [];
    const failedPageNumbers: number[] = [];
    let emptyOrImagePageCount = 0;
    let wordsSoFar = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (options?.signal?.aborted) {
        throw new PdfExtractionCancelledError();
      }

      let page: pdfjsLib.PDFPageProxy | null = null;
      try {
        page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await page.getTextContent({
          includeMarkedContent: false,
        });

        const reconstructed = reconstructPageText(textContent.items, viewport.width);
        if (reconstructed.fullText.length > 0) {
          rawPages.push({
            pageNumber: pageNum,
            lines: reconstructed.lines,
            text: reconstructed.fullText,
          });
          wordsSoFar += reconstructed.fullText.split(/\s+/).length;
        } else {
          emptyOrImagePageCount++;
        }
      } catch {
        failedPageNumbers.push(pageNum);
      } finally {
        // Critical for 45 MB+ PDFs: release page operator lists, fonts, and images immediately
        try {
          page?.cleanup();
        } catch {
          // Ignore cleanup errors
        }
      }

      // Report live progress and yield to the UI thread every 2 pages (or on last page)
      if (pageNum === 1 || pageNum % 2 === 0 || pageNum === totalPages) {
        options?.onProgress?.({
          phase: 'extracting',
          currentPage: pageNum,
          totalPages,
          extractedPages: rawPages.length,
          emptyPages: emptyOrImagePageCount,
          failedPages: failedPageNumbers.length,
          wordsSoFar,
          percent: Math.min(95, Math.round(5 + (pageNum / Math.max(1, totalPages)) * 90)),
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (rawPages.length === 0) {
      throw new Error(
        `Scanned or image-only PDF detected: 0 of ${totalPages} pages contain selectable text. Run OCR on the PDF first, or paste key notes into the Paste Text tab.`
      );
    }

    options?.onProgress?.({
      phase: 'cleaning',
      currentPage: totalPages,
      totalPages,
      extractedPages: rawPages.length,
      emptyPages: emptyOrImagePageCount,
      failedPages: failedPageNumbers.length,
      wordsSoFar,
      percent: 98,
    });

    const { cleanedTexts, strippedCount } = stripRunningHeadersAndFooters(rawPages);

    // Propagate active chapter/section title forward across pages
    let currentSection: string | undefined;
    const pages: ExtractedPdfPage[] = [];
    const contentParts: string[] = [];
    let finalWordCount = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (pageToSection.has(pageNum)) {
        currentSection = pageToSection.get(pageNum);
      }
      const cleaned = cleanedTexts.get(pageNum);
      if (!cleaned) continue;

      const pageWords = cleaned.split(/\s+/).filter(Boolean).length;
      finalWordCount += pageWords;

      pages.push({
        pageNumber: pageNum,
        text: cleaned,
        wordCount: pageWords,
        sectionTitle: currentSection,
      });

      const headerTag = currentSection
        ? `[Page ${pageNum} — ${currentSection}]`
        : `[Page ${pageNum}]`;
      contentParts.push(`${headerTag}\n${cleaned}`);
    }

    return {
      title,
      author,
      content: contentParts.join('\n\n'),
      pages,
      pageCount: totalPages,
      extractedPageCount: pages.length,
      emptyOrImagePageCount,
      failedPageNumbers,
      outlineCount,
      wordCount: finalWordCount,
      fileName: file.name,
      sizeBytes: file.size,
      strippedRunningHeaders: strippedCount,
    };
  } finally {
    await cleanup();
  }
}

export interface ExtractedDocumentSection {
  sectionTitle?: string;
  text: string;
  wordCount: number;
}

export interface ExtractedStructuredDocument {
  title: string;
  content: string;
  sections: ExtractedDocumentSection[];
  sectionCount: number;
  wordCount: number;
  fileName: string;
  sizeBytes: number;
  sourceType: 'docx' | 'txt';
}

function cleanFileStem(fileName: string): string {
  return fileName
    .replace(/\.(docx|txt|md|markdown|csv|log)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

/**
 * Extracts structured paragraphs, headings, lists, and tables from a .docx file
 * 100% locally in the browser using mammoth.
 */
export async function extractDocxDocument(
  file: File
): Promise<ExtractedStructuredDocument> {
  if (file.size === 0) {
    throw new Error('The selected DOCX file is empty (0 bytes).');
  }

  // Verify ZIP/OOXML magic bytes ("PK") and reject legacy binary .doc files cleanly
  const sig = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const isZip = sig[0] === 0x50 && sig[1] === 0x4b;
  if (!isZip) {
    const isLegacyOle =
      sig[0] === 0xd0 && sig[1] === 0xcf && sig[2] === 0x11 && sig[3] === 0xe0;
    if (isLegacyOle) {
      throw new Error(
        'Legacy binary .doc format detected. Please open it in Word, Google Docs, or LibreOffice and save as .docx or .pdf first.'
      );
    }
    throw new Error(
      'This file does not appear to be a valid .docx Word document.'
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const mammothMod = await import('mammoth/mammoth.browser.min.js');
  const mammothApi =
    (mammothMod as unknown as { default?: typeof mammothMod }).default ?? mammothMod;

  let html = '';
  try {
    const htmlResult = await mammothApi.convertToHtml({ arrayBuffer });
    html = htmlResult.value || '';
  } catch {
    // Fallback to raw text extraction if HTML conversion fails
  }

  let inferredTitle = cleanFileStem(file.name) || 'Word Document';
  const sections: ExtractedDocumentSection[] = [];
  const allParagraphs: string[] = [];

  if (html && typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    let currentSection: string | undefined;
    let currentBlocks: string[] = [];

    const flushSection = () => {
      const joined = currentBlocks.join('\n\n').trim();
      if (!joined) return;
      sections.push({
        sectionTitle: currentSection,
        text: joined,
        wordCount: joined.split(/\s+/).filter(Boolean).length,
      });
      currentBlocks = [];
    };

    const nodes = Array.from(doc.body.children);
    for (const el of nodes) {
      const tag = el.tagName.toLowerCase();

      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        const headingText = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!headingText) continue;

        if (tag === 'h1' && sections.length === 0 && currentBlocks.length === 0 && headingText.length <= 120) {
          inferredTitle = headingText;
        }
        flushSection();
        currentSection = headingText;
        allParagraphs.push(headingText);
        continue;
      }

      if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr'))
          .map((tr) =>
            Array.from(tr.querySelectorAll('th, td'))
              .map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim())
              .filter(Boolean)
              .join(' | ')
          )
          .filter(Boolean);
        if (rows.length > 0) {
          const tableText = rows.join('\n');
          currentBlocks.push(tableText);
          allParagraphs.push(tableText);
        }
        continue;
      }

      if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.querySelectorAll('li'))
          .map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .map((item) => `• ${item}`);
        if (items.length > 0) {
          const listText = items.join('\n');
          currentBlocks.push(listText);
          allParagraphs.push(listText);
        }
        continue;
      }

      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) {
        currentBlocks.push(text);
        allParagraphs.push(text);
      }
    }

    flushSection();
  }

  // Fallback to extractRawText if HTML yielded no sections
  if (sections.length === 0) {
    const rawResult = await mammothApi.extractRawText({ arrayBuffer });
    const rawText = normalizePdfText(rawResult.value || '').replace(/\r\n/g, '\n').trim();
    if (!rawText) {
      throw new Error(
        'No readable text was found inside this DOCX file (it may only contain embedded images).'
      );
    }
    const wordCount = rawText.split(/\s+/).filter(Boolean).length;
    return {
      title: inferredTitle,
      content: rawText,
      sections: [{ text: rawText, wordCount }],
      sectionCount: 1,
      wordCount,
      fileName: file.name,
      sizeBytes: file.size,
      sourceType: 'docx',
    };
  }

  const content = allParagraphs.join('\n\n').trim();
  const wordCount = content.split(/\s+/).filter(Boolean).length;

  return {
    title: inferredTitle,
    content,
    sections,
    sectionCount: sections.length,
    wordCount,
    fileName: file.name,
    sizeBytes: file.size,
    sourceType: 'docx',
  };
}

/**
 * Decodes .txt / .md files cleanly across UTF-8, UTF-16LE, and UTF-16BE BOM encodings
 * and segments Markdown or heading-structured plain text into semantic sections.
 */
export async function extractTextDocument(
  file: File
): Promise<ExtractedStructuredDocument> {
  if (file.size === 0) {
    throw new Error('The selected text file is empty (0 bytes).');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let decoded = '';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    decoded = new TextDecoder('utf-16le').decode(bytes.subarray(2));
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    decoded = new TextDecoder('utf-16be').decode(bytes.subarray(2));
  } else if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    decoded = new TextDecoder('utf-8').decode(bytes.subarray(3));
  } else {
    decoded = new TextDecoder('utf-8').decode(bytes);
  }

  const normalized = normalizePdfText(decoded)
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!normalized) {
    throw new Error('The selected text file contains only whitespace.');
  }

  let inferredTitle = cleanFileStem(file.name) || 'Text Document';
  const lines = normalized.split('\n');
  const sections: ExtractedDocumentSection[] = [];
  let currentSection: string | undefined;
  let currentLines: string[] = [];

  const flush = () => {
    const text = currentLines.join('\n').trim();
    if (!text) return;
    sections.push({
      sectionTitle: currentSection,
      text,
      wordCount: text.split(/\s+/).filter(Boolean).length,
    });
    currentLines = [];
  };

  for (const line of lines) {
    const mdHeading = line.match(/^(#{1,4})\s+(.+)$/);
    if (mdHeading) {
      const level = mdHeading[1].length;
      const heading = mdHeading[2].trim();
      if (level === 1 && sections.length === 0 && currentLines.length === 0 && heading.length <= 120) {
        inferredTitle = heading;
      }
      flush();
      currentSection = heading;
      continue;
    }
    currentLines.push(line);
  }
  flush();

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;

  return {
    title: inferredTitle,
    content: normalized,
    sections: sections.length > 0 ? sections : [{ text: normalized, wordCount }],
    sectionCount: Math.max(1, sections.length),
    wordCount,
    fileName: file.name,
    sizeBytes: file.size,
    sourceType: 'txt',
  };
}

export interface InspectedUrlResult {
  normalizedUrl: string;
  sourceType: 'youtube' | 'article';
  title: string;
  author?: string;
  thumbnailUrl?: string;
  extractedText?: string;
  needsManualExcerpt: boolean;
}

export function extractYouTubeVideoId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return id || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const shortsMatch = u.pathname.match(/^\/(shorts|embed|live)\/([^/?]+)/);
      if (shortsMatch) return shortsMatch[2];
    }
  } catch {
    return null;
  }
  return null;
}

function titleFromUrlSlug(url: URL): string {
  const parts = url.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || url.hostname;
  const cleaned = decodeURIComponent(last)
    .replace(/\.(html?|php|aspx?|md)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return url.hostname;
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function inspectUrlMetadata(rawUrl: string): Promise<InspectedUrlResult> {
  const trimmed = rawUrl.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }

  const ytId = extractYouTubeVideoId(parsed.toString());
  if (ytId) {
    const thumbnailUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    let title = `YouTube Video (${ytId})`;
    let author: string | undefined;

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        const res = await fetch(
          `https://noembed.com/embed?url=${encodeURIComponent(parsed.toString())}`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) {
          const data = (await res.json()) as { title?: string; author_name?: string };
          if (data.title) title = data.title;
          if (data.author_name) author = data.author_name;
        }
      } catch {
        // Offline or blocked; keep clean default
      }
    }

    return {
      normalizedUrl: parsed.toString(),
      sourceType: 'youtube',
      title,
      author,
      thumbnailUrl,
      needsManualExcerpt: true,
    };
  }

  const fallbackTitle = titleFromUrlSlug(parsed);
  const host = parsed.hostname.replace(/^www\./, '');

  return {
    normalizedUrl: parsed.toString(),
    sourceType: 'article',
    title: fallbackTitle,
    author: host,
    needsManualExcerpt: true,
  };
}
