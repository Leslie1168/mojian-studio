import { zipSync } from "fflate";
import type { MaterialEntry, MaterialSource } from "../src/types";

const textEncoder = new TextEncoder();

export function encodeUtf8(text: string, withBom = false): Uint8Array {
  const body = textEncoder.encode(text);
  if (!withBom) return body;
  const out = new Uint8Array(3 + body.length);
  out[0] = 0xef;
  out[1] = 0xbb;
  out[2] = 0xbf;
  out.set(body, 3);
  return out;
}

export function encodeUtf16LeWithBom(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

export function encodeUtf16BeWithBom(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xfe;
  out[1] = 0xff;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = (code >> 8) & 0xff;
    out[2 + i * 2 + 1] = code & 0xff;
  }
  return out;
}

// Verified GB18030 bytes for:
// "第一卷 雾港旧稿（GB18030 编码）\n\n林渊站在雾港灯塔下，听见远处的钟声回荡在海面。\n这是十年前用旧记事本保存的草稿，用于测试 GB18030 编码识别与手动切换。"
export const SAMPLE_GB18030_BYTES = new Uint8Array([
  0xb5, 0xda, 0xd2, 0xbb, 0xbe, 0xed, 0x20, 0xce, 0xed, 0xb8, 0xdb, 0xbe, 0xc9,
  0xb8, 0xe5, 0xa3, 0xa8, 0x47, 0x42, 0x31, 0x38, 0x30, 0x33, 0x30, 0x20, 0xb1,
  0xe0, 0xc2, 0xeb, 0xa3, 0xa9, 0x0a, 0x0a, 0xc1, 0xd6, 0xd4, 0xa8, 0xd5, 0xbe,
  0xd4, 0xda, 0xce, 0xed, 0xb8, 0xdb, 0xb5, 0xc6, 0xcb, 0xfe, 0xcf, 0xc2, 0xa3,
  0xac, 0xcc, 0xfd, 0xbc, 0xfb, 0xd4, 0xb6, 0xb4, 0xa6, 0xb5, 0xc4, 0xd6, 0xd3,
  0xc9, 0xf9, 0xbb, 0xd8, 0xb5, 0xb4, 0xd4, 0xda, 0xba, 0xa3, 0xc3, 0xe6, 0xa1,
  0xa3, 0x0a, 0xd5, 0xe2, 0xca, 0xc7, 0xca, 0xae, 0xc4, 0xea, 0xc7, 0xb0, 0xd3,
  0xc3, 0xbe, 0xc9, 0xbc, 0xc7, 0xca, 0xc2, 0xb1, 0xbe, 0xb1, 0xa3, 0xb4, 0xe6,
  0xb5, 0xc4, 0xb2, 0xdd, 0xb8, 0xe5, 0xa3, 0xac, 0xd3, 0xc3, 0xd3, 0xda, 0xb2,
  0xe2, 0xca, 0xd4, 0x20, 0x47, 0x42, 0x31, 0x38, 0x30, 0x33, 0x30, 0x20, 0xb1,
  0xe0, 0xc2, 0xeb, 0xca, 0xb6, 0xb1, 0xf0, 0xd3, 0xeb, 0xca, 0xd6, 0xb6, 0xaf,
  0xc7, 0xd0, 0xbb, 0xbb, 0xa1, 0xa3,
]);

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface SimpleDocxParagraphSpec {
  headingLevel?: 1 | 2 | 3;
  text: string;
  boldPrefix?: string;
  includeExternalImage?: boolean;
}

