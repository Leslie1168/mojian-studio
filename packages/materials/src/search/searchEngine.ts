import { decodeDocxBytes, DocxDecodeError } from "../decoders/docx";
import { parseMarkdownOffline } from "../decoders/markdown";
import {
  extractPdfTextPages,
  PdfDecodeError,
  SCANNED_PDF_NOTICE,
} from "../decoders/pdf";
import { decodeTextBytes } from "../decoders/text";
import type {
  MaterialEntry,
  MaterialFormat,
  MaterialSource,
  SearchFileNotice,
  SearchHit,
  SearchSummary,
  TextEncodingChoice,
} from "../types";
import { classifySourceError } from "../utils/errors";
import { detectFormat, normalizeAndFilterEntries } from "../utils/path";

export interface IndexedSegment {
  location:
    | { kind: "paragraph"; paragraphIndex: number }
    | { kind: "pdf-page"; pageNumber: number };
  locationLabel: string;
  text: string;
  textLower: string;
}

export interface IndexedFileRecord {
  path: string;
  name: string;
  format: MaterialFormat;
  encodingUsed?: TextEncodingChoice;
  segments: IndexedSegment[];
  isScannedPdf: boolean;
  errorMessage?: string;
}

export interface SearchProgress {
  scanned: number;
  total: number;
  currentPath: string;
}

const CONTEXT_RADIUS = 24;
const MAX_HITS_PER_FILE = 40;
const MAX_TOTAL_HITS = 500;

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === "AbortError") return true;
  if (err instanceof Error && err.name === "AbortError") return true;
  return false;
}

function makeSnippet(
  text: string,
  matchStart: number,
  matchLen: number
): { before: string; match: string; after: string } {
  const clean = text.replace(/\s+/g, " ");
  // Re-locate in normalized text if whitespace collapsed
  let start = matchStart;
  if (clean.length !== text.length) {
    const rawSub = text.slice(matchStart, matchStart + matchLen).replace(/\s+/g, " ");
    const idx = clean.toLowerCase().indexOf(rawSub.toLowerCase());
    if (idx !== -1) {
      start = idx;
      matchLen = rawSub.length;
    }
  }

  const snippetStart = Math.max(0, start - CONTEXT_RADIUS);
  const snippetEnd = Math.min(clean.length, start + matchLen + CONTEXT_RADIUS);

  const prefix = snippetStart > 0 ? "…" : "";
  const suffix = snippetEnd < clean.length ? "…" : "";

  return {
    before: prefix + clean.slice(snippetStart, start),
    match: clean.slice(start, start + matchLen),
    after: clean.slice(start + matchLen, snippetEnd) + suffix,
  };
}

export class MaterialSearchIndex {
  private readonly source: MaterialSource;
  private fileListCache: MaterialEntry[] | null = null;
  private readonly fileRecords = new Map<string, IndexedFileRecord>();

  constructor(source: MaterialSource) {
    this.source = source;
  }

  invalidateAll(): void {
    this.fileListCache = null;
    this.fileRecords.clear();
  }

  invalidateFile(path: string): void {
    this.fileRecords.delete(path);
  }

  private async collectAllFiles(signal?: AbortSignal): Promise<{
    files: MaterialEntry[];
    listErrors: SearchFileNotice[];
  }> {
    if (this.fileListCache) {
      return { files: this.fileListCache, listErrors: [] };
    }

    const files: MaterialEntry[] = [];
    const listErrors: SearchFileNotice[] = [];
    const queue: string[] = [""];
    const visited = new Set<string>([""]);

    while (queue.length > 0) {
      checkAborted(signal);
      const dir = queue.shift()!;
      let rawEntries: MaterialEntry[];
      try {
        rawEntries = await this.source.list(dir);
      } catch (err) {
        if (isAbortError(err)) throw err;
        const info = classifySourceError(err, "list", dir || "/");
        listErrors.push({
          path: dir || "/",
          name: dir || "根目录",
          kind: "error",
          message: `${info.title}：${info.message}`,
        });
        continue;
      }

      checkAborted(signal);
      const filtered = normalizeAndFilterEntries(rawEntries);
      for (const entry of filtered) {
        if (entry.kind === "directory") {
          if (!visited.has(entry.path)) {
            visited.add(entry.path);
            queue.push(entry.path);
          }
        } else {
          files.push(entry);
        }
      }
    }

    if (listErrors.length === 0) {
      this.fileListCache = files;
    }

    return { files, listErrors };
  }

