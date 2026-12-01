import { forwardRef, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpIcon, PaperclipIcon, StopIcon } from "./icons";

interface Props {
  canAsk: boolean;
  isBusy: boolean;
  placeholder: string;
  onSend: (question: string) => void;
  onStop: () => void;
  onUpload: (files: File[]) => void;
}

export interface ComposerHandle {
  focus: () => void;
}

/** The message input: auto-growing textarea, attach button, send / stop. */
const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { canAsk, isBusy, placeholder, onSend, onStop, onUpload },
  ref,
) {
  const [draft, setDraft] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({ focus: () => textRef.current?.focus() }), []);

  const submit = () => {
    const q = draft.trim();
    if (!q || isBusy || !canAsk) return;
    onSend(q);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-1.5 rounded-2xl border border-line bg-surface p-1.5 shadow-lg shadow-black/5 transition focus-within:border-accent/50 focus-within:ring-4 focus-within:ring-accent/10 dark:shadow-black/30"
      >
        <input
          ref={fileRef}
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
          onClick={() => fileRef.current?.click()}
          title="Add PDFs"
          aria-label="Add PDFs"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-raised hover:text-ink"
        >
          <PaperclipIcon className="h-5 w-5" />
        </button>
        <textarea
          ref={textRef}
          value={draft}
          rows={1}
          maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={!canAsk}
          placeholder={placeholder}
          className="field-sizing-content max-h-48 min-h-10 flex-1 resize-none bg-transparent px-1 py-2.5 text-[15px] placeholder:text-faint focus:outline-none disabled:cursor-not-allowed"
        />
        {isBusy ? (
          <button
            type="button"
            onClick={onStop}
            title="Stop generating"
            aria-label="Stop generating"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-canvas transition hover:opacity-80"
          >
            <StopIcon className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canAsk || !draft.trim()}
            title="Send (Enter)"
            aria-label="Send"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-raised disabled:text-faint"
          >
            <ArrowUpIcon className="h-5 w-5" />
          </button>
        )}
      </form>
      <p className="mt-2 text-center text-[11px] text-faint">
        <span className="max-sm:hidden">
          <kbd className="font-sans">Enter</kbd> to send · <kbd className="font-sans">Shift + Enter</kbd> new line ·{" "}
        </span>
        AI answers can be wrong, so check the cited pages
      </p>
    </div>
  );
});

export default Composer;
