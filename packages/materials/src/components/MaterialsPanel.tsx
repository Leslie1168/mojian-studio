import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  isAbortError,
  MaterialSearchIndex,
  type SearchProgress,
} from "../search/searchEngine";
import type {
  JumpTarget,
  MaterialEntry,
  MaterialsPanelProps,
  SearchHit,
  SearchSummary,
  TextEncodingChoice,
} from "../types";
import { classifySourceError } from "../utils/errors";
import { normalizeAndFilterEntries, normalizePath } from "../utils/path";
import { DocumentPreview, type LoadedMaterialDoc } from "./DocumentPreview";
import { FileTree, type DirectoryState } from "./FileTree";
import { IconFolder, IconRefresh, IconReturn, IconSearch } from "./Icons";
import { SearchPanel } from "./SearchPanel";

type NavTab = "tree" | "search";

export const MaterialsPanel: React.FC<MaterialsPanelProps> = ({
  workspaceKey,
  source,
  onReturnToEditor,
}) => {
  const [navTab, setNavTab] = useState<NavTab>("tree");
  const [narrowShowPreview, setNarrowShowPreview] = useState(false);

  // Lazy directory tree state
  const [directories, setDirectories] = useState<Map<string, DirectoryState>>(
    () => new Map()
  );
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());

  // Preview state (active preview + independent persistent pinned preview)
  const [activeDoc, setActiveDoc] = useState<LoadedMaterialDoc | null>(null);
  const [activeJump, setActiveJump] = useState<JumpTarget | null>(null);
  const [pinnedDoc, setPinnedDoc] = useState<LoadedMaterialDoc | null>(null);
  const [pinnedJump, setPinnedJump] = useState<JumpTarget | null>(null);

  // Per-file manual encoding overrides (e.g., GB18030 / UTF-16)
  const [encodingOverrides, setEncodingOverrides] = useState<
    Map<string, TextEncodingChoice>
  >(() => new Map());

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState<"all" | "current">("all");
  const [isSearching, setIsSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<SearchProgress | null>(null);
  const [searchSummary, setSearchSummary] = useState<SearchSummary | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Concurrency & staleness guards
  const workspaceEpochRef = useRef(0);
  const dirSeqMapRef = useRef<Map<string, number>>(new Map());
  const activeReadSeqRef = useRef(0);
  const pinnedReadSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const jumpNonceRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchIndexRef = useRef<MaterialSearchIndex>(new MaterialSearchIndex(source));
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const encodingOverridesRef = useRef(encodingOverrides);
  encodingOverridesRef.current = encodingOverrides;

  const pinnedPath = pinnedDoc?.path ?? null;
  const activePath = activeDoc?.path ?? null;
  const currentSearchTargetPath = activePath ?? pinnedPath;

  const loadDirectory = useCallback(
    async (rawDirPath: string) => {
      const dirPath = normalizePath(rawDirPath);
      const epoch = workspaceEpochRef.current;
      const nextSeq = (dirSeqMapRef.current.get(dirPath) ?? 0) + 1;
      dirSeqMapRef.current.set(dirPath, nextSeq);

      setDirectories((prev) => {
        const next = new Map(prev);
        next.set(dirPath, {
          status: "loading",
          entries: prev.get(dirPath)?.entries ?? [],
        });
        return next;
      });

      try {
        const rawEntries = await source.list(dirPath);
        if (
          workspaceEpochRef.current !== epoch ||
          dirSeqMapRef.current.get(dirPath) !== nextSeq
        ) {
          return;
        }
        const entries = normalizeAndFilterEntries(rawEntries);
        setDirectories((prev) => {
          const next = new Map(prev);
          next.set(dirPath, { status: "loaded", entries });
          return next;
        });
      } catch (err) {
        if (
          workspaceEpochRef.current !== epoch ||
          dirSeqMapRef.current.get(dirPath) !== nextSeq
        ) {
          return;
        }
        const error = classifySourceError(err, "list", dirPath || "根目录");
        setDirectories((prev) => {
          const next = new Map(prev);
          next.set(dirPath, { status: "error", entries: [], error });
          return next;
        });
      }
    },
    [source]
  );

  // Full reset when workspaceKey or source changes
  useEffect(() => {
    workspaceEpochRef.current += 1;
    dirSeqMapRef.current.clear();
    activeReadSeqRef.current += 1;
    pinnedReadSeqRef.current += 1;
    searchSeqRef.current += 1;

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }

    searchIndexRef.current = new MaterialSearchIndex(source);

    setDirectories(new Map());
    setExpandedDirs(new Set());
    setActiveDoc(null);
    setActiveJump(null);
    setPinnedDoc(null);
    setPinnedJump(null);
    setEncodingOverrides(new Map());
    setSearchQuery("");
    setSearchScope("all");
    setIsSearching(false);
    setSearchProgress(null);
    setSearchSummary(null);
    setSearchError(null);
    setNarrowShowPreview(false);

    void loadDirectory("");

    return () => {
      workspaceEpochRef.current += 1;
      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
        searchAbortRef.current = null;
      }
    };
  }, [workspaceKey, source, loadDirectory]);

  const readFileIntoActive = useCallback(
    async (rawPath: string, jump?: JumpTarget | null) => {
      const path = normalizePath(rawPath);
      if (!path) return;

      // If this file is already pinned, jump/focus inside the pinned slot instead of duplicating it
      if (pinnedDoc && pinnedDoc.path === path) {
        if (jump) {
          setPinnedJump(jump);
        }
        return;
      }

      const epoch = workspaceEpochRef.current;
      const seq = activeReadSeqRef.current + 1;
      activeReadSeqRef.current = seq;

      setActiveDoc({ path, status: "loading" });
      setActiveJump(jump ?? null);
      setNarrowShowPreview(true);

      try {
        const bytes = await source.read(path);
        if (
          workspaceEpochRef.current !== epoch ||
          activeReadSeqRef.current !== seq
        ) {
          return;
        }
        setActiveDoc({ path, status: "ready", bytes });
      } catch (err) {
        if (
          workspaceEpochRef.current !== epoch ||
          activeReadSeqRef.current !== seq
        ) {
          return;
        }
        const error = classifySourceError(err, "read", path);
        setActiveDoc({ path, status: "error", error });
      }
    },
    [source, pinnedDoc]
  );

  const reloadPinnedDoc = useCallback(async () => {
    if (!pinnedDoc) return;
    const path = pinnedDoc.path;
    const epoch = workspaceEpochRef.current;
    const seq = pinnedReadSeqRef.current + 1;
    pinnedReadSeqRef.current = seq;

    setPinnedDoc({ path, status: "loading" });

    try {
      const bytes = await source.read(path);
      if (
        workspaceEpochRef.current !== epoch ||
        pinnedReadSeqRef.current !== seq
      ) {
        return;
      }
      setPinnedDoc({ path, status: "ready", bytes });
    } catch (err) {
      if (
        workspaceEpochRef.current !== epoch ||
        pinnedReadSeqRef.current !== seq
      ) {
        return;
      }
      const error = classifySourceError(err, "read", path);
      setPinnedDoc({ path, status: "error", error });
    }
  }, [source, pinnedDoc]);

  const handleToggleDir = useCallback(
    (dirPath: string) => {
      const norm = normalizePath(dirPath);
      setExpandedDirs((prev) => {
        const next = new Set(prev);
        if (next.has(norm)) {
          next.delete(norm);
        } else {
          next.add(norm);
          const existing = directories.get(norm);
          if (!existing || existing.status === "idle" || existing.status === "error") {
            void loadDirectory(norm);
          }
        }
        return next;
      });
    },
    [directories, loadDirectory]
  );

  const handleRefreshWorkspace = useCallback(() => {
    searchIndexRef.current.invalidateAll();
    const dirsToReload = ["", ...Array.from(expandedDirs)];
    for (const dir of dirsToReload) {
      void loadDirectory(dir);
    }
  }, [expandedDirs, loadDirectory]);

  const handleSelectFile = useCallback(
    (entry: MaterialEntry) => {
      void readFileIntoActive(entry.path, null);
    },
    [readFileIntoActive]
  );

  const handleEncodingChange = useCallback(
    (path: string, choice: TextEncodingChoice) => {
      const norm = normalizePath(path);
      setEncodingOverrides((prev) => {
        const next = new Map(prev);
        next.set(norm, choice);
        return next;
      });
      searchIndexRef.current.invalidateFile(norm);
    },
    []
  );

  const handlePinActive = useCallback(() => {
    if (!activeDoc) return;
    setPinnedDoc(activeDoc);
    setPinnedJump(activeJump);
    setActiveDoc(null);
    setActiveJump(null);
    setNarrowShowPreview(false);
  }, [activeDoc, activeJump]);

  const handleUnpin = useCallback(() => {
    if (!pinnedDoc) return;
    const formerPinned = pinnedDoc;
    const formerJump = pinnedJump;
    setPinnedDoc(null);
    setPinnedJump(null);
    if (!activeDoc) {
      setActiveDoc(formerPinned);
      setActiveJump(formerJump);
      setNarrowShowPreview(true);
    }
  }, [pinnedDoc, pinnedJump, activeDoc]);

  const handleClosePreviewAndReturn = useCallback(() => {
    activeReadSeqRef.current += 1;
    setActiveDoc(null);
    setActiveJump(null);
    setNarrowShowPreview(false);
    onReturnToEditor();
  }, [onReturnToEditor]);

  const handleClosePinnedAndReturn = useCallback(() => {
    pinnedReadSeqRef.current += 1;
    setPinnedDoc(null);
    setPinnedJump(null);
    onReturnToEditor();
  }, [onReturnToEditor]);

  // Debounced search execution with full stale-result rejection
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const effectiveScopePath =
      searchScope === "current" ? currentSearchTargetPath : null;

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }

    if (!trimmed) {
      searchSeqRef.current += 1;
      setIsSearching(false);
      setSearchProgress(null);
      setSearchSummary(null);
      setSearchError(null);
      return;
    }

    const epoch = workspaceEpochRef.current;
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;

    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsSearching(true);
    setSearchError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const result = await searchIndexRef.current.search(trimmed, {
            signal: controller.signal,
            encodingOverrides: encodingOverridesRef.current,
            scopePath: effectiveScopePath,
            onProgress: (prog) => {
              if (
                workspaceEpochRef.current === epoch &&
                searchSeqRef.current === seq
              ) {
                setSearchProgress(prog);
              }
            },
          });

          if (
            workspaceEpochRef.current !== epoch ||
            searchSeqRef.current !== seq
          ) {
            return;
          }
          setSearchSummary(result);
          setIsSearching(false);
          setSearchProgress(null);
        } catch (err) {
          if (isAbortError(err)) return;
          if (
            workspaceEpochRef.current !== epoch ||
            searchSeqRef.current !== seq
          ) {
            return;
          }
          setSearchError(
            err instanceof Error ? `搜索失败：${err.message}` : "搜索时发生错误"
          );
          setIsSearching(false);
          setSearchProgress(null);
        }
      })();
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, searchScope, currentSearchTargetPath, workspaceKey, source, encodingOverrides]);

  const handleSelectHit = useCallback(
    (hit: SearchHit) => {
      jumpNonceRef.current += 1;
      const jump: JumpTarget =
        hit.location.kind === "paragraph"
          ? {
              kind: "paragraph",
              paragraphIndex: hit.location.paragraphIndex,
              query: searchQuery.trim(),
              nonce: jumpNonceRef.current,
            }
          : {
              kind: "pdf-page",
              pageNumber: hit.location.pageNumber,
              query: searchQuery.trim(),
              nonce: jumpNonceRef.current,
            };

      void readFileIntoActive(hit.path, jump);
    },
    [readFileIntoActive, searchQuery]
  );

  const handleOpenNoticePath = useCallback(
    (path: string) => {
      if (path && path !== "/") {
        void readFileIntoActive(path, null);
      }
    },
    [readFileIntoActive]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      setNavTab("search");
      setNarrowShowPreview(false);
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
  };

  const hasPinned = pinnedDoc !== null;
  const hasActive = activeDoc !== null;
  const hitCount = searchSummary?.hits.length ?? 0;

  return (
    <div
      className={[
        "mat-root",
        hasPinned ? "has-pinned" : "",
        hasActive ? "has-active" : "",
        narrowShowPreview && hasActive ? "narrow-preview-open" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-workspace-key={workspaceKey}
      onKeyDown={handleKeyDown}
    >
      <header className="mat-topbar">
        <div className="mat-topbar-left">
          <span className="mat-topbar-title">素材</span>
          <div className="mat-tabs" role="tablist" aria-label="素材浏览模式">
            <button
              type="button"
              role="tab"
              aria-selected={navTab === "tree"}
              className={`mat-tab ${navTab === "tree" ? "is-active" : ""}`}
              onClick={() => {
                setNavTab("tree");
                setNarrowShowPreview(false);
              }}
            >
              <IconFolder size={13} />
              <span>目录</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={navTab === "search"}
              className={`mat-tab ${navTab === "search" ? "is-active" : ""}`}
              onClick={() => {
                setNavTab("search");
                setNarrowShowPreview(false);
                window.setTimeout(() => searchInputRef.current?.focus(), 0);
              }}
            >
              <IconSearch size={13} />
              <span>检索</span>
              {searchQuery.trim() && !isSearching && hitCount > 0 && (
                <span className="mat-tab-badge">{hitCount}</span>
              )}
            </button>
          </div>
        </div>

        <div className="mat-topbar-actions">
          <button
            type="button"
            className="mat-icon-btn"
            title="刷新素材目录与搜索缓存"
            aria-label="刷新素材目录"
            onClick={handleRefreshWorkspace}
          >
            <IconRefresh size={14} />
          </button>
          <button
            type="button"
            className="mat-btn mat-btn-ghost mat-btn-xs"
            title="返回正文并恢复输入位置"
            onClick={onReturnToEditor}
          >
            <IconReturn size={13} />
            <span>返回正文</span>
          </button>
        </div>
      </header>

      <div className="mat-layout">
        {/* Persistent pinned pane stays visible during browsing, searching, and writing */}
        {pinnedDoc && (
          <div className="mat-pinned-dock" data-testid="pinned-material-pane">
            <DocumentPreview
              doc={pinnedDoc}
              encodingChoice={encodingOverrides.get(pinnedDoc.path) ?? "auto"}
              onEncodingChange={handleEncodingChange}
              isPinned={true}
              slotLabel="已固定"
              onTogglePin={handleUnpin}
              onClose={handleClosePinnedAndReturn}
              onRetry={() => void reloadPinnedDoc()}
              onRefreshTree={handleRefreshWorkspace}
              onReturnToEditor={onReturnToEditor}
              jumpTarget={pinnedJump}
            />
          </div>
        )}

        <div className="mat-workspace-split">
          <aside className="mat-nav-pane" aria-label={navTab === "tree" ? "素材目录" : "素材检索"}>
            {navTab === "tree" ? (
              <FileTree
                directories={directories}
                expandedDirs={expandedDirs}
                selectedPath={activePath ?? pinnedPath}
                pinnedPath={pinnedPath}
                onToggleDir={handleToggleDir}
                onRetryDir={(dir) => void loadDirectory(dir)}
                onSelectFile={handleSelectFile}
              />
            ) : (
              <SearchPanel
                query={searchQuery}
                onQueryChange={setSearchQuery}
                scope={searchScope}
                currentFilePath={currentSearchTargetPath}
                onScopeChange={setSearchScope}
                isSearching={isSearching}
                progress={searchProgress}
                summary={searchSummary}
                errorMessage={searchError}
                onSelectHit={handleSelectHit}
                onOpenNoticePath={handleOpenNoticePath}
                inputRef={searchInputRef}
              />
            )}
          </aside>

          <main className="mat-preview-pane">
            {activeDoc ? (
              <DocumentPreview
                doc={activeDoc}
                encodingChoice={encodingOverrides.get(activeDoc.path) ?? "auto"}
                onEncodingChange={handleEncodingChange}
                isPinned={false}
                onTogglePin={handlePinActive}
                onClose={handleClosePreviewAndReturn}
                onBackToList={() => setNarrowShowPreview(false)}
                onRetry={() => void readFileIntoActive(activeDoc.path, activeJump)}
                onRefreshTree={handleRefreshWorkspace}
                jumpTarget={activeJump}
              />
            ) : (
              <div className="mat-preview-empty">
                <div className="mat-preview-empty-title">
                  {pinnedDoc ? "当前已固定参考资料" : "选择左侧素材以只读预览"}
                </div>
                <p className="mat-preview-empty-desc">
                  {pinnedDoc
                    ? "你可以继续展开目录、检索其他文件或返回正文写作，上方固定资料将保持显示。"
                    : "支持离线预览 TXT（UTF-8 / UTF-16 / GB18030）、Markdown、DOCX 与 PDF。"}
                </p>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
