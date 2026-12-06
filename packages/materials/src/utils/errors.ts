import type { MaterialErrorInfo } from "../types";

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function classifySourceError(
  err: unknown,
  context: "list" | "read",
  targetPath?: string
): MaterialErrorInfo {
  const raw = extractErrorMessage(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes("enoent") ||
    lower.includes("not found") ||
    lower.includes("no such file") ||
    lower.includes("cannot find") ||
    lower.includes("does not exist") ||
    lower.includes("不存在") ||
    lower.includes("找不到") ||
    lower.includes("已移动") ||
    lower.includes("已删除")
  ) {
    return {
      code: "not_found",
      title: context === "list" ? "目录不存在或已移动" : "文件已被移动或删除",
      message:
        context === "list"
          ? "该目录可能已被重命名、移动或删除，请刷新素材目录。"
          : `未能找到「${targetPath || "该文件"}」，它可能已被移动、重命名或删除。请刷新目录后再试。`,
      detail: raw,
    };
  }

  if (
    lower.includes("eacces") ||
    lower.includes("eperm") ||
    lower.includes("permission") ||
    lower.includes("denied") ||
    lower.includes("权限")
  ) {
    return {
      code: "permission",
      title: "无法访问素材",
      message: "当前没有读取该路径的权限，或文件正被其他程序独占占用。",
      detail: raw,
    };
  }

  return {
    code: context === "list" ? "list_failed" : "read_failed",
    title: context === "list" ? "目录加载失败" : "文件读取失败",
    message:
      context === "list"
        ? "读取目录列表时发生错误，可点击重试。"
        : "读取文件内容时发生错误，文件可能受损或不可读。",
    detail: raw,
  };
}
