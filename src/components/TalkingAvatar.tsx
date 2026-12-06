import { useEffect, useRef, useState } from "react";
import type { CallState } from "../types.ts";

export interface AudioLevels {
  userLevel: number;
  aiLevel: number;
  isAiPlaying: boolean;
}

interface TalkingAvatarProps {
  callState: CallState;
  getLevels: () => AudioLevels;
}

const AVATAR_SRC = "/assets/aistudio/0af026f2b675f177809a3b833a0bc1b3_f64512d4.jpg";

export function TalkingAvatar({ callState, getLevels }: TalkingAvatarProps) {
  const haloRef = useRef<HTMLDivElement | null>(null);
  const callStateRef = useRef(callState);
  const getLevelsRef = useRef(getLevels);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    getLevelsRef.current = getLevels;
  }, [getLevels]);

  useEffect(() => {
    let animId = 0;
    let smoothAi = 0;
    let smoothUser = 0;

    const renderHalo = (now: number) => {
      const t = now * 0.001;
      const state = callStateRef.current;
      const { userLevel, aiLevel, isAiPlaying } = getLevelsRef.current();

      smoothAi = smoothAi * 0.65 + aiLevel * 0.35;
      smoothUser = smoothUser * 0.75 + userLevel * 0.25;

      if (haloRef.current) {
        const glowBoost = isAiPlaying
          ? smoothAi
          : state === "active"
            ? smoothUser * 0.6
            : 0;
        const haloScale = 1 + glowBoost * 0.12 + Math.sin(t * 1.4) * 0.015;
        const haloOpacity =
          state === "error"
            ? 0.45
            : state === "connecting"
              ? 0.55 + Math.sin(t * 3.2) * 0.18
              : isAiPlaying
                ? 0.55 + Math.min(0.45, smoothAi * 0.55)
                : smoothUser > 0.08
                  ? 0.5 + Math.min(0.35, smoothUser * 0.4)
                  : 0.32;

        haloRef.current.style.transform = `scale(${haloScale.toFixed(3)})`;
        haloRef.current.style.opacity = haloOpacity.toFixed(3);
      }

      animId = requestAnimationFrame(renderHalo);
    };

    animId = requestAnimationFrame(renderHalo);
    return () => cancelAnimationFrame(animId);
  }, []);

  const ringBorderColor =
    callState === "error"
      ? "border-rose-400/50"
      : callState === "active"
        ? "border-rose-200/35"
        : "border-white/15";

  const haloGradient =
    callState === "error"
      ? "radial-gradient(circle, rgba(244,63,94,0.34) 0%, rgba(190,24,93,0.12) 48%, transparent 72%)"
      : "radial-gradient(circle, rgba(244,174,196,0.30) 0%, rgba(139,92,246,0.16) 46%, transparent 72%)";

  return (
    <div className="relative flex items-center justify-center w-[74vw] max-w-[330px] aspect-square">
      <div
        ref={haloRef}
        aria-hidden="true"
        className="absolute -inset-6 rounded-full pointer-events-none transition-opacity duration-300"
        style={{ background: haloGradient, opacity: 0.32 }}
      />

      <div
        className={`relative w-full h-full rounded-full overflow-hidden border ${ringBorderColor} shadow-[0_20px_70px_rgba(0,0,0,0.55)] bg-[#1d142c]`}
      >
        {imgFailed ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2a1f44] to-[#3a1f36] text-white/80 text-3xl font-extralight tracking-widest">
            MJ
          </div>
        ) : (
          <img
            src={AVATAR_SRC}
            alt="MJ companion avatar"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center block select-none pointer-events-none"
          />
        )}
      </div>
    </div>
  );
}
