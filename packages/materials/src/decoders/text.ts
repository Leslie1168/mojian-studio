import type {
  DecodedTextResult,
  ResolvedEncoding,
  TextEncodingChoice,
  TextParagraph,
} from "../types";

export const ENCODING_OPTIONS: { value: TextEncodingChoice; label: string }[] = [
  { value: "auto", label: "自动识别" },
  { value: "utf-8", label: "UTF-8" },
  { value: "gb18030", label: "GB18030" },
  { value: "utf-16le", label: "UTF-16 LE" },
  { value: "utf-16be", label: "UTF-16 BE" },
];

export const ENCODING_LABELS: Record<ResolvedEncoding, string> = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
  gb18030: "GB18030",
};

function detectBom(bytes: Uint8Array): {
  encoding: ResolvedEncoding | null;
  offset: number;
} {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: "utf-8", offset: 3 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: "utf-16le", offset: 2 };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: "utf-16be", offset: 2 };
  }
  return { encoding: null, offset: 0 };
}

function safeDecode(
  bytes: Uint8Array,
  encoding: ResolvedEncoding,
  fatal: boolean
): string {
  const decoder = new TextDecoder(encoding, { fatal, ignoreBOM: false });
  return decoder.decode(bytes);
}

export function splitTextParagraphs(text: string): TextParagraph[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const paragraphs: TextParagraph[] = [];
  let index = 0;

  for (const line of lines) {
    if (line.trim().length === 0) {
      continue;
    }
    index += 1;
    paragraphs.push({
      index,
      text: line,
    });
  }

  return paragraphs;
}

export function decodeTextBytes(
  bytes: Uint8Array,
  choice: TextEncodingChoice = "auto"
): DecodedTextResult {
  const bom = detectBom(bytes);

  if (choice !== "auto") {
    const slice =
      bom.encoding === choice && bom.offset > 0 ? bytes.subarray(bom.offset) : bytes;
    let text: string;
    try {
      text = safeDecode(slice, choice, false);
    } catch {
      text = safeDecode(slice, "utf-8", false);
    }
    const cleanText = text.replace(/^\uFEFF/, "");
    return {
      text: cleanText,
      encoding: choice,
      bomDetected: bom.encoding === choice,
      usedFallback: false,
      paragraphs: splitTextParagraphs(cleanText),
    };
  }

  // Auto detection: 1. BOM first (UTF-8 / UTF-16LE / UTF-16BE)
  if (bom.encoding) {
    const slice = bytes.subarray(bom.offset);
    const text = safeDecode(slice, bom.encoding, false).replace(/^\uFEFF/, "");
    return {
      text,
      encoding: bom.encoding,
      bomDetected: true,
      usedFallback: false,
      paragraphs: splitTextParagraphs(text),
    };
  }

  // 2. Try strict UTF-8
  try {
    const text = safeDecode(bytes, "utf-8", true).replace(/^\uFEFF/, "");
    return {
      text,
      encoding: "utf-8",
      bomDetected: false,
      usedFallback: false,
      paragraphs: splitTextParagraphs(text),
    };
  } catch {
    // 3. Fallback to GB18030 for legacy Chinese TXT drafts
    try {
      const text = safeDecode(bytes, "gb18030", false);
      return {
        text,
        encoding: "gb18030",
        bomDetected: false,
        usedFallback: true,
        paragraphs: splitTextParagraphs(text),
      };
    } catch {
      const text = safeDecode(bytes, "utf-8", false);
      return {
        text,
        encoding: "utf-8",
        bomDetected: false,
        usedFallback: true,
        paragraphs: splitTextParagraphs(text),
      };
    }
  }
}
