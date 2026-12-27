import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  MessageSquare,
  Plus,
  PencilLine,
  PauseCircle,
  Send,
  Trash2,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { BACKEND_URL } from "../config/backend";
import { useAuth } from "../contexts/AuthContext";
import { useUserSettings } from "../contexts/UserSettingsContext";
import {
  appendChatMessage,
  createChatThread,
  deleteChatThread,
  listChatThreads,
  loadChatMessages,
  renameChatThread,
} from "../services/chatService";
import { ChatMessage, ChatThread } from "../types";

type DisplayMessage = ChatMessage & { pending?: boolean };

const ACTIVE_THREAD_KEY = (uid: string) => `agronex_chat_active_thread_${uid}`;

function previewTitle(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean || "New conversation";
}

function normalizeText(text: string) {
  return text.split("\u0000").join("").trim();
}

function assistantPrompt(settingsTone: string, responseLength: string, practicalBias: boolean) {
  return `Preference note: respond in a ${settingsTone} tone, keep answers ${responseLength}, and ${practicalBias ? "focus on practical farm actions" : "balance practical and explanatory detail"}.`;
}

async function readSseStream(
  response: Response,
  onToken: (content: string) => void,
  signal?: AbortSignal,
) {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Streaming response body is unavailable.");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    while (true) {
      const separatorIndex = buffer.indexOf("\n\n");
      if (separatorIndex === -1) break;

      const chunk = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);

      let eventName = "message";
      let payload = "";

      chunk.split("\n").forEach((line) => {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          payload += line.slice(5).trim();
        }
      });

      if (!payload) continue;
      if (eventName === "token") {
        const data = JSON.parse(payload) as { content?: string };
        if (data.content) onToken(data.content);
      } else if (eventName === "error") {
        const data = JSON.parse(payload) as { message?: string };
        throw new Error(data.message || "Streaming failed.");
      } else if (eventName === "done") {
        return;
      }
    }
  }
}

