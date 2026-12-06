import type { MaterialEntry, MaterialFormat } from "../types";

/**
 * Internal history, version, index, VCS, and OS metadata directory names
 * skipped defensively by the materials panel (in addition to host-side filtering).
 */
export const IGNORED_DIRECTORY_NAMES = new Set([
  ".git",
  ".svn",
  ".hg",
  ".history",
  ".versions",
  ".version",
  ".snapshots",
  ".index",
  ".indexes",
  ".search",
  ".search-index",
  ".cache",
  ".tmp",
  ".temp",
  ".writing-desk",
  ".novel-history",
  ".novel-index",
  ".novel-meta",
  "__history__",
  "__index__",
  "node_modules",
  "$recycle.bin",
  "system volume information",
]);

export const IGNORED_FILE_NAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
]);

export function normalizePath(rawPath: string): string {
  if (!rawPath) return "";
  const replaced = rawPath.replace(/\\/g, "/").trim();
  const stripped = replaced
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\/{2,}/g, "/");
  return stripped;
}

export function getFileName(path: string): string {
  const norm = normalizePath(path);
  if (!norm) return "";
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? norm : norm.slice(idx + 1);
}

export function getDirName(path: string): string {
  const norm = normalizePath(path);
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? "" : norm.slice(0, idx);
}

export function getExtension(path: string): string {
  const name = getFileName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function detectFormat(path: string): MaterialFormat {
  const ext = getExtension(path);
  switch (ext) {
    case "txt":
    case "text":
    case "log":
      return "txt";
    case "md":
    case "markdown":
    case "mdown":
      return "md";
    case "docx":
      return "docx";
    case "pdf":
      return "pdf";
    default:
      return "unsupported";
  }
}

export function shouldSkipEntry(entry: MaterialEntry): boolean {
  const normPath = normalizePath(entry.path);
  const name = entry.name || getFileName(normPath);
  const lowerName = name.toLowerCase();

  if (entry.kind === "directory") {
    if (!name) return true;
    if (IGNORED_DIRECTORY_NAMES.has(lowerName)) return true;
    if (name.startsWith(".")) return true;
    const segments = normPath.split("/");
    for (const seg of segments) {
      const lowerSeg = seg.toLowerCase();
      if (IGNORED_DIRECTORY_NAMES.has(lowerSeg) || seg.startsWith(".")) {
        return true;
      }
    }
    return false;
  }

  if (IGNORED_FILE_NAMES.has(lowerName)) return true;
  if (name.startsWith("~$")) return true; // Office lock temp file
  if (name.startsWith(".")) return true;
  return false;
}

export function normalizeAndFilterEntries(entries: MaterialEntry[]): MaterialEntry[] {
  const seen = new Set<string>();
  const result: MaterialEntry[] = [];

  for (const raw of entries) {
    const path = normalizePath(raw.path);
    const name = raw.name || getFileName(path);
    const entry: MaterialEntry = {
      name,
      path,
      kind: raw.kind,
    };
    if (!path || shouldSkipEntry(entry)) {
      continue;
    }
    const key = `${entry.kind}:${entry.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }

  return sortEntries(result);
}

const collator = new Intl.Collator("zh-Hans-CN", {
  numeric: true,
  sensitivity: "base",
});

export function sortEntries(entries: MaterialEntry[]): MaterialEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "directory" ? -1 : 1;
    }
    const nameCmp = collator.compare(a.name, b.name);
    if (nameCmp !== 0) return nameCmp;
    return collator.compare(a.path, b.path);
  });
}

export function isRemoteUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("ftp://")
  );
}
