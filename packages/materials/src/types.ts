export interface MaterialEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
}

export interface MaterialSource {
  list(directory: string): Promise<MaterialEntry[]>;
  read(path: string): Promise<Uint8Array>;
}

export interface MaterialsPanelProps {
  workspaceKey: string;
  source: MaterialSource;
  onReturnToEditor: () => void;
}

export type MaterialFormat = "txt" | "md" | "docx" | "pdf" | "unsupported";

export type TextEncodingChoice =
  | "auto"
  | "utf-8"
  | "utf-16le"
  | "utf-16be"
  | "gb18030";

export type ResolvedEncoding = "utf-8" | "utf-16le" | "utf-16be" | "gb18030";

export interface DecodedTextResult {
  text: string;
  encoding: ResolvedEncoding;
  bomDetected: boolean;
  usedFallback: boolean;
  paragraphs: TextParagraph[];
}

export interface TextParagraph {
  index: number; // 1-based paragraph index for human display & jump
  text: string;
}

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

export type DocxBlock =
  | {
      type: "heading";
      index: number; // 1-based block index
      level: 1 | 2 | 3 | 4 | 5 | 6;
      runs: DocxRun[];
      text: string;
    }
  | {
      type: "paragraph";
      index: number; // 1-based block index
      runs: DocxRun[];
      text: string;
      hasRemoteImageNotice?: boolean;
    }
  | {
      type: "table";
      index: number; // 1-based block index
      rows: string[][];
      text: string;
    };

export interface DecodedDocxResult {
  blocks: DocxBlock[];
  skippedRemoteImages: number;
}

export interface MaterialErrorInfo {
  code:
    | "not_found"
    | "permission"
    | "corrupt_docx"
    | "corrupt_pdf"
    | "unsupported"
    | "list_failed"
    | "read_failed";
  title: string;
  message: string;
  detail?: string;
}

export type JumpTarget =
  | {
      kind: "paragraph";
      paragraphIndex: number; // 1-based
      query?: string;
      nonce: number;
    }
  | {
      kind: "pdf-page";
      pageNumber: number; // 1-based
      query?: string;
      nonce: number;
    };

export interface SearchHit {
  id: string;
  path: string;
  name: string;
  format: MaterialFormat;
  locationLabel: string;
  location:
    | { kind: "paragraph"; paragraphIndex: number }
    | { kind: "pdf-page"; pageNumber: number };
  before: string;
  match: string;
  after: string;
}

export interface SearchFileNotice {
  path: string;
  name: string;
  kind: "scanned-pdf" | "error";
  message: string;
}

export interface SearchSummary {
  query: string;
  hits: SearchHit[];
  notices: SearchFileNotice[];
  scannedFileCount: number;
  totalFilesScanned: number;
}