  private async indexFile(
    entry: MaterialEntry,
    encodingOverride: TextEncodingChoice | undefined,
    signal?: AbortSignal
  ): Promise<IndexedFileRecord> {
    const format = detectFormat(entry.path);
    const cached = this.fileRecords.get(entry.path);
    if (
      cached &&
      (!encodingOverride || cached.encodingUsed === encodingOverride)
    ) {
      return cached;
    }

    if (format === "unsupported") {
      const rec: IndexedFileRecord = {
        path: entry.path,
        name: entry.name,
        format,
        segments: [],
        isScannedPdf: false,
      };
      this.fileRecords.set(entry.path, rec);
      return rec;
    }

    checkAborted(signal);
    let bytes: Uint8Array;
    try {
      bytes = await this.source.read(entry.path);
    } catch (err) {
      if (isAbortError(err)) throw err;
      const info = classifySourceError(err, "read", entry.path);
      return {
        path: entry.path,
        name: entry.name,
        format,
        segments: [],
        isScannedPdf: false,
        errorMessage: `${info.title}：${info.message}`,
      };
    }

    checkAborted(signal);
    const segments: IndexedSegment[] = [];
    let isScannedPdf = false;
    let errorMessage: string | undefined;

    try {
      if (format === "txt") {
        const decoded = decodeTextBytes(bytes, encodingOverride ?? "auto");
        for (const p of decoded.paragraphs) {
          segments.push({
            location: { kind: "paragraph", paragraphIndex: p.index },
            locationLabel: `第 ${p.index} 段`,
            text: p.text,
            textLower: p.text.toLowerCase(),
          });
        }
      } else if (format === "md") {
        const decoded = decodeTextBytes(bytes, encodingOverride ?? "auto");
        const parsed = parseMarkdownOffline(decoded.text);
        for (const block of parsed.blocks) {
          if (!block.plainText.trim()) continue;
          const label =
            block.type === "heading"
              ? `标题 · 第 ${block.index} 段`
              : `第 ${block.index} 段`;
          segments.push({
            location: { kind: "paragraph", paragraphIndex: block.index },
            locationLabel: label,
            text: block.plainText,
            textLower: block.plainText.toLowerCase(),
          });
        }
      } else if (format === "docx") {
        const decoded = decodeDocxBytes(bytes);
        for (const block of decoded.blocks) {
          if (!block.text.trim()) continue;
          const label =
            block.type === "heading"
              ? `标题 · 第 ${block.index} 段`
              : block.type === "table"
                ? `表格 · 第 ${block.index} 段`
                : `第 ${block.index} 段`;
          segments.push({
            location: { kind: "paragraph", paragraphIndex: block.index },
            locationLabel: label,
            text: block.text,
            textLower: block.text.toLowerCase(),
          });
        }
      } else if (format === "pdf") {
        const extracted = await extractPdfTextPages(bytes, signal);
        if (!extracted.hasSearchableText) {
          isScannedPdf = true;
        } else {
          for (const page of extracted.pages) {
            if (!page.text.trim()) continue;
            segments.push({
              location: { kind: "pdf-page", pageNumber: page.pageNumber },
              locationLabel: `第 ${page.pageNumber} 页`,
              text: page.text,
              textLower: page.text.toLowerCase(),
            });
          }
        }
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
      if (err instanceof DocxDecodeError || err instanceof PdfDecodeError) {
        errorMessage = err.message;
      } else {
        errorMessage = err instanceof Error ? err.message : "解析文件失败";
      }
    }

    const record: IndexedFileRecord = {
      path: entry.path,
      name: entry.name,
      format,
      encodingUsed: encodingOverride ?? "auto",
      segments,
      isScannedPdf,
      errorMessage,
    };
    this.fileRecords.set(entry.path, record);
    return record;
  }

  async search(
    rawQuery: string,
    options: {
      signal?: AbortSignal;
      encodingOverrides?: ReadonlyMap<string, TextEncodingChoice>;
      scopePath?: string | null;
      onProgress?: (progress: SearchProgress) => void;
    } = {}
  ): Promise<SearchSummary> {
    const query = rawQuery.trim();
    const queryLower = query.toLowerCase();
    const { signal, encodingOverrides, scopePath, onProgress } = options;

    if (!query) {
      return {
        query: "",
        hits: [],
        notices: [],
        scannedFileCount: 0,
        totalFilesScanned: 0,
      };
    }

    const { files, listErrors } = await this.collectAllFiles(signal);
    const targetFiles = scopePath
      ? files.filter((f) => f.path === scopePath)
      : files.filter((f) => detectFormat(f.path) !== "unsupported");

    const hits: SearchHit[] = [];
    const notices: SearchFileNotice[] = [...listErrors];
    let scannedFileCount = 0;

    for (let i = 0; i < targetFiles.length; i += 1) {
      checkAborted(signal);
      const file = targetFiles[i];
      onProgress?.({
        scanned: i + 1,
        total: targetFiles.length,
        currentPath: file.path,
      });

      const rec = await this.indexFile(
        file,
        encodingOverrides?.get(file.path),
        signal
      );

      if (rec.isScannedPdf) {
        scannedFileCount += 1;
        notices.push({
          path: rec.path,
          name: rec.name,
          kind: "scanned-pdf",
          message: SCANNED_PDF_NOTICE,
        });
        continue;
      }

      if (rec.errorMessage) {
        notices.push({
          path: rec.path,
          name: rec.name,
          kind: "error",
          message: rec.errorMessage,
        });
        continue;
      }

      let fileHitCount = 0;
      for (const seg of rec.segments) {
        let searchFrom = 0;
        while (searchFrom <= seg.textLower.length - queryLower.length) {
          const foundAt = seg.textLower.indexOf(queryLower, searchFrom);
          if (foundAt === -1) break;

          const snippet = makeSnippet(seg.text, foundAt, query.length);
          const locKey =
            seg.location.kind === "paragraph"
              ? `p${seg.location.paragraphIndex}`
              : `pg${seg.location.pageNumber}`;

          hits.push({
            id: `${rec.path}::${locKey}::${foundAt}`,
            path: rec.path,
            name: rec.name,
            format: rec.format,
            locationLabel: seg.locationLabel,
            location: seg.location,
            before: snippet.before,
            match: snippet.match,
            after: snippet.after,
          });

          fileHitCount += 1;
          searchFrom = foundAt + Math.max(1, queryLower.length);

          if (fileHitCount >= MAX_HITS_PER_FILE || hits.length >= MAX_TOTAL_HITS) {
            break;
          }
        }
        if (fileHitCount >= MAX_HITS_PER_FILE || hits.length >= MAX_TOTAL_HITS) {
          break;
        }
      }

      if (hits.length >= MAX_TOTAL_HITS) {
        break;
      }
    }

    return {
      query,
      hits,
      notices,
      scannedFileCount,
      totalFilesScanned: targetFiles.length,
    };
  }
}
