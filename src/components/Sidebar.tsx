import { useRef, useState, type DragEvent } from "react";
import type { DocumentMeta, HealthResponse } from "../types";
import { BookIcon, FileIcon, GithubIcon, SparklesIcon, Spinner, TrashIcon, UploadIcon } from "./icons";

export const AUTHOR = "Vittorio Vicević";
export const REPO_URL = "https://github.com/vkmest/scholar-rag";

interface Props {
  documents: DocumentMeta[];
  health: HealthResponse | null;
  isIngesting: boolean;
  notice: string | null;
  onUpload: (files: File[]) => void;
  onLoadSample: () => void;
  onRemove: (id: string) => void;
  onClearChat: () => void;
  onClearAll: () => void;
  hasMessages: boolean;
}

const formatSize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export default function Sidebar({
  documents,
  health,
  isIngesting,
  notice,
  onUpload,
  onLoadSample,
  onRemove,
  onClearChat,
  onClearAll,
  hasMessages,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) onUpload(Array.from(e.dataTransfer.files));
  };

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-800 bg-slate-950 md:h-full md:w-80 md:border-r md:border-b-0">
      <div className="flex items-center gap-3 px-5 pt-5 pb-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 shadow-lg shadow-indigo-600/20">
          <BookIcon className="h-5 w-5 text-white" />
        </div>
        <div>
          <h1 className="text-lg leading-tight font-semibold text-white">ScholarRAG</h1>
          <p className="text-xs text-slate-400">Chat with your academic PDFs</p>
        </div>
      </div>

      <div className="px-4">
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
          disabled={isIngesting}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors disabled:cursor-wait disabled:opacity-60 ${
            dragging ? "border-indigo-400 bg-indigo-500/10" : "border-slate-700 hover:border-slate-500 hover:bg-slate-900"
          }`}
        >
          {isIngesting ? <Spinner className="h-6 w-6 text-indigo-400" /> : <UploadIcon className="h-6 w-6 text-indigo-400" />}
          <span className="mt-2 text-sm font-medium text-slate-200">
            {isIngesting ? "Processing…" : "Upload PDFs"}
          </span>
          <span className="text-xs text-slate-500">click or drag & drop · max 25 MB</span>
        </button>

        {!documents.length && (
          <button
            type="button"
            disabled={isIngesting}
            onClick={onLoadSample}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 transition-colors hover:border-indigo-500/60 hover:text-white disabled:opacity-50"
          >
            <SparklesIcon className="h-4 w-4 text-amber-300" />
            Try it with a sample PDF
          </button>
        )}

        {notice && <p className="mt-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{notice}</p>}
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-4 max-md:max-h-48">
        {documents.length > 0 && (
          <h2 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">
            Documents ({documents.length})
          </h2>
        )}
        <ul className="space-y-1.5">
          {documents.map((doc) => (
            <li key={doc.id} className="group rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <div className="flex items-center gap-2">
                <FileIcon
                  className={`h-4 w-4 shrink-0 ${doc.status === "error" ? "text-red-400" : "text-indigo-400"}`}
                />
                <span className="flex-1 truncate text-sm text-slate-200" title={doc.name}>
                  {doc.name}
                </span>
                {doc.status === "processing" ? (
                  <Spinner className="h-4 w-4 text-indigo-400" />
                ) : (
                  <button
                    type="button"
                    onClick={() => onRemove(doc.id)}
                    title="Remove document"
                    className="rounded p-1 text-slate-500 opacity-60 transition hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className={`mt-0.5 pl-6 text-[11px] ${doc.status === "error" ? "text-red-300" : "text-slate-500"}`}>
                {doc.status === "ready"
                  ? `${doc.pageCount} pages · ${doc.chunkCount} chunks · ${formatSize(doc.sizeBytes)}`
                  : doc.statusText}
              </p>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3 border-t border-slate-800 px-4 py-4 max-md:hidden">
        {(hasMessages || documents.length > 0) && (
          <div className="flex gap-2">
            {hasMessages && (
              <button
                type="button"
                onClick={onClearChat}
                className="flex-1 rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-400 transition hover:border-slate-600 hover:text-slate-200"
              >
                New chat
              </button>
            )}
            <button
              type="button"
              onClick={onClearAll}
              className="flex-1 rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-400 transition hover:border-red-500/50 hover:text-red-300"
            >
              Clear everything
            </button>
          </div>
        )}
        {health && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
            <dt>Answers</dt>
            <dd className="truncate text-right font-mono text-slate-400">{health.chatModel}</dd>
            <dt>Embeddings</dt>
            <dd className="truncate text-right font-mono text-slate-400">{health.embedModel}</dd>
          </dl>
        )}
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>
            Built by <span className="text-slate-300">{AUTHOR}</span>
          </span>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-slate-200">
            <GithubIcon className="h-3.5 w-3.5" /> Source
          </a>
        </div>
      </div>
    </aside>
  );
}
