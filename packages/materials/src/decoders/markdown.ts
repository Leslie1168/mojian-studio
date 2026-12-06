import { marked, type Token, type Tokens } from "marked";
import { isRemoteUrl } from "../utils/path";

export type MarkdownInlineNode =
  | { type: "text"; text: string }
  | { type: "strong"; children: MarkdownInlineNode[] }
  | { type: "em"; children: MarkdownInlineNode[] }
  | { type: "del"; children: MarkdownInlineNode[] }
  | { type: "codespan"; text: string }
  | { type: "br" }
  | { type: "link"; href: string; title?: string | null; children: MarkdownInlineNode[] }
  | { type: "image"; href: string; alt: string; isRemote: boolean }
  | { type: "raw-html"; raw: string };

export type MarkdownBlockNode =
  | {
      type: "heading";
      index: number;
      depth: 1 | 2 | 3 | 4 | 5 | 6;
      children: MarkdownInlineNode[];
      plainText: string;
    }
  | {
      type: "paragraph";
      index: number;
      children: MarkdownInlineNode[];
      plainText: string;
    }
  | {
      type: "blockquote";
      index: number;
      children: MarkdownBlockNode[];
      plainText: string;
    }
  | {
      type: "list";
      index: number;
      ordered: boolean;
      items: { children: MarkdownInlineNode[]; plainText: string }[];
      plainText: string;
    }
  | {
      type: "code";
      index: number;
      lang?: string;
      text: string;
      plainText: string;
    }
  | {
      type: "table";
      index: number;
      header: MarkdownInlineNode[][];
      rows: MarkdownInlineNode[][][];
      plainText: string;
    }
  | {
      type: "raw-html";
      index: number;
      raw: string;
      plainText: string;
    }
  | {
      type: "hr";
      index: number;
      plainText: string;
    };

export interface ParsedMarkdownDocument {
  blocks: MarkdownBlockNode[];
  blockedRemoteImages: number;
  sanitizedHtmlBlocks: number;
}

function unescapeBasicEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function inlinePlainText(nodes: MarkdownInlineNode[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
        case "codespan":
          return node.text;
        case "strong":
        case "em":
        case "del":
        case "link":
          return inlinePlainText(node.children);
        case "br":
          return " ";
        case "image":
          return node.alt ? `[图片:${node.alt}]` : "[图片]";
        case "raw-html":
          return node.raw;
      }
    })
    .join("");
}

