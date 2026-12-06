# `packages/materials` 交付说明（Antigravity → Codex）

本模块实现小说写作台右侧的离线只读「素材参考栏」，严格按 [01-Antigravity-素材参考栏.md](../../协作/01-Antigravity-素材参考栏.md) 契约开发，可在 `packages/materials/` 内独立构建、测试与内存样稿演示，直接供 Codex 的 Tauri 2 + React + TypeScript 宿主集成。

---

## 1. 入口与接口契约

对外入口为 `packages/materials/src/index.ts`（构建产物 `dist/index.js` + `dist/index.d.ts` + `dist/materials.css`），完整保持任务书要求，**未扩展或改动必需签名**：

```ts
export interface MaterialEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
}

export interface MaterialSource {
  list(directory: string): Promise<MaterialEntry[]>;
  read(path: string): Promise<Uint8Array>;
}

export interface MaterialsPanelProps {
  workspaceKey: string;
  source: MaterialSource;
  onReturnToEditor: () => void;
}

export const MaterialsPanel: React.FC<MaterialsPanelProps>;
```

- 相对路径规范：统一正斜杠 `/`，根目录为空字符串 `""`。
- `workspaceKey` 支持两种宿主用法：既可作为 React `key` 强制重挂，也可原地切换 prop；组件内部均会递增代际令牌、取消在途搜索与读取、重置目录/预览/固定态。

---

## 2. 构建、测试与演示命令

在 `packages/materials/` 目录下执行（已附 `package-lock.json`）：

```bash
npm install
npm run typecheck      # TypeScript 严格类型检查
npm test               # Vitest 单元测试与组件集成测试（15 项）
npm run build          # 构建库产物（dist/）+ 独立离线演示包（dist-demo/）
npm run dev            # 启动独立内存样稿开发服务器（默认端口 5178）
npm run preview:demo   # 预览构建后的离线演示包
```

> 说明：`build:lib` 输出 `dist/index.js`、`dist/index.d.ts`、`dist/materials.css` 以及 `dist/pdfjs/{cmaps,standard_fonts}`；`build:demo` 输出自包含离线演示站 `dist-demo/`（含本地 `pdf.worker.min-*.mjs` 与 `pdfjs/`）。

---

## 3. 运行时依赖与许可证

全部解析与渲染在本地离线完成，不请求任何外部 CDN 或远程资源：

| 依赖包 | 安装版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| `fflate` | `0.8.3` | MIT | 纯 JS 解压 DOCX (ZIP) 归档 |
| `marked` | `15.0.12` | MIT | 仅使用 Lexer 解析 Markdown AST，组件自行渲染为 React 节点（零 `dangerouslySetInnerHTML`） |
| `pdfjs-dist` | `4.10.38` | Apache-2.0 | PDF 原页 Canvas 渲染、翻页/缩放与文字层提取（Worker 随应用本地打包） |
| `react` / `react-dom` | peer `^18.2.0 \|\| ^19.0.0`（开发依赖 `18.3.1`） | MIT | UI 组件运行时 |

### PDF 离线 Worker 与中文字体资产说明
- Worker 在 `src/decoders/pdf.ts` 中通过 `import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"` 引入，并在库构建 `dist/index.js` 中保持为外部模块导入。Codex 宿主使用 Vite 打包时会自动将 `pdf.worker.min.mjs` 随应用输出至同源本地资源，兼容 Tauri 2 CSP。
- 若需渲染**未内嵌字体且依赖预定义 Adobe CID 编码**的中文 PDF，请将 `node_modules/pdfjs-dist/cmaps` 与 `node_modules/pdfjs-dist/standard_fonts` 复制到宿主静态资源目录的 `pdfjs/cmaps/` 与 `pdfjs/standard_fonts/`（可复用 `packages/materials/pdfjsAssetsPlugin.ts` 的逻辑）。内嵌字体的 PDF 与纯图扫描 PDF 无需额外配置即可直接离线渲染。

---

## 4. 宿主接入示例

### 方式 A：源码级直接引入（推荐用于同一 Vite/Tauri 仓库）

