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

  const isMobile =
    typeof window !== 'undefined' &&
    window.matchMedia('(max-width: 768px)').matches;

  const introSrc = isMobile ? '/intro-mobile.mp4' : '/intro-pc.mp4';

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
    const fallbackTimer = window.setTimeout(finishIntro, 15000);
    return () => window.clearTimeout(fallbackTimer);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[9998] flex items-center justify-center bg-[#09090B] transition-opacity duration-300 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <video
        key={introSrc}
        src={introSrc}
        autoPlay
        muted
        playsInline
        preload="auto"
        controls={false}
        disablePictureInPicture
        controlsList="nodownload noplaybackrate noremoteplayback"
        onEnded={finishIntro}
        onError={finishIntro}
        className={
          isMobile
            ? 'h-full w-full object-cover'
            : 'h-full w-full object-contain bg-[#09090B]'
        }
      />
    </div>
  );
};