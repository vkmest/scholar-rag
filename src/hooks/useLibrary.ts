import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchHealth } from "../services/api";
import { createEmbedder, preloadLocalModel } from "../services/embedder";
import { INDEX_VERSION, MAX_FILE_BYTES, ingestPdf } from "../services/pipeline";
import { storage } from "../services/storage";
import type { DocumentMeta, EmbeddedChunk, HealthResponse } from "../types";

export const SAMPLE_URL = "/samples/rag-lecture-notes.pdf";
export const SAMPLE_NAME = "rag-lecture-notes.pdf";

const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/**
 * The user's document library: uploads, processing queue, persistence and
 * which documents are included in searches.
 */
export function useLibrary(notify: (message: string) => void) {
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [chunks, setChunks] = useState<EmbeddedChunk[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const queue = useRef(Promise.resolve());
  const embedder = useMemo(() => createEmbedder(health), [health]);
  // Queued jobs read the embedder at run time (health may arrive after they were queued).
  const embedderRef = useRef(embedder);
  embedderRef.current = embedder;

  const patch = useCallback((id: string, changes: Partial<DocumentMeta>) => {
    setDocuments((docs) =>
      docs.map((d) => {
        if (d.id !== id) return d;
        const next = { ...d, ...changes };
        void storage.putDocument(next);
        return next;
      }),
    );
  }, []);

  /** Documents are processed one at a time to stay within API rate limits. */
  const enqueue = useCallback(
    (doc: DocumentMeta, data: ArrayBuffer) => {
      const run = async () => {
        patch(doc.id, { status: "processing", statusText: "Starting…", progress: 0 });
        try {
          const result = await ingestPdf(doc, data, embedderRef.current, (statusText, progress) =>
            patch(doc.id, { statusText, progress }),
          );
          await storage.replaceChunks(doc.id, result.chunks);
          setChunks((all) => [...all.filter((c) => c.documentId !== doc.id), ...result.chunks]);
          patch(doc.id, {
            status: "ready",
            statusText: undefined,
            progress: 1,
            pageCount: result.pageCount,
            chunkCount: result.chunks.length,
            indexVersion: INDEX_VERSION,
          });
        } catch (err) {
          patch(doc.id, { status: "error", statusText: errorText(err), progress: undefined });
        }
      };
      queue.current = queue.current.then(run, run);
    },
    [patch],
  );

  const upload = useCallback(
    async (files: File[]) => {
      const skipped: string[] = [];
      for (const file of files) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        if (!isPdf) skipped.push(`${file.name} is not a PDF`);
        else if (file.size > MAX_FILE_BYTES) skipped.push(`${file.name} is larger than 25 MB`);
        else if (documents.some((d) => d.name === file.name && d.sizeBytes === file.size))
          skipped.push(`${file.name} is already in your library`);
        else {
          const doc: DocumentMeta = {
            id: crypto.randomUUID(),
            name: file.name,
            pageCount: 0,
            chunkCount: 0,
            sizeBytes: file.size,
            addedAt: Date.now(),
            status: "processing",
            statusText: "Queued…",
            progress: 0,
            enabled: true,
          };
          await storage.putFile(doc.id, file);
          await storage.putDocument(doc);
          setDocuments((docs) => [...docs, doc]);
          enqueue(doc, await file.arrayBuffer());
        }
      }
      if (skipped.length) notify(skipped.join(" · "));
    },
    [documents, enqueue, notify],
  );

  const loadSample = useCallback(async () => {
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error();
      await upload([new File([await res.blob()], SAMPLE_NAME, { type: "application/pdf" })]);
    } catch {
      notify("Could not load the sample PDF.");
    }
  }, [notify, upload]);

  const remove = useCallback(async (id: string) => {
    await storage.deleteDocument(id);
    setDocuments((docs) => docs.filter((d) => d.id !== id));
    setChunks((all) => all.filter((c) => c.documentId !== id));
  }, []);

  const toggle = useCallback(
    (id: string) => {
      const doc = documents.find((d) => d.id === id);
      if (doc) patch(id, { enabled: doc.enabled === false });
    },
    [documents, patch],
  );

  const retry = useCallback(
    async (id: string) => {
      const doc = documents.find((d) => d.id === id);
      const blob = await storage.getFile(id);
      if (doc && blob) enqueue(doc, await blob.arrayBuffer());
    },
    [documents, enqueue],
  );

  const clear = useCallback(async () => {
    await storage.clearAll();
    setDocuments([]);
    setChunks([]);
  }, []);

  // Restore the library and re-index documents that are stale (interrupted,
  // indexed by an older pipeline, or embedded with a different model).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [saved, h] = await Promise.all([storage.loadLibrary(), fetchHealth()]);
      if (cancelled) return;
      setHealth(h);
      embedderRef.current = createEmbedder(h);
      if (!h) notify("The API is not reachable. Is the server running?");
      else if (!h.ok) notify("The server is missing an API key (see the README).");
      // Returning visitor: warm up the (cached) local model so the first question is fast.
      if (saved.documents.length && embedderRef.current.local) preloadLocalModel(embedderRef.current.model);
      setDocuments(saved.documents);
      setChunks(saved.chunks);
      setLoaded(true);

      for (const doc of saved.documents) {
        const docChunks = saved.chunks.filter((c) => c.documentId === doc.id);
        const stale =
          doc.status === "processing" ||
          (doc.status === "ready" && doc.indexVersion !== INDEX_VERSION) ||
          (h && docChunks.some((c) => c.embeddingModel !== embedderRef.current.model));
        if (!stale) continue;
        const blob = await storage.getFile(doc.id);
        if (blob) enqueue(doc, await blob.arrayBuffer());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enqueue, notify]);

  /** Chunks of documents that are ready and enabled for search. */
  const searchable = useMemo(() => {
    const ids = new Set(documents.filter((d) => d.status === "ready" && d.enabled !== false).map((d) => d.id));
    return chunks.filter((c) => ids.has(c.documentId));
  }, [documents, chunks]);

  const isProcessing = documents.some((d) => d.status === "processing");

  return { documents, health, embedder, loaded, searchable, isProcessing, upload, loadSample, remove, toggle, retry, clear };
}
