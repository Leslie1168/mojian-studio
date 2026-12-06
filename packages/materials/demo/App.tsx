import React, { useMemo, useRef, useState } from "react";
import { MaterialsPanel } from "../src/index";
import { createDemoWorkspaces } from "./fixtures";

type WidthPreset = 340 | 480 | 720;

export const DemoApp: React.FC = () => {
  const workspaces = useMemo(() => createDemoWorkspaces(), []);
  const [workspaceIdx, setWorkspaceIdx] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState<WidthPreset>(480);
  const [latencyMs, setLatencyMs] = useState(0);
  const [editorText, setEditorText] = useState(
    `第二章 雾港灯塔夜话\n\n海风卷着细雨敲打在档案馆二楼的窗棂上。林渊摊开泛黄的潮汐历，一边翻看右侧的设定与旧稿，一边继续推演当夜的钟声顺序。\n\n（在正文里选中一段文字或点击任意位置，再去右侧操作「素材」并点击「返回正文」，可验证宿主光标与选区恢复。）`
  );
  const [focusMessage, setFocusMessage] = useState("光标就绪");

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const savedSelectionRef = useRef<{ start: number; end: number }>({
    start: 28,
    end: 28,
  });

  const activeWorkspace = workspaces[workspaceIdx];
  activeWorkspace.source.latencyMs = latencyMs;

  const rememberSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    savedSelectionRef.current = {
      start: el.selectionStart,
      end: el.selectionEnd,
    };
  };

  const handleReturnToEditor = () => {
    const el = editorRef.current;
    if (!el) return;
    const { start, end } = savedSelectionRef.current;
    el.focus();
    el.setSelectionRange(start, end);
    setFocusMessage(
      start === end
        ? `已返回正文并恢复光标（第 ${start} 字处）`
        : `已返回正文并恢复选区（${start} ~ ${end}）`
    );
  };

  return (
    <div className="demo-shell">
      <header className="demo-header">
        <div className="demo-brand">
          <strong>小说写作台 · 素材参考栏独立演示</strong>
          <span className="demo-badge">离线内存样稿</span>
        </div>

        <div className="demo-controls">
          <label className="demo-control-group">
            <span>作品：</span>
            <select
              className="demo-select"
              aria-label="切换作品"
              value={workspaceIdx}
              onChange={(e) => setWorkspaceIdx(Number(e.target.value))}
            >
              {workspaces.map((ws, i) => (
                <option key={ws.key} value={i}>
                  {ws.label}
                </option>
              ))}
            </select>
          </label>

          <div className="demo-control-group">
            <span>侧栏宽度：</span>
            {([340, 480, 720] as WidthPreset[]).map((w) => (
              <button
                key={w}
                type="button"
                className={`demo-btn ${sidebarWidth === w ? "is-active" : ""}`}
                onClick={() => setSidebarWidth(w)}
              >
                {w === 340 ? "窄 340px" : w === 480 ? "中 480px" : "宽 720px"}
              </button>
            ))}
          </div>

          <label className="demo-control-group">
            <span>模拟读取延迟：</span>
            <select
              className="demo-select"
              aria-label="模拟读取延迟"
              value={latencyMs}
              onChange={(e) => setLatencyMs(Number(e.target.value))}
            >
              <option value={0}>0 ms（即时）</option>
              <option value={350}>350 ms（测快速切换）</option>
            </select>
          </label>
        </div>
      </header>

      <div className="demo-main">
        <section className="demo-editor-area" aria-label="模拟正文编辑区">
          <div className="demo-editor-head">
            <div className="demo-editor-title">模拟宿主正文编辑区</div>
            <div className="demo-editor-status" data-testid="editor-focus-status">
              状态：<strong>{focusMessage}</strong>
            </div>
          </div>
          <textarea
            ref={editorRef}
            className="demo-textarea"
            aria-label="正文输入框"
            value={editorText}
            onChange={(e) => {
              setEditorText(e.target.value);
              rememberSelection();
            }}
            onSelect={rememberSelection}
            onKeyUp={rememberSelection}
            onClick={rememberSelection}
          />
        </section>

        <aside
          className="demo-sidebar-host"
          style={{ width: `${sidebarWidth}px` }}
        >
          <MaterialsPanel
            key={activeWorkspace.key}
            workspaceKey={activeWorkspace.key}
            source={activeWorkspace.source}
            onReturnToEditor={handleReturnToEditor}
          />
        </aside>
      </div>
    </div>
  );
};