export function createDocxBytes(
  paragraphs: SimpleDocxParagraphSpec[],
  tableRows?: string[][]
): Uint8Array {
  const bodyParts: string[] = [];

  for (const p of paragraphs) {
    const pPr = p.headingLevel
      ? `<w:pPr><w:pStyle w:val="Heading${p.headingLevel}"/></w:pPr>`
      : "";
    const runs: string[] = [];
    if (p.boldPrefix) {
      runs.push(
        `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(
          p.boldPrefix
        )}</w:t></w:r>`
      );
    }
    if (p.text) {
      runs.push(
        `<w:r><w:t xml:space="preserve">${escapeXml(p.text)}</w:t></w:r>`
      );
    }
    if (p.includeExternalImage) {
      runs.push(
        `<w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:link="rIdExtImg1"/></w:drawing></w:r>`
      );
    }
    bodyParts.push(`<w:p>${pPr}${runs.join("")}</w:p>`);
  }

  if (tableRows && tableRows.length > 0) {
    const trXml = tableRows
      .map(
        (row) =>
          `<w:tr>${row
            .map(
              (cell) =>
                `<w:tc><w:p><w:r><w:t>${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
            )
            .join("")}</w:tr>`
      )
      .join("");
    bodyParts.push(`<w:tbl>${trXml}</w:tbl>`);
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join("\n    ")}
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="标题 1"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="标题 2"/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="标题 3"/>
    <w:pPr><w:outlineLvl w:val="2"/></w:pPr>
  </w:style>
</w:styles>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdExtImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.invalid/remote-world-map.png" TargetMode="External"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  return zipSync({
    "[Content_Types].xml": encodeUtf8(contentTypesXml),
    "_rels/.rels": encodeUtf8(rootRelsXml),
    "word/document.xml": encodeUtf8(documentXml),
    "word/styles.xml": encodeUtf8(stylesXml),
    "word/_rels/document.xml.rels": encodeUtf8(relsXml),
  });
}

export function createCorruptDocxBytes(): Uint8Array {
  const valid = createDocxBytes([{ headingLevel: 1, text: "将被截断的文档" }]);
  return valid.slice(0, Math.min(80, Math.floor(valid.length / 2)));
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function buildPdfFromObjects(objects: Uint8Array[]): Uint8Array {
  const header = encodeUtf8("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const chunks: Uint8Array[] = [header];
  const offsets: number[] = [0];
  let currentOffset = header.length;

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(currentOffset);
    const objHead = encodeUtf8(`${i + 1} 0 obj\n`);
    const objFoot = encodeUtf8("\nendobj\n");
    chunks.push(objHead, objects[i], objFoot);
    currentOffset += objHead.length + objects[i].length + objFoot.length;
  }

  const xrefOffset = currentOffset;
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `);
  }
  const trailer = `${xrefLines.join("\n")}\ntrailer\n<< /Size ${
    objects.length + 1
  } /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(encodeUtf8(trailer));
  return concatBytes(chunks);
}

function escapePdfLiteral(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * Generates a valid multi-page searchable text PDF with Helvetica visible text
 * plus optional ToUnicode-mapped searchable keywords.
 */
export function createTextPdfBytes(pages: string[][]): Uint8Array {
  // Object layout:
  // 1: Catalog
  // 2: Pages
  // 3: Font (Helvetica)
  // Then per page i: (4 + i*2) Page, (5 + i*2) Content stream
  const pageObjNums: number[] = [];
  const pageObjects: Uint8Array[] = [];

  for (let i = 0; i < pages.length; i += 1) {
    const pageNumObj = 4 + i * 2;
    const contentNumObj = 5 + i * 2;
    pageObjNums.push(pageNumObj);

    const lines = pages[i];
    const ops: string[] = [
      "q",
      "0.97 0.96 0.93 rg 0 0 595 842 re f",
      "0.18 0.21 0.28 rg 40 780 515 2 re f",
      "Q",
      "BT",
      "/F1 18 Tf",
      "0.12 0.14 0.20 rg",
      "48 796 Td",
      `(${escapePdfLiteral(lines[0] || `Page ${i + 1}`)}) Tj`,
      "/F1 12 Tf",
      "0 -34 Td",
      "20 TL",
    ];

    for (let li = 1; li < lines.length; li += 1) {
      ops.push(`(${escapePdfLiteral(lines[li])}) Tj T*`);
    }
    ops.push("ET");

    const streamBytes = encodeUtf8(ops.join("\n"));
    const pageDict = encodeUtf8(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNumObj} 0 R >>`
    );
    const contentObj = concatBytes([
      encodeUtf8(`<< /Length ${streamBytes.length} >>\nstream\n`),
      streamBytes,
      encodeUtf8("\nendstream"),
    ]);

    pageObjects.push(pageDict, contentObj);
  }

  const catalog = encodeUtf8("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesObj = encodeUtf8(
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${
      pages.length
    } >>`
  );
  const fontObj = encodeUtf8(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  );

  return buildPdfFromObjects([catalog, pagesObj, fontObj, ...pageObjects]);
}

/**
 * Generates a valid multi-page pure-image scanned PDF (zero text operators)
 * to verify page navigation, zoom, and the scanned PDF notice.
 */
export function createScannedImagePdfBytes(pageCount = 2): Uint8Array {
  const imgW = 120;
  const imgH = 160;
  const pageObjNums: number[] = [];
  const dynamicObjects: Uint8Array[] = [];

  for (let p = 0; p < pageCount; p += 1) {
    const pageObjNum = 3 + p * 3;
    const imgObjNum = 4 + p * 3;
    const contentObjNum = 5 + p * 3;
    pageObjNums.push(pageObjNum);

    // Draw a parchment-like scanned page raster with simulated ink lines & seal box
    const rgb = new Uint8Array(imgW * imgH * 3);
    for (let y = 0; y < imgH; y += 1) {
      for (let x = 0; x < imgW; x += 1) {
        const idx = (y * imgW + x) * 3;
        // Warm paper background
        let r = 238 - (p % 2) * 8;
        let g = 231 - (p % 2) * 6;
        let b = 214 - (p % 2) * 4;

        // Outer scan frame
        if (x < 4 || x >= imgW - 4 || y < 4 || y >= imgH - 4) {
          r = 185;
          g = 178;
          b = 162;
        }
        // Simulated title bar & horizontal scanned text lines
        else if (y >= 16 && y <= 21 && x >= 16 && x <= 84) {
          r = 52;
          g = 48;
          b = 44;
        } else if (
          y >= 32 &&
          y <= 125 &&
          y % 11 >= 0 &&
          y % 11 <= 2 &&
          x >= 14 &&
          x <= imgW - 16 - ((y * 7 + p * 19) % 28)
        ) {
          r = 72;
          g = 68;
          b = 64;
        }
        // Red archive stamp on bottom right (different position per page)
        const stampX = p % 2 === 0 ? 78 : 20;
        if (
          x >= stampX &&
          x <= stampX + 24 &&
          y >= 132 &&
          y <= 150 &&
          (x === stampX ||
            x === stampX + 24 ||
            y === 132 ||
            y === 150 ||
            ((x + y) % 5 === 0 && x > stampX + 3 && x < stampX + 21))
        ) {
          r = 176;
          g = 54;
          b = 48;
        }

        rgb[idx] = r;
        rgb[idx + 1] = g;
        rgb[idx + 2] = b;
      }
    }

    const pageDict = encodeUtf8(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${imgObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    );
    const imgObj = concatBytes([
      encodeUtf8(
        `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${rgb.length} >>\nstream\n`
      ),
      rgb,
      encodeUtf8("\nendstream"),
    ]);
    const contentStream = encodeUtf8("q 535 0 0 782 30 30 cm /Im0 Do Q");
    const contentObj = concatBytes([
      encodeUtf8(`<< /Length ${contentStream.length} >>\nstream\n`),
      contentStream,
      encodeUtf8("\nendstream"),
    ]);

    dynamicObjects.push(pageDict, imgObj, contentObj);
  }

  const catalog = encodeUtf8("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesObj = encodeUtf8(
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageCount} >>`
  );

  return buildPdfFromObjects([catalog, pagesObj, ...dynamicObjects]);
}

