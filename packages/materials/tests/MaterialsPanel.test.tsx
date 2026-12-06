import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createDemoWorkspaces,
  encodeUtf8,
  InMemoryMaterialSource,
} from "../demo/fixtures";
import { MaterialsPanel } from "../src/index";
import type { MaterialEntry, MaterialSource } from "../src/types";

describe("MaterialsPanel integration", () => {
  it("lazily expands folders, skips internal dirs, and distinguishes same-name files by relative path", async () => {
    const workspaces = createDemoWorkspaces();
    const ws = workspaces[0];
    const listSpy = vi.spyOn(ws.source, "list");
    const onReturn = vi.fn();

    render(
      <MaterialsPanel
        workspaceKey={ws.key}
        source={ws.source}
        onReturnToEditor={onReturn}
      />
    );

    // Wait for root directory only (lazy: child dirs not listed yet)
    expect(await screen.findByText("人物设定")).toBeInTheDocument();
    expect(screen.getByText("旧稿 存档")).toBeInTheDocument();
    expect(screen.getByText("设定资料")).toBeInTheDocument();

    // Internal history and index dirs must NOT appear
    expect(screen.queryByText(".history")).not.toBeInTheDocument();
    expect(screen.queryByText(".index")).not.toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(listSpy).toHaveBeenCalledWith("");

    // Expand both folders that contain same-name file "林渊.md"
    fireEvent.click(screen.getByText("人物设定"));
    fireEvent.click(screen.getByText("旧稿 存档"));

    await waitFor(() => {
      expect(screen.getAllByText("林渊.md")).toHaveLength(2);
    });

    // Click first 林渊.md (人物设定/林渊.md)
    const firstFileBtn = document.querySelector(
      '[data-material-path="人物设定/林渊.md"]'
    ) as HTMLButtonElement;
    expect(firstFileBtn).toBeTruthy();
    fireEvent.click(firstFileBtn);

    expect(await screen.findByText(/林渊 · 人物主卡/)).toBeInTheDocument();
    // Remote image must be blocked (no <img> tags created) and raw HTML neutralized
    expect(document.querySelectorAll("img")).toHaveLength(0);
    expect(screen.getByText(/离线模式已屏蔽远程图片/)).toBeInTheDocument();
    expect(
      screen.getAllByText(/原始 HTML（已禁止执行）/).length
    ).toBeGreaterThanOrEqual(1);

    // Click second 林渊.md (旧稿 存档/林渊.md)
    const secondFileBtn = document.querySelector(
      '[data-material-path="旧稿 存档/林渊.md"]'
    ) as HTMLButtonElement;
    fireEvent.click(secondFileBtn);
    expect(await screen.findByText(/林渊 · 早期废稿设定/)).toBeInTheDocument();
  });

  it("supports pinning while browsing/searching and notifies host on return to editor", async () => {
    const ws = createDemoWorkspaces()[0];
    const onReturn = vi.fn();

    render(
      <MaterialsPanel
        workspaceKey={ws.key}
        source={ws.source}
        onReturnToEditor={onReturn}
      />
    );

    fireEvent.click(await screen.findByText("设定资料"));
    fireEvent.click(await screen.findByText("世界观与时间线.docx"));

    // DOCX headings and paragraphs render
    expect(await screen.findByText("雾港世界观与核心时间线")).toBeInTheDocument();
    expect(screen.getByText(/黑塔灯芯首次熄灭/)).toBeInTheDocument();

    // Pin the DOCX
    fireEvent.click(screen.getByRole("button", { name: /固定/ }));
    expect(screen.getByTestId("pinned-material-pane")).toBeInTheDocument();

    // Switch to Search tab while pinned stays visible
    fireEvent.click(screen.getByRole("tab", { name: /检索/ }));
    expect(screen.getByTestId("pinned-material-pane")).toHaveTextContent(
      "雾港世界观与核心时间线"
    );

    // Return to editor notifies host
    fireEvent.click(screen.getAllByRole("button", { name: /返回正文/ })[0]);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it("shows clear sidebar feedback for corrupted DOCX and moved/missing files", async () => {
    const ws = createDemoWorkspaces()[0];

    render(
      <MaterialsPanel
        workspaceKey={ws.key}
        source={ws.source}
        onReturnToEditor={() => {}}
      />
    );

    fireEvent.click(await screen.findByText("设定资料"));

    // Corrupted DOCX
    fireEvent.click(await screen.findByText("损坏的设定集.docx"));
    expect(await screen.findByText("DOCX 文件损坏或无法解析")).toBeInTheDocument();

    // Moved / deleted file
    fireEvent.click(screen.getByText("已移动的旧大纲.txt"));
    expect(await screen.findByText("文件已被移动或删除")).toBeInTheDocument();
  });

  it("searches across materials, reports scanned PDF notice, and jumps to hits", async () => {
    const ws = createDemoWorkspaces()[0];

    render(
      <MaterialsPanel
        workspaceKey={ws.key}
        source={ws.source}
        onReturnToEditor={() => {}}
      />
    );

    await screen.findByText("人物设定");
    fireEvent.click(screen.getByRole("tab", { name: /检索/ }));

    const input = screen.getByLabelText("搜索素材文字");
    fireEvent.change(input, { target: { value: "林渊" } });

    // Finds hits across both same-name files & DOCX & GB18030 TXT
    await waitFor(
      () => {
        expect(screen.getAllByText("人物设定/林渊.md").length).toBeGreaterThan(0);
        expect(screen.getAllByText("旧稿 存档/林渊.md").length).toBeGreaterThan(0);
        expect(
          screen.getAllByText("旧稿 存档/老稿件 GB18030.txt").length
        ).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );

    // Scanned PDF must explicitly show the required Chinese notice
    expect(screen.getByText("本文件没有可搜索的文字")).toBeInTheDocument();

    // Click hit in 旧稿 存档/林渊.md -> opens that file and highlights paragraph
    fireEvent.click(screen.getAllByText("旧稿 存档/林渊.md")[0]);
    expect(await screen.findByText(/早期废稿设定/)).toBeInTheDocument();

    // Search PDF page 2 keyword and verify page jump info
    fireEvent.change(input, { target: { value: "TIDE-CHRONICLE-09" } });
    await waitFor(() => {
      expect(screen.getByText("第 2 页")).toBeInTheDocument();
    });
  });

  it("supports manual GB18030 encoding switching in TXT preview", async () => {
    const ws = createDemoWorkspaces()[0];
    render(
      <MaterialsPanel
        workspaceKey={ws.key}
        source={ws.source}
        onReturnToEditor={() => {}}
      />
    );

    fireEvent.click(await screen.findByText("旧稿 存档"));
    fireEvent.click(await screen.findByText("老稿件 GB18030.txt"));

    expect(await screen.findByText(/林渊站在雾港灯塔下/)).toBeInTheDocument();
    const select = screen.getByLabelText("文本编码") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "gb18030" } });
    expect(select.value).toBe("gb18030");
    expect(screen.getByText(/当前：GB18030/)).toBeInTheDocument();
  });

  it("ignores stale search results when query changes rapidly", async () => {
    let resolveSlowRead!: (bytes: Uint8Array) => void;
    let callCount = 0;

    const raceSource: MaterialSource = {
      async list(dir: string): Promise<MaterialEntry[]> {
        if (dir === "") {
          return [{ name: "笔记.txt", path: "笔记.txt", kind: "file" }];
        }
        return [];
      },
      read(): Promise<Uint8Array> {
        callCount += 1;
        if (callCount === 1) {
          return new Promise((resolve) => {
            resolveSlowRead = resolve;
          });
        }
        return Promise.resolve(encodeUtf8("最新关键词：青霜剑"));
      },
    };

    render(
      <MaterialsPanel
        workspaceKey="ws-race"
        source={raceSource}
        onReturnToEditor={() => {}}
      />
    );

    await screen.findByText("笔记.txt");
    fireEvent.click(screen.getByRole("tab", { name: /检索/ }));

    const input = screen.getByLabelText("搜索素材文字");
    fireEvent.change(input, { target: { value: "旧关键词" } });

    // Wait for debounce to trigger first slow search
    await new Promise((r) => setTimeout(r, 200));

    // User types a new query before first resolves
    fireEvent.change(input, { target: { value: "青霜剑" } });

    // Resolve the stale first read AFTER the second query is issued
    await act(async () => {
      resolveSlowRead(encodeUtf8("旧关键词：过期内容"));
    });

    await waitFor(() => {
      expect(screen.getByText("青霜剑")).toBeInTheDocument();
    });
    expect(screen.queryByText(/过期内容/)).not.toBeInTheDocument();
  });

  it("ignores stale responses on rapid document switching and workspace switching", async () => {
    let resolveSlowFile!: (bytes: Uint8Array) => void;
    let resolveFastFile!: (bytes: Uint8Array) => void;

    const slowSource: MaterialSource = {
      async list(dir: string): Promise<MaterialEntry[]> {
        if (dir === "") {
          return [
            { name: "慢文件.txt", path: "慢文件.txt", kind: "file" },
            { name: "快文件.txt", path: "快文件.txt", kind: "file" },
          ];
        }
        return [];
      },
      read(path: string): Promise<Uint8Array> {
        if (path === "慢文件.txt") {
          return new Promise((resolve) => {
            resolveSlowFile = resolve;
          });
        }
        return new Promise((resolve) => {
          resolveFastFile = resolve;
        });
      },
    };

    const secondSource = new InMemoryMaterialSource([
      { path: "新作品设定.txt", bytes: encodeUtf8("这是第二个作品的正文内容") },
    ]);

    const { rerender } = render(
      <MaterialsPanel
        workspaceKey="ws-1"
        source={slowSource}
        onReturnToEditor={() => {}}
      />
    );

    fireEvent.click(await screen.findByText("慢文件.txt"));
    fireEvent.click(screen.getByText("快文件.txt"));

    // Fast file resolves first
    await act(async () => {
      resolveFastFile(encodeUtf8("快文件的最新内容"));
    });
    expect(await screen.findByText("快文件的最新内容")).toBeInTheDocument();

    // Slow file resolves AFTER fast file -> must be discarded!
    await act(async () => {
      resolveSlowFile(encodeUtf8("过期慢文件内容"));
    });
    await new Promise((r) => setTimeout(r, 40));
    expect(screen.queryByText("过期慢文件内容")).not.toBeInTheDocument();
    expect(screen.getByText("快文件的最新内容")).toBeInTheDocument();

    // Switch workspaceKey without unmounting -> old state clears cleanly
    rerender(
      <MaterialsPanel
        workspaceKey="ws-2"
        source={secondSource}
        onReturnToEditor={() => {}}
      />
    );
    expect(await screen.findByText("新作品设定.txt")).toBeInTheDocument();
    expect(screen.queryByText("快文件的最新内容")).not.toBeInTheDocument();
  });
});
