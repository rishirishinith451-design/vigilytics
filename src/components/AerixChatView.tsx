import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowUp,
  Bookmark,
  Check,
  Copy,
  FileText,
  History,
  Paperclip,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ChatMessageRecord, ChatThreadRecord } from '../types/auth';
import { userDataService } from '../services/userDataService';
import { uploadClinicalAttachment } from '../services/storageService';
import { CleanAiMessage, extractFollowUpSuggestions } from './CleanAiMessage';
import { useStudio } from '../studio/StudioContext';
import {
  ACCEPTED_DOCUMENT_TYPES,
  readFileToUploadItem,
  validateUploadedFiles,
} from '../utils/fileHelpers';

interface PendingAttachment {
  id: string;
  name: string;
  type: string;
  size: string;
  base64: string;
  previewUrl?: string;
}

interface AerixChatViewProps {
  initialPrompt?: string | null;
  onInitialPromptConsumed?: () => void;
  activeThreadId?: string | null;
  onThreadChange?: (threadId: string | null) => void;
  isOnline?: boolean;
}

const STARTER_PROMPTS = [
  'Explain the mechanism of action of furosemide',
  'What is ischemic stroke? Include full clinical management',
  'Warfarin + Amiodarone interaction and INR monitoring',
];

function createThreadId(): string {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildThreadTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New Chat';
  return clean.length > 52 ? `${clean.slice(0, 52)}…` : clean;
}

