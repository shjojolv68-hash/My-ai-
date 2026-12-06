import { useEffect, useRef } from "react";
import type { CallState } from "../types.ts";

export interface AudioLevels {
  userLevel: number;
  aiLevel: number;
  isAiPlaying: boolean;
}

interface PresenceOrbProps {
  callState: CallState;
  getLevels: () => AudioLevels;
}

interface Ripple {
  radius: number;
  alpha: number;
  speed: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function PresenceOrb({ callState, getLevels }: PresenceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const callStateRef = useRef<CallState>(callState);
  const getLevelsRef = useRef(getLevels);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    getLevelsRef.current = getLevels;
  }, [getLevels]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let animId = 0;
    let smoothUser = 0;
    let smoothAi = 0;
    let smoothWarmth = 0;
    let smoothPresence = 0.36;
    let lastRippleAt = 0;
    const ripples: Ripple[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    };

    resize();
    window.addEventListener("resize", resize);

    const render = (now: number) => {
      const width = canvas.width;
      const height = canvas.height;
      const cx = width / 2;
      const cy = height / 2;
      const minDim = Math.min(width, height);
      const baseRadius = minDim * 0.215;

      const state = callStateRef.current;
      const { userLevel, aiLevel, isAiPlaying } = getLevelsRef.current();

      const targetUser = state === "active" ? userLevel : 0;
      const targetAi = state === "active" && isAiPlaying ? Math.max(0.14, aiLevel) : 0;

      smoothUser = lerp(smoothUser, targetUser, 0.16);
      smoothAi = lerp(smoothAi, targetAi, 0.18);

      const targetWarmth =
        state === "error"
          ? 0.85
          : isAiPlaying || smoothAi > 0.06
            ? 1
            : state === "connecting"
              ? 0.5
              : 0;

      const targetPresence =
        state === "active"
          ? 0.9
          : state === "connecting"
            ? 0.65
            : state === "error"
              ? 0.45
              : 0.36;

      smoothWarmth = lerp(smoothWarmth, targetWarmth, 0.08);
      smoothPresence = lerp(smoothPresence, targetPresence, 0.06);

      const t = now * 0.001;
      const motionScale = prefersReducedMotion ? 0.25 : 1;

      const breath = Math.sin(t * 1.35) * 0.032 * motionScale;
      const connectPulse =
        state === "connecting" ? Math.sin(t * 3.8) * 0.045 * motionScale : 0;
      const speakScale = smoothAi * 0.24 + smoothUser * 0.08;
      const radius = baseRadius * (1 + breath + connectPulse + speakScale);

      if (
        state === "active" &&
        !isAiPlaying &&
        smoothUser > 0.09 &&
        now - lastRippleAt > 360
      ) {
        lastRippleAt = now;
        ripples.push({
          radius: radius * 0.96,
          alpha: Math.min(0.45, 0.18 + smoothUser * 0.45),
          speed: (minDim * 0.0022 + smoothUser * minDim * 0.0025) * motionScale,
        });
      }

      ctx.clearRect(0, 0, width, height);

      const isErr = state === "error";
      const coreR = Math.round(isErr ? 210 : lerp(228, 255, smoothWarmth));
      const coreG = Math.round(isErr ? 115 : lerp(236, 228, smoothWarmth));
      const coreB = Math.round(isErr ? 120 : lerp(250, 220, smoothWarmth));

      const midR = Math.round(isErr ? 168 : lerp(156, 244, smoothWarmth));
      const midG = Math.round(isErr ? 72 : lerp(192, 162, smoothWarmth));
      const midB = Math.round(isErr ? 82 : lerp(246, 174, smoothWarmth));

      const outerR = Math.round(isErr ? 110 : lerp(82, 214, smoothWarmth));
      const outerG = Math.round(isErr ? 36 : lerp(118, 108, smoothWarmth));
      const outerB = Math.round(isErr ? 46 : lerp(195, 134, smoothWarmth));

      for (let i = ripples.length - 1; i >= 0; i--) {
        const rip = ripples[i];
        rip.radius += rip.speed;
        rip.alpha *= 0.968;
        if (rip.alpha < 0.01) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, rip.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${midR}, ${midG}, ${midB}, ${rip.alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1, minDim * 0.003);
        ctx.stroke();
      }

      const bloomRadius = radius * (2.25 + smoothAi * 0.45 + smoothUser * 0.2);
      const bloom = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, bloomRadius);
      bloom.addColorStop(
        0,
        `rgba(${midR}, ${midG}, ${midB}, ${(0.28 * smoothPresence + smoothAi * 0.22).toFixed(3)})`
      );
      bloom.addColorStop(
        0.48,
        `rgba(${outerR}, ${outerG}, ${outerB}, ${(0.14 * smoothPresence + smoothAi * 0.1).toFixed(3)})`
      );
      bloom.addColorStop(1, "rgba(0, 0, 0, 0)");

      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(cx, cy, bloomRadius, 0, Math.PI * 2);
      ctx.fill();

      const lobeCount = 48;
      const organicAmp =
        (0.018 + smoothAi * 0.045 + smoothUser * 0.032) * motionScale;

      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= lobeCount; i++) {
        const angle = (i / lobeCount) * Math.PI * 2;
        const wave1 = Math.sin(angle * 3 + t * 1.9) * organicAmp;
        const wave2 = Math.cos(angle * 2 - t * 1.3) * organicAmp * 0.7;
        const r = radius * (1 + wave1 + wave2);
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();

      const innerOffsetX = Math.cos(t * 0.9) * radius * 0.16 * motionScale;
      const innerOffsetY = Math.sin(t * 0.7) * radius * 0.16 * motionScale;
      const orbGrad = ctx.createRadialGradient(
        cx + innerOffsetX,
        cy + innerOffsetY,
        radius * 0.08,
        cx,
        cy,
        radius * 1.06
      );
      orbGrad.addColorStop(
        0,
        `rgba(${coreR}, ${coreG}, ${coreB}, ${(0.72 * smoothPresence + smoothAi * 0.25).toFixed(3)})`
      );
      orbGrad.addColorStop(
        0.58,
        `rgba(${midR}, ${midG}, ${midB}, ${(0.52 * smoothPresence + smoothAi * 0.24).toFixed(3)})`
      );
      orbGrad.addColorStop(
        1,
        `rgba(${outerR}, ${outerG}, ${outerB}, ${(0.12 * smoothPresence).toFixed(3)})`
      );

      ctx.fillStyle = orbGrad;
      ctx.fill();

      ctx.strokeStyle = `rgba(${coreR}, ${coreG}, ${coreB}, ${(0.18 * smoothPresence + smoothAi * 0.18).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, minDim * 0.0022);
      ctx.stroke();
      ctx.restore();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="relative flex items-center justify-center w-full max-w-[360px] aspect-square select-none pointer-events-none">
      <canvas
        ref={canvasRef}
        className="w-full h-full"
        aria-label="MJ voice presence"
      />
    </div>
  );
}
