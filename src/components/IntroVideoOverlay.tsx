import React, { useEffect, useState } from 'react';

export const IntroVideoOverlay: React.FC = () => {
  const [visible, setVisible] = useState(() => {
    try {
      return sessionStorage.getItem('vigilytics_intro_seen') !== 'true';
    } catch {
      return false;
    }
  });
  const [fading, setFading] = useState(false);

  const finishIntro = () => {
    try {
      sessionStorage.setItem('vigilytics_intro_seen', 'true');
    } catch {
      // Ignore storage restrictions
    }
    setFading(true);
    window.setTimeout(() => setVisible(false), 350);
  };

  useEffect(() => {
    if (!visible) return;
    const fallbackTimer = window.setTimeout(finishIntro, 6500);
    return () => window.clearTimeout(fallbackTimer);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-[#111113] transition-opacity duration-300 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <video
        src="/intro.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={finishIntro}
        onError={finishIntro}
        className="h-full w-full object-cover sm:max-w-md sm:object-contain"
      />
      <button
        type="button"
        onClick={finishIntro}
        className="absolute bottom-8 right-6 rounded-full border border-white/20 bg-black/60 px-4 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md hover:bg-black/80"
      >
        Skip
      </button>
    </div>
  );
};
