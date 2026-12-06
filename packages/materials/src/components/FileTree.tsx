import React from "react";
import type { MaterialEntry, MaterialErrorInfo } from "../types";
import { detectFormat } from "../utils/path";
import {
  IconAlert,
  IconChevron,
  IconFile,
  IconFolder,
  IconFolderOpen,
  IconPin,
} from "./Icons";

export interface DirectoryState {
  status: "idle" | "loading" | "loaded" | "error";
  entries: MaterialEntry[];
  error?: MaterialErrorInfo;
}

interface FileTreeProps {
  directories: ReadonlyMap<string, DirectoryState>;
  expandedDirs: ReadonlySet<string>;
  selectedPath: string | null;
  pinnedPath: string | null;
  onToggleDir: (dirPath: string) => void;
  onRetryDir: (dirPath: string) => void;
  onSelectFile: (entry: MaterialEntry) => void;
}

const FORMAT_TAG: Record<string, string> = {
  txt: "TXT",
  md: "MD",
  docx: "DOCX",
  pdf: "PDF",
};

export const FileTree: React.FC<FileTreeProps> = ({
  directories,
  expandedDirs,
  selectedPath,
  pinnedPath,
  onToggleDir,
  onRetryDir,
  onSelectFile,
}) => {
  const rootState = directories.get("");

  const renderDirChildren = (dirPath: string, depth: number): React.ReactNode => {
    const state = directories.get(dirPath);
    if (!state || state.status === "loading") {
      return (
        <div
          className="mat-tree-status"
          style={{ paddingLeft: `${12 + depth * 14}px` }}
        >
          正在加载目录…
        </div>
      );
    }

    if (state.status === "error") {
      return (
        <div
          className="mat-tree-error"
          style={{ marginLeft: `${10 + depth * 12}px` }}
          role="alert"
        >
          <div className="mat-tree-error-head">
            <IconAlert size={14} />
            <span>{state.error?.title || "目录读取失败"}</span>
          </div>
          <p className="mat-tree-error-msg">
            {state.error?.message || "无法读取该目录"}
          </p>
          <button
            type="button"
            className="mat-btn mat-btn-ghost mat-btn-xs"
            onClick={() => onRetryDir(dirPath)}
          >
            重试
          </button>
        </div>
      );
    }

    if (state.entries.length === 0) {
      return (
        <div
          className="mat-tree-empty"
          style={{ paddingLeft: `${12 + depth * 14}px` }}
        >
          {dirPath === "" ? "当前作品目录下暂无素材文件" : "空文件夹"}
        </div>
      );
    }

    return (
      <ul className="mat-tree-list" role={depth === 0 ? "tree" : "group"}>
        {state.entries.map((entry) => {
          if (entry.kind === "directory") {
            const isOpen = expandedDirs.has(entry.path);
            return (
              <li
                key={`dir:${entry.path}`}
                className="mat-tree-item"
                role="treeitem"
                aria-expanded={isOpen}
              >
                <button
                  type="button"
                  className="mat-tree-row mat-tree-row-dir"
                  style={{ paddingLeft: `${8 + depth * 14}px` }}
                  title={entry.path}
                  onClick={() => onToggleDir(entry.path)}
                >
                  <span className="mat-tree-chevron">
                    <IconChevron open={isOpen} />
                  </span>
                  <span className="mat-tree-icon mat-tree-icon-dir">
                    {isOpen ? <IconFolderOpen /> : <IconFolder />}
                  </span>
                  <span className="mat-tree-label">{entry.name}</span>
                </button>
                {isOpen && renderDirChildren(entry.path, depth + 1)}
              </li>
            );
          }

          const format = detectFormat(entry.path);
          const tag = FORMAT_TAG[format];
          const isSelected = selectedPath === entry.path;
          const isPinned = pinnedPath === entry.path;

          return (
            <li
              key={`file:${entry.path}`}
              className="mat-tree-item"
              role="treeitem"
              aria-selected={isSelected}
            >
              <button
                type="button"
                className={[
                  "mat-tree-row",
                  "mat-tree-row-file",
                  isSelected ? "is-selected" : "",
                  isPinned ? "is-pinned" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{ paddingLeft: `${22 + depth * 14}px` }}
                title={entry.path}
                data-material-path={entry.path}
                onClick={() => onSelectFile(entry)}
              >
                <span className="mat-tree-icon">
                  <IconFile />
                </span>
                <span className="mat-tree-label">{entry.name}</span>
                {isPinned && (
                  <span className="mat-tree-pin-dot" title="已固定预览">
                    <IconPin size={12} filled />
                  </span>
                )}
                {tag && (
                  <span className={`mat-format-badge mat-format-${format}`}>
                    {tag}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="mat-tree-container" aria-label="素材目录">
      {!rootState ? (
        <div className="mat-tree-status">正在读取素材目录…</div>
      ) : (
        renderDirChildren("", 0)
      )}
    </div>
  );
};