export interface MockFileNode {
  path: string;
  bytes?: Uint8Array;
  readError?: string;
}

export class InMemoryMaterialSource implements MaterialSource {
  private readonly dirMap = new Map<string, MaterialEntry[]>();
  private readonly fileMap = new Map<string, MockFileNode>();
  public latencyMs: number;

  constructor(files: MockFileNode[], latencyMs = 0) {
    this.latencyMs = latencyMs;
    const dirs = new Map<string, Map<string, MaterialEntry>>();
    dirs.set("", new Map());

    const ensureDir = (dirPath: string) => {
      if (dirs.has(dirPath)) return;
      dirs.set(dirPath, new Map());
      const slash = dirPath.lastIndexOf("/");
      const parent = slash === -1 ? "" : dirPath.slice(0, slash);
      const name = slash === -1 ? dirPath : dirPath.slice(slash + 1);
      ensureDir(parent);
      dirs.get(parent)!.set(`dir:${dirPath}`, {
        name,
        path: dirPath,
        kind: "directory",
      });
    };

    for (const file of files) {
      const norm = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
      const slash = norm.lastIndexOf("/");
      const parent = slash === -1 ? "" : norm.slice(0, slash);
      const name = slash === -1 ? norm : norm.slice(slash + 1);
      ensureDir(parent);
      dirs.get(parent)!.set(`file:${norm}`, {
        name,
        path: norm,
        kind: "file",
      });
      this.fileMap.set(norm, { ...file, path: norm });
    }

    for (const [dir, map] of dirs.entries()) {
      this.dirMap.set(dir, Array.from(map.values()));
    }
  }

