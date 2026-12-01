import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tokenize } from "../rag/bm25";
import { renderPdfPage } from "../services/pdf";
import { storage } from "../services/storage";
import type { Source } from "../types";
import { FileIcon, Spinner, XIcon } from "./icons";

interface Props {
  sources: Source[];
  focused: number | null;
  query?: string;
  onFocus: (n: number) => void;
  onClose: () => void;
}

/** Renders the actual PDF page a source came from. */
function PagePreview({ source }: { source: Source }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    (async () => {
      const blob = await storage.getFile(source.documentId);
      if (cancelled) return;
      if (!blob) return setState("missing");
      try {
        const canvas = await renderPdfPage(blob, source.page, wrapRef.current?.clientWidth ?? 320);
        if (cancelled || !holderRef.current) return;
        canvas.className = "block";
        holderRef.current.replaceChildren(canvas);
        setState("ready");
      } catch {
        if (!cancelled) setState("missing");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source.documentId, source.page]);

  return (
    <div ref={wrapRef} className="relative mt-3 overflow-hidden rounded-lg border border-line bg-white shadow-sm">
      {state === "loading" && (
        <div className="flex h-48 items-center justify-center bg-raised">
          <Spinner className="h-5 w-5 text-accent" />
        </div>
      )}
      {state === "missing" && <p className="bg-raised p-3 text-xs text-muted">Page preview unavailable.</p>}
      <div ref={holderRef} className={state === "ready" ? "" : "hidden"} />
    </div>
  );
}

/** Highlights words from the question inside a passage. */
function Highlighted({ text, terms }: { text: string; terms: Set<string> }) {
  if (!terms.size) return <>{text}</>;
  const parts: ReactNode[] = [];
  text.split(/(\p{L}[\p{L}\p{N}]*)/u).forEach((part, i) => {
    const token = tokenize(part)[0];
    parts.push(i % 2 === 1 && token && terms.has(token) ? <mark key={i}>{part}</mark> : part);
  });
  return <>{parts}</>;
}

export default function SourcePanel({ sources, focused, query, onFocus, onClose }: Props) {
  const [showPage, setShowPage] = useState(true);
  const focusedRef = useRef<HTMLLIElement>(null);
  const terms = useMemo(() => new Set(tokenize(query ?? "").filter((t) => t.length > 2)), [query]);

  useEffect(() => {
    focusedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focused]);

  return (
    <aside className="flex h-full w-full flex-col bg-surface">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Sources</h2>
          <p className="text-[11px] text-faint">Passages the answer is based on</p>
        </div>
        <div className="flex items-center gap-2">
          {sources.length > 0 && (
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-muted select-none hover:bg-raised">
              <input
                type="checkbox"
                checked={showPage}
                onChange={(e) => setShowPage(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Page preview
            </label>
          )}
          <button type="button" onClick={onClose} aria-label="Close sources" className="rounded-lg p-1.5 text-muted hover:bg-raised hover:text-ink">
            <XIcon className="h-4.5 w-4.5" />
          </button>
        </div>
      </header>

      {sources.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-faint">
          Ask a question and the passages used for the answer will appear here.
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
                  active ? "border-accent/50 bg-accent-soft/50 ring-2 ring-accent/10" : "border-line hover:border-faint/50"
                }`}
              >
                <button type="button" onClick={() => onFocus(s.n)} className="flex w-full items-start gap-2.5 text-left">
                  <span
                    className={`mt-px flex h-5 min-w-5 items-center justify-center rounded-md font-mono text-[10.5px] font-semibold ${active ? "bg-accent text-white" : "bg-accent-soft text-accent-ink"}`}
                  >
                    {s.n}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium">
                      <FileIcon className="h-3.5 w-3.5 shrink-0 text-faint" />
                      <span className="truncate">{s.documentName}</span>
                      <span className="shrink-0 rounded bg-raised px-1.5 py-px text-[10px] text-muted">p. {s.page}</span>
                    </span>
                    <span className={`mt-1.5 block text-[13px] leading-relaxed text-muted ${active ? "" : "line-clamp-3"}`}>
                      <Highlighted text={s.text} terms={terms} />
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
