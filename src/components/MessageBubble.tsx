import { memo, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { CITE_HREF_PREFIX, linkCitations } from "../rag/citations";
import type { ChatMessage } from "../types";
import { Spinner } from "./icons";

interface Props {
  message: ChatMessage;
  isSelected: boolean;
  onCite: (messageId: string, n?: number) => void;
}

const STAGE_TEXT: Record<string, string> = {
  rewriting: "Understanding your question…",
  searching: "Searching your documents…",
  answering: "Writing the answer…",
};

function MessageBubble({ message, isSelected, onCite }: Props) {
  const sources = message.sources ?? [];
  const content = useMemo(
    () => linkCitations(message.content, new Set(sources.map((s) => s.n))),
    [message.content, sources],
  );

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-indigo-600 px-4 py-2.5 whitespace-pre-wrap text-white">
          {message.content}
        </div>
      </div>
    );
  }

  const thinking = message.status === "thinking" || (message.status === "streaming" && !message.content);
  const stage = message.stage ?? "rewriting";

  return (
    <div className="flex justify-start">
      <div
        className={`w-full max-w-[92%] rounded-2xl rounded-bl-md border px-4 py-3 transition-colors ${
          message.status === "error"
            ? "border-red-500/30 bg-red-500/5"
            : isSelected
              ? "border-indigo-500/40 bg-slate-900"
              : "border-slate-800 bg-slate-900/70"
        }`}
      >
        {thinking ? (
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <Spinner className="h-4 w-4 text-indigo-400" />
            {STAGE_TEXT[stage]}
          </div>
        ) : (
          <div className="prose prose-sm prose-invert max-w-none prose-p:my-2 prose-pre:bg-slate-950 prose-table:text-xs">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={{
                a: ({ href, children }) => {
                  if (href?.startsWith(CITE_HREF_PREFIX)) {
                    const n = Number(href.slice(CITE_HREF_PREFIX.length));
                    const src = sources.find((s) => s.n === n);
                    return (
                      <button
                        type="button"
                        onClick={() => onCite(message.id, n)}
                        title={src ? `${src.documentName}, page ${src.page}` : undefined}
                        className="mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-md bg-indigo-500/20 px-1 align-middle font-mono text-[11px] font-semibold text-indigo-200 no-underline transition hover:bg-indigo-500/40"
                      >
                        {children}
                      </button>
                    );
                  }
                  return (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  );
                },
              }}
            >
              {content}
            </ReactMarkdown>
          </div>
        )}

        {sources.length > 0 && message.status === "done" && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2.5">
            <button
              type="button"
              onClick={() => onCite(message.id)}
              className="mr-1 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Sources:
            </button>
            {sources.map((s) => (
              <button
                key={s.n}
                type="button"
                onClick={() => onCite(message.id, s.n)}
                className="max-w-56 truncate rounded-md border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[11px] text-slate-300 transition hover:border-indigo-500/60 hover:text-white"
                title={`${s.documentName}, page ${s.page}`}
              >
                <span className="font-mono text-indigo-300">{s.n}</span> {s.documentName.replace(/\.pdf$/i, "")} · p.{s.page}
              </button>
            ))}
          </div>
        )}

        {message.trace?.searchQueries && message.status === "done" && (
          <details className="mt-2 text-[11px] text-slate-500">
            <summary className="cursor-pointer select-none hover:text-slate-300">How this was answered</summary>
            <div className="mt-1.5 space-y-1 pl-3">
              <p>
                <span className="text-slate-400">Searched for:</span> {message.trace.searchQueries.join(" · ")}
              </p>
              <p>
                <span className="text-slate-400">Retrieval:</span> hybrid (vectors + BM25, RRF) in{" "}
                {Math.round(message.trace.retrievalMs ?? 0)} ms · total {((message.trace.totalMs ?? 0) / 1000).toFixed(1)} s
                {message.trace.model && (
                  <>
                    {" "}
                    · <span className="font-mono">{message.trace.model}</span>
                  </>
                )}
              </p>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

export default memo(MessageBubble);
