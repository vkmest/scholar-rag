import { useCallback, useEffect, useRef, useState } from "react";
import { askQuestion, toHistory } from "../services/pipeline";
import { storage } from "../services/storage";
import type { Embedder } from "../services/embedder";
import type { ChatMessage, EmbeddedChunk } from "../types";

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

/** Chat state: sending questions, streaming answers, stop/retry and persistence. */
export function useChat(searchable: EmbeddedChunk[], embedder: Embedder) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // Restore the chat. An answer that was still in progress when the page closed
  // is shown as interrupted, so the user can retry it.
  useEffect(() => {
    storage.loadMessages().then((saved) =>
      setMessages(
        saved.map((m): ChatMessage =>
          m.status === "done" || m.status === "error"
            ? m
            : m.content
              ? { ...m, status: "done", stage: undefined, content: `${m.content}

_(interrupted)_` }
              : { ...m, status: "error", stage: undefined, content: "This answer was interrupted. Try again." },
        ),
      ),
    );
  }, []);

  const patch = useCallback((id: string, changes: Partial<ChatMessage>, persist = false) => {
    setMessages((msgs) =>
      msgs.map((m) => {
        if (m.id !== id) return m;
        const next = { ...m, ...changes };
        if (persist) void storage.putMessage(next);
        return next;
      }),
    );
  }, []);

  const send = useCallback(
    async (question: string) => {
      if (isBusy || !question.trim()) return;
      const history = toHistory(messagesRef.current);
      const now = Date.now();
      const userMsg: ChatMessage = { id: crypto.randomUUID(), role: "user", content: question, createdAt: now, status: "done" };
      const botId = crypto.randomUUID();
      const placeholder: ChatMessage = {
        id: botId,
        role: "assistant",
        content: "",
        createdAt: now + 1,
        status: "thinking",
        stage: "rewriting",
      };
      setMessages((m) => [...m, userMsg, placeholder]);
      void storage.putMessage(userMsg);
      void storage.putMessage(placeholder);

      const controller = new AbortController();
      abortRef.current = controller;
      setIsBusy(true);

      let trace: ChatMessage["trace"] = {};
      let partial = "";
      try {
        const result = await askQuestion(question, history, searchable, embedder, {
          signal: controller.signal,
          onStage: (stage) => patch(botId, { stage }),
          onRetrieved: ({ sources }, info) => {
            trace = info;
            patch(botId, { sources, trace: info });
          },
          onText: (content) => {
            partial = content;
            patch(botId, { content, status: "streaming" });
          },
        });
        // Persist only the finished answer, never every streamed token.
        patch(
          botId,
          {
            content: result.text,
            status: "done",
            stage: undefined,
            sources: result.sources,
            trace: { ...trace, model: result.model, retrievalMs: result.retrievalMs, totalMs: result.totalMs },
          },
          true,
        );
      } catch (err) {
        if (isAbort(err)) {
          patch(
            botId,
            partial
              ? { content: `${partial}\n\n_(stopped)_`, status: "done", stage: undefined, trace }
              : { content: "Stopped.", status: "error", stage: undefined },
            true,
          );
        } else {
          const message = err instanceof Error ? err.message : "Something went wrong. Please try again.";
          patch(botId, { content: message, status: "error", stage: undefined }, true);
        }
      } finally {
        abortRef.current = null;
        setIsBusy(false);
      }
    },
    [embedder, isBusy, patch, searchable],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  /** Re-asks the question that led to the given assistant message. */
  const retry = useCallback(
    async (assistantId: string) => {
      const msgs = messagesRef.current;
      const i = msgs.findIndex((m) => m.id === assistantId);
      const question = msgs[i - 1];
      if (i < 1 || question?.role !== "user" || isBusy) return;
      await Promise.all([storage.deleteMessage(assistantId), storage.deleteMessage(question.id)]);
      setMessages((m) => m.filter((x) => x.id !== assistantId && x.id !== question.id));
      // Wait for the state update so the retried question isn't part of its own history.
      messagesRef.current = msgs.filter((x) => x.id !== assistantId && x.id !== question.id);
      void send(question.content);
    },
    [isBusy, send],
  );

  const clear = useCallback(async () => {
    abortRef.current?.abort();
    await storage.clearMessages();
    setMessages([]);
  }, []);

  return { messages, isBusy, send, stop, retry, clear };
}
