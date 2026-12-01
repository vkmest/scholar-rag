import { useRef } from "react";
import type { DocumentMeta, HealthResponse } from "../types";
import { BookIcon, FileIcon, GithubIcon, PlusIcon, RefreshIcon, Spinner, TrashIcon, XIcon } from "./icons";

export const AUTHOR = "Vittorio Vicević";
export const REPO_URL = "https://github.com/vkmest/scholar-rag";

interface Props {
  documents: DocumentMeta[];
  health: HealthResponse | null;
  embedderLabel: string;
  onUpload: (files: File[]) => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
  onRetry: (id: string) => void;
  onClearAll: () => void;
  onClose?: () => void;
}

const formatSize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function DocumentRow({
  doc,
  onRemove,
  onToggle,
  onRetry,
}: {
  doc: DocumentMeta;
  onRemove: () => void;
  onToggle: () => void;
  onRetry: () => void;
}) {
  const enabled = doc.enabled !== false;
  const ready = doc.status === "ready";

  return (
    <li className="group relative rounded-xl px-2.5 py-2 transition hover:bg-raised">
      <div className="flex items-center gap-2.5">
        {ready ? (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={onToggle}
            title={enabled ? "Included in search (click to exclude)" : "Excluded from search (click to include)"}
            className={`relative h-4 w-7 shrink-0 rounded-full transition ${enabled ? "bg-accent" : "bg-line"}`}
          >
            <span
              className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all ${enabled ? "left-3.5" : "left-0.5"}`}
            />
          </button>
        ) : (
          <span className="flex h-4 w-7 shrink-0 items-center justify-center">
            {doc.status === "processing" ? (
              <Spinner className="h-3.5 w-3.5 text-accent" />
            ) : (
              <FileIcon className="h-4 w-4 text-red-500" />
            )}
          </span>
        )}
        <span
          className={`min-w-0 flex-1 truncate text-[13px] font-medium ${enabled || !ready ? "text-ink" : "text-faint line-through decoration-faint/50"}`}
          title={doc.name}
        >
          {doc.name.replace(/\.pdf$/i, "")}
        </span>
        <div className="flex shrink-0 items-center opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 max-lg:opacity-100">
          {doc.status === "error" && (
            <button type="button" onClick={onRetry} title="Try again" className="rounded-md p-1 text-faint hover:text-ink">
              <RefreshIcon className="h-3.5 w-3.5" />
            </button>
          )}
          {doc.status !== "processing" && (
            <button
              type="button"
              onClick={onRemove}
              title="Remove document"
              className="rounded-md p-1 text-faint hover:bg-red-500/10 hover:text-red-500"
            >
              <TrashIcon className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-1 pl-[38px]">
        {doc.status === "processing" ? (
          <>
            <div className="h-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${Math.round((doc.progress ?? 0) * 100)}%` }}
              />
            </div>
            <p className="mt-1 truncate text-[11px] text-muted">{doc.statusText}</p>
          </>
        ) : (
          <p className={`truncate text-[11px] ${doc.status === "error" ? "text-red-500" : "text-faint"}`}>
            {ready ? `${doc.pageCount} pages · ${doc.chunkCount} chunks · ${formatSize(doc.sizeBytes)}` : doc.statusText}
          </p>
        )}
      </div>
    </li>
  );
}

export default function Sidebar({ documents, health, embedderLabel, onUpload, onRemove, onToggle, onRetry, onClearAll, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const ready = documents.filter((d) => d.status === "ready");
  const pages = ready.reduce((sum, d) => sum + d.pageCount, 0);

  return (
    <aside className="flex h-full w-72 flex-col border-r border-line bg-surface">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-sm shadow-indigo-500/30">
          <BookIcon className="h-4.5 w-4.5 text-white" />
        </div>
        <div className="flex-1">
          <h1 className="text-[15px] leading-tight font-semibold tracking-tight">ScholarRAG</h1>
          <p className="text-[11px] text-muted">Chat with your academic PDFs</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="rounded-lg p-1.5 text-muted hover:bg-raised">
            <XIcon className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="px-3">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onUpload(Array.from(e.target.files));
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-sm font-medium text-white shadow-sm shadow-accent/30 transition hover:bg-accent-hover active:scale-[0.99]"
        >
          <PlusIcon className="h-4 w-4" />
          Add PDFs
        </button>
        <p className="mt-1.5 text-center text-[11px] text-faint">or drop files anywhere · max 25 MB each</p>
      </div>

      <div className="mt-4 flex items-baseline justify-between px-4">
        <h2 className="text-[11px] font-semibold tracking-wider text-faint uppercase">Library</h2>
        {ready.length > 0 && (
          <span className="text-[11px] text-faint">
            {ready.length} doc{ready.length === 1 ? "" : "s"} · {pages} pages
          </span>
        )}
      </div>

      <div className="mt-1 min-h-0 flex-1 overflow-y-auto px-1.5">
        {documents.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-faint">No documents yet.</p>
        ) : (
          <ul className="space-y-0.5 pb-2">
            {documents.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                onRemove={() => onRemove(doc.id)}
                onToggle={() => onToggle(doc.id)}
                onRetry={() => onRetry(doc.id)}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-line px-4 py-3">
        {health && (
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[10px] text-muted" title="Answer model">
              {health.chatModel}
            </span>
            <span className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[10px] text-muted" title="Embedding model">
              {embedderLabel}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between text-[11px] text-faint">
          <span>
            by <span className="text-muted">{AUTHOR}</span>
          </span>
          <div className="flex items-center gap-3">
            {documents.length > 0 && (
              <button type="button" onClick={onClearAll} className="hover:text-red-500">
                Reset
              </button>
            )}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-ink">
              <GithubIcon className="h-3.5 w-3.5" /> GitHub
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
