import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  Sparkles,
  Bot,
  User,
  Copy,
  Check,
  RotateCcw,
  Calculator,
  Pill,
  ShieldAlert,
  Minimize2,
  Maximize2,
  Loader2,
  Zap,
  Activity,
  Heart,
  Paperclip,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import { authService } from '../services/authService';
import { historyService } from '../services/historyService';
import { CleanAiMessage } from './CleanAiMessage';
import {
  ACCEPTED_DOCUMENT_TYPES,
  validateUploadedFiles,
  readFileToUploadItem,
} from '../utils/fileHelpers';
import { showToast } from '../utils/toast';

interface ChatAttachment {
  id: string;
  name: string;
  size: string;
  type: string;
  base64: string;
  previewUrl?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  topic?: string;
  attachments?: Array<{ name: string; type: string; previewUrl?: string }>;
}

const QUICK_TOPICS = [
  {
    title: 'PV Signal & Disproportionality',
    icon: ShieldAlert,
    prompt: 'Explain Pharmacovigilance Signal Detection: how are PRR, ROR, and BCPNN calculated, what are the Evans criteria, and how do safety committees triage potential signals?',
  },
  {
    title: 'Adverse Drug Reaction Assessment',
    icon: Activity,
    prompt: 'How do you evaluate suspected ADR causality using the Naranjo Algorithm and WHO-UMC criteria? Explain how dechallenge, rechallenge, and confounding factors are weighted.',
  },
  {
    title: 'Drug Interaction & CYP Mechanics',
    icon: Pill,
    prompt: 'Explain the mechanism of CYP3A4 and P-glycoprotein drug-drug interactions, with real clinical examples (e.g., Clarithromycin with Simvastatin or Amiodarone with Digoxin) and recommended risk-mitigation strategies.',
  },
  {
    title: 'Type 2 Diabetes Standard Treatment',
    icon: Heart,
    prompt: 'Provide the complete Standard Treatment Guidelines protocol for Type 2 Diabetes Mellitus including exact First-Line, Cardiorenal, and Rescue drugs with formulations, adult doses, routes, frequencies, and monitoring targets.',
  },
  {
    title: 'Renal CrCl & Dosing Adjustments',
    icon: Calculator,
    prompt: 'How do you calculate Cockcroft-Gault Creatinine Clearance and determine dosage adjustments for narrow therapeutic index medications in renal impairment?',
  },
  {
    title: 'Ask AERIX Anything (Universal AI)',
    icon: Sparkles,
    prompt: 'Compare FDA MedWatch, EMA EudraVigilance, and CDSCO PvPI reporting timelines and explain how clinical pharmacists prioritize serious ICSRs.',
  },
];

// In-memory cache for instant repeated queries (only when no files attached)
const aerixResponseCache = new Map<string, string>();

const WELCOME_MESSAGE = `Hello! I am AERIX, your advanced Pharmacovigilance and Clinical AI Assistant.

I answer clinical, pharmacological, and general questions quickly with clean structure and proactive next steps:

Capabilities:
- Pharmacovigilance & Safety Signals: ADR triage, ICH E2A seriousness criteria, Naranjo causality scoring, WHO-UMC algorithms, CIOMS dossiers, and disproportionality metrics (PRR/ROR).
- Pharmacology & Standard Treatment: Drug mechanisms, receptor kinetics, CYP enzyme interactions, narrow therapeutic index dosing, renal adjustments, and full guideline regimens.
- Photo & PDF Clinical Consultation: Attach prescriptions, lab reports, or case sheet photos directly below for instant review.
- Universal Knowledge: General science, clinical research methodology, biochemistry, and broader inquiries.

Clinical Note: AERIX provides evidence-conscious informational support for healthcare professionals and students. It does not replace independent clinical judgment or licensed medical evaluation.

FOLLOW_UP: Give me the full Standard Treatment drug regimen for Acute Decompensated Heart Failure
FOLLOW_UP: Explain the drug interaction between Olanzapine, Risperidone, and Sodium Valproate
FOLLOW_UP: How is the 10-question Naranjo ADR causality score calculated?`;