  private async maybeDelay(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise((r) => setTimeout(r, this.latencyMs));
    }
  }

  async list(directory: string): Promise<MaterialEntry[]> {
    await this.maybeDelay();
    const norm = directory.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const entries = this.dirMap.get(norm);
    if (!entries) {
      throw new Error(`ENOENT: 目录不存在 (${norm})`);
    }
    return entries.map((e) => ({ ...e }));
  }

  async read(path: string): Promise<Uint8Array> {
    await this.maybeDelay();
    const norm = path.replace(/\\/g, "/").replace(/^\/+/, "");
    const node = this.fileMap.get(norm);
    if (!node) {
      throw new Error(`ENOENT: 找不到文件 (${norm})`);
    }
    if (node.readError) {
      throw new Error(node.readError);
    }
    const src = node.bytes ?? new Uint8Array();
    const copy = new Uint8Array(src.byteLength);
    copy.set(src);
    return copy;
  }
}

export interface DemoWorkspace {
  key: string;
  label: string;
  subtitle: string;
  source: InMemoryMaterialSource;
}

export function createDemoWorkspaces(): DemoWorkspace[] {
  const fogHarborFiles: MockFileNode[] = [
    // Internal history & index directories (should be automatically skipped!)
    {
      path: ".history/2026-12-01-自动备份.txt",
      bytes: encodeUtf8("这是内部历史快照，不应出现在素材目录或搜索结果中。"),
    },
    {
      path: ".index/search-cache.txt",
      bytes: encodeUtf8("内部索引目录，不应被展示。"),
    },
    {
      path: "人物设定/林渊.md",
      bytes: encodeUtf8(`# 林渊 · 人物主卡（定稿）

**身份**：雾港海事档案馆第三代守灯人，擅长辨识古潮汐历与残缺航海志。

## 核心动机

寻找十年前失踪在**黑塔暗礁**附近的父辈船队，揭开雾港钟声的来历。

### 关键线索与道具

- 怀表内侧刻着「潮汐 1894」
- 黑色油纸包里的残缺海图

![雾港海图（远程图片应离线屏蔽）](https://example.invalid/fog-harbor-map.png)

<script>window.__XSS_TEST__ = true;</script>
<img src="https://example.invalid/pixel.png" onerror="window.__XSS_IMG__=true" />

> 提醒：此卡为**人物设定/林渊.md**，与旧稿目录中的同名文件区分。
`),
    },
    {
      path: "旧稿 存档/林渊.md",
      bytes: encodeUtf8(`# 林渊 · 早期废稿设定

**旧版设定**：最初打算把林渊写成外乡来的画师，后来改为本土守灯人。

这个文件与 \`人物设定/林渊.md\` 同名，用于验证按相对路径准确识别与检索区分。
`),
    },
    {
      path: "旧稿 存档/第一卷 序章（UTF-8）.txt",
      bytes: encodeUtf8(
        `第一卷 雾港钟声\n\n深秋的雾气在亥时准时漫过防波堤，灯塔的光柱劈开潮湿的盐味空气。\n\n林渊合上手中的航海日志，听见黑塔方向传来第三声铜钟。`
      ),
    },
    {
      path: "旧稿 存档/老稿件 GB18030.txt",
      bytes: SAMPLE_GB18030_BYTES,
    },
    {
      path: "旧稿 存档/备忘录 UTF16.txt",
      bytes: encodeUtf16LeWithBom(
        `UTF-16 LE（带 BOM）写作备忘\n\n第三章伏笔：灯塔守夜人交班簿上多出了一页空白日期。\n待核对人物年龄线与黑塔修建年份。`
      ),
    },
    {
      path: "设定资料/世界观与时间线.docx",
      bytes: createDocxBytes(
        [
          { headingLevel: 1, text: "雾港世界观与核心时间线" },
          {
            boldPrefix: "纪元背景：",
            text: "故事发生在蒸汽灯塔与古老潮汐祭祀并存的港城「雾港」。",
          },
          { headingLevel: 2, text: "关键历史事件" },
          {
            boldPrefix: "1894 年冬：",
            text: "黑塔灯芯首次熄灭，海面浮现失踪商船的钟声回响。",
            includeExternalImage: true,
          },
          {
            text: "林渊于 1904 年接任档案馆夜班守灯人，开始整理残卷。",
          },
        ],
        [
          ["年份", "地点", "事件摘要"],
          ["1894", "黑塔暗礁", "旧船队失联"],
          ["1904", "雾港档案馆", "林渊发现潮汐密录"],
        ]
      ),
    },
    {
      path: "设定资料/损坏的设定集.docx",
      bytes: createCorruptDocxBytes(),
    },
    {
      path: "设定资料/档案室线索（文本PDF）.pdf",
      bytes: createTextPdfBytes([
        [
          "Fog Harbor Archive - Page 1",
          "Case Code: BLACK-TOWER-1894",
          "Keeper: Lin Yuan (Lighthouse Watch)",
          "Note: Three bronze bell chimes heard before midnight fog.",
        ],
        [
          "Fog Harbor Archive - Page 2",
          "Hidden Passage: Beneath the old pier stone arch.",
          "Keyword: TIDE-CHRONICLE-09",
          "Status: Verified in offline PDF text layer.",
        ],
      ]),
    },
    {
      path: "设定资料/古籍扫描件（纯图PDF）.pdf",
      bytes: createScannedImagePdfBytes(2),
    },
    {
      path: "设定资料/已移动的旧大纲.txt",
      readError: "ENOENT: no such file or directory (文件已被外部移动或删除)",
    },
  ];

  const azureFrostFiles: MockFileNode[] = [
    {
      path: ".versions/v1.txt",
      bytes: encodeUtf8("内部版本目录，应被跳过。"),
    },
    {
      path: "宗门设定/青霜剑诀.md",
      bytes: encodeUtf8(`# 青霜剑诀

**心法总纲**：以寒潭静气入脉，剑势如秋霜落地无声。

## 三重境界

1. 凝露
2. 霜降
3. 寒江独钓
`),
    },
    {
      path: "人物/沈清秋.txt",
      bytes: encodeUtf16BeWithBom(
        `沈清秋（UTF-16 BE 带 BOM）\n\n青霜峰执剑长老，掌管藏经阁旧录。`
      ),
    },
    {
      path: "古卷/青霜地理志.pdf",
      bytes: createTextPdfBytes([
        [
          "Azure Frost Gazetteer - Page 1",
          "Location: QingShuang Peak & Cold Pool",
          "Archive Marker: AZURE-SWORD-01",
        ],
      ]),
    },
  ];

  return [
    {
      key: "workspace-fog-harbor",
      label: "作品一：《雾港奇谭》",
      subtitle: "含中文空格路径、同名文件、4种格式、损坏DOCX、扫描PDF与缺失文件",
      source: new InMemoryMaterialSource(fogHarborFiles, 0),
    },
    {
      key: "workspace-azure-frost",
      label: "作品二：《青霜旧录》",
      subtitle: "用于验证切换作品时重置目录、预览、固定态与过期搜索结果",
      source: new InMemoryMaterialSource(azureFrostFiles, 0),
    },
  ];
}
