import React from "react";
import type { SearchProgress } from "../search/searchEngine";
import type { SearchHit, SearchSummary } from "../types";
import { IconAlert, IconClose, IconSearch } from "./Icons";

interface SearchPanelProps {
  query: string;
  onQueryChange: (next: string) => void;
  scope: "all" | "current";
  currentFilePath: string | null;
  onScopeChange: (scope: "all" | "current") => void;
  isSearching: boolean;
  progress: SearchProgress | null;
  summary: SearchSummary | null;
  errorMessage: string | null;
  onSelectHit: (hit: SearchHit) => void;
  onOpenNoticePath: (path: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}

export const SearchPanel: React.FC<SearchPanelProps> = ({
  query,
  onQueryChange,
  scope,
  currentFilePath,
  onScopeChange,
  isSearching,
  progress,
  summary,
  errorMessage,
  onSelectHit,
  onOpenNoticePath,
  inputRef,
}) => {
  const trimmed = query.trim();

  return (
    <div className="mat-search-panel">
      <div className="mat-search-controls">
        <div className="mat-search-input-wrap">
          <IconSearch size={14} className="mat-search-icon" />
          <input
            ref={inputRef}
            type="text"
            className="mat-search-input"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="检索人物、设定、旧稿或 PDF 文字…"
            aria-label="搜索素材文字"
          />
          {query && (
            <button
              type="button"
              className="mat-icon-btn mat-search-clear"
              aria-label="清空搜索"
              onClick={() => onQueryChange("")}
            >
              <IconClose size={13} />
            </button>
          )}
        </div>

        <div className="mat-search-scope-row">
          <button
            type="button"
            className={`mat-chip ${scope === "all" ? "is-active" : ""}`}
            onClick={() => onScopeChange("all")}
          >
            全部素材
          </button>
          <button
            type="button"
            className={`mat-chip ${scope === "current" ? "is-active" : ""}`}
            disabled={!currentFilePath}
            title={
              currentFilePath
                ? `仅在 ${currentFilePath} 中检索`
                : "请先打开一个素材文件"
            }
            onClick={() => onScopeChange("current")}
          >
            当前文件
          </button>
        </div>
      </div>

      <div className="mat-search-body">
        {isSearching && (
          <div className="mat-search-status" role="status">
            正在检索素材
            {progress && progress.total > 0
              ? `（${progress.scanned}/${progress.total}）`
              : "…"}
          </div>
        )}

        {errorMessage && (
          <div className="mat-inline-alert mat-inline-alert-error" role="alert">
            <IconAlert size={14} />
            <span>{errorMessage}</span>
          </div>
        )}

        {!trimmed && !isSearching && (
          <div className="mat-search-placeholder">
            输入关键词即可在 TXT、Markdown、DOCX 与文本 PDF 中检索，点击结果可直接跳至对应段落或页码。
          </div>
        )}

        {trimmed && !isSearching && summary && (
          <>
            <div className="mat-search-meta">
              共找到 <strong>{summary.hits.length}</strong> 处命中
              <span>（已检索 {summary.totalFilesScanned} 个文件）</span>
            </div>

            {summary.hits.length === 0 && (
              <div className="mat-search-empty">
                未找到包含「{summary.query}」的文字内容。
              </div>
            )}

            {summary.hits.length > 0 && (
              <ul className="mat-hit-list" aria-label="搜索结果">
                {summary.hits.map((hit) => (
                  <li key={hit.id} className="mat-hit-item">
                    <button
                      type="button"
                      className="mat-hit-card"
                      onClick={() => onSelectHit(hit)}
                    >
                      <div className="mat-hit-head">
                        <span className="mat-hit-path" title={hit.path}>
                          {hit.path}
                        </span>
                        <span className="mat-hit-loc">{hit.locationLabel}</span>
                      </div>
                      <div className="mat-hit-snippet">
                        <span>{hit.before}</span>
                        <mark className="mat-mark">{hit.match}</mark>
                        <span>{hit.after}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {summary.notices.length > 0 && (
              <div className="mat-search-notices">
                <div className="mat-search-notices-title">检索说明</div>
                {summary.notices.map((notice) => (
                  <div
                    key={`${notice.kind}:${notice.path}`}
                    className={`mat-notice-card mat-notice-${notice.kind}`}
                  >
                    <button
                      type="button"
                      className="mat-notice-path"
                      title={notice.path}
                      onClick={() => onOpenNoticePath(notice.path)}
                    >
                      {notice.path}
                    </button>
                    <div className="mat-notice-msg">{notice.message}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
