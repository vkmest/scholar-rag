import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ChatMessage, DocumentMeta, EmbeddedChunk } from "../types";

/**
 * Everything lives in the browser (IndexedDB): uploaded PDFs, their chunks +
 * embeddings and the chat history. Nothing is stored on the server.
 *
 * Unlike a single "state" blob, each kind of record has its own store, so
 * saving a chat message never rewrites thousands of embedding vectors.
 */
interface ScholarDb extends DBSchema {
  documents: { key: string; value: DocumentMeta };
  files: { key: string; value: { documentId: string; blob: Blob } };
  chunks: { key: string; value: EmbeddedChunk; indexes: { byDocument: string } };
  messages: { key: string; value: ChatMessage; indexes: { byCreatedAt: number } };
}

let dbPromise: Promise<IDBPDatabase<ScholarDb>> | null = null;

const db = () =>
  (dbPromise ??= openDB<ScholarDb>("scholar-rag", 1, {
    upgrade(database) {
      database.createObjectStore("documents", { keyPath: "id" });
      database.createObjectStore("files", { keyPath: "documentId" });
      database.createObjectStore("chunks", { keyPath: "id" }).createIndex("byDocument", "documentId");
      database.createObjectStore("messages", { keyPath: "id" }).createIndex("byCreatedAt", "createdAt");
    },
  }));

export const storage = {
  async loadLibrary() {
    const d = await db();
    const [documents, chunks] = await Promise.all([d.getAll("documents"), d.getAll("chunks")]);
    documents.sort((a, b) => a.addedAt - b.addedAt);
    chunks.sort((a, b) => (a.documentId === b.documentId ? a.index - b.index : a.documentId < b.documentId ? -1 : 1));
    return { documents, chunks };
  },

  async loadMessages() {
    return (await db()).getAllFromIndex("messages", "byCreatedAt");
  },

  async putDocument(doc: DocumentMeta) {
    await (await db()).put("documents", doc);
  },

  async putFile(documentId: string, blob: Blob) {
    await (await db()).put("files", { documentId, blob });
  },

  async getFile(documentId: string): Promise<Blob | undefined> {
    return (await (await db()).get("files", documentId))?.blob;
  },

  /** Replaces all chunks of a document in one transaction. */
  async replaceChunks(documentId: string, chunks: EmbeddedChunk[]) {
    const tx = (await db()).transaction("chunks", "readwrite");
    const keys = await tx.store.index("byDocument").getAllKeys(documentId);
    await Promise.all([...keys.map((k) => tx.store.delete(k)), ...chunks.map((c) => tx.store.put(c))]);
    await tx.done;
  },

  async deleteDocument(documentId: string) {
    const tx = (await db()).transaction(["documents", "files", "chunks"], "readwrite");
    const keys = await tx.objectStore("chunks").index("byDocument").getAllKeys(documentId);
    await Promise.all([
      tx.objectStore("documents").delete(documentId),
      tx.objectStore("files").delete(documentId),
      ...keys.map((k) => tx.objectStore("chunks").delete(k)),
    ]);
    await tx.done;
  },

  async putMessage(message: ChatMessage) {
    await (await db()).put("messages", message);
  },

  async deleteMessage(id: string) {
    await (await db()).delete("messages", id);
  },

  async clearMessages() {
    await (await db()).clear("messages");
  },

  async clearAll() {
    const tx = (await db()).transaction(["documents", "files", "chunks", "messages"], "readwrite");
    await Promise.all([
      tx.objectStore("documents").clear(),
      tx.objectStore("files").clear(),
      tx.objectStore("chunks").clear(),
      tx.objectStore("messages").clear(),
    ]);
    await tx.done;
  },
};
