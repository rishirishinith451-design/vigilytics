import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  Info,
  LayoutTemplate,
} from 'lucide-react';
import type { CustomPage } from './types';
import { useStudio } from './StudioContext';

interface CustomPageRendererProps {
  page: CustomPage;
  onNavigateTarget: (target: string) => void;
}

export const CustomPageRenderer: React.FC<CustomPageRendererProps> = ({
  page,
  onNavigateTarget,
}) => {
  const { isOwnerMode, setStudioOpen, setStudioTab, config } = useStudio();
  const [openFaq, setOpenFaq] = useState<string | null>(null);

  const visibleBlocks = page.blocks.filter((b) => b.visible);

  const handleTarget = (target?: string) => {
    if (!target) return;
    if (/^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return;
    }
    onNavigateTarget(target);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12">
      <div className="max-w-5xl mx-auto space-y-6">
        {isOwnerMode && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Custom Page · {page.title}
            </span>
            <button
              type="button"
              onClick={() => {
                setStudioTab('pages');
                setStudioOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              <LayoutTemplate className="w-3.5 h-3.5" />
              <span>Edit Page</span>
            </button>
          </div>
        )}

        {visibleBlocks.length === 0 && (
          <div className="mono-card p-10 text-center space-y-3">
            <p className="text-sm text-zinc-400">This page has no visible blocks yet.</p>
            <button
              type="button"
              onClick={() => {
                setStudioTab('pages');
                setStudioOpen(true);
              }}
              className="studio-btn-accent px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Add Blocks in Design Studio
            </button>
          </div>
        )}

        {visibleBlocks.map((block) => {
          switch (block.type) {
            case 'hero':
              return (
                <section
                  key={block.id}
                  className="mono-card p-6 sm:p-10 space-y-4 text-center sm:text-left"
                >
                  <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-white">
                    {block.heading || 'Headline'}
                  </h2>
                  {block.subheading && (
                    <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
                      {block.subheading}
                    </p>
                  )}
                  {block.ctaLabel && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => handleTarget(block.ctaTarget)}
                        className="studio-btn-accent inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition-opacity hover:opacity-90"
                        style={{
                          backgroundColor: config.theme.accent,
                          color: config.theme.accentInk,
                        }}
                      >
                        <span>{block.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </section>
              );

            case 'cards': {
              const cols =
                block.columns === 4
                  ? 'sm:grid-cols-2 lg:grid-cols-4'
                  : block.columns === 2
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3';
              return (
                <section key={block.id} className="space-y-3">
                  {block.heading && (
                    <h3 className="text-base sm:text-lg font-semibold text-white">
                      {block.heading}
                    </h3>
                  )}
                  <div className={`grid grid-cols-1 ${cols} gap-3`}>
                    {(block.cards || []).map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => handleTarget(card.target)}
                        className="mono-card p-4 text-left hover:opacity-90 transition space-y-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">{card.title}</span>
                          {card.badge && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 shrink-0">
                              {card.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{card.description}</p>
                      </button>
                    ))}
                  </div>
                </section>
              );
            }

            case 'richtext':
              return (
                <section key={block.id} className="mono-card p-5 sm:p-6 space-y-2">
                  {block.heading && (
                    <h3 className="text-base font-semibold text-white">{block.heading}</h3>
                  )}
                  <div className="text-sm text-zinc-300 whitespace-pre-line leading-relaxed">
                    {block.body}
                  </div>
                </section>
              );

            case 'callout': {
              const Icon = block.tone === 'warning' || block.tone === 'danger' ? AlertTriangle : Info;
              return (
                <section
                  key={block.id}
                  className="mono-card-elevated p-4 sm:p-5 flex items-start gap-3"
                >
                  <Icon className="w-5 h-5 text-zinc-200 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    {block.heading && (
                      <h4 className="text-sm font-semibold text-white">{block.heading}</h4>
                    )}
                    {block.body && (
                      <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">{block.body}</p>
                    )}
                  </div>
                </section>
              );
            }

            case 'faq':
              return (
                <section key={block.id} className="space-y-2.5">
                  {block.heading && (
                    <h3 className="text-base font-semibold text-white">{block.heading}</h3>
                  )}
                  <div className="space-y-2">
                    {(block.faqs || []).map((f) => {
                      const isOpen = openFaq === f.id;
                      return (
                        <div key={f.id} className="mono-card overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setOpenFaq(isOpen ? null : f.id)}
                            className="w-full px-4 py-3 text-left flex items-center justify-between gap-2 text-sm font-medium text-white cursor-pointer"
                          >
                            <span>{f.question}</span>
                            <ChevronDown
                              className={`w-4 h-4 text-zinc-400 transition-transform ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {isOpen && (
                            <div className="px-4 pb-3 text-xs sm:text-sm text-zinc-400 leading-relaxed border-t border-zinc-800 pt-2.5">
                              {f.answer}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );

            case 'links':
              return (
                <section key={block.id} className="space-y-2.5">
                  {block.heading && (
                    <h3 className="text-base font-semibold text-white">{block.heading}</h3>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(block.links || []).map((lnk) => (
                      <button
                        key={lnk.id}
                        type="button"
                        onClick={() => handleTarget(lnk.target)}
                        className="mono-card p-3.5 text-left flex items-center justify-between gap-3 hover:opacity-90 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-white truncate">{lnk.label}</div>
                          {lnk.subtitle && (
                            <div className="text-xs text-zinc-400 truncate">{lnk.subtitle}</div>
                          )}
                        </div>
                        <ExternalLink className="w-4 h-4 text-zinc-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </section>
              );

            case 'spacer':
              return <div key={block.id} style={{ height: `${block.heightPx || 32}px` }} />;

            default:
              return null;
          }
        })}
      </div>
    </div>
  );
};
