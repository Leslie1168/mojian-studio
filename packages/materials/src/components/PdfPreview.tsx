import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  openPdfDocument,
  PdfDecodeError,
  SCANNED_PDF_NOTICE,
} from "../decoders/pdf";
import type { JumpTarget } from "../types";
import { IconAlert, IconZoomIn, IconZoomOut } from "./Icons";

interface PdfPreviewProps {
  bytes: Uint8Array;
  filePath: string;
  jumpTarget?: JumpTarget | null;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3.0;
const ZOOM_STEP = 0.25;

export const PdfPreview: React.FC<PdfPreviewProps> = ({
  bytes,
  filePath,
  jumpTarget,
}) => {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [manualScale, setManualScale] = useState(1.0);
  const [displayPercent, setDisplayPercent] = useState(100);
  const [containerWidth, setContainerWidth] = useState(320);

  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isScannedPdf, setIsScannedPdf] = useState<boolean | null>(null);
  const [jumpNotice, setJumpNotice] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  // Track stage container width for "fit width" zoom in narrow sidebars
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 40) {
        setContainerWidth(w);
      }
    };
    updateWidth();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }
    return undefined;
  }, []);

  // Load PDF document & check text layer
  useEffect(() => {
    let cancelled = false;
    let destroyDoc: (() => Promise<void>) | null = null;

    setLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setNumPages(0);
    setIsScannedPdf(null);
    setJumpNotice(null);

    const initialPage =
      jumpTarget && jumpTarget.kind === "pdf-page" ? jumpTarget.pageNumber : 1;

    (async () => {
      try {
        const opened = await openPdfDocument(bytes);
        destroyDoc = opened.destroy;
        if (cancelled) {
          await opened.destroy();
          return;
        }

        const clamped = Math.min(
          Math.max(1, initialPage),
          Math.max(1, opened.doc.numPages)
        );
        setPdfDoc(opened.doc);
        setNumPages(opened.doc.numPages);
        setPageNumber(clamped);
        setPageInput(String(clamped));
        setLoading(false);

        // Background scan to detect scanned PDF (zero extractable text across pages)
        let hasText = false;
        const maxCheck = Math.min(opened.doc.numPages, 25);
        for (let i = 1; i <= maxCheck; i += 1) {
          if (cancelled) return;
          const page = await opened.doc.getPage(i);
          try {
            const content = await page.getTextContent();
            const joined = (content.items as Array<{ str?: string }>)
              .map((it) => it.str || "")
              .join("")
              .trim();
            if (joined.length > 0) {
              hasText = true;
              break;
            }
          } finally {
            page.cleanup();
          }
        }
        if (!cancelled) {
          setIsScannedPdf(!hasText);
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof PdfDecodeError
            ? err.message
            : err instanceof Error
              ? `PDF 加载失败：${err.message}`
              : "PDF 文件已损坏或无法解析。";
        setErrorMsg(msg);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore
        }
        renderTaskRef.current = null;
      }
      if (destroyDoc) {
        void destroyDoc();
      }
    };
  }, [bytes, filePath]);

  // Respond to external search jump target
  useEffect(() => {
    if (!jumpTarget || jumpTarget.kind !== "pdf-page" || numPages <= 0) return;
    const clamped = Math.min(Math.max(1, jumpTarget.pageNumber), numPages);
    setPageNumber(clamped);
    setPageInput(String(clamped));
    setJumpNotice(
      jumpTarget.query
        ? `已定位到第 ${clamped} 页（命中「${jumpTarget.query}」）`
        : `已定位到第 ${clamped} 页`
    );
    const timer = window.setTimeout(() => setJumpNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [jumpTarget, numPages]);

  // Render active page to Canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || pageNumber < 1 || pageNumber > numPages) {
      return;
    }

    let cancelled = false;
    setRendering(true);

    (async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore
          }
          renderTaskRef.current = null;
        }

        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) {
          page.cleanup();
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(180, containerWidth - 24);
        const computedScale =
          zoomMode === "fit"
            ? Math.min(ZOOM_MAX, Math.max(0.4, availableWidth / baseViewport.width))
            : manualScale;

        setDisplayPercent(Math.round(computedScale * 100));

        const viewport = page.getViewport({ scale: computedScale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) {
          page.cleanup();
          return;
        }

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setRendering(false);
          page.cleanup();
          return;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, viewport.width, viewport.height);

        const task = page.render({
          canvasContext: ctx,
          viewport,
        });
        renderTaskRef.current = task;

        await task.promise;
        if (!cancelled) {
          setRendering(false);
        }
        page.cleanup();
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "RenderingCancelledException") {
          return;
        }
        setErrorMsg(
          err instanceof Error ? `PDF 页面渲染失败：${err.message}` : "PDF 页面渲染失败"
        );
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, numPages, zoomMode, manualScale, containerWidth]);

  const goToPage = (target: number) => {
    if (numPages <= 0) return;
    const clamped = Math.min(Math.max(1, Math.floor(target)), numPages);
    setPageNumber(clamped);
    setPageInput(String(clamped));
  };

  const handlePageSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(pageInput);
    if (Number.isFinite(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(pageNumber));
    }
  };

  const zoomOut = () => {
    const base = zoomMode === "fit" ? displayPercent / 100 : manualScale;
    const next = Math.max(ZOOM_MIN, Math.round((base - ZOOM_STEP) * 100) / 100);
    setZoomMode("manual");
    setManualScale(next);
  };

  const zoomIn = () => {
    const base = zoomMode === "fit" ? displayPercent / 100 : manualScale;
    const next = Math.min(ZOOM_MAX, Math.round((base + ZOOM_STEP) * 100) / 100);
    setZoomMode("manual");
    setManualScale(next);
  };

  const zoomFit = () => {
    setZoomMode("fit");
  };

  if (errorMsg) {
    return (
      <div className="mat-error-card" role="alert">
        <div className="mat-error-title">
          <IconAlert size={16} />
          <span>PDF 无法打开</span>
        </div>
        <p className="mat-error-message">{errorMsg}</p>
      </div>
    );
  }

  return (
    <div className="mat-pdf-viewer">
      <div className="mat-pdf-toolbar" role="toolbar" aria-label="PDF 页面控制">
        <div className="mat-pdf-nav">
          <button
            type="button"
            className="mat-btn mat-btn-ghost mat-btn-xs"
            disabled={loading || pageNumber <= 1}
            onClick={() => goToPage(pageNumber - 1)}
          >
            上一页
          </button>
          <form className="mat-pdf-page-form" onSubmit={handlePageSubmit}>
            <input
              type="text"
              inputMode="numeric"
              className="mat-pdf-page-input"
              aria-label="当前页码"
              value={pageInput}
              disabled={loading || numPages <= 0}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => {
                const parsed = Number(pageInput);
                if (Number.isFinite(parsed) && parsed >= 1) {
                  goToPage(parsed);
                } else {
                  setPageInput(String(pageNumber));
                }
              }}
            />
            <span className="mat-pdf-page-total">/ {numPages || "-"}</span>
          </form>
          <button
            type="button"
            className="mat-btn mat-btn-ghost mat-btn-xs"
            disabled={loading || pageNumber >= numPages}
            onClick={() => goToPage(pageNumber + 1)}
          >
            下一页
          </button>
        </div>

        <div className="mat-pdf-zoom">
          <button
            type="button"
            className="mat-icon-btn"
            aria-label="缩小"
            title="缩小"
            disabled={loading}
            onClick={zoomOut}
          >
            <IconZoomOut size={14} />
          </button>
          <button
            type="button"
            className={`mat-btn mat-btn-ghost mat-btn-xs ${zoomMode === "fit" ? "is-active" : ""}`}
            title="点击切换适应宽度"
            disabled={loading}
            onClick={zoomFit}
          >
            {zoomMode === "fit" ? `适宽 ${displayPercent}%` : `${displayPercent}%`}
          </button>
          <button
            type="button"
            className="mat-icon-btn"
            aria-label="放大"
            title="放大"
            disabled={loading}
            onClick={zoomIn}
          >
            <IconZoomIn size={14} />
          </button>
        </div>
      </div>

      {isScannedPdf && (
        <div className="mat-info-banner mat-info-banner-warn" role="status">
          扫描件：{SCANNED_PDF_NOTICE}（可正常翻页与缩放查看原页）
        </div>
      )}

      {jumpNotice && (
        <div className="mat-info-banner mat-info-banner-accent" role="status">
          {jumpNotice}
        </div>
      )}

      <div className="mat-pdf-stage" ref={stageRef}>
        {loading && <div className="mat-preview-loading">正在解析 PDF 页面…</div>}
        <div className="mat-pdf-canvas-wrap">
          <canvas
            ref={canvasRef}
            className="mat-pdf-canvas"
            aria-label={`PDF 第 ${pageNumber} 页`}
          />
          {rendering && !loading && (
            <div className="mat-pdf-render-badge">渲染中…</div>
          )}
        </div>
      </div>
    </div>
  );
};
