import React, { useEffect, useMemo, useRef } from "react";
import { decodeDocxBytes, DocxDecodeError } from "../decoders/docx";
import {
  parseMarkdownOffline,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
} from "../decoders/markdown";
import {
  decodeTextBytes,
  ENCODING_LABELS,
  ENCODING_OPTIONS,
} from "../decoders/text";
import type {
  DocxRun,
  JumpTarget,
  MaterialErrorInfo,
  MaterialFormat,
  TextEncodingChoice,
} from "../types";
import { detectFormat, getFileName } from "../utils/path";
import {
  IconAlert,
  IconArrowLeft,
  IconClose,
  IconPin,
  IconRefresh,
  IconReturn,
} from "./Icons";
import { PdfPreview } from "./PdfPreview";

export interface LoadedMaterialDoc {
  path: string;
  status: "loading" | "ready" | "error";
  bytes?: Uint8Array;
  error?: MaterialErrorInfo;
}

interface DocumentPreviewProps {
  doc: LoadedMaterialDoc;
  encodingChoice: TextEncodingChoice;
  onEncodingChange: (path: string, choice: TextEncodingChoice) => void;
  isPinned: boolean;
  onTogglePin: () => void;
  onClose?: () => void;
  onBackToList?: () => void;
  onRetry: () => void;
  onRefreshTree: () => void;
  onReturnToEditor?: () => void;
  jumpTarget?: JumpTarget | null;
  slotLabel?: string;
}

function highlightQueryText(text: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return text;

  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let keyIdx = 0;

  while (cursor < text.length) {
    const found = lower.indexOf(qLower, cursor);
    if (found === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (found > cursor) {
      parts.push(text.slice(cursor, found));
    }
    parts.push(
      <mark key={`hl-${keyIdx++}`} className="mat-mark">
        {text.slice(found, found + q.length)}
      </mark>
    );
    cursor = found + q.length;
  }

  return parts.length > 0 ? parts : text;
}

function renderMarkdownInline(
  nodes: MarkdownInlineNode[],
  query?: string,
  keyPrefix = "in"
): React.ReactNode {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case "text":
        return <React.Fragment key={key}>{highlightQueryText(node.text, query)}</React.Fragment>;
      case "strong":
        return <strong key={key}>{renderMarkdownInline(node.children, query, key)}</strong>;
      case "em":
        return <em key={key}>{renderMarkdownInline(node.children, query, key)}</em>;
      case "del":
        return <del key={key}>{renderMarkdownInline(node.children, query, key)}</del>;
      case "codespan":
        return (
          <code key={key} className="mat-md-code-inline">
            {highlightQueryText(node.text, query)}
          </code>
        );
      case "br":
        return <br key={key} />;
      case "link":
        return (
          <span
            key={key}
            className="mat-md-link-offline"
            title={node.href ? `离线只读链接（未打开）：${node.href}` : "离线只读链接"}
          >
            {renderMarkdownInline(node.children, query, key)}
          </span>
        );
      case "image":
        return (
          <span
            key={key}
            className="mat-offline-media-pill"
            title={node.href}
            data-offline-image={node.isRemote ? "remote-blocked" : "local-placeholder"}
          >
            {node.isRemote
              ? `[离线模式已屏蔽远程图片${node.alt ? `：${node.alt}` : ""}]`
              : `[图片${node.alt ? `：${node.alt}` : ""}（只读文本预览）]`}
          </span>
        );
      case "raw-html":
        return (
          <code
            key={key}
            className="mat-md-raw-html-inline"
            title="离线只读：原始 HTML 已按纯文本展示，不会执行"
          >
            {node.raw}
          </code>
        );
    }
  });
}

