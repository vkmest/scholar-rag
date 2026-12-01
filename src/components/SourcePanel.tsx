import { useEffect, useRef, useState } from "react";
import { renderPdfPage } from "../services/pdf";
import { storage } from "../services/storage";
import type { Source } from "../types";
import { FileIcon, Spinner, XIcon } from "./icons";

interface Props {
  sources: Source[];
  focused: number | null;
  onFocus: (n: number) => void;
  onClose?: () => void;
}

/** Renders the actual PDF page a source came from. */
function PagePreview({ source }: { source: Source }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    (async () => {
      const blob = await storage.getFile(source.documentId);
      if (!blob || !canvasRef.current || cancelled) return setState("missing");
      try {
        await renderPdfPage(blob, source.page, canvasRef.current, wrapRef.current?.clientWidth ?? 320);
        if (!cancelled) setState("ready");
      } catch {
        if (!cancelled) setState("missing");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source.documentId, source.page]);

  return (
    <div ref={wrapRef} className="relative mt-3 overflow-hidden rounded-lg border border-slate-700 bg-white">
      {state === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
          <Spinner className="h-5 w-5 text-indigo-400" />
        </div>
      )}
      {state === "missing" && <p className="bg-slate-900 p-3 text-xs text-slate-400">Page preview unavailable.</p>}
      <canvas ref={canvasRef} className={state === "ready" ? "block" : "invisible h-40"} />
    </div>
  );
}

export default function SourcePanel({ sources, focused, onFocus, onClose }: Props) {
  const [showPage, setShowPage] = useState(true);
  const focusedRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    focusedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focused]);

  return (
    <aside className="flex h-full w-full flex-col bg-slate-950">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Sources</h2>
          <p className="text-[11px] text-slate-500">Passages the answer was based on</p>
        </div>
        <div className="flex items-center gap-3">
          {sources.length > 0 && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400 select-none">
              <input
                type="checkbox"
                checked={showPage}
                onChange={(e) => setShowPage(e.target.checked)}
                className="accent-indigo-500"
              />
              Show page
            </label>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close sources" className="text-slate-400 hover:text-white">
              <XIcon className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {sources.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-500">
          Ask a question. The passages used for the answer will show up here.
        </div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {sources.map((s) => {
            const active = s.n === focused;
            return (
              <li
                key={s.n}
                ref={active ? focusedRef : undefined}
                className={`rounded-xl border p-3 transition-colors ${
                  active ? "border-indigo-500/60 bg-indigo-500/5" : "border-slate-800 bg-slate-900/50"
                }`}
              >
                <button type="button" onClick={() => onFocus(s.n)} className="flex w-full items-start gap-2 text-left">
                  <span className="mt-0.5 flex h-5 min-w-5 items-center justify-center rounded-md bg-indigo-500/20 font-mono text-[11px] font-semibold text-indigo-200">
                    {s.n}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                      <FileIcon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="truncate">{s.documentName}</span>
                      <span className="shrink-0 text-slate-500">· page {s.page}</span>
                    </span>
                    <span
                      className={`mt-1.5 block text-xs leading-relaxed text-slate-400 ${active ? "" : "line-clamp-3"}`}
                    >
                      {s.text}
                    </span>
                  </span>
                </button>
                {active && showPage && <PagePreview source={s} />}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