```tsx
import { useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  MaterialsPanel,
  type MaterialEntry,
  type MaterialSource,
} from "../packages/materials/src/index";

export function MaterialsSidebar({
  workspaceId,
  restoreEditorFocus,
}: {
  workspaceId: string;
  restoreEditorFocus: () => void;
}) {
  const source = useMemo<MaterialSource>(
    () => ({
      async list(directory: string) {
        return invoke<MaterialEntry[]>("materials_list", {
          workspaceId,
          directory,
        });
      },
      async read(path: string) {
        const bytes = await invoke<number[] | Uint8Array>("materials_read", {
          workspaceId,
          path,
        });
        return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      },
    }),
    [workspaceId]
  );

  const handleReturn = useCallback(() => {
    restoreEditorFocus();
  }, [restoreEditorFocus]);

  return (
    <div style={{ width: "100%", height: "100%" }}>
      <MaterialsPanel
        key={workspaceId}
        workspaceKey={workspaceId}
        source={source}
        onReturnToEditor={handleReturn}
      />
    </div>
  );
}
```

### 方式 B：以构建产物引入
如通过包名引入 `dist/index.js`，请同时导入样式：

```ts
import "@novel-desk/materials/styles.css";
import { MaterialsPanel } from "@novel-desk/materials";
```

### 样式隔离与目录过滤约定
- **样式隔离**：全部样式使用 `.mat-*` 前缀与局部 CSS 变量，容器采用 `@container mat-panel (max-width: 559px)` 实现窄侧栏自适应，不依赖全局样式重置。
- **内部目录防御性过滤**：除宿主 Rust 层过滤外，组件在 `src/utils/path.ts` 中默认跳过所有点开头隐藏目录/文件、Office 临时锁文件（`~$*`），以及 `.history`、`.versions`、`.version`、`.snapshots`、`.index`、`.indexes`、`.search`、`.search-index`、`.writing-desk`、`.novel-history`、`.novel-index`、`.novel-meta`、`__history__`、`__index__`、`.git`、`node_modules`、`Thumbs.db`、`.DS_Store` 等。若宿主作品内部目录命名另有约定，可在宿主 `list()` 中过滤或同步补充到 `IGNORED_DIRECTORY_NAMES`。

---

## 5. 自建样稿与各格式实测结果

本次基于 `demo/fixtures.ts` 中的双作品内存样稿，完成了 **Vitest 自动化测试（15/15 通过）**、**生产构建验证（`build:lib` + `build:demo`）** 与 **离线预览包实机浏览器端到端验证（0 控制台错误、0 外网请求）**：

