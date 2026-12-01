import { memo, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { CITE_HREF_PREFIX, linkCitations } from "../rag/citations";
import { normalizeMath } from "../rag/markdown";
import type { ChatMessage } from "../types";
import { BookIcon, CheckIcon, CopyIcon, RefreshIcon, Spinner } from "./icons";

interface Props {
  message: ChatMessage;
  isSelected: boolean;
  canRetry: boolean;
  onCite: (messageId: string, n?: number) => void;
  onRetry: (messageId: string) => void;
}

const STAGES = [
  { key: "rewriting", label: "Understanding the question" },
  { key: "searching", label: "Searching your documents" },
  { key: "answering", label: "Writing the answer" },
] as const;

/** Shows which pipeline step is running while the answer is being prepared. */
function Progress({ stage }: { stage: ChatMessage["stage"] }) {
  const current = STAGES.findIndex((s) => s.key === (stage ?? "rewriting"));
  return (
    <ol className="space-y-1.5 py-1 text-sm">
      {STAGES.map((s, i) => (
        <li
          key={s.key}
          className={`flex items-center gap-2 transition ${i < current ? "text-faint" : i === current ? "text-ink" : "text-faint/60"}`}
        >
          {i < current ? (
            <CheckIcon className="h-4 w-4 text-emerald-500" />
          ) : i === current ? (
            <Spinner className="h-4 w-4 text-accent" />
          ) : (
            <span className="mx-1.5 h-1 w-1 rounded-full bg-current" />
          )}
          {s.label}
        </li>
      ))}
    </ol>
  );
}

function MessageBubble({ message, isSelected, canRetry, onCite, onRetry }: Props) {
  const [copied, setCopied] = useState(false);
  const sources = message.sources ?? [];
  const content = useMemo(
    () => linkCitations(normalizeMath(message.content), new Set(sources.map((s) => s.n))),
    [message.content, sources],
  );

  if (message.role === "user") {
    return (
      <div className="animate-fade-up flex justify-end">
        <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-accent px-4 py-2.5 text-[15px] whitespace-pre-wrap text-white shadow-sm">
          {message.content}
        </div>
      </div>
    );
  }

  const waiting = message.status === "thinking" || (message.status === "streaming" && !message.content);
  const streaming = message.status === "streaming" && !!message.content;
  const done = message.status === "done";
  const error = message.status === "error";

  const copy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="animate-fade-up flex gap-3">
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${error ? "bg-red-500/10" : "bg-gradient-to-br from-indigo-500 to-violet-600"}`}
      >
        <BookIcon className={`h-3.5 w-3.5 ${error ? "text-red-500" : "text-white"}`} />
      </div>

      <div className="min-w-0 flex-1">
        {waiting ? (
          <Progress stage={message.stage} />
        ) : error ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/5 px-3.5 py-2.5 text-sm text-red-600 dark:text-red-300">
            {message.content}
          </div>
        ) : (
          <div
            className={`prose prose-slate max-w-none text-[15px] leading-relaxed dark:prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-h1:text-xl prose-h2:text-lg prose-h3:text-base prose-p:my-2.5 prose-a:text-accent-ink prose-strong:text-ink prose-code:rounded prose-code:bg-raised prose-code:px-1 prose-code:py-0.5 prose-code:before:content-none prose-code:after:content-none prose-pre:bg-raised prose-pre:text-ink prose-li:my-0.5 ${streaming ? "streaming-caret" : ""}`}
          >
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
                        className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-px items-center justify-center rounded-md bg-accent-soft px-1 align-middle font-mono text-[10.5px] font-semibold text-accent-ink no-underline transition hover:bg-accent hover:text-white"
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

        {(done || error) && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {done && sources.length > 0 && (
              <button
                type="button"
                onClick={() => onCite(message.id)}
                className={`mr-1 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition ${
                  isSelected ? "border-accent/40 bg-accent-soft text-accent-ink" : "border-line text-muted hover:text-ink"
                }`}
              >
                <span className="flex -space-x-1">
                  {[...new Set(sources.map((s) => s.page))].slice(0, 3).map((p) => (
                    <span
                      key={p}
                      className="flex h-4 min-w-4 items-center justify-center rounded border border-surface bg-raised px-0.5 font-mono text-[9px] text-muted"
                    >
                      {p}
                    </span>
                  ))}
                </span>
                {sources.length} sources
              </button>
            )}
            {done && (
              <button
                type="button"
                onClick={copy}
                title="Copy answer"
                className="rounded-lg p-1.5 text-faint transition hover:bg-raised hover:text-ink"
              >
                {copied ? <CheckIcon className="h-4 w-4 text-emerald-500" /> : <CopyIcon className="h-4 w-4" />}
              </button>
            )}
            {canRetry && (
              <button
                type="button"
                onClick={() => onRetry(message.id)}
                title="Ask again"
                className="flex items-center gap-1 rounded-lg p-1.5 text-xs text-faint transition hover:bg-raised hover:text-ink"
              >
                <RefreshIcon className="h-4 w-4" />
                {error && "Try again"}
              </button>
            )}
            {done && message.trace?.searchQueries && (
              <details className="group ml-1 text-xs text-faint">
                <summary className="cursor-pointer list-none rounded-lg px-1.5 py-1 select-none hover:bg-raised hover:text-ink">
                  How it was answered
                </summary>
                <div className="mt-1.5 w-full space-y-1 rounded-xl border border-line bg-surface p-3 text-muted">
                  {message.trace.standaloneQuestion && (
                    <p>
                      <span className="text-faint">Understood as:</span> {message.trace.standaloneQuestion}
                    </p>
                  )}
                  <p>
                    <span className="text-faint">Searched for:</span> {message.trace.searchQueries.join(" · ")}
                  </p>
                  <p>
                    <span className="text-faint">Retrieval:</span> hybrid (vectors + BM25, fused with RRF) in{" "}
                    {Math.round(message.trace.retrievalMs ?? 0)} ms · total{" "}
                    {((message.trace.totalMs ?? 0) / 1000).toFixed(1)} s
                    {message.trace.model && <> · {message.trace.model}</>}
                  </p>
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(MessageBubble);
