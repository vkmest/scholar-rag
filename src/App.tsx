import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatPanel from "./components/ChatPanel";
import Sidebar from "./components/Sidebar";
import SourcePanel from "./components/SourcePanel";
import { ApiError, fetchHealth } from "./services/api";
import { MAX_FILE_BYTES, askQuestion, ingestPdf, toHistory } from "./services/pipeline";
import { storage } from "./services/storage";
import type { ChatMessage, DocumentMeta, EmbeddedChunk, HealthResponse } from "./types";

const SAMPLE_URL = "/samples/rag-lecture-notes.pdf";
const SAMPLE_NAME = "rag-lecture-notes.pdf";
const SAMPLE_QUESTIONS = [
  "What problem does retrieval-augmented generation solve?",
  "Why do chunks overlap?",
  "How does Reciprocal Rank Fusion combine rankings?",
  "What is the difference between precision@k and MRR?",
];
const GENERIC_QUESTIONS = ["Summarize the main ideas of my documents.", "What are the key definitions introduced?"];

const newId = () => crypto.randomUUID();

const errorText = (err: unknown) =>
  err instanceof ApiError || err instanceof Error ? err.message : "Something went wrong. Please try again.";

export default function App() {
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [chunks, setChunks] = useState<EmbeddedChunk[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ messageId: string; n: number | null } | null>(null);
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState(false);
  const ingestQueue = useRef(Promise.resolve());

  // ---- state helpers -------------------------------------------------------

  const updateDocument = useCallback((id: string, patch: Partial<DocumentMeta>) => {
    setDocuments((docs) =>
      docs.map((d) => {
        if (d.id !== id) return d;
        const next = { ...d, ...patch };
        void storage.putDocument(next);
        return next;
      }),
    );
  }, []);

  const updateMessage = useCallback((id: string, patch: Partial<ChatMessage>, persist = false) => {
    setMessages((msgs) =>
      msgs.map((m) => {
        if (m.id !== id) return m;
        const next = { ...m, ...patch };
        if (persist) void storage.putMessage(next);
        return next;
      }),
    );
  }, []);

  // ---- ingestion -------------------------------------------------------------

  /** Processes one document (new upload or re-index). Runs one at a time to respect API rate limits. */
  const processDocument = useCallback(
    (doc: DocumentMeta, data: ArrayBuffer) => {
      const run = async () => {
        setIsIngesting(true);
        updateDocument(doc.id, { status: "processing", statusText: "Queued…" });
        try {
          const result = await ingestPdf(doc, data, { onStatus: (statusText) => updateDocument(doc.id, { statusText }) });
          await storage.replaceChunks(doc.id, result.chunks);
          setChunks((all) => [...all.filter((c) => c.documentId !== doc.id), ...result.chunks]);
          updateDocument(doc.id, {
            status: "ready",
            statusText: undefined,
            pageCount: result.pageCount,
            chunkCount: result.chunks.length,
          });
        } catch (err) {
          updateDocument(doc.id, { status: "error", statusText: errorText(err) });
        } finally {
          setIsIngesting(false);
        }
      };
      ingestQueue.current = ingestQueue.current.then(run, run);
      return ingestQueue.current;
    },
    [updateDocument],
  );

  const handleUpload = useCallback(
    async (files: File[]) => {
      setNotice(null);
      const skipped: string[] = [];
      for (const file of files) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        if (!isPdf) {
          skipped.push(`${file.name} (not a PDF)`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          skipped.push(`${file.name} (larger than 25 MB)`);
          continue;
        }
        if (documents.some((d) => d.name === file.name && d.sizeBytes === file.size)) {
          skipped.push(`${file.name} (already added)`);
          continue;
        }
        const doc: DocumentMeta = {
          id: newId(),
          name: file.name,
          pageCount: 0,
          chunkCount: 0,
          sizeBytes: file.size,
          addedAt: Date.now(),
          status: "processing",
          statusText: "Queued…",
        };
        await storage.putFile(doc.id, file);
        await storage.putDocument(doc);
        setDocuments((docs) => [...docs, doc]);
        void processDocument(doc, await file.arrayBuffer());
      }
      if (skipped.length) setNotice(`Skipped: ${skipped.join(", ")}`);
    },
    [documents, processDocument],
  );

  const handleLoadSample = useCallback(async () => {
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      await handleUpload([new File([blob], SAMPLE_NAME, { type: "application/pdf" })]);
    } catch {
      setNotice("Could not load the sample PDF.");
    }
  }, [handleUpload]);

  const handleRemove = useCallback(async (id: string) => {
    await storage.deleteDocument(id);
    setDocuments((docs) => docs.filter((d) => d.id !== id));
    setChunks((all) => all.filter((c) => c.documentId !== id));
  }, []);

  // ---- startup: restore from IndexedDB, re-index if the embedding model changed ----

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [saved, h] = await Promise.all([storage.loadAll(), fetchHealth()]);
      if (cancelled) return;
      setHealth(h);
      if (!h) setNotice("The API is not reachable. Is the server running?");
      else if (!h.hasGeminiKey) setNotice("The server has no GEMINI_API_KEY configured, see the README.");
      setDocuments(saved.documents);
      setChunks(saved.chunks);
      setMessages(saved.messages.map((m) => (m.status === "done" || m.status === "error" ? m : { ...m, status: "error" })));

      // Documents whose processing was interrupted, or whose embeddings came from a
      // different model than the server now uses, are re-indexed from the stored PDF.
      for (const doc of saved.documents) {
        const docChunks = saved.chunks.filter((c) => c.documentId === doc.id);
        const stale = h && docChunks.some((c) => c.embeddingModel !== h.embedModel);
        const interrupted = doc.status === "processing";
        if (!stale && !interrupted) continue;
        const blob = await storage.getFile(doc.id);
        if (blob) void processDocument(doc, await blob.arrayBuffer());
        else setDocuments((docs) => docs.map((d) => (d.id === doc.id ? { ...d, status: "error", statusText: "File missing, please re-upload." } : d)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [processDocument]);

  // ---- asking ----------------------------------------------------------------

  const readyChunks = useMemo(() => {
    const ready = new Set(documents.filter((d) => d.status === "ready").map((d) => d.id));
    return chunks.filter((c) => ready.has(c.documentId));
  }, [documents, chunks]);

  const handleSend = useCallback(
    async (question: string) => {
      if (isBusy) return;
      const history = toHistory(messages);
      const userMsg: ChatMessage = { id: newId(), role: "user", content: question, createdAt: Date.now(), status: "done" };
      const botMsg: ChatMessage = {
        id: newId(),
        role: "assistant",
        content: "",
        createdAt: Date.now() + 1,
        status: "thinking",
        stage: "rewriting",
      };
      setMessages((m) => [...m, userMsg, botMsg]);
      void storage.putMessage(userMsg);
      setIsBusy(true);

      let searchInfo: ChatMessage["trace"] = {};
      try {
        const result = await askQuestion(question, history, readyChunks, {
          onStage: (stage) => updateMessage(botMsg.id, { stage }),
          onRetrieved: ({ sources }, info) => {
            searchInfo = info;
            updateMessage(botMsg.id, { sources, trace: info });
            setSelection({ messageId: botMsg.id, n: null });
          },
          onText: (content) => updateMessage(botMsg.id, { content, status: "streaming" }),
        });
        // Persist only the finished answer (never every streamed token).
        updateMessage(
          botMsg.id,
          {
            content: result.text,
            status: "done",
            stage: undefined,
            sources: result.sources,
            trace: { ...searchInfo, model: result.model, retrievalMs: result.retrievalMs, totalMs: result.totalMs },
          },
          true,
        );
      } catch (err) {
        updateMessage(botMsg.id, { content: errorText(err), status: "error", stage: undefined }, true);
      } finally {
        setIsBusy(false);
      }
    },
    [isBusy, messages, readyChunks, updateMessage],
  );

  const handleCite = useCallback((messageId: string, n?: number) => {
    setSelection({ messageId, n: n ?? null });
    setMobileSourcesOpen(true);
  }, []);

  const handleClearChat = useCallback(async () => {
    await storage.clearMessages();
    setMessages([]);
    setSelection(null);
  }, []);

  const handleClearAll = useCallback(async () => {
    if (!window.confirm("Remove all documents and the chat history from this browser?")) return;
    await storage.clearAll();
    setDocuments([]);
    setChunks([]);
    setMessages([]);
    setSelection(null);
    setNotice(null);
  }, []);

  // ---- derived view state --------------------------------------------------------

  const selectedMessage =
    messages.find((m) => m.id === selection?.messageId) ??
    [...messages].reverse().find((m) => m.role === "assistant" && m.sources?.length);
  const selectedSources = selectedMessage?.sources ?? [];
  const focused = selection?.messageId === selectedMessage?.id ? (selection?.n ?? null) : null;
  const canAsk = readyChunks.length > 0;
  const suggestions = documents.some((d) => d.name === SAMPLE_NAME) ? SAMPLE_QUESTIONS : GENERIC_QUESTIONS;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <Sidebar
        documents={documents}
        health={health}
        isIngesting={isIngesting}
        notice={notice}
        onUpload={handleUpload}
        onLoadSample={handleLoadSample}
        onRemove={handleRemove}
        onClearChat={handleClearChat}
        onClearAll={handleClearAll}
        hasMessages={messages.length > 0}
      />

      <main className="flex min-h-0 min-w-0 flex-1 bg-slate-950/40">
        <ChatPanel
          messages={messages}
          isBusy={isBusy}
          canAsk={canAsk}
          suggestions={suggestions}
          selectedMessageId={selectedMessage?.id ?? null}
          onSend={handleSend}
          onCite={handleCite}
        />
      </main>

      <div className="hidden w-96 shrink-0 border-l border-slate-800 xl:block">
        <SourcePanel
          sources={selectedSources}
          focused={focused}
          onFocus={(n) => selectedMessage && setSelection({ messageId: selectedMessage.id, n })}
        />
      </div>

      {mobileSourcesOpen && selectedSources.length > 0 && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60 xl:hidden" onClick={() => setMobileSourcesOpen(false)}>
          <div className="h-full w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <SourcePanel
              sources={selectedSources}
              focused={focused}
              onFocus={(n) => selectedMessage && setSelection({ messageId: selectedMessage.id, n })}
              onClose={() => setMobileSourcesOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
