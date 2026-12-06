import { unzipSync } from "fflate";
import type { DecodedDocxResult, DocxBlock, DocxRun } from "../types";
import { isRemoteUrl } from "../utils/path";

export class DocxDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocxDecodeError";
  }
}

function getAttr(el: Element, localName: string): string | null {
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    if (attr.localName === localName || attr.name === localName || attr.name.endsWith(`:${localName}`)) {
      return attr.value;
    }
  }
  return null;
}

function directChildrenByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i];
    if (node.nodeType === 1) {
      const el = node as Element;
      if (el.localName === localName || el.tagName.endsWith(`:${localName}`) || el.tagName === localName) {
        out.push(el);
      }
    }
  }
  return out;
}

function firstChildByLocalName(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i];
    if (node.nodeType === 1) {
      const el = node as Element;
      if (el.localName === localName || el.tagName.endsWith(`:${localName}`) || el.tagName === localName) {
        return el;
      }
    }
  }
  return null;
}

function parseXmlDocument(xmlBytes: Uint8Array, label: string): Document {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(xmlBytes);
  if (!text.trim()) {
    throw new DocxDecodeError(`DOCX 内部文件 ${label} 为空，文件可能已损坏。`);
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, "application/xml");
  const parseError = doc.getElementsByTagName("parsererror")[0];
  if (parseError) {
    throw new DocxDecodeError(`DOCX 内部 XML（${label}）解析失败，文件可能已截断或损坏。`);
  }
  return doc;
}

function inferHeadingLevelFromName(value: string | null): (1 | 2 | 3 | 4 | 5 | 6) | null {
  if (!value) return null;
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "title" || trimmed === "标题") {
    return 1;
  }

  const enMatch = lower.match(/^heading\s*([1-6])$/);
  if (enMatch) {
    return Number(enMatch[1]) as 1 | 2 | 3 | 4 | 5 | 6;
  }

  const zhMatch = trimmed.match(/^标题\s*([1-6])$/);
  if (zhMatch) {
    return Number(zhMatch[1]) as 1 | 2 | 3 | 4 | 5 | 6;
  }

  return null;
}

function parseStylesHeadingMap(stylesBytes?: Uint8Array): Map<string, 1 | 2 | 3 | 4 | 5 | 6> {
  const map = new Map<string, 1 | 2 | 3 | 4 | 5 | 6>();
  if (!stylesBytes) return map;

  try {
    const doc = parseXmlDocument(stylesBytes, "word/styles.xml");
    const styles = doc.getElementsByTagName("*");
    for (let i = 0; i < styles.length; i += 1) {
      const el = styles[i];
      if (el.localName !== "style") continue;
      const styleId = getAttr(el, "styleId");
      if (!styleId) continue;

      let level: (1 | 2 | 3 | 4 | 5 | 6) | null = inferHeadingLevelFromName(styleId);

      const nameEl = firstChildByLocalName(el, "name");
      if (!level && nameEl) {
        level = inferHeadingLevelFromName(getAttr(nameEl, "val"));
      }

      if (!level) {
        const pPr = firstChildByLocalName(el, "pPr");
        const outlineLvl = pPr ? firstChildByLocalName(pPr, "outlineLvl") : null;
        const val = outlineLvl ? getAttr(outlineLvl, "val") : null;
        if (val !== null) {
          const num = Number(val);
          if (Number.isInteger(num) && num >= 0 && num <= 5) {
            level = (num + 1) as 1 | 2 | 3 | 4 | 5 | 6;
          }
        }
      }

      if (level) {
        map.set(styleId, level);
      }
    }
  } catch {
    // Non-fatal: continue with built-in style heuristics if styles.xml is optional/odd
  }

  return map;
}

function parseExternalImageRelIds(relsBytes?: Uint8Array): Set<string> {
  const externalIds = new Set<string>();
  if (!relsBytes) return externalIds;

  try {
    const doc = parseXmlDocument(relsBytes, "word/_rels/document.xml.rels");
    const nodes = doc.getElementsByTagName("*");
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (el.localName !== "Relationship") continue;
      const id = getAttr(el, "Id");
      const target = getAttr(el, "Target") || "";
      const targetMode = getAttr(el, "TargetMode") || "";
      const type = (getAttr(el, "Type") || "").toLowerCase();
      if (
        id &&
        type.includes("image") &&
        (targetMode.toLowerCase() === "external" || isRemoteUrl(target))
      ) {
        externalIds.add(id);
      }
    }
  } catch {
    // Ignore rels parse error
  }
  return externalIds;
}

function isToggleEnabled(rPr: Element, localName: string): boolean {
  const el = firstChildByLocalName(rPr, localName);
  if (!el) return false;
  const val = getAttr(el, "val");
  if (val === null) return true;
  const lower = val.toLowerCase();
  return lower !== "0" && lower !== "false" && lower !== "none";
}

function extractRunsFromRunElement(rEl: Element): DocxRun[] {
  const rPr = firstChildByLocalName(rEl, "rPr");
  const bold = rPr ? isToggleEnabled(rPr, "b") : false;
  const italic = rPr ? isToggleEnabled(rPr, "i") : false;
  const underline = rPr ? isToggleEnabled(rPr, "u") : false;
  const strike = rPr ? isToggleEnabled(rPr, "strike") : false;

  let text = "";
  for (let i = 0; i < rEl.childNodes.length; i += 1) {
    const child = rEl.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const local = el.localName;
    if (local === "t") {
      text += el.textContent || "";
    } else if (local === "tab") {
      text += "\t";
    } else if (local === "br" || local === "cr") {
      text += "\n";
    }
  }

  if (!text) return [];
  return [{ text, bold, italic, underline, strike }];
}

