import { useRef } from "react";
import { LayersIcon, QuoteIcon, ShieldIcon, SparklesIcon, UploadIcon } from "./icons";

interface Props {
  hasDocuments: boolean;
  isProcessing: boolean;
  documentCount: number;
  suggestions: string[];
  onUpload: (files: File[]) => void;
  onLoadSample: () => void;
  onAsk: (question: string) => void;
}

const FEATURES = [
  {
    icon: LayersIcon,
    title: "Hybrid search",
    text: "Meaning-based vector search plus exact keyword matching (BM25), fused with RRF.",
  },
  {
    icon: QuoteIcon,
    title: "Page-level citations",
    text: "Every claim links to the passage and the original PDF page it came from.",
  },
  {
    icon: ShieldIcon,
    title: "Private by design",
    text: "PDFs are indexed by an AI model running on your device. Nothing is stored on a server.",
  },
];

/** First screen: onboarding when the library is empty, suggestions once documents are ready. */
export default function Welcome({
  hasDocuments,
  isProcessing,
  documentCount,
  suggestions,
  onUpload,
  onLoadSample,
  onAsk,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  if (hasDocuments) {
    return (
      <div className="animate-fade-up flex flex-col items-center px-4 pt-[12vh] text-center">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-accent-soft">
          <SparklesIcon className="h-5 w-5 text-accent-ink" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">
          {isProcessing ? "Indexing your documents…" : "What would you like to know?"}
        </h2>
        <p className="mt-2 max-w-md text-sm text-muted">
          {isProcessing
            ? "This takes a few seconds per document. You can start asking as soon as one is ready."
            : `Ask anything about your ${documentCount === 1 ? "document" : `${documentCount} documents`}. Answers cite the exact pages.`}
        </p>
        {!isProcessing && (
          <div className="mt-8 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onAsk(s)}
                className="rounded-2xl border border-line bg-surface px-4 py-3.5 text-left text-sm text-muted shadow-sm transition hover:-translate-y-0.5 hover:border-accent/40 hover:text-ink hover:shadow-md"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="animate-fade-up mx-auto flex max-w-3xl flex-col items-center px-4 pt-[9vh] pb-10 text-center">
      <span className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted shadow-sm">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Retrieval-augmented generation for students
      </span>
      <h2 className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
        Ask your PDFs.{" "}
        <span className="bg-gradient-to-r from-indigo-500 to-violet-500 bg-clip-text text-transparent">
          Get answers with page citations.
        </span>
      </h2>
      <p className="mt-4 max-w-xl text-base text-pretty text-muted">
        Drop in lecture notes, papers or textbooks and chat with them. Every answer is grounded in your documents, so you
        can check it in one click.
      </p>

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
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-medium text-white shadow-lg shadow-accent/25 transition hover:bg-accent-hover active:scale-[0.98]"
        >
          <UploadIcon className="h-4 w-4" />
          Upload your PDFs
        </button>
        <button
          type="button"
          onClick={onLoadSample}
          className="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface px-5 py-3 text-sm font-medium shadow-sm transition hover:border-accent/40 active:scale-[0.98]"
        >
          <SparklesIcon className="h-4 w-4 text-amber-500" />
          Try a sample document
        </button>
      </div>

      <div className="mt-14 grid w-full gap-3 text-left sm:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
            <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft">
              <Icon className="h-4 w-4 text-accent-ink" />
            </div>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
