import React, { useEffect, useState } from 'react';

interface VigilyticsSplashScreenProps {
  /** Set to true once auth, fonts, or initial data are ready */
  isReady: boolean;
  /** Called after the exit fade finishes so parent can unmount it */
  onFinish: () => void;
  /** Safety ceiling (ms) so the loading screen can never get stuck */
  maxWaitMs?: number;
  /** Minimum display time (ms) so the animation doesn't flash abruptly */
  minDisplayMs?: number;
}

export function VigilyticsSplashScreen({
  isReady,
  onFinish,
  maxWaitMs = 8000,
  minDisplayMs = 1400,
}: VigilyticsSplashScreenProps) {
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinTimeElapsed(true), minDisplayMs);
    const maxTimer = window.setTimeout(() => setTimedOut(true), maxWaitMs);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, [minDisplayMs, maxWaitMs]);

  useEffect(() => {
    if (isExiting) return;
    if ((isReady && minTimeElapsed) || timedOut) {
      setIsExiting(true);
      const exitTimer = window.setTimeout(() => onFinish(), 450);
      return () => window.clearTimeout(exitTimer);
    }
  }, [isReady, minTimeElapsed, timedOut, isExiting, onFinish]);

  return (
    <div
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#09090B] transition-opacity duration-500 ease-out ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Inline keyframes so zero extra config/packages are needed */}
      <style>{`
        @keyframes vig-spin-3d {
          0%   { transform: rotateZ(-18deg) rotateY(0deg); }
          100% { transform: rotateZ(-18deg) rotateY(360deg); }
        }
        @keyframes vig-float {
          0%, 100% { transform: translateY(6px); }
          50%      { transform: translateY(-8px); }
        }
        @keyframes vig-shadow {
          0%, 100% { transform: scaleX(1.05); opacity: 0.45; }
          50%      { transform: scaleX(0.78); opacity: 0.22; }
        }
        @keyframes vig-shimmer {
          0%   { transform: translateX(-160%) skewX(-22deg); }
          100% { transform: translateX(260%) skewX(-22deg); }
        }
        @keyframes vig-progress {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(310%); }
        }
        @keyframes vig-fade-in {
          from { opacity: 0; transform: scale(0.95); }
          to   { opacity: 1; transform: scale(1); }
        }
      `}</style>

      <div
        className="flex flex-col items-center justify-center"
        style={{ animation: 'vig-fade-in 0.55s ease-out both' }}
      >
        {/* Subtle ambient glow */}
        <div className="relative flex flex-col items-center justify-center">
          <div className="absolute h-44 w-44 rounded-full bg-white/[0.06] blur-2xl" />

          {/* Floating + 3D Rotating Capsule Stage */}
          <div style={{ animation: 'vig-float 3.8s ease-in-out infinite' }}>
            <div style={{ perspective: '900px' }}>
              <div
                className="relative flex h-14 w-32 sm:h-16 sm:w-36 overflow-hidden rounded-full border border-white/15 shadow-[0_14px_30px_rgba(0,0,0,0.75)]"
                style={{ animation: 'vig-spin-3d 4.2s linear infinite' }}
              >
                {/* Left Half: Matte White */}
                <div
                  className="relative h-full w-1/2"
                  style={{
                    background:
                      'linear-gradient(180deg, #F4F4F5 0%, #E4E4E7 42%, #A1A1AA 100%)',
                  }}
                >
                  <div className="absolute left-[14%] right-[6%] top-[12%] h-[16%] rounded-full bg-white/55" />
                </div>

                {/* Right Half: Dark Charcoal / Black */}
                <div
                  className="relative h-full w-1/2"
                  style={{
                    background:
                      'linear-gradient(180deg, #3F3F46 0%, #18181B 45%, #09090B 100%)',
                  }}
                >
                  <div className="absolute left-[6%] right-[14%] top-[12%] h-[16%] rounded-full bg-white/15" />
                </div>

                {/* Center interlocking seam */}
                <div className="absolute inset-y-0 left-1/2 -ml-[1px] w-[2px] bg-[#09090B]/60" />

                {/* Continuous specular light sweep */}
                <div
                  className="pointer-events-none absolute -inset-y-3 w-9 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                  style={{ animation: 'vig-shimmer 2.4s ease-in-out infinite' }}
                />
              </div>
            </div>
          </div>

          {/* Grounded breathing shadow */}
          <div
            className="mt-6 h-3 w-24 rounded-full bg-black blur-sm"
            style={{ animation: 'vig-shadow 3.8s ease-in-out infinite' }}
          />
        </div>

        {/* Brand Wordmark */}
        <div className="mt-7 text-center">
          <h1 className="text-[22px] font-semibold tracking-[0.32em] text-[#F4F4F5]">
            VIGILYTICS
          </h1>
          <p className="mt-2 text-xs font-normal tracking-[0.06em] text-[#A1A1AA]">
            Intelligence for Safer Healthcare
          </p>
        </div>

        {/* Thin Hairline Progress Bar */}
        <div className="mt-7 h-[2px] w-[148px] overflow-hidden rounded-full bg-[#27272A]">
          <div
            className="h-full w-12 rounded-full bg-[#F4F4F5]"
            style={{ animation: 'vig-progress 1.6s ease-in-out infinite' }}
          />
        </div>
      </div>
    </div>
  );
}