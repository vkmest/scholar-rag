import { useCallback, useEffect, useRef, useState } from "react";
import Composer, { type ComposerHandle } from "./components/Composer";
import MessageBubble from "./components/MessageBubble";
import Sidebar from "./components/Sidebar";
import SourcePanel from "./components/SourcePanel";
import Welcome from "./components/Welcome";
import { MenuIcon, MoonIcon, PanelRightIcon, PlusIcon, SunIcon, UploadIcon, XIcon } from "./components/icons";
import { useChat } from "./hooks/useChat";
import { SAMPLE_NAME, useLibrary } from "./hooks/useLibrary";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useTheme } from "./hooks/useTheme";

const SAMPLE_QUESTIONS = [
  "What problem does retrieval-augmented generation solve?",
  "Why do chunks overlap, and by how much?",
  "How does Reciprocal Rank Fusion combine rankings?",
  "What is the difference between precision@k and MRR?",
];
const GENERIC_QUESTIONS = [
  "Summarize the main ideas in a few bullet points.",
  "What are the key definitions introduced?",
  "Which formulas are the most important?",
  "What would be good exam questions on this material?",
];

/** Small toast notifications (errors, skipped files). */
function useToasts() {
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const notify = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  return { toasts, notify, dismiss };
}

export default function App() {
  const { theme, toggle: toggleTheme } = useTheme();
  const isWide = useMediaQuery("(min-width: 1280px)");
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const { toasts, notify, dismiss } = useToasts();
  const library = useLibrary(notify);
  const chat = useChat(library.searchable, library.embedder);

  const [menuOpen, setMenuOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [selection, setSelection] = useState<{ messageId: string; n: number | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ComposerHandle>(null);

  const { messages } = chat;
  const lastContent = messages[messages.length - 1]?.content;
  const hasDocuments = library.documents.length > 0;
  const canAsk = library.searchable.length > 0;

  // Keep the newest message in view while it streams (jump instantly on first load).
  const scrolledOnce = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !messages.length) return;
    el.scrollTo({ top: el.scrollHeight, behavior: scrolledOnce.current ? "smooth" : "auto" });
    scrolledOnce.current = true;
  }, [messages.length, lastContent]);

  // Press "/" anywhere to jump to the input.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        composerRef.current?.focus();
      }
      if (e.key === "Escape") {
        setSourcesOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Drop PDFs anywhere on the page.
  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    dragDepth.current++;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (e.dataTransfer.files.length) void library.upload(Array.from(e.dataTransfer.files));
  };

  const handleSend = useCallback(
    (q: string) => {
      setSelection(null);
      void chat.send(q);
    },
    [chat],
  );

  const handleCite = useCallback((messageId: string, n?: number) => {
    setSelection({ messageId, n: n ?? null });
    setSourcesOpen(true);
  }, []);

  const handleClearAll = useCallback(async () => {
    if (!window.confirm("Remove all documents and the chat history from this browser?")) return;
    await chat.clear();
    await library.clear();
    setSelection(null);
  }, [chat, library]);

  // The answer whose sources are shown: the selected one, else the latest with sources.
  const selected =
    messages.find((m) => m.id === selection?.messageId) ??
    [...messages].reverse().find((m) => m.role === "assistant" && m.sources?.length);
  const selectedIndex = selected ? messages.indexOf(selected) : -1;
  const selectedQuestion = selectedIndex > 0 ? messages[selectedIndex - 1]?.content : undefined;
  const focused = selection && selection.messageId === selected?.id ? selection.n : null;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;

  const enabledDocs = library.documents.filter((d) => d.status === "ready" && d.enabled !== false).length;
  const readyDocs = library.documents.filter((d) => d.status === "ready").length;
  const suggestions = library.documents.some((d) => d.name === SAMPLE_NAME) ? SAMPLE_QUESTIONS : GENERIC_QUESTIONS;

  const sidebar = (onClose?: () => void) => (
    <Sidebar
      documents={library.documents}
      health={library.health}
      embedderLabel={library.embedder.label}
      onUpload={library.upload}
      onRemove={library.remove}
      onToggle={library.toggle}
      onRetry={library.retry}
      onClearAll={handleClearAll}
      onClose={onClose}
    />
  );

  return (
    <div
      className="flex h-full overflow-hidden bg-canvas text-ink"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      {/* Library: fixed on desktop, drawer on mobile */}
      {isDesktop && <div className="shrink-0">{sidebar()}</div>}
      {!isDesktop && menuOpen && (
        <div className="fixed inset-0 z-40 flex bg-black/40 backdrop-blur-[2px]" onClick={() => setMenuOpen(false)}>
          <div className="h-full shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {sidebar(() => setMenuOpen(false))}
          </div>
        </div>
      )}

      {/* Chat */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-canvas/80 px-3 backdrop-blur sm:px-4">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open library"
            className="rounded-lg p-2 text-muted hover:bg-raised hover:text-ink lg:hidden"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            {readyDocs > 0 ? (
              <p className="truncate text-sm">
                <span className="font-medium">Searching {enabledDocs === readyDocs ? "all" : enabledDocs} of {readyDocs}</span>{" "}
                <span className="text-muted">document{readyDocs === 1 ? "" : "s"}</span>
              </p>
            ) : (
              <p className="truncate text-sm font-medium lg:hidden">ScholarRAG</p>
            )}
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void chat.clear();
                setSelection(null);
              }}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-muted hover:bg-raised hover:text-ink"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="max-sm:hidden">New chat</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            className="rounded-lg p-2 text-muted hover:bg-raised hover:text-ink"
          >
            {theme === "dark" ? <SunIcon className="h-[18px] w-[18px]" /> : <MoonIcon className="h-[18px] w-[18px]" />}
          </button>
          <button
            type="button"
            onClick={() => setSourcesOpen((o) => !o)}
            aria-label="Toggle sources panel"
            title="Sources"
            className={`rounded-lg p-2 hover:bg-raised hover:text-ink ${sourcesOpen ? "text-accent-ink" : "text-muted"}`}
          >
            <PanelRightIcon className="h-[18px] w-[18px]" />
          </button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <Welcome
              hasDocuments={hasDocuments}
              isProcessing={library.isProcessing && !canAsk}
              documentCount={enabledDocs}
              suggestions={suggestions}
              onUpload={library.upload}
              onLoadSample={library.loadSample}
              onAsk={handleSend}
            />
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-7 px-4 py-8">
              {messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  isSelected={sourcesOpen && m.id === selected?.id}
                  canRetry={!chat.isBusy && m.id === lastAssistantId && (m.status === "error" || m.status === "done")}
                  onCite={handleCite}
                  onRetry={chat.retry}
                />
              ))}
            </div>
          )}
        </div>

        {(hasDocuments || messages.length > 0) && (
          <div className="shrink-0 px-3 pt-2 pb-3 sm:px-4">
            <Composer
              ref={composerRef}
              canAsk={canAsk}
              isBusy={chat.isBusy}
              placeholder={
                canAsk
                  ? "Ask anything about your documents…"
                  : library.isProcessing
                    ? "Indexing your documents…"
                    : "Turn on at least one document to ask questions"
              }
              onSend={handleSend}
              onStop={chat.stop}
              onUpload={library.upload}
            />
          </div>
        )}
      </main>

      {/* Sources: side panel on wide screens, drawer otherwise */}
      {sourcesOpen &&
        (() => {
          const panel = (
            <SourcePanel
              sources={selected?.sources ?? []}
              focused={focused}
              query={selectedQuestion}
              onFocus={(n) => selected && setSelection({ messageId: selected.id, n })}
              onClose={() => setSourcesOpen(false)}
            />
          );
          return isWide ? (
            <div className="w-[400px] shrink-0 border-l border-line">{panel}</div>
          ) : (
            <div className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-[2px]" onClick={() => setSourcesOpen(false)}>
              <div className="animate-fade-up h-full w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
                {panel}
              </div>
            </div>
          );
        })()}

      {/* Drop zone overlay */}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-accent/10 p-6 backdrop-blur-sm">
          <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-accent bg-surface/90 px-12 py-10 shadow-2xl">
            <UploadIcon className="h-8 w-8 text-accent" />
            <p className="mt-3 text-lg font-semibold">Drop PDFs to add them</p>
            <p className="text-sm text-muted">They are processed in your browser</p>
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="animate-fade-up pointer-events-auto flex max-w-md items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm shadow-xl"
          >
            <span className="flex-1">{t.text}</span>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-faint hover:text-ink">
              <XIcon className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