function paragraphHasExternalImage(pEl: Element, externalImageRelIds: Set<string>): boolean {
  if (externalImageRelIds.size === 0) return false;
  const all = pEl.getElementsByTagName("*");
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el.localName === "blip" || el.localName === "imagedata") {
      const link = getAttr(el, "link") || getAttr(el, "embed") || getAttr(el, "id");
      if (link && externalImageRelIds.has(link)) {
        return true;
      }
    }
  }
  return false;
}

function extractParagraphRuns(pEl: Element): DocxRun[] {
  const rawRuns: DocxRun[] = [];
  for (let i = 0; i < pEl.childNodes.length; i += 1) {
    const child = pEl.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (el.localName === "r") {
      rawRuns.push(...extractRunsFromRunElement(el));
    } else if (el.localName === "hyperlink" || el.localName === "ins" || el.localName === "smartTag") {
      for (const nestedRun of directChildrenByLocalName(el, "r")) {
        rawRuns.push(...extractRunsFromRunElement(nestedRun));
      }
    }
  }

  // Merge adjacent runs with identical formatting
  const merged: DocxRun[] = [];
  for (const run of rawRuns) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(run.bold) &&
      Boolean(prev.italic) === Boolean(run.italic) &&
      Boolean(prev.underline) === Boolean(run.underline) &&
      Boolean(prev.strike) === Boolean(run.strike)
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function extractTableRows(tblEl: Element): string[][] {
  const rows: string[][] = [];
  for (const tr of directChildrenByLocalName(tblEl, "tr")) {
    const cells: string[] = [];
    for (const tc of directChildrenByLocalName(tr, "tc")) {
      const cellParts: string[] = [];
      for (const p of directChildrenByLocalName(tc, "p")) {
        const runs = extractParagraphRuns(p);
        const text = runs.map((r) => r.text).join("").trim();
        if (text) cellParts.push(text);
      }
      cells.push(cellParts.join("\n"));
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

export function decodeDocxBytes(bytes: Uint8Array): DecodedDocxResult {
  if (!bytes || bytes.length < 4) {
    throw new DocxDecodeError("DOCX 文件为空或字节长度不足，无法解析。");
  }

  // ZIP files start with PK\x03\x04 (or PK\x05\x06 empty)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new DocxDecodeError("文件头不符合 DOCX (ZIP) 格式，可能已损坏或并非有效的 .docx 文件。");
  }

  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(bytes);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new DocxDecodeError(`DOCX 压缩包已损坏或被截断，无法解压（${detail}）。`);
  }

  const documentEntryKey = Object.keys(archive).find(
    (k) => k.toLowerCase() === "word/document.xml"
  );
  if (!documentEntryKey) {
    throw new DocxDecodeError("DOCX 缺少核心正文文件 word/document.xml，文件结构不完整。");
  }

  const stylesKey = Object.keys(archive).find(
    (k) => k.toLowerCase() === "word/styles.xml"
  );
  const relsKey = Object.keys(archive).find(
    (k) => k.toLowerCase() === "word/_rels/document.xml.rels"
  );

  const headingMap = parseStylesHeadingMap(stylesKey ? archive[stylesKey] : undefined);
  const externalImageRelIds = parseExternalImageRelIds(relsKey ? archive[relsKey] : undefined);
  const docXml = parseXmlDocument(archive[documentEntryKey], "word/document.xml");

  const bodyEl = Array.from(docXml.getElementsByTagName("*")).find(
    (el) => el.localName === "body"
  );
  if (!bodyEl) {
    throw new DocxDecodeError("DOCX 正文缺少 w:body 节点，无法展示内容。");
  }

  const blocks: DocxBlock[] = [];
  let blockIndex = 0;
  let skippedRemoteImages = 0;

  for (let i = 0; i < bodyEl.childNodes.length; i += 1) {
    const child = bodyEl.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;

    if (el.localName === "p") {
      const hasRemoteImage = paragraphHasExternalImage(el, externalImageRelIds);
      if (hasRemoteImage) skippedRemoteImages += 1;

      const runs = extractParagraphRuns(el);
      const text = runs.map((r) => r.text).join("").trim();
      if (!text && !hasRemoteImage) continue;

      const pPr = firstChildByLocalName(el, "pPr");
      let headingLevel: (1 | 2 | 3 | 4 | 5 | 6) | null = null;
      if (pPr) {
        const pStyle = firstChildByLocalName(pPr, "pStyle");
        const styleVal = pStyle ? getAttr(pStyle, "val") : null;
        if (styleVal) {
          headingLevel = headingMap.get(styleVal) || inferHeadingLevelFromName(styleVal);
        }
        if (!headingLevel) {
          const outlineLvl = firstChildByLocalName(pPr, "outlineLvl");
          const lvlVal = outlineLvl ? getAttr(outlineLvl, "val") : null;
          if (lvlVal !== null) {
            const num = Number(lvlVal);
            if (Number.isInteger(num) && num >= 0 && num <= 5) {
              headingLevel = (num + 1) as 1 | 2 | 3 | 4 | 5 | 6;
            }
          }
        }
      }

      blockIndex += 1;
      if (headingLevel && text) {
        blocks.push({
          type: "heading",
          index: blockIndex,
          level: headingLevel,
          runs,
          text,
        });
      } else {
        blocks.push({
          type: "paragraph",
          index: blockIndex,
          runs,
          text,
          hasRemoteImageNotice: hasRemoteImage || undefined,
        });
      }
    } else if (el.localName === "tbl") {
      const rows = extractTableRows(el);
      if (rows.length === 0) continue;
      blockIndex += 1;
      blocks.push({
        type: "table",
        index: blockIndex,
        rows,
        text: rows.map((r) => r.join(" | ")).join("\n"),
      });
    }
  }

  return {
    blocks,
    skippedRemoteImages,
  };
}