| 验证项 | 测试样稿 / 操作 | 状态 | 实测说明 |
| --- | --- | --- | --- |
| 目录按需展开与内部目录过滤 | 首次仅列 `""`；含 `.history/`、`.index/`、`.versions/` | **已通过** | 仅在点击文件夹时调用 `source.list(dir)`；内部历史与索引目录在树与搜索中均被跳过 |
| 中文路径、空格与同名文件区分 | `人物设定/林渊.md` 与 `旧稿 存档/林渊.md` | **已通过** | 全链路按规范化相对路径标识，树、预览路径栏、固定态、检索结果均准确区分 |
| TXT · UTF-8 | `旧稿 存档/第一卷 序章（UTF-8）.txt` | **已通过** | 正常按段展示与搜索定位 |
| TXT · 带 BOM UTF-16 | `旧稿 存档/备忘录 UTF16.txt`（LE）与 `人物/沈清秋.txt`（BE） | **已通过** | 自动识别 BOM 并显示 `UTF-16 LE (BOM)` / `UTF-16 BE (BOM)` |
| TXT · GB18030 自动回退与手选 | `旧稿 存档/老稿件 GB18030.txt` | **已通过** | 严格 UTF-8 失败后自动回退 GB18030，且工具栏支持手动切换 `GB18030 / UTF-8 / UTF-16` |
| Markdown 标题、加粗与离线安全 | `人物设定/林渊.md`（含 `<script>`、`<img onerror>` 与 `https://` 图片） | **已通过** | 标题与加粗正确渲染；DOM 中 `<img>` 数为 0；远程图片显示离线屏蔽占位，原始 HTML 以只读纯文本展示未执行 |
| DOCX 段落、标题与远程图屏蔽 | `设定资料/世界观与时间线.docx`（含中文样式、`outlineLvl`、表格与外部图片引用） | **已通过** | 标题、加粗段落、表格正常展示；外部图片引用被离线屏蔽并提示 |
| 损坏 DOCX 侧栏反馈 | `设定资料/损坏的设定集.docx`（截断 ZIP 字节） | **已通过** | 侧栏展示「DOCX 文件损坏或无法解析」及解压错误细节，不白屏 |
| 文本 PDF 原页渲染、翻页缩放与跳页 | `设定资料/档案室线索（文本PDF）.pdf`（2 页） | **已通过** | Canvas 清晰渲染，支持上一页/下一页/跳页/适宽/放大缩小；检索 `TIDE-CHRONICLE-09` 点击直跳第 2 页 |
| 扫描 PDF 原页查看与无字提示 | `设定资料/古籍扫描件（纯图PDF）.pdf`（2 页纯图像） | **已通过** | 原页正常渲染与翻页缩放；预览与检索均明确提示「本文件没有可搜索的文字」 |
| 文件被移动 / 读取失败反馈 | `设定资料/已移动的旧大纲.txt`（模拟 `ENOENT`） | **已通过** | 侧栏展示「文件已被移动或删除」，提供重试读取与刷新目录按钮 |
| 固定预览与窄侧栏适配 | 固定 `人物设定/林渊.md`，切至 `340px` 窄侧栏并切换目录/检索 | **已通过** | 固定资料持续显示在上方停靠区，继续浏览目录与检索不被覆盖 |
| 检索并发与过期结果丢弃 | 快速切换慢/快文件、连续修改搜索词、切换 `workspaceKey` | **已通过** | 代际令牌 + `AbortController` 准确丢弃过期读取与过期搜索结果 |
| 离线无外网请求 | 生产演示包浏览器全程抓包检查 | **已通过** | 8 次请求均为本地同源资源，0 次外部网络请求，0 控制台错误 |
| 退出/关闭恢复真实正文光标 | Demo 中模拟 `<textarea>` 已通过 `onReturnToEditor()` 验证 | **待宿主联调** | 需 Codex 接入真实 Tauri 编辑器与 IME 状态后复测 |
| 宿主 Rust 路径边界与真实磁盘读取 | 本轮使用内存 `InMemoryMaterialSource` | **待宿主联调** | 需 Codex 实现 Rust 只读命令、符号链接/越界拦截及大磁盘目录联调 |
| 跨正文 + 素材联合搜索计数 | 组件内已完成素材独立检索 | **待宿主联调** | 按任务书约定由宿主在 M2 整合正文与素材统计 |
| 失败项目 | — | **无** | 当前无未解决的失败用例 |

---

## 6. 已知注意事项与可复现说明

1. **Vitest (jsdom) 环境提示**：在 Node.js/jsdom 下执行 `npm test` 时，`pdfjs-dist` 会在 stdout 输出一条无害提示 `Warning: Please use the legacy build in Node.js environments.`；实际运行环境为 Windows Tauri 2 WebView2（现代 Chromium），浏览器端无此警告且实测 0 控制台报错。
2. **超大素材库首次检索耗时**：当前全文检索在首次搜索时按需遍历并解析当前作品内的支持格式文件并缓存结果；若后续作品目录包含上百份大体积 PDF，可在宿主联调阶段将文本提取下沉到独立 Worker 或增量分页索引，现有 `MaterialSource` 契约无需变更。
3. **DOCX 内嵌位图**：当前 DOCX 解析聚焦正文段落、标题、加粗/斜体与表格展示，并屏蔽外部远程图片引用；文档内嵌的本地二进制图片暂未渲染为 `<img>`，后续如有需要可基于 `fflate` 解压出的 `word/media/*` 增量支持。