export const AerixAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<ChatAttachment[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: WELCOME_MESSAGE,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    const handleOpenExternal = () => setIsOpen(true);
    const handleOpenWithContext = (ev: Event) => {
      const customEv = ev as CustomEvent<{ prompt?: string; autoSend?: boolean }>;
      setIsOpen(true);
      const prompt = customEv.detail?.prompt;
      if (prompt) {
        if (customEv.detail?.autoSend !== false) {
          setTimeout(() => {
            handleSendMessageRef.current(prompt);
          }, 120);
        } else {
          setInputMessage(prompt);
          setTimeout(() => inputRef.current?.focus(), 150);
        }
      }
    };

    window.addEventListener('open-aerix', handleOpenExternal);
    window.addEventListener('open-pharmdbot', handleOpenExternal);
    window.addEventListener('open-aerix-with-context', handleOpenWithContext as EventListener);
    return () => {
      window.removeEventListener('open-aerix', handleOpenExternal);
      window.removeEventListener('open-pharmdbot', handleOpenExternal);
      window.removeEventListener('open-aerix-with-context', handleOpenWithContext as EventListener);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, messages]);

  const saveToUserHistory = (query: string, answer: string) => {
    const user = authService.getCurrentUser();
    if (user && answer.trim()) {
      historyService.addHistoryItem(user.id, {
        type: 'aerix_chat',
        title: query.slice(0, 60) + (query.length > 60 ? '...' : ''),
        summary: answer.replace(/FOLLOW_UP\s*:.*$/gim, '').trim().slice(0, 200) + '...',
        tags: ['AERIX AI', 'Clinical Consultation'],
        payload: { query, answer, timestamp: new Date().toISOString() },
      });
    }
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const validation = validateUploadedFiles(fileList);
    if (!validation.isValid && validation.errors.length > 0) {
      showToast(validation.errors[0], 'warning');
    }

    for (const f of validation.validFiles.slice(0, 6)) {
      try {
        const item = await readFileToUploadItem(f, 'aerix');
        setStagedAttachments((prev) => [...prev, item]);
      } catch (err: any) {
        showToast(err.message || `Failed to read ${f.name}`, 'error');
      }
    }
    e.target.value = '';
  };

  const handleSendMessage = async (customText?: string) => {
    const textToSend = (customText || inputMessage).trim();
    const filesToSend = stagedAttachments;
    if ((!textToSend && filesToSend.length === 0) || isLoading) return;

    const effectiveQuery = textToSend || 'Please analyze these attached medical documents/images and summarize key findings and safety alerts.';

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: effectiveQuery,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachments: filesToSend.map((f) => ({ name: f.name, type: f.type, previewUrl: f.previewUrl })),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInputMessage('');
    setStagedAttachments([]);
    setIsLoading(true);

    const cacheKey = filesToSend.length === 0 ? effectiveQuery.toLowerCase().trim() : '';

    // Instant cache hit (0-40ms)
    if (cacheKey && aerixResponseCache.has(cacheKey)) {
      const cachedReply = aerixResponseCache.get(cacheKey)!;
      setTimeout(() => {
        const botMsg: ChatMessage = {
          id: `aerix-${Date.now()}`,
          role: 'assistant',
          content: cachedReply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, botMsg]);
        setIsLoading(false);
        saveToUserHistory(effectiveQuery, cachedReply);
      }, 30);
      return;
    }

    const requestPayload = {
      message: effectiveQuery,
      history: messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      })),
      files: filesToSend.map((f) => ({ name: f.name, type: f.type, base64: f.base64 })),
    };

    const botId = `aerix-${Date.now()}`;
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    try {
      // 1. Try ultra-fast SSE streaming endpoint first
      const streamResp = await fetch('/api/ai/aerix-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
      });

      const contentType = streamResp.headers.get('content-type') || '';
      if (streamResp.ok && contentType.includes('text/event-stream') && streamResp.body) {
        const reader = streamResp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let createdBubble = false;
        let streamErrorFallback = false;
        let streamRateLimitError = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          for (const ev of events) {
            const line = ev.trim();
            if (!line.startsWith('data:')) continue;
            try {
              const payload = JSON.parse(line.slice(5).trim());
              if (payload.chunk) {
                accumulated += payload.chunk;
                if (!createdBubble) {
                  createdBubble = true;
                  setStreamingMsgId(botId);
                  setIsLoading(false);
                  setMessages((prev) => [
                    ...prev,
                    { id: botId, role: 'assistant', content: accumulated, timestamp },
                  ]);
                } else {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === botId ? { ...m, content: accumulated } : m))
                  );
                }
              } else if (payload.useFallback) {
                streamErrorFallback = true;
                if (payload.rateLimited && payload.error) {
                  streamRateLimitError = payload.error;
                }
              }
            } catch {}
          }
        }

        setStreamingMsgId(null);
        setIsLoading(false);

        if (accumulated.trim()) {
          if (cacheKey) aerixResponseCache.set(cacheKey, accumulated);
          saveToUserHistory(effectiveQuery, accumulated);
          return;
        }
        if (streamRateLimitError) {
          const notice = `Notice: ${streamRateLimitError}\n\n${getAerixFallbackResponse(effectiveQuery)}`;
          setMessages((prev) => [...prev, { id: botId, role: 'assistant', content: notice, timestamp }]);
          return;
        }
        if (!streamErrorFallback && createdBubble) return;
      }

      // 2. Fallback to standard non-streaming JSON endpoint if SSE didn't stream content
      const resp = await fetch('/api/ai/aerix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
      });

      let replyText = '';
      let rateLimitNotice = '';
      try {
        const data = await resp.json();
        if (resp.ok && data.success && data.reply) {
          replyText = data.reply;
        } else if (resp.status === 429 || data.rateLimited) {
          rateLimitNotice = data.error || 'Gemini API free-tier rate limit reached. Please wait 30 seconds and retry.';
        }
      } catch {}

      if (!replyText) {
        const fallbackBody = getAerixFallbackResponse(effectiveQuery);
        replyText = rateLimitNotice ? `Notice: ${rateLimitNotice}\n\n${fallbackBody}` : fallbackBody;
      }

      if (cacheKey && !rateLimitNotice) aerixResponseCache.set(cacheKey, replyText);

      setMessages((prev) => [...prev, { id: botId, role: 'assistant', content: replyText, timestamp }]);
      saveToUserHistory(effectiveQuery, replyText);
    } catch (err) {
      console.warn('AERIX connection note, using local clinical knowledge base:', err);
      const fallbackReply = getAerixFallbackResponse(effectiveQuery);
      if (cacheKey) aerixResponseCache.set(cacheKey, fallbackReply);

      setMessages((prev) => [...prev, { id: botId, role: 'assistant', content: fallbackReply, timestamp }]);
      saveToUserHistory(effectiveQuery, fallbackReply);
    } finally {
      setStreamingMsgId(null);
      setIsLoading(false);
    }
  };

  const handleSendMessageRef = useRef(handleSendMessage);
  handleSendMessageRef.current = handleSendMessage;

  const handleCopy = (id: string, text: string) => {
    const cleanText = text.replace(/FOLLOW_UP\s*:.*$/gim, '').replace(/\*+/g, '').trim();
    navigator.clipboard.writeText(cleanText);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleClearHistory = () => {
    setStagedAttachments([]);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        content: `Conversation reset. I am AERIX, ready to assist with pharmacovigilance, clinical pharmacology, standard treatment protocols, attached prescriptions, or general inquiries.\n\nFOLLOW_UP: Analyze drug interactions and safer alternatives for a multi-drug regimen\nFOLLOW_UP: Summarize Standard Treatment Guidelines for Hypertension or Diabetes`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  // Clean, zero-asterisk evidence-conscious fallback responses
  const getAerixFallbackResponse = (query: string): string => {
    const q = query.toLowerCase();

    if (q.includes('signal') || q.includes('prr') || q.includes('disproportionality')) {
      return `AERIX Pharmacovigilance Intelligence: Safety Signal Detection & Disproportionality

1. Proportional Reporting Ratio (PRR):
The PRR measures whether an adverse event is reported disproportionately with a suspect drug compared to all other medications in a safety database:
PRR = [a / (a + b)] / [c / (c + d)]
- a: Reports with the suspect drug and the target adverse event
- b: Reports with the suspect drug and all other adverse events
- c: Reports with all other drugs and the target adverse event
- d: Reports with all other drugs and all other adverse events

2. Evans Criteria for Signal Detection (EMA / MHRA):
A statistical signal warrants clinical safety committee review when all three thresholds are met:
1. PRR ≥ 2.0
2. Chi-square statistic (with Yates correction) χ² ≥ 4.0
3. Minimum number of observed cases a ≥ 3

3. Reporting Odds Ratio (ROR):
Widely used by FDA and global pharmacovigilance centers:
ROR = (a × d) / (b × c)
A signal is flagged when the lower bound of the 95% confidence interval exceeds 1.0.

4. Clinical Triage & Governance:
Statistical disproportionality does not prove causality. Every flagged signal undergoes clinical adjudication assessing temporal plausibility, dechallenge/rechallenge evidence, confounding comorbidities, and reporting biases.

Clinical Note: Confirm formal signal validation thresholds against GVP Module IX guidelines.

FOLLOW_UP: How do we score individual case causality using Naranjo and WHO-UMC?
FOLLOW_UP: What makes an adverse reaction qualify as Serious under ICH E2A?`;
    }

    if (q.includes('naranjo') || q.includes('causality') || q.includes('who-umc')) {
      return `AERIX Clinical Safety: ADR Causality Assessment (Naranjo & WHO-UMC)

1. Naranjo 10-Question ADR Probability Scale:
The algorithm assigns weighted points across 10 structured clinical questions:
- Questions 1–2: Previous conclusive reports (+1), plausible temporal onset after drug administration (+2).
- Questions 3–4: Objective improvement upon dechallenge (+1), reappearance upon rechallenge (+2).
- Questions 5–6: Alternative disease or drug causes ruled out (+2), reaction on placebo (-1).
- Questions 7–8: Toxic blood concentration confirmed (+1), clear dose-response relationship (+1).
- Questions 9–10: Prior similar reaction to same class (+1), confirmation via objective diagnostic test (+1).

Scoring Interpretation:
- ≥ 9 points: Definite ADR
- 5 to 8 points: Probable ADR
- 1 to 4 points: Possible ADR
- ≤ 0 points: Doubtful ADR

2. WHO-UMC Causality Categories:
1. Certain: Plausible time relationship, positive dechallenge, positive rechallenge, and cannot be explained by disease or other drugs.
2. Probable / Likely: Plausible time relationship, positive dechallenge, alternative causes unlikely; rechallenge not required.
3. Possible: Reasonable time sequence, but could also be explained by concurrent disease or other drugs.
4. Unlikely: Improbable temporal sequence or stronger alternative explanation.

Clinical Note: Documenting exact start/stop dates, dechallenge response, and baseline laboratory labs markedly improves causality accuracy.

FOLLOW_UP: Draft a follow-up query checklist for an incomplete ICSR case
FOLLOW_UP: Explain Type A vs Type B adverse drug reactions with clinical examples`;
    }

    return `AERIX Analysis & Clinical Guidance

Subject: "${query}"

Clinical & Scientific Synthesis:
- Evaluating the pharmacokinetic and pharmacodynamic principles relevant to your inquiry, including absorption, hepatic CYP450/UGT metabolism, renal elimination, and organ-specific safety limits.
- Where patient parameters such as eGFR, liver enzymes, pregnancy status, or concomitant medications are not yet known, recommendations should be individualized before applying them clinically.

Practical Safety Checkpoints:
1. Regimen Verification: Confirm exact generic molecule, salt, formulation (Tablet, Injection, Capsule, Extended-Release), dose, route, and frequency.
2. Organ Function & Monitoring: Check baseline renal clearance (Cockcroft-Gault CrCl / eGFR), hepatic transaminases, and electrolytes before initiating or escalating high-risk drugs.
3. Interaction Screening: Check for CYP inhibitors/inducers, P-glycoprotein transport competition, QTc prolongation synergy, and therapeutic duplication.

Clinical Note: For patient-specific prescriptions or urgent symptoms, always correlate with attending physician review and institutional clinical guidelines.

FOLLOW_UP: Check Standard Treatment Guidelines and exact drug doses for a specific disease
FOLLOW_UP: Analyze an adverse reaction or drug interaction pair in detail`;
  };

  return (
    <>
      {/* Floating Trigger Button */}
      {!isOpen && (
        <div className="fixed bottom-[84px] right-4 sm:bottom-6 sm:right-6 z-40 flex items-center gap-2 group animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-slate-900/95 text-white rounded-full text-xs font-bold shadow-lg border border-indigo-500/30 backdrop-blur-md">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>AERIX Clinical AI</span>
          </div>

          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-gradient-to-tr from-indigo-600 via-indigo-700 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white flex items-center justify-center shadow-2xl shadow-indigo-600/50 hover:scale-105 active:scale-95 transition-all border-2 border-white/20 cursor-pointer relative"
            title="Open AERIX - Advanced Pharmacovigilance & Clinical AI"
          >
            <Bot className="w-6 h-6 sm:w-7 sm:h-7" />
            <span className="absolute -top-1 -right-1 px-1.5 py-0.5 bg-amber-400 text-slate-950 font-black text-[9px] rounded-full uppercase tracking-tighter shadow-xs">
              AI
            </span>
          </button>
        </div>
      )}

      {/* Main AERIX Chat Interface */}
      {isOpen && (
        <div
          className={`fixed z-50 transition-all duration-300 flex flex-col bg-slate-950/95 border border-slate-700/80 shadow-2xl backdrop-blur-xl overflow-hidden ${
            isExpanded
              ? 'inset-0 sm:inset-4 max-w-5xl mx-auto sm:rounded-3xl'
              : 'inset-0 sm:inset-auto sm:bottom-6 sm:right-6 sm:w-[520px] sm:h-[700px] sm:max-h-[90vh] sm:rounded-3xl'
          }`}
        >
          {/* Header Bar */}
          <div className="p-3.5 sm:p-4 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 border-b border-slate-800 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-600 to-indigo-700 flex items-center justify-center text-white shadow-lg">
                  <Bot className="w-5 h-5" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-slate-950 rounded-full"></span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-black tracking-tight text-white flex items-center gap-1.5">
                    <span>AERIX</span>
                    <span className="text-[10px] bg-indigo-500/25 text-indigo-300 px-2 py-0.5 rounded-full font-bold border border-indigo-500/40">
                      Clinical AI
                    </span>
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded-full font-bold flex items-center gap-1 border border-emerald-500/30">
                      <Zap className="w-2.5 h-2.5 text-emerald-400" />
                      <span>Fast Stream</span>
                    </span>
                  </h3>
                </div>
                <p className="text-[11px] text-slate-400">Pharmacovigilance Intelligence & Universal Assistant</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClearHistory}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                title="Reset conversation"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer hidden sm:block"
                title={isExpanded ? 'Minimize size' : 'Expand window'}
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                title="Close AERIX"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-950/70">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 text-xs sm:text-[13px] ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-lg bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] rounded-2xl p-4 leading-relaxed relative group shadow-sm ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white rounded-tr-xs shadow-indigo-900/30'
                      : 'bg-slate-900/95 text-slate-200 border border-slate-800 rounded-tl-xs shadow-slate-950/50'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {msg.attachments.map((att, aIdx) => (
                        <div
                          key={aIdx}
                          className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/25 border border-white/15 text-[10px] font-semibold"
                        >
                          {att.previewUrl ? (
                            <img src={att.previewUrl} alt={att.name} className="w-5 h-5 rounded object-cover" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 text-indigo-200" />
                          )}
                          <span className="truncate max-w-[140px]">{att.name}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'assistant' ? (
                    <CleanAiMessage
                      content={msg.content}
                      dark={true}
                      onFollowUpClick={(q) => handleSendMessage(q)}
                    />
                  ) : (
                    <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                  )}

                  <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-[10px] text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <span>{msg.timestamp}</span>
                      {streamingMsgId === msg.id && (
                        <span className="text-emerald-400 font-semibold animate-pulse">Streaming...</span>
                      )}
                    </span>
                    {msg.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="opacity-70 hover:opacity-100 flex items-center gap-1 text-[10px] text-indigo-300 transition-opacity cursor-pointer font-medium"
                        title="Copy answer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Response</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === 'user' && (
                  <div className="w-7 h-7 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div className="flex gap-3 text-xs justify-start">
                <div className="w-7 h-7 rounded-lg bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl rounded-tl-xs p-3.5 text-slate-300 flex items-center gap-2.5 shadow-md">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  <span className="text-xs font-medium text-slate-200">
                    AERIX is thinking...
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Topic Chips */}
          <div className="px-3 py-2 bg-slate-900/90 border-t border-slate-800 shrink-0">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>Quick Clinical & Universal Topics:</span>
              </div>
              <span className="text-[9px] text-emerald-400 font-mono">Instant Streaming</span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {QUICK_TOPICS.map((item, idx) => {
                const IconComponent = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(item.prompt)}
                    className="shrink-0 px-2.5 py-1 bg-slate-800/90 hover:bg-indigo-600/30 hover:border-indigo-500/50 text-slate-300 hover:text-white rounded-lg text-[11px] font-medium border border-slate-700/80 transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <IconComponent className="w-3 h-3 text-indigo-400" />
                    <span>{item.title}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chat Input Field + Optional File/Photo Attachment */}
          <div className="p-3 bg-slate-950 border-t border-slate-800 shrink-0 space-y-2">
            {stagedAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {stagedAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 pl-1.5 pr-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-[10px] text-slate-200"
                  >
                    {att.previewUrl ? (
                      <img src={att.previewUrl} alt={att.name} className="w-5 h-5 rounded object-cover" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5 text-indigo-400" />
                    )}
                    <span className="truncate max-w-[120px] font-medium">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setStagedAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                      className="text-slate-400 hover:text-rose-400 cursor-pointer"
                      title="Remove attachment"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_DOCUMENT_TYPES}
              onChange={handleAttachFiles}
              className="hidden"
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-10 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Attach prescription photos, lab images, or PDFs"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <textarea
                ref={inputRef}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Ask AERIX anything — pharmacology, treatments, or attach files..."
                rows={1}
                style={{ color: '#ffffff' }}
                className="flex-1 bg-slate-900/90 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none max-h-24"
              />
              <button
                type="submit"
                disabled={(!inputMessage.trim() && stagedAttachments.length === 0) || isLoading}
                className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white flex items-center justify-center transition-all cursor-pointer shrink-0 disabled:text-slate-500 shadow-md"
                title="Send to AERIX"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
            <div className="text-[9px] text-center text-slate-500">
              AERIX delivers fast, structured answers. Always verify clinical decisions with a licensed clinician.
            </div>
          </div>
        </div>
      )}
    </>
  );
};
