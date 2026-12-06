import { describe, expect, it } from "vitest";
import {
  createCorruptDocxBytes,
  createDocxBytes,
  createScannedImagePdfBytes,
  createTextPdfBytes,
  encodeUtf16BeWithBom,
  encodeUtf16LeWithBom,
  encodeUtf8,
  SAMPLE_GB18030_BYTES,
} from "../demo/fixtures";
import { decodeDocxBytes, DocxDecodeError } from "../src/decoders/docx";
import { parseMarkdownOffline } from "../src/decoders/markdown";
import {
  extractPdfTextPages,
  PdfDecodeError,
  SCANNED_PDF_NOTICE,
} from "../src/decoders/pdf";
import { decodeTextBytes } from "../src/decoders/text";
import { normalizeAndFilterEntries, normalizePath } from "../src/utils/path";

describe("path utilities and internal directory filtering", () => {
  it("normalizes slashes and skips internal history/index directories", () => {
    expect(normalizePath("\\旧稿 存档\\林渊.md")).toBe("旧稿 存档/林渊.md");
    expect(normalizePath("/")).toBe("");

    const filtered = normalizeAndFilterEntries([
      { name: ".history", path: ".history", kind: "directory" },
      { name: ".index", path: ".index", kind: "directory" },
      { name: ".versions", path: ".versions", kind: "directory" },
      { name: ".git", path: ".git", kind: "directory" },
      { name: "~$世界观.docx", path: "设定资料/~$世界观.docx", kind: "file" },
      { name: "人物设定", path: "人物设定", kind: "directory" },
      { name: "旧稿 存档", path: "旧稿 存档", kind: "directory" },
    ]);

    expect(filtered.map((e) => e.path)).toEqual(["旧稿 存档", "人物设定"]);
  });
});

describe("TXT encoding decoder", () => {
  it("decodes UTF-8, UTF-16 LE BOM, UTF-16 BE BOM, and GB18030", () => {
    const utf8 = decodeTextBytes(encodeUtf8("第一段\n\n第二段"), "auto");
    expect(utf8.encoding).toBe("utf-8");
    expect(utf8.paragraphs.map((p) => p.text)).toEqual(["第一段", "第二段"]);

    const utf16le = decodeTextBytes(encodeUtf16LeWithBom("灯塔备忘录\n第三章"), "auto");
    expect(utf16le.encoding).toBe("utf-16le");
    expect(utf16le.bomDetected).toBe(true);
    expect(utf16le.text).toContain("灯塔备忘录");

    const utf16be = decodeTextBytes(encodeUtf16BeWithBom("青霜剑诀"), "auto");
    expect(utf16be.encoding).toBe("utf-16be");
    expect(utf16be.bomDetected).toBe(true);
    expect(utf16be.text).toBe("青霜剑诀");

    const gbAuto = decodeTextBytes(SAMPLE_GB18030_BYTES, "auto");
    expect(gbAuto.encoding).toBe("gb18030");
    expect(gbAuto.usedFallback).toBe(true);
    expect(gbAuto.text).toContain("林渊站在雾港灯塔下");

    const gbManual = decodeTextBytes(SAMPLE_GB18030_BYTES, "gb18030");
    expect(gbManual.encoding).toBe("gb18030");
    expect(gbManual.text).toContain("GB18030 编码识别与手动切换");
  });
});

describe("Markdown offline parser", () => {
  it("parses headings and bold while neutralizing raw HTML and blocking remote images", () => {
    const parsed = parseMarkdownOffline(`# 主标题

**加粗人物名**：林渊

![远程图](https://example.invalid/pic.png)

<script>alert(1)</script>
`);
    expect(parsed.blocks[0]).toMatchObject({
      type: "heading",
      depth: 1,
      plainText: "主标题",
    });
    expect(parsed.blockedRemoteImages).toBeGreaterThanOrEqual(1);
    expect(parsed.sanitizedHtmlBlocks).toBeGreaterThanOrEqual(1);
    expect(parsed.blocks.some((b) => b.type === "raw-html")).toBe(true);
  });
});

describe("DOCX offline decoder", () => {
  it("extracts headings, paragraphs, bold runs, tables, and flags external images", () => {
    const bytes = createDocxBytes(
      [
        { headingLevel: 1, text: "雾港时间线" },
        { boldPrefix: "1894年：", text: "黑塔钟声响起", includeExternalImage: true },
      ],
      [
        ["年份", "事件"],
        ["1894", "旧船队失联"],
      ]
    );
    const decoded = decodeDocxBytes(bytes);
    expect(decoded.blocks[0]).toMatchObject({
      type: "heading",
      level: 1,
      text: "雾港时间线",
    });
    expect(decoded.blocks[1]).toMatchObject({
      type: "paragraph",
      hasRemoteImageNotice: true,
    });
    expect(decoded.blocks[2]).toMatchObject({ type: "table" });
    expect(decoded.skippedRemoteImages).toBe(1);
  });

  it("throws DocxDecodeError for truncated/corrupted DOCX", () => {
    const corrupt = createCorruptDocxBytes();
    expect(() => decodeDocxBytes(corrupt)).toThrow(DocxDecodeError);
  });
});

describe("PDF offline decoder", () => {
  it("extracts searchable text pages from text PDF", async () => {
    const pdfBytes = createTextPdfBytes([
      ["Fog Harbor Page 1", "Code BLACK-TOWER-1894"],
      ["Fog Harbor Page 2", "Keyword TIDE-CHRONICLE-09"],
    ]);
    const extracted = await extractPdfTextPages(pdfBytes);
    expect(extracted.numPages).toBe(2);
    expect(extracted.hasSearchableText).toBe(true);
    expect(extracted.pages[0].text).toContain("BLACK-TOWER-1894");
    expect(extracted.pages[1].text).toContain("TIDE-CHRONICLE-09");
  });

  it("detects scanned image-only PDF with zero searchable text", async () => {
    const scanBytes = createScannedImagePdfBytes(2);
    const extracted = await extractPdfTextPages(scanBytes);
    expect(extracted.numPages).toBe(2);
    expect(extracted.hasSearchableText).toBe(false);
    expect(SCANNED_PDF_NOTICE).toBe("本文件没有可搜索的文字");
  });

  it("throws PdfDecodeError for invalid PDF bytes", async () => {
    await expect(
      extractPdfTextPages(encodeUtf8("not-a-pdf"))
    ).rejects.toThrow(PdfDecodeError);
  });
});