export function parseMarkdownOffline(markdown: string): ParsedMarkdownDocument {
  const normalized = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const tokens = marked.lexer(normalized, { gfm: true, breaks: true });

  let blockCounter = 0;
  let blockedRemoteImages = 0;
  let sanitizedHtmlBlocks = 0;

  function convertInline(inlineTokens?: Token[]): MarkdownInlineNode[] {
    if (!inlineTokens || inlineTokens.length === 0) return [];
    const out: MarkdownInlineNode[] = [];

    for (const token of inlineTokens) {
      switch (token.type) {
        case "text": {
          const t = token as Tokens.Text;
          if (t.tokens && t.tokens.length > 0) {
            out.push(...convertInline(t.tokens));
          } else {
            out.push({ type: "text", text: unescapeBasicEntities(t.text) });
          }
          break;
        }
        case "escape": {
          const t = token as Tokens.Escape;
          out.push({ type: "text", text: unescapeBasicEntities(t.text) });
          break;
        }
        case "strong": {
          const t = token as Tokens.Strong;
          out.push({
            type: "strong",
            children: convertInline(t.tokens),
          });
          break;
        }
        case "em": {
          const t = token as Tokens.Em;
          out.push({
            type: "em",
            children: convertInline(t.tokens),
          });
          break;
        }
        case "del": {
          const t = token as Tokens.Del;
          out.push({
            type: "del",
            children: convertInline(t.tokens),
          });
          break;
        }
        case "codespan": {
          const t = token as Tokens.Codespan;
          out.push({ type: "codespan", text: unescapeBasicEntities(t.text) });
          break;
        }
        case "br": {
          out.push({ type: "br" });
          break;
        }
        case "link": {
          const t = token as Tokens.Link;
          out.push({
            type: "link",
            href: t.href || "",
            title: t.title,
            children:
              t.tokens && t.tokens.length > 0
                ? convertInline(t.tokens)
                : [{ type: "text", text: t.text || t.href || "" }],
          });
          break;
        }
        case "image": {
          const t = token as Tokens.Image;
          const remote = isRemoteUrl(t.href || "");
          if (remote) blockedRemoteImages += 1;
          out.push({
            type: "image",
            href: t.href || "",
            alt: t.text || "",
            isRemote: remote,
          });
          break;
        }
        case "html": {
          const t = token as Tokens.HTML;
          sanitizedHtmlBlocks += 1;
          out.push({
            type: "raw-html",
            raw: t.raw || t.text || "",
          });
          break;
        }
        default: {
          if ("raw" in token && typeof token.raw === "string") {
            out.push({ type: "text", text: token.raw });
          }
          break;
        }
      }
    }

    return out;
  }

  function convertBlocks(blockTokens: Token[], assignIndex: boolean): MarkdownBlockNode[] {
    const out: MarkdownBlockNode[] = [];

    for (const token of blockTokens) {
      if (token.type === "space") continue;

      const nextIndex = () => {
        if (!assignIndex) return 0;
        blockCounter += 1;
        return blockCounter;
      };

      switch (token.type) {
        case "heading": {
          const t = token as Tokens.Heading;
          const depth = Math.min(6, Math.max(1, t.depth)) as 1 | 2 | 3 | 4 | 5 | 6;
          const children = convertInline(t.tokens);
          const plainText = inlinePlainText(children).trim() || t.text;
          out.push({
            type: "heading",
            index: nextIndex(),
            depth,
            children,
            plainText,
          });
          break;
        }
        case "paragraph": {
          const t = token as Tokens.Paragraph;
          const children = convertInline(t.tokens);
          const plainText = inlinePlainText(children).trim() || t.text;
          out.push({
            type: "paragraph",
            index: nextIndex(),
            children,
            plainText,
          });
          break;
        }
        case "text": {
          const t = token as Tokens.Text;
          const children = t.tokens
            ? convertInline(t.tokens)
            : [{ type: "text" as const, text: unescapeBasicEntities(t.text) }];
          const plainText = inlinePlainText(children).trim() || t.text;
          out.push({
            type: "paragraph",
            index: nextIndex(),
            children,
            plainText,
          });
          break;
        }
        case "blockquote": {
          const t = token as Tokens.Blockquote;
          const inner = convertBlocks(t.tokens || [], false);
          const plainText = inner.map((b) => b.plainText).join(" ").trim() || t.text;
          out.push({
            type: "blockquote",
            index: nextIndex(),
            children: inner,
            plainText,
          });
          break;
        }
        case "list": {
          const t = token as Tokens.List;
          const items = t.items.map((item) => {
            const inlineNodes: MarkdownInlineNode[] = [];
            for (const sub of item.tokens || []) {
              if (sub.type === "text" || sub.type === "paragraph") {
                const subT = sub as Tokens.Text;
                if (subT.tokens && subT.tokens.length > 0) {
                  inlineNodes.push(...convertInline(subT.tokens));
                } else {
                  inlineNodes.push({ type: "text", text: unescapeBasicEntities(subT.text) });
                }
              } else if (sub.type === "list") {
                inlineNodes.push({ type: "text", text: ` ${sub.raw.trim()}` });
              } else if ("raw" in sub && typeof sub.raw === "string") {
                inlineNodes.push({ type: "text", text: sub.raw.trim() });
              }
            }
            const plain = inlinePlainText(inlineNodes).trim() || item.text.trim();
            return { children: inlineNodes, plainText: plain };
          });
          const plainText = items.map((i) => i.plainText).join(" / ");
          out.push({
            type: "list",
            index: nextIndex(),
            ordered: Boolean(t.ordered),
            items,
            plainText,
          });
          break;
        }
        case "code": {
          const t = token as Tokens.Code;
          out.push({
            type: "code",
            index: nextIndex(),
            lang: t.lang || undefined,
            text: t.text,
            plainText: t.text,
          });
          break;
        }
        case "table": {
          const t = token as Tokens.Table;
          const header = t.header.map((cell) => convertInline(cell.tokens));
          const rows = t.rows.map((row) => row.map((cell) => convertInline(cell.tokens)));
          const plainParts = [
            header.map(inlinePlainText).join(" | "),
            ...rows.map((r) => r.map(inlinePlainText).join(" | ")),
          ];
          out.push({
            type: "table",
            index: nextIndex(),
            header,
            rows,
            plainText: plainParts.join("\n"),
          });
          break;
        }
        case "html": {
          const t = token as Tokens.HTML;
          const raw = (t.raw || t.text || "").trim();
          if (raw) {
            sanitizedHtmlBlocks += 1;
            // Check if raw HTML contains remote <img src="http...">
            if (/<img\b[^>]*\bsrc\s*=\s*["']?\s*(https?:|\/\/)/i.test(raw)) {
              blockedRemoteImages += 1;
            }
            out.push({
              type: "raw-html",
              index: nextIndex(),
              raw,
              plainText: raw,
            });
          }
          break;
        }
        case "hr": {
          out.push({
            type: "hr",
            index: nextIndex(),
            plainText: "",
          });
          break;
        }
        default: {
          if ("raw" in token && typeof token.raw === "string" && token.raw.trim()) {
            const raw = token.raw.trim();
            out.push({
              type: "paragraph",
              index: nextIndex(),
              children: [{ type: "text", text: raw }],
              plainText: raw,
            });
          }
          break;
        }
      }
    }

    return out;
  }

  const blocks = convertBlocks(tokens, true);
  return {
    blocks,
    blockedRemoteImages,
    sanitizedHtmlBlocks,
  };
}
