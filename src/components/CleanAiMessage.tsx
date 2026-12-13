import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

/**
 * Normalizes LaTeX expressions into clean Unicode symbols while preserving valid Markdown
 * so ReactMarkdown + remark-gfm renders headings, bold, lists, code blocks, and tables cleanly.
 */
export function normalizeClinicalMarkdown(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/\r\n/g, '\n');

  // Remove FOLLOW_UP lines (rendered separately as interactive suggestions)
  text = text
    .split('\n')
    .filter((line) => !/^FOLLOW_UP\s*:/i.test(line.trim()))
    .join('\n');

  // Convert LaTeX commands inside math spans into clean readable Unicode
  const replaceLatexCommands = (s: string) =>
    s
      .replace(/\\(?:times|cdot)/g, '×')
      .replace(/\\(?:div)/g, '÷')
      .replace(/\\(?:geq|ge)/g, '≥')
      .replace(/\\(?:leq|le)/g, '≤')
      .replace(/\\(?:neq|ne)/g, '≠')
      .replace(/\\(?:approx)/g, '≈')
      .replace(/\\(?:pm)/g, '±')
      .replace(/\\(?:rightarrow|to|implies)/g, '→')
      .replace(/\\(?:leftarrow)/g, '←')
      .replace(/\\(?:leftrightarrow)/g, '↔')
      .replace(/\\(?:mu|micro)/g, 'μ')
      .replace(/\\(?:alpha)/g, 'α')
      .replace(/\\(?:beta)/g, 'β')
      .replace(/\\(?:gamma)/g, 'γ')
      .replace(/\\(?:delta|Delta)/g, 'Δ')
      .replace(/\\(?:degree|circ)/g, '°')
      .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^}]*)\}/g, '$1')
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1 / $2)')
      .replace(/\\left|\\right/g, '')
      .replace(/\\%/g, '%')
      .replace(/[{}]/g, '');

  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_, inner) => replaceLatexCommands(inner).trim());
  text = text.replace(/\$([^$\n]+?)\$/g, (_, inner) => replaceLatexCommands(inner).trim());

  // Clean accidental escaped markers and stray trailing backslashes
  text = text.replace(/\\([*_#])/g, '$1');

  // If streaming mid-token, hide a lone dangling heading prefix or unpaired trailing bold marker on the final line
  const lines = text.split('\n');
  if (lines.length > 0) {
    const lastIdx = lines.length - 1;
    let last = lines[lastIdx];
    if (/^\s*#{1,6}\s*$/.test(last)) {
      last = '';
    } else {
      const boldMatches = last.match(/\*\*/g);
      if (boldMatches && boldMatches.length % 2 === 1 && last.trimEnd().endsWith('**')) {
        last = last.replace(/\*\*\s*$/, '');
      }
    }
    lines[lastIdx] = last;
    text = lines.join('\n');
  }

  // Normalize excessive blank lines
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

/**
 * Legacy helper kept for compatibility: strips Markdown to plain text for clipboard/plain exports.
 */
export function sanitizeAiText(raw: string): string {
  return normalizeClinicalMarkdown(raw)
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-zA-Z0-9_-]*\n?|```/g, ''))
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();
}

export function extractFollowUpSuggestions(raw: string): string[] {
  if (!raw) return [];
  const matches: string[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    const m = trimmed.match(/^FOLLOW_UP\s*:\s*(.+)$/i);
    if (m && m[1]) {
      const cleaned = m[1].replace(/^[\s"'`[\]-]+|[\s"'`[\]]+$/g, '').trim();
      if (cleaned.length > 3 && cleaned.length < 160) {
        matches.push(cleaned);
      }
    }
  }
  return matches.slice(0, 3);
}

function isSafeUrl(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim().toLowerCase();
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:');
}

const CodeBlock: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => {
  const [copied, setCopied] = useState(false);
  const codeText = String(children || '').replace(/\n$/, '');
  const lang = className?.replace('language-', '') || '';

  const handleCopy = () => {
    navigator.clipboard?.writeText(codeText).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-lg border border-zinc-800 bg-[#0d0d10] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-zinc-800/80 bg-zinc-900/60 text-[11px] text-zinc-400">
        <span className="font-mono uppercase tracking-wider">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="!my-0 !border-0 !rounded-none !bg-transparent p-3.5 overflow-x-auto">
        <code className="font-mono text-[13px] leading-relaxed text-zinc-200">{codeText}</code>
      </pre>
    </div>
  );
};

interface CleanAiMessageProps {
  text?: string;
  content?: string;
  className?: string;
  compact?: boolean;
  dark?: boolean;
  onFollowUpClick?: (q: string) => void;
}

export const CleanAiMessage: React.FC<CleanAiMessageProps> = ({
  text,
  content,
  className = '',
  compact = false,
  onFollowUpClick,
}) => {
  const rawInput = text ?? content ?? '';
  const normalized = useMemo(() => normalizeClinicalMarkdown(rawInput), [rawInput]);
  const followUps = useMemo(
    () => (onFollowUpClick ? extractFollowUpSuggestions(rawInput) : []),
    [rawInput, onFollowUpClick]
  );

  if (!normalized) return null;

  return (
    <div className={`aerix-prose ${compact ? 'text-[13.5px] leading-6' : ''} ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="table-wrap">
              <table>{children}</table>
            </div>
          ),
          a: ({ href, children }) =>
            isSafeUrl(href) ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-100 underline underline-offset-4 decoration-zinc-500 hover:decoration-zinc-200 transition-colors"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          code: ({ className: codeClass, children, ...props }) => {
            const isBlock = Boolean(codeClass) || String(children).includes('\n');
            if (isBlock) {
              return <CodeBlock className={codeClass}>{children}</CodeBlock>;
            }
            return (
              <code {...props} className="font-mono text-[0.84em] bg-zinc-900 text-zinc-100 px-1.5 py-0.5 rounded border border-zinc-800">
                {children}
              </code>
            );
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {normalized}
      </ReactMarkdown>

      {onFollowUpClick && followUps.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-3">
          {followUps.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onFollowUpClick(q)}
              className="text-left text-xs px-3 py-1.5 rounded-lg border border-zinc-800 bg-[#111113] text-zinc-300 hover:text-white hover:border-zinc-700 transition-colors cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default CleanAiMessage;