export const AerixChatView: React.FC<AerixChatViewProps> = ({
  initialPrompt,
  onInitialPromptConsumed,
  activeThreadId,
  onThreadChange,
  isOnline = true,
}) => {
  const { config } = useStudio();
  const chatCopy = config.copy;
  const chatBarPlacement = config.brand.chatBarPlacement;
  const starterPrompts =
    Array.isArray(chatCopy.chatStarters) && chatCopy.chatStarters.length > 0
      ? chatCopy.chatStarters
      : STARTER_PROMPTS;
  const [threads, setThreads] = useState<ChatThreadRecord[]>(() => userDataService.getSnapshot().chats);
  const [currentThreadId, setCurrentThreadId] = useState<string>(() => activeThreadId || createThreadId());
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedAnswerIds, setSavedAnswerIds] = useState<Set<string>>(() => new Set());
  const [historyOpen, setHistoryOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastConsumedPromptRef = useRef<string | null>(null);

  // Sync threads from userDataService (per-user server-isolated or local guest)
  useEffect(() => {
    const unsub = userDataService.subscribe((data) => {
      setThreads(data.chats || []);
    });
    return unsub;
  }, []);

  // Load thread if activeThreadId prop changes
  useEffect(() => {
    if (!activeThreadId) return;
    const found = userDataService.getSnapshot().chats.find((c) => c.id === activeThreadId);
    if (found) {
      setCurrentThreadId(found.id);
      setMessages(found.messages || []);
    }
  }, [activeThreadId]);

  // Auto-resize textarea smoothly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  // Intelligent auto-scroll: follow stream only if user is near bottom
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 110;
  }, []);

  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages, isStreaming]);

  const persistThread = useCallback(
    (threadId: string, updatedMessages: ChatMessageRecord[]) => {
      if (updatedMessages.length === 0) return;
      const existing = userDataService.getSnapshot().chats.find((c) => c.id === threadId);
      const firstUserMsg = updatedMessages.find((m) => m.role === 'user')?.content || 'New Chat';
      const now = new Date().toISOString();
      const record: ChatThreadRecord = {
        id: threadId,
        title: existing?.title || buildThreadTitle(firstUserMsg),
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        messages: updatedMessages,
      };
      userDataService.saveChatThread(record).catch(() => {});
    },
    []
  );

  const handleStopGeneration = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsStreaming(false);
  }, []);

  const handleNewChat = useCallback(() => {
    handleStopGeneration();
    const freshId = createThreadId();
    setCurrentThreadId(freshId);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setErrorBanner(null);
    setHistoryOpen(false);
    onThreadChange?.(null);
    setTimeout(() => textareaRef.current?.focus(), 50);
  }, [handleStopGeneration, onThreadChange]);

  const handleSelectThread = (thread: ChatThreadRecord) => {
    handleStopGeneration();
    setCurrentThreadId(thread.id);
    setMessages(thread.messages || []);
    setErrorBanner(null);
    setHistoryOpen(false);
    onThreadChange?.(thread.id);
  };

  const handleDeleteThread = (e: React.MouseEvent, threadId: string) => {
    e.stopPropagation();
    userDataService.deleteChatThread(threadId).catch(() => {});
    if (threadId === currentThreadId) {
      handleNewChat();
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const validation = validateUploadedFiles(files);
    if (validation.errors.length > 0) {
      setErrorBanner(validation.errors[0]);
    }
    const added: PendingAttachment[] = [];
    for (const file of validation.validFiles.slice(0, 5)) {
      try {
        const item = await readFileToUploadItem(file, 'aerix');
        added.push({
          id: item.id,
          name: item.name,
          type: item.type,
          size: item.size,
          base64: item.base64,
          previewUrl: item.previewUrl,
        });
        // Non-blocking authenticated upload to Firebase Storage when enabled
        void uploadClinicalAttachment(file);
      } catch {}
    }
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
      setErrorBanner(null);
    }
    e.target.value = '';
  };

  const sendMessage = useCallback(
    async (
      promptText: string,
      opts?: {
        existingHistory?: ChatMessageRecord[];
        overrideAttachments?: PendingAttachment[];
        isRegenerate?: boolean;
      }
    ) => {
      const trimmed = promptText.trim();
      const activeFiles = opts?.overrideAttachments ?? attachments;
      if ((!trimmed && activeFiles.length === 0) || isStreaming) return;

      if (!isOnline) {
        setErrorBanner('You appear to be offline. Your message is preserved—reconnect and try again.');
        return;
      }

      const effectiveMessage =
        trimmed || `Analyze the attached clinical document${activeFiles.length > 1 ? 's' : ''}.`;

      setErrorBanner(null);
      shouldAutoScrollRef.current = true;

      const baseHistory = opts?.existingHistory ?? messages;
      const userMsg: ChatMessageRecord = {
        id: `msg_u_${Date.now().toString(36)}`,
        role: 'user',
        content: effectiveMessage,
        timestamp: new Date().toISOString(),
        attachments: activeFiles.map((f) => ({ name: f.name, type: f.type })),
      };

      const assistantId = `msg_a_${Date.now().toString(36)}`;
      const assistantPlaceholder: ChatMessageRecord = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
      };

      const nextMessages = opts?.isRegenerate
        ? [...baseHistory, assistantPlaceholder]
        : [...baseHistory, userMsg, assistantPlaceholder];

      setMessages(nextMessages);
      if (!opts?.isRegenerate) {
        setInput('');
        setAttachments([]);
      }
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;
      const firstByteTimeout = setTimeout(() => controller.abort(), 38000);

      // Keep only last 6 turns of prior context for speed and lower bandwidth
      const compactHistory = (opts?.isRegenerate ? baseHistory.slice(0, -1) : baseHistory)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      let accumulated = '';
      try {
        setLastFailedPrompt(null);
        const res = await fetch('/api/ai/aerix-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: effectiveMessage,
            history: compactHistory,
            files: activeFiles.map((f) => ({
              name: f.name,
              type: f.type,
              base64: f.base64,
            })),
          }),
        });
        clearTimeout(firstByteTimeout);

        const contentType = res.headers.get('content-type') || '';

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Request failed (${res.status}). Please retry.`);
        }

        if (contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let rafPending = false;

          const flushStreamText = (force = false) => {
            if (force) {
              rafPending = false;
              const snapshot = accumulated;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: snapshot } : m))
              );
              return;
            }
            if (rafPending) return;
            rafPending = true;
            requestAnimationFrame(() => {
              rafPending = false;
              const snapshot = accumulated;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: snapshot } : m))
              );
            });
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() || '';

            for (const frame of frames) {
              const line = frame.trim();
              if (!line.startsWith('data:')) continue;
              const jsonStr = line.slice(5).trim();
              if (!jsonStr) continue;
              try {
                const payload = JSON.parse(jsonStr);
                if (payload.chunk) {
                  accumulated += payload.chunk;
                  flushStreamText(false);
                } else if (payload.error) {
                  throw new Error(payload.error);
                }
              } catch (parseErr: any) {
                if (parseErr?.message && !String(parseErr.message).includes('JSON')) {
                  throw parseErr;
                }
              }
            }
          }
          flushStreamText(true);
        } else {
          // Non-streaming JSON fallback
          const data = await res.json().catch(() => ({}));
          if (data.reply) {
            accumulated = data.reply;
          } else if (data.error || data.message) {
            throw new Error(data.error || data.message);
          }
        }

        if (!accumulated.trim()) {
          throw new Error('No response received. Please try again.');
        }

        const finalMessages = nextMessages.map((m) =>
          m.id === assistantId ? { ...m, content: accumulated } : m
        );
        setMessages(finalMessages);
        persistThread(currentThreadId, finalMessages);
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          // User stopped generation — preserve whatever already streamed
          if (accumulated.trim()) {
            const partialMessages = nextMessages.map((m) =>
              m.id === assistantId ? { ...m, content: accumulated } : m
            );
            setMessages(partialMessages);
            persistThread(currentThreadId, partialMessages);
          } else {
            setMessages(opts?.isRegenerate ? baseHistory : [...baseHistory, userMsg]);
          }
        } else {
          // Restore prompt on error so user never loses typed text
          if (!opts?.isRegenerate) {
            setInput(trimmed);
          }
          setMessages(opts?.isRegenerate ? baseHistory : baseHistory);
          setLastFailedPrompt(effectiveMessage);
          setErrorBanner(err?.message || 'Connection interrupted. Your message was restored—tap retry.');
        }
      } finally {
        clearTimeout(firstByteTimeout);
        abortRef.current = null;
        setIsStreaming(false);
      }
    },
    [attachments, currentThreadId, isOnline, isStreaming, messages, persistThread]
  );

  // Auto-send prompt navigated from Home screen or Disease/Drug "Ask AERIX"
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim() && lastConsumedPromptRef.current !== initialPrompt) {
      lastConsumedPromptRef.current = initialPrompt;
      const freshId = createThreadId();
      setCurrentThreadId(freshId);
      setMessages([]);
      onInitialPromptConsumed?.();
      sendMessage(initialPrompt, { existingHistory: [], overrideAttachments: [] });
    }
  }, [initialPrompt, onInitialPromptConsumed, sendMessage]);

  const handleRegenerate = (assistantIndex: number) => {
    if (isStreaming) return;
    // Find the preceding user message
    const priorMessages = messages.slice(0, assistantIndex);
    const lastUser = [...priorMessages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    sendMessage(lastUser.content, {
      existingHistory: priorMessages,
      overrideAttachments: [],
      isRegenerate: true,
    });
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleSaveAnswer = async (assistantIndex: number, msg: ChatMessageRecord) => {
    const priorUser = [...messages.slice(0, assistantIndex)]
      .reverse()
      .find((m) => m.role === 'user');
    const title = priorUser?.content
      ? buildThreadTitle(priorUser.content)
      : 'Saved Clinical Answer';
    try {
      await userDataService.saveAiAnswer({
        id: `ans_${msg.id}`,
        title,
        content: msg.content,
        threadId: currentThreadId,
      });
      setSavedAnswerIds((prev) => new Set(prev).add(msg.id));
    } catch {
      setErrorBanner('Could not save answer to Cloud Firestore. Please try again.');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && (input.trim() || attachments.length > 0)) {
        sendMessage(input);
      }
    }
  };

  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return i;
    }
    return -1;
  })();

  const composerBar = (
    <div
      className={`shrink-0 px-3 sm:px-6 ${
        chatBarPlacement === 'top'
          ? 'py-2.5 bg-[#09090b] border-b border-zinc-900'
          : chatBarPlacement === 'center' && messages.length === 0
            ? 'w-full px-0 py-1 bg-transparent'
            : 'pt-2 pb-2.5 sm:pb-3 bg-[#09090b] border-t border-zinc-900'
      }`}
    >
      <div className="max-w-3xl mx-auto w-full">
        {errorBanner && (
          <div className="mb-2.5 flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-zinc-700 bg-zinc-900 text-xs text-zinc-200">
            <span className="leading-snug">{errorBanner}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => {
                    const retryText = lastFailedPrompt;
                    setErrorBanner(null);
                    setLastFailedPrompt(null);
                    sendMessage(retryText);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white text-zinc-950 font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {attachments.map((file) => (
              <div
                key={file.id}
                className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200"
              >
                <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="truncate max-w-[160px]">{file.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((f) => f.id !== file.id))}
                  aria-label="Remove attachment"
                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-1.5 sm:gap-2 rounded-2xl bg-[#141417] border border-zinc-800 focus-within:border-zinc-600 px-2.5 sm:px-3 py-1.5 sm:py-2 transition-colors">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_DOCUMENT_TYPES}
            onChange={handleFileSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming}
            title="Attach prescription, lab report, or PDF"
            aria-label="Attach file"
            className="shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={chatCopy.chatPlaceholder || 'Message AERIX...'}
            className="flex-1 min-w-0 bg-transparent text-base sm:text-[15px] text-zinc-100 placeholder:text-zinc-500 resize-none focus:outline-none py-2 max-h-40 leading-6"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleStopGeneration}
              aria-label="Stop generating"
              className="shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-zinc-200 text-zinc-950 hover:bg-white transition-colors cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => sendMessage(input)}
              disabled={!input.trim() && attachments.length === 0}
              aria-label="Send message"
              className="shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-600 transition-colors cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const showTopComposer = chatBarPlacement === 'top';
  const showCenterComposer = chatBarPlacement === 'center' && messages.length === 0;
  const showBottomComposer = chatBarPlacement === 'bottom' || (chatBarPlacement === 'center' && messages.length > 0);

  return (
    <div className="relative flex h-full w-full bg-[#09090b] text-zinc-100 overflow-hidden">
      {/* Collapsible Chat History Drawer (Desktop rail / Mobile slide-over) */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setHistoryOpen(false)}
        />
      )}
      <aside
        className={`${
          historyOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0 lg:hidden'
        } fixed lg:static inset-y-0 left-0 z-50 w-72 bg-[#0e0e11] border-r border-zinc-800/90 flex flex-col transition-transform duration-200`}
      >
        <div className="flex items-center justify-between px-3.5 py-3 border-b border-zinc-800/80">
          <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            Chat History
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleNewChat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close chat history"
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {threads.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-zinc-500">
              No saved chats yet. Your conversations appear here automatically.
            </p>
          ) : (
            threads.map((thread) => {
              const active = thread.id === currentThreadId;
              return (
                <div
                  key={thread.id}
                  onClick={() => handleSelectThread(thread)}
                  className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg cursor-pointer transition-colors ${
                    active
                      ? 'bg-zinc-800/90 text-white'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm truncate font-medium">{thread.title}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {new Date(thread.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteThread(e, thread.id)}
                    aria-label="Delete chat"
                    className="opacity-70 lg:opacity-0 group-hover:opacity-100 p-1 rounded text-zinc-500 hover:text-zinc-100 hover:bg-zinc-700/60 transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Conversational Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Minimal Chat Sub-Toolbar */}
        <div className="shrink-0 flex items-center justify-between px-3.5 sm:px-6 py-2 border-b border-zinc-900">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 border border-zinc-800/80 transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Chats{threads.length > 0 ? ` (${threads.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 border border-zinc-800/80 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New chat</span>
          </button>
        </div>

        {/* Top Prompt Bar when placement === 'top' */}
        {showTopComposer && composerBar}

        {/* Messages Scroll Area */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-4 sm:px-6"
        >
          <div className="max-w-3xl mx-auto w-full py-6 sm:py-8">
            {messages.length === 0 ? (
              <div className="min-h-[50vh] flex flex-col items-center justify-center text-center px-2">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 mb-2">
                  {chatCopy.chatHeadline || 'What can I help you with?'}
                </h2>
                <p className="text-sm text-zinc-500 max-w-md mb-6">
                  {chatCopy.chatSubtitle}
                </p>
                {showCenterComposer && <div className="w-full max-w-2xl mb-6">{composerBar}</div>}
                <div className="w-full max-w-xl space-y-2">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="w-full text-left px-4 py-3 rounded-xl bg-[#111113] border border-zinc-800/90 hover:border-zinc-700 hover:bg-[#16161a] text-sm text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-7 pb-6">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isLastAssistant = !isUser && idx === lastAssistantIdx;
                  const followUps = !isUser && !isStreaming && isLastAssistant ? extractFollowUpSuggestions(msg.content) : [];

                  if (isUser) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl bg-zinc-800/95 border border-zinc-700/60 px-4 py-3 text-[15px] leading-relaxed text-zinc-100">
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mb-2">
                              {msg.attachments.map((att, i) => (
                                <span
                                  key={`${att.name}-${i}`}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-xs text-zinc-300"
                                >
                                  <FileText className="w-3 h-3 text-zinc-400" />
                                  <span className="truncate max-w-[180px]">{att.name}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="flex flex-col gap-2">
                      {!msg.content && isStreaming ? (
                        <div className="flex items-center gap-2 py-2 text-sm text-zinc-400">
                          <span className="inline-block w-2 h-2 rounded-full bg-zinc-400 animate-bounce [animation-delay:-0.2s]" />
                          <span className="inline-block w-2 h-2 rounded-full bg-zinc-400 animate-bounce [animation-delay:-0.1s]" />
                          <span className="inline-block w-2 h-2 rounded-full bg-zinc-400 animate-bounce" />
                        </div>
                      ) : (
                        <CleanAiMessage text={msg.content} />
                      )}

                      {msg.content && (!isStreaming || !isLastAssistant) && (
                        <div className="flex flex-wrap items-center gap-1 pt-1">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveAnswer(idx, msg)}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors cursor-pointer"
                          >
                            {savedAnswerIds.has(msg.id) ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Saved</span>
                              </>
                            ) : (
                              <>
                                <Bookmark className="w-3.5 h-3.5" />
                                <span>Save</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRegenerate(idx)}
                            disabled={isStreaming}
                            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 disabled:opacity-40 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Regenerate</span>
                          </button>
                        </div>
                      )}

                      {followUps.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-2">
                          {followUps.map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => sendMessage(q)}
                              className="text-left text-xs px-3 py-1.5 rounded-lg border border-zinc-800 bg-[#111113] text-zinc-300 hover:text-white hover:border-zinc-700 transition-colors cursor-pointer"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Composer when placement === 'bottom' (or 'center' once chat started) */}
        {showBottomComposer && composerBar}
      </div>
    </div>
  );
};

export default AerixChatView;
