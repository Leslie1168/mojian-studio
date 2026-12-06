import {
  getDocument,
  GlobalWorkerOptions,
  VerbosityLevel,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export const SCANNED_PDF_NOTICE = "本文件没有可搜索的文字";

export class PdfDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfDecodeError";
  }
}

export interface PdfTextPage {
  pageNumber: number; // 1-based
  text: string;
}

export interface ExtractedPdfText {
  numPages: number;
  pages: PdfTextPage[];
  hasSearchableText: boolean;
}

let workerInitialized = false;

export function ensurePdfWorkerConfigured(): void {
  if (workerInitialized) return;
  workerInitialized = true;

  if (typeof window !== "undefined" && typeof Worker !== "undefined") {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  } else if (!GlobalWorkerOptions.workerSrc) {
    // Node / jsdom test fallback (fake worker imports local package worker)
    GlobalWorkerOptions.workerSrc = "pdfjs-dist/build/pdf.worker.min.mjs";
  }
}

function getLocalPdfAssetUrl(subDir: "cmaps" | "standard_fonts"): string | undefined {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return undefined;
  }
  try {
    const base = document.baseURI || window.location.href;
    if (!base || base.startsWith("about:")) return undefined;
    return new URL(`pdfjs/${subDir}/`, base).href;
  } catch {
    return undefined;
  }
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  // PDF header "%PDF-" may appear within the first 1024 bytes per PDF spec
  const limit = Math.min(bytes.length, 1024);
  for (let i = 0; i <= limit - 5; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export function createPdfLoadingTask(bytes: Uint8Array): PDFDocumentLoadingTask {
  ensurePdfWorkerConfigured();

  if (!bytes || bytes.length < 8 || !hasPdfSignature(bytes)) {
    throw new PdfDecodeError("PDF 文件头无效或文件已损坏，无法打开。");
  }

  // Always copy Uint8Array so transferring to worker never detaches caller's buffer
  const copied = new Uint8Array(bytes.byteLength);
  copied.set(bytes);

  const cMapUrl = getLocalPdfAssetUrl("cmaps");
  const standardFontDataUrl = getLocalPdfAssetUrl("standard_fonts");

  return getDocument({
    data: copied,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    useSystemFonts: true,
    verbosity: VerbosityLevel.ERRORS,
    ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}),
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  });
}

export async function openPdfDocument(
  bytes: Uint8Array
): Promise<{ doc: PDFDocumentProxy; destroy: () => Promise<void> }> {
  let task: PDFDocumentLoadingTask;
  try {
    task = createPdfLoadingTask(bytes);
  } catch (err) {
    if (err instanceof PdfDecodeError) throw err;
    throw new PdfDecodeError("无法初始化 PDF 解析器，文件可能已损坏。");
  }

  try {
    const doc = await task.promise;
    return {
      doc,
      destroy: async () => {
        try {
          await doc.destroy();
        } catch {
          // Ignore cleanup errors
        }
      },
    };
  } catch (err) {
    try {
      await task.destroy();
    } catch {
      // Ignore
    }
    const detail = err instanceof Error ? err.message : String(err);
    throw new PdfDecodeError(`PDF 文件已损坏或无法解析（${detail}）。`);
  }
}

function joinTextContentItems(items: unknown[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (item && typeof item === "object" && "str" in item) {
      const str = String((item as { str?: unknown }).str ?? "");
      if (str) parts.push(str);
      if ("hasEOL" in item && (item as { hasEOL?: boolean }).hasEOL) {
        parts.push("\n");
      }
    }
  }
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractPdfTextPages(
  bytes: Uint8Array,
  signal?: AbortSignal
): Promise<ExtractedPdfText> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const { doc, destroy } = await openPdfDocument(bytes);
  try {
    const numPages = doc.numPages;
    const pages: PdfTextPage[] = [];
    let hasSearchableText = false;

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const page = await doc.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const text = joinTextContentItems(textContent.items as unknown[]);
        if (text.replace(/\s+/g, "").length > 0) {
          hasSearchableText = true;
        }
        pages.push({ pageNumber: pageNum, text });
      } finally {
        page.cleanup();
      }
    }

    return {
      numPages,
      pages,
      hasSearchableText,
    };
  } finally {
    await destroy();
  }
}