function renderMarkdownBlock(
  block: MarkdownBlockNode,
  jumpedIndex: number | null,
  jumpQuery?: string
): React.ReactNode {
  const isJumped = jumpedIndex !== null && block.index === jumpedIndex;
  const activeQuery = isJumped ? jumpQuery : undefined;
  const commonProps =
    block.index > 0
      ? {
          "data-paragraph-index": block.index,
          className: `mat-block ${isJumped ? "is-jumped" : ""}`,
        }
      : { className: "mat-block-nested" };

  switch (block.type) {
    case "heading": {
      const Tag = `h${block.depth}` as keyof React.JSX.IntrinsicElements;
      return (
        <Tag
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-md-h mat-md-h${block.depth} ${commonProps.className}`}
        >
          {renderMarkdownInline(block.children, activeQuery, `h-${block.index}`)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={`b-${block.index}`} {...commonProps} className={`mat-md-p ${commonProps.className}`}>
          {renderMarkdownInline(block.children, activeQuery, `p-${block.index}`)}
        </p>
      );
    case "blockquote":
      return (
        <blockquote
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-md-quote ${commonProps.className}`}
        >
          {block.children.map((child, idx) => (
            <React.Fragment key={`q-${block.index}-${idx}`}>
              {renderMarkdownBlock(child, isJumped ? child.index : null, activeQuery)}
            </React.Fragment>
          ))}
        </blockquote>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-md-list ${commonProps.className}`}
        >
          {block.items.map((item, idx) => (
            <li key={`li-${block.index}-${idx}`}>
              {renderMarkdownInline(item.children, activeQuery, `li-${block.index}-${idx}`)}
            </li>
          ))}
        </ListTag>
      );
    }
    case "code":
      return (
        <pre
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-md-pre ${commonProps.className}`}
        >
          <code>{highlightQueryText(block.text, activeQuery)}</code>
        </pre>
      );
    case "table":
      return (
        <div
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-table-wrap ${commonProps.className}`}
        >
          <table className="mat-table">
            <thead>
              <tr>
                {block.header.map((cell, ci) => (
                  <th key={`th-${ci}`}>
                    {renderMarkdownInline(cell, activeQuery, `th-${block.index}-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={`tr-${ri}`}>
                  {row.map((cell, ci) => (
                    <td key={`td-${ci}`}>
                      {renderMarkdownInline(cell, activeQuery, `td-${block.index}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "raw-html":
      return (
        <div
          key={`b-${block.index}`}
          {...commonProps}
          className={`mat-raw-html-box ${commonProps.className}`}
          data-sanitized-html="true"
        >
          <div className="mat-raw-html-label">离线只读 · 原始 HTML（已禁止执行）</div>
          <pre className="mat-raw-html-code">{block.raw}</pre>
        </div>
      );
    case "hr":
      return <hr key={`b-${block.index}`} className="mat-md-hr" />;
  }
}

function renderDocxRuns(runs: DocxRun[], query?: string): React.ReactNode {
  return runs.map((run, idx) => {
    let content: React.ReactNode = highlightQueryText(run.text, query);
    if (run.bold) content = <strong>{content}</strong>;
    if (run.italic) content = <em>{content}</em>;
    if (run.underline) content = <u>{content}</u>;
    if (run.strike) content = <del>{content}</del>;
    return <React.Fragment key={`r-${idx}`}>{content}</React.Fragment>;
  });
}

const FORMAT_LABELS: Record<MaterialFormat, string> = {
  txt: "TXT",
  md: "Markdown",
  docx: "DOCX",
  pdf: "PDF",
  unsupported: "未支持格式",
};

export const DocumentPreview: React.FC<DocumentPreviewProps> = ({
  doc,
  encodingChoice,
  onEncodingChange,
  isPinned,
  onTogglePin,
  onClose,
  onBackToList,
  onRetry,
  onRefreshTree,
  onReturnToEditor,
  jumpTarget,
  slotLabel,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const format = detectFormat(doc.path);
  const fileName = getFileName(doc.path);

  const jumpedParagraphIndex =
    jumpTarget && jumpTarget.kind === "paragraph" ? jumpTarget.paragraphIndex : null;
  const jumpQuery = jumpTarget?.query;

  // Decode TXT / MD
  const decodedText = useMemo(() => {
    if (doc.status !== "ready" || !doc.bytes) return null;
    if (format !== "txt" && format !== "md") return null;
    return decodeTextBytes(doc.bytes, encodingChoice);
  }, [doc.status, doc.bytes, format, encodingChoice]);

  // Parse Markdown AST offline
  const parsedMarkdown = useMemo(() => {
    if (format !== "md" || !decodedText) return null;
    return parseMarkdownOffline(decodedText.text);
  }, [format, decodedText]);

  // Decode DOCX offline
  const decodedDocx = useMemo(() => {
    if (doc.status !== "ready" || !doc.bytes || format !== "docx") return null;
    try {
      return { ok: true as const, data: decodeDocxBytes(doc.bytes) };
    } catch (err) {
      const msg =
        err instanceof DocxDecodeError
          ? err.message
          : err instanceof Error
            ? `DOCX 解析失败：${err.message}`
            : "DOCX 文件已损坏或无法解析。";
      return {
        ok: false as const,
        error: {
          code: "corrupt_docx" as const,
          title: "DOCX 文件损坏或无法解析",
          message: msg,
        },
      };
    }
  }, [doc.status, doc.bytes, format]);

  // Scroll to target paragraph on search jump
  useEffect(() => {
    if (
      jumpedParagraphIndex === null ||
      doc.status !== "ready" ||
      format === "pdf" ||
      !scrollContainerRef.current
    ) {
      return;
    }

    const container = scrollContainerRef.current;
    const target = container.querySelector(
      `[data-paragraph-index="${jumpedParagraphIndex}"]`
    ) as HTMLElement | null;

    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [jumpedParagraphIndex, jumpTarget?.nonce, doc.status, doc.path, format]);

  const showEncodingBar =
    doc.status === "ready" && (format === "txt" || format === "md") && decodedText;

  return (
    <section
      className={`mat-preview ${isPinned ? "is-pinned-pane" : ""}`}
      aria-label={`素材预览：${fileName}`}
    >
      <header className="mat-preview-header">
        <div className="mat-preview-title-group">
          {onBackToList && (
            <button
              type="button"
              className="mat-icon-btn mat-back-btn"
              title="返回列表"
              aria-label="返回列表"
              onClick={onBackToList}
            >
              <IconArrowLeft size={14} />
            </button>
          )}
          <div className="mat-preview-meta">
            <div className="mat-preview-name-row">
              {slotLabel && <span className="mat-slot-pill">{slotLabel}</span>}
              <h3 className="mat-preview-name" title={fileName}>
                {fileName}
              </h3>
              <span className={`mat-format-badge mat-format-${format}`}>
                {FORMAT_LABELS[format]}
              </span>
            </div>
            <div className="mat-preview-path" title={doc.path}>
              {doc.path}
            </div>
          </div>
        </div>

        <div className="mat-preview-actions">
          <button
            type="button"
            className={`mat-btn mat-btn-xs ${isPinned ? "mat-btn-accent" : "mat-btn-ghost"}`}
            title={isPinned ? "取消固定此资料" : "固定当前资料，浏览目录或写作时保持显示"}
            aria-pressed={isPinned}
            onClick={onTogglePin}
          >
            <IconPin size={13} filled={isPinned} />
            <span>{isPinned ? "已固定" : "固定"}</span>
          </button>

          {onReturnToEditor && (
            <button
              type="button"
              className="mat-btn mat-btn-ghost mat-btn-xs"
              title="返回正文并恢复原输入位置"
              onClick={onReturnToEditor}
            >
              <IconReturn size={13} />
              <span>回正文</span>
            </button>
          )}

          {onClose && (
            <button
              type="button"
              className="mat-icon-btn"
              title="关闭预览并返回正文"
              aria-label="关闭预览"
              onClick={onClose}
            >
              <IconClose size={14} />
            </button>
          )}
        </div>
      </header>

      {showEncodingBar && (
        <div className="mat-encoding-bar">
          <label className="mat-encoding-label">
            <span>编码</span>
            <select
              className="mat-select"
              aria-label="文本编码"
              value={encodingChoice}
              onChange={(e) =>
                onEncodingChange(doc.path, e.target.value as TextEncodingChoice)
              }
            >
              {ENCODING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <span className="mat-encoding-status">
            当前：{ENCODING_LABELS[decodedText.encoding]}
            {decodedText.bomDetected ? " (BOM)" : ""}
            {decodedText.usedFallback ? " · 自动回退" : ""}
          </span>
        </div>
      )}

      <div className="mat-preview-body" ref={scrollContainerRef}>
        {doc.status === "loading" && (
          <div className="mat-preview-loading">正在读取素材文件…</div>
        )}

        {doc.status === "error" && (
          <div className="mat-error-card" role="alert">
            <div className="mat-error-title">
              <IconAlert size={16} />
              <span>{doc.error?.title || "无法读取文件"}</span>
            </div>
            <p className="mat-error-message">
              {doc.error?.message || "读取该素材时发生错误。"}
            </p>
            {doc.error?.detail && (
              <div className="mat-error-detail">{doc.error.detail}</div>
            )}
            <div className="mat-error-actions">
              <button
                type="button"
                className="mat-btn mat-btn-ghost mat-btn-xs"
                onClick={onRetry}
              >
                <IconRefresh size={12} />
                <span>重试读取</span>
              </button>
              <button
                type="button"
                className="mat-btn mat-btn-ghost mat-btn-xs"
                onClick={onRefreshTree}
              >
                刷新目录
              </button>
            </div>
          </div>
        )}

        {doc.status === "ready" && format === "unsupported" && (
          <div className="mat-error-card" role="status">
            <div className="mat-error-title">
              <IconAlert size={16} />
              <span>暂不支持在线预览此格式</span>
            </div>
            <p className="mat-error-message">
              素材参考栏支持只读预览 TXT、Markdown (.md)、Word (.docx) 和 PDF (.pdf)。
            </p>
          </div>
        )}

        {doc.status === "ready" && format === "txt" && decodedText && (
          <article className="mat-prose mat-prose-txt">
            {decodedText.paragraphs.length === 0 ? (
              <div className="mat-empty-doc">（空文本文件）</div>
            ) : (
              decodedText.paragraphs.map((p) => {
                const isJumped = jumpedParagraphIndex === p.index;
                return (
                  <p
                    key={p.index}
                    data-paragraph-index={p.index}
                    className={`mat-txt-p mat-block ${isJumped ? "is-jumped" : ""}`}
                  >
                    {highlightQueryText(p.text, isJumped ? jumpQuery : undefined)}
                  </p>
                );
              })
            )}
          </article>
        )}

        {doc.status === "ready" && format === "md" && parsedMarkdown && (
          <article className="mat-prose mat-prose-md">
            {(parsedMarkdown.blockedRemoteImages > 0 ||
              parsedMarkdown.sanitizedHtmlBlocks > 0) && (
              <div className="mat-info-banner" role="status">
                离线只读保护：
                {parsedMarkdown.sanitizedHtmlBlocks > 0
                  ? `原始 HTML 已按纯文本安全展示（${parsedMarkdown.sanitizedHtmlBlocks} 处）`
                  : ""}
                {parsedMarkdown.sanitizedHtmlBlocks > 0 &&
                parsedMarkdown.blockedRemoteImages > 0
                  ? "；"
                  : ""}
                {parsedMarkdown.blockedRemoteImages > 0
                  ? `已拦截远程图片请求（${parsedMarkdown.blockedRemoteImages} 处）`
                  : ""}
              </div>
            )}
            {parsedMarkdown.blocks.length === 0 ? (
              <div className="mat-empty-doc">（空 Markdown 文档）</div>
            ) : (
              parsedMarkdown.blocks.map((block) =>
                renderMarkdownBlock(block, jumpedParagraphIndex, jumpQuery)
              )
            )}
          </article>
        )}

        {doc.status === "ready" && format === "docx" && decodedDocx && (
          <>
            {!decodedDocx.ok ? (
              <div className="mat-error-card" role="alert">
                <div className="mat-error-title">
                  <IconAlert size={16} />
                  <span>{decodedDocx.error.title}</span>
                </div>
                <p className="mat-error-message">{decodedDocx.error.message}</p>
              </div>
            ) : (
              <article className="mat-prose mat-prose-docx">
                {decodedDocx.data.skippedRemoteImages > 0 && (
                  <div className="mat-info-banner" role="status">
                    离线只读保护：已屏蔽文档内 {decodedDocx.data.skippedRemoteImages} 处远程图片引用。
                  </div>
                )}
                {decodedDocx.data.blocks.length === 0 ? (
                  <div className="mat-empty-doc">（DOCX 中未包含可显示的文字段落）</div>
                ) : (
                  decodedDocx.data.blocks.map((block) => {
                    const isJumped = jumpedParagraphIndex === block.index;
                    const activeQ = isJumped ? jumpQuery : undefined;
                    if (block.type === "heading") {
                      const Tag = `h${block.level}` as keyof React.JSX.IntrinsicElements;
                      return (
                        <Tag
                          key={block.index}
                          data-paragraph-index={block.index}
                          className={`mat-md-h mat-md-h${block.level} mat-block ${
                            isJumped ? "is-jumped" : ""
                          }`}
                        >
                          {renderDocxRuns(block.runs, activeQ)}
                        </Tag>
                      );
                    }
                    if (block.type === "table") {
                      return (
                        <div
                          key={block.index}
                          data-paragraph-index={block.index}
                          className={`mat-table-wrap mat-block ${isJumped ? "is-jumped" : ""}`}
                        >
                          <table className="mat-table">
                            <tbody>
                              {block.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci}>{highlightQueryText(cell, activeQ)}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    return (
                      <p
                        key={block.index}
                        data-paragraph-index={block.index}
                        className={`mat-docx-p mat-block ${isJumped ? "is-jumped" : ""}`}
                      >
                        {block.runs.length > 0 && renderDocxRuns(block.runs, activeQ)}
                        {block.hasRemoteImageNotice && (
                          <span className="mat-offline-media-pill">
                            [离线模式已屏蔽文档内远程图片]
                          </span>
                        )}
                      </p>
                    );
                  })
                )}
              </article>
            )}
          </>
        )}

        {doc.status === "ready" && format === "pdf" && doc.bytes && (
          <PdfPreview
            bytes={doc.bytes}
            filePath={doc.path}
            jumpTarget={jumpTarget}
          />
        )}
      </div>
    </section>
  );
};