const AIAssistantPopup: React.FC = () => {
  const { user } = useAuth();
  const { settings } = useUserSettings();
  const [open, setOpen] = useState(false);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [threadTitleDraft, setThreadTitleDraft] = useState("");
  const [threadMenuOpen, setThreadMenuOpen] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const currentThread = useMemo(
    () => threads.find((thread) => thread.id === activeThreadId) || null,
    [threads, activeThreadId],
  );

  const scrollToBottom = useCallback(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, open, scrollToBottom]);

  useEffect(() => {
    if (open) dialogRef.current?.focus();
    else if (dialogRef.current) launcherRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    setLoadingThreads(true);

    const hydrate = async () => {
      if (!settings.privacy.saveChatHistory) {
        setThreads([]);
        setActiveThreadId("ephemeral");
        setMessages([]);
        return;
      }
      const loadedThreads = await listChatThreads(user.uid);
      if (cancelled) return;

      setThreads(loadedThreads);

      const storedThreadId = localStorage.getItem(ACTIVE_THREAD_KEY(user.uid));
      const firstThread = loadedThreads.find((thread) => thread.id === storedThreadId) || loadedThreads[0];

      if (firstThread) {
        setActiveThreadId(firstThread.id);
        setThreadTitleDraft(firstThread.title);
      } else {
        const created = await createChatThread(user.uid);
        if (cancelled) return;
        setThreads([created]);
        setActiveThreadId(created.id);
        setThreadTitleDraft(created.title);
        localStorage.setItem(ACTIVE_THREAD_KEY(user.uid), created.id);
      }
    };

    hydrate()
      .catch((error) => {
        console.error("Failed to load chat threads:", error);
        setChatError("Could not load conversations.");
      })
      .finally(() => {
        if (!cancelled) setLoadingThreads(false);
      });

    return () => {
      cancelled = true;
    };
  }, [settings.privacy.saveChatHistory, user]);

  useEffect(() => {
    if (!user || !activeThreadId) return;

    let cancelled = false;
    setLoadingMessages(true);

    loadChatMessages(user.uid, activeThreadId)
      .then((loadedMessages) => {
        if (cancelled) return;
        setMessages(loadedMessages);
      })
      .catch((error) => {
        console.error("Failed to load chat messages:", error);
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeThreadId, user]);

  useEffect(() => {
    if (currentThread && !editingTitle) {
      setThreadTitleDraft(currentThread.title);
    }
  }, [currentThread, editingTitle]);

  useEffect(() => {
    if (user && activeThreadId) {
      localStorage.setItem(ACTIVE_THREAD_KEY(user.uid), activeThreadId);
    }
  }, [activeThreadId, user]);

  const buildConversation = useCallback(
    (extraUserMessage?: string) => {
      const systemNote = assistantPrompt(settings.ai.tone, settings.ai.responseLength, settings.ai.practicalBias);
      const history = messages
        .filter((message) => message.role === "user" || message.role === "assistant")
        .slice(-settings.ai.memoryDepth)
        .map((message) => ({ role: message.role, content: message.content }));

      const convo = [{ role: "system" as const, content: systemNote }, ...history];
      if (extraUserMessage) {
        convo.push({ role: "user" as const, content: extraUserMessage });
      }
      return convo;
    },
    [messages, settings.ai.memoryDepth, settings.ai.practicalBias, settings.ai.responseLength, settings.ai.tone],
  );

  const updateThreadList = useCallback((threadId: string, updates: Partial<ChatThread>) => {
    setThreads((prev) =>
      prev.map((thread) =>
        thread.id === threadId
          ? {
              ...thread,
              ...updates,
            }
          : thread,
      ),
    );
  }, []);

  const handleCreateThread = useCallback(async () => {
    if (!user) return;
    if (threads.length >= 20) {
      const oldest = threads[threads.length - 1];
      if (oldest) {
        await deleteChatThread(user.uid, oldest.id);
      }
    }
    const thread = await createChatThread(user.uid, "New conversation");
    setThreads((prev) => [thread, ...prev].slice(0, 20));
    setActiveThreadId(thread.id);
    setMessages([]);
    setThreadTitleDraft(thread.title);
    setEditingTitle(false);
    setThreadMenuOpen(false);
  }, [threads, user]);

  const handleThreadSelect = useCallback(
    async (threadId: string) => {
      if (threadId === activeThreadId) return;
      setActiveThreadId(threadId);
      setEditingTitle(false);
      setThreadMenuOpen(false);
      setChatError(null);
    },
    [activeThreadId],
  );

  const handleRenameThread = useCallback(async () => {
    if (!user || !activeThreadId) return;
    const title = previewTitle(threadTitleDraft);
    setThreadTitleDraft(title);
    await renameChatThread(user.uid, activeThreadId, title);
    updateThreadList(activeThreadId, { title });
    setEditingTitle(false);
  }, [activeThreadId, threadTitleDraft, updateThreadList, user]);

  const handleDeleteThread = useCallback(async (threadId: string) => {
    if (!user) return;
    const ok = window.confirm("Delete this chat thread?");
    if (!ok) return;

    await deleteChatThread(user.uid, threadId);
    const remaining = threads.filter((thread) => thread.id !== threadId);
    setThreads(remaining);

    if (threadId === activeThreadId) {
      if (remaining.length > 0) {
        setActiveThreadId(remaining[0].id);
        setThreadTitleDraft(remaining[0].title);
      } else {
        const created = await createChatThread(user.uid, "New conversation");
        setThreads([created]);
        setActiveThreadId(created.id);
        setThreadTitleDraft(created.title);
      }
    }
  }, [activeThreadId, threads, user]);

  const persistAssistantResponse = useCallback(async (threadId: string, content: string) => {
    if (!user) return;
    if (!settings.privacy.saveChatHistory) {
    setMessages((prev) => prev.map((message) => message.id === "pending-assistant"
      ? { ...message, content: normalizeText(content), pending: false }
      : message));
    return;
    }
    const saved = await appendChatMessage(user.uid, threadId, {
      role: "assistant",
      content: normalizeText(content),
    });

    setMessages((prev) => {
      const hasPending = prev.some((message) => message.id === "pending-assistant");
      return hasPending
        ? prev.map((message) => (message.id === "pending-assistant" ? saved : message))
        : [...prev, saved];
    });
    updateThreadList(threadId, {
      lastMessagePreview: content,
    });
  }, [settings.privacy.saveChatHistory, updateThreadList, user]);

  const sendNonStreaming = useCallback(
    async (threadId: string, userText: string) => {
      const payload = {
        messages: buildConversation(userText),
        options: {
          temperature: settings.ai.temperature,
          maxTokens: settings.ai.maxTokens,
          tone: settings.ai.tone,
          responseLength: settings.ai.responseLength,
          practicalBias: settings.ai.practicalBias,
        },
      };

      const response = await fetchWithTimeout(
        `${BACKEND_URL}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        90_000,
      );

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error?.details || error?.error || "AI service error");
      }

      const data = await response.json();
      const reply = normalizeText(data.reply ?? "I couldn't generate a response.");
      await persistAssistantResponse(threadId, reply);
    },
    [buildConversation, persistAssistantResponse, settings.ai.maxTokens, settings.ai.practicalBias, settings.ai.responseLength, settings.ai.temperature, settings.ai.tone],
  );

  const sendStreaming = useCallback(
    async (threadId: string, userText: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 90_000);

      const pendingId = "pending-assistant";
      setMessages((prev) => [
        ...prev,
        {
          id: pendingId,
          role: "assistant",
          content: "",
          timestamp: new Date().toISOString(),
          pending: true,
        },
      ]);

      try {
        const response = await fetch(`${BACKEND_URL}/chat/stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: buildConversation(userText),
            options: {
              temperature: settings.ai.temperature,
              maxTokens: settings.ai.maxTokens,
              tone: settings.ai.tone,
              responseLength: settings.ai.responseLength,
              practicalBias: settings.ai.practicalBias,
            },
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error?.details || error?.error || "AI stream error");
        }

        let assistantText = "";
        await readSseStream(
          response,
          (token) => {
            assistantText += token;
            setMessages((prev) =>
              prev.map((message) =>
                message.id === pendingId ? { ...message, content: assistantText } : message,
              ),
            );
          },
          controller.signal,
        );

        await persistAssistantResponse(threadId, assistantText);
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    [buildConversation, persistAssistantResponse, settings.ai.maxTokens, settings.ai.practicalBias, settings.ai.responseLength, settings.ai.temperature, settings.ai.tone],
  );

  const sendMessage = useCallback(
    async (text?: string) => {
      const trimmed = normalizeText(text ?? inputMessage);
      if (!trimmed || sending || !user || !activeThreadId) return;

      setSending(true);
      setChatError(null);

      const userMessage: DisplayMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMessage]);
      setInputMessage("");

      try {
        if (settings.privacy.saveChatHistory) {
          const savedUser = await appendChatMessage(user.uid, activeThreadId, {
            role: "user",
            content: trimmed,
          });
          setMessages((prev) => prev.map((message) => (message.id === userMessage.id ? savedUser : message)));
        }

        const firstUserMessage = messages.find((message) => message.role === "user")?.content || trimmed;
        if (currentThread && currentThread.title === "New conversation") {
          const title = previewTitle(firstUserMessage);
          setThreadTitleDraft(title);
          await renameChatThread(user.uid, activeThreadId, title);
          updateThreadList(activeThreadId, { title });
        }

        if (settings.ai.streamingEnabled) {
          await sendStreaming(activeThreadId, trimmed);
        } else {
          await sendNonStreaming(activeThreadId, trimmed);
        }
      } catch (error) {
        console.error("Chat send error:", error);
        setChatError(error instanceof Error ? error.message : "Could not send your message.");
        setMessages((prev) => prev.filter((message) => message.id !== "pending-assistant"));
      } finally {
        abortRef.current = null;
        setSending(false);
      }
    },
    [
      activeThreadId,
      currentThread,
      inputMessage,
      messages,
      sendNonStreaming,
      sendStreaming,
      sending,
      settings.ai.streamingEnabled,
      settings.privacy.saveChatHistory,
      user,
      updateThreadList,
    ],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
  }, []);

  return (
    <div className="fixed bottom-4 right-4 z-50">
      <AnimatePresence>
        {open && (
          <motion.div
            key="overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            aria-hidden="true"
            className="fixed inset-0 bg-slate-950/30"
            onClick={() => setOpen(false)}
          />
        )}
        {open && (
          <motion.div
            key="chatbox"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            ref={dialogRef}
            role="dialog"
            aria-labelledby="farm-chat-title"
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                if (threadMenuOpen) setThreadMenuOpen(false);
                else if (editingTitle) setEditingTitle(false);
                else setOpen(false);
              }
            }}
            className="fixed inset-x-0 bottom-0 flex h-[40rem] max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white text-slate-900 shadow-xl dark:border-slate-700 dark:text-slate-100 sm:bottom-6 sm:left-auto sm:right-6 sm:w-[28rem] sm:rounded-2xl"
          >
            <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-slate-700">
              <h2 id="farm-chat-title" className="text-base font-semibold">AI Farming Assistant</h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chat"
                className="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-green-600 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </header>

            <div className="relative z-10 flex shrink-0 items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
              {editingTitle ? (
                <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  void handleRenameThread();
                }}>
                  <input
                    value={threadTitleDraft}
                    onChange={(event) => setThreadTitleDraft(event.target.value)}
                    aria-label="Conversation title"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-green-600 dark:border-slate-600"
                  />
                  <button type="submit" className="rounded-lg px-3 py-2 text-sm font-medium text-green-800 hover:bg-green-50 dark:text-green-300 dark:hover:bg-slate-700">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditingTitle(false)} className="rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700">
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setThreadMenuOpen((value) => !value)}
                    aria-label="Conversations"
                    aria-expanded={threadMenuOpen}
                    className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <span className="truncate">{currentThread?.title || "Conversation"}</span>
                    <ChevronDown className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  </button>
                  {currentThread && (
                    <button
                      type="button"
                      onClick={() => {
                        setThreadMenuOpen(false);
                        setEditingTitle(true);
                      }}
                      aria-label="Rename conversation"
                      className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      <PencilLine className="size-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateThread}
                    aria-label="New conversation"
                    className="ml-auto flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    New
                  </button>
                </>
              )}

              {threadMenuOpen && (
                <div className="absolute inset-x-4 top-full mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-600">
                  <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-700">Conversations</div>
                  <div className="max-h-56 overflow-y-auto">
                    {loadingThreads ? (
                      <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">Loading conversations…</p>
                    ) : threads.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">No saved conversations</p>
                    ) : (
                      threads.map((thread) => (
                        <div
                          key={thread.id}
                          className={`flex items-center gap-2 border-b border-slate-200 px-4 py-2 last:border-b-0 dark:border-slate-700 ${thread.id === activeThreadId ? "bg-slate-100 dark:bg-slate-700" : ""}`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setThreadMenuOpen(false);
                              void handleThreadSelect(thread.id);
                            }}
                            aria-current={thread.id === activeThreadId ? "true" : undefined}
                            className="min-w-0 flex-1 rounded text-left"
                          >
                            <span className="block truncate text-sm font-medium">{thread.title}</span>
                            {thread.lastMessagePreview && (
                              <span className="block truncate text-xs text-slate-600 dark:text-slate-300">{thread.lastMessagePreview}</span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteThread(thread.id)}
                            className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-red-300"
                            aria-label={`Delete ${thread.title}`}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div ref={containerRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4 dark:bg-slate-900">
              {loadingMessages ? (
                <p role="status" className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">Loading conversation…</p>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <h3 className="text-base font-semibold">What are you working on?</h3>
                  <p className="mt-1 max-w-64 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Ask about a crop, irrigation, or symptoms you’ve spotted in the field.
                  </p>
                </div>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`min-w-0 max-w-[90%] break-words rounded-xl px-3 py-2 text-sm leading-relaxed ${
                        message.role === "user"
                          ? "bg-green-800 text-white"
                          : "border border-slate-200 bg-white dark:border-slate-700"
                      }`}
                    >
                      {message.role === "assistant" ? (
                        <div className="overflow-x-auto [&_a]:underline [&_code]:break-all [&_ol]:list-decimal [&_p+p]:mt-2 [&_ul]:list-disc [&_ol]:pl-5 [&_ul]:pl-5">
                          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                            {message.content || (message.pending ? "…" : "")}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap">{message.content}</p>
                      )}
                      <div className={`mt-1 text-xs tabular-nums ${message.role === "user" ? "text-green-100" : "text-slate-600 dark:text-slate-300"}`}>
                        {new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="shrink-0 border-t border-slate-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-700">
              {chatError && (
                <p role="alert" className="mb-2 break-words text-sm text-red-700 dark:text-red-300">{chatError}</p>
              )}
              {sending && (
                <div className="mb-2 flex items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <span role="status">Preparing reply…</span>
                  <button type="button" onClick={stopStreaming} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-700">
                    <PauseCircle className="size-4" aria-hidden="true" />
                    Stop
                  </button>
                </div>
              )}
              <div className="flex items-end gap-2">
                <textarea
                  value={inputMessage}
                  onChange={(event) => setInputMessage(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      if (!sending) void sendMessage();
                    }
                  }}
                  aria-label="Message"
                  placeholder="Write a message"
                  rows={2}
                  className="min-w-0 flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-green-600 dark:border-slate-600 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => void sendMessage()}
                  disabled={sending || !inputMessage.trim()}
                  aria-label="Send message"
                  className="grid size-11 shrink-0 place-items-center rounded-lg bg-green-800 text-white hover:bg-green-900 focus-visible:ring-2 focus-visible:ring-green-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!open && (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open chat"
          className="grid size-12 place-items-center rounded-full bg-green-800 text-white shadow-md hover:bg-green-900 focus-visible:ring-2 focus-visible:ring-green-600"
        >
          <MessageSquare className="size-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export default AIAssistantPopup;
