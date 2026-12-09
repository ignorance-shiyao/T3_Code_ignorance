import { useGT, useLocale } from "gt-react";
import { useEffect, useRef } from "react";

const RESET_ZH = {
  resetDone: "额度已重置",
} as const;

export interface QuotaResetEvent {
  readonly id: string;
  readonly agentLabel: string;
  readonly windowLabel: string;
  readonly prevPercent: number;
  readonly nextPercent: number;
  readonly color: string;
  readonly logoDataUrl?: string | null;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  decay: number;
}

const FIREWORK_PALETTE = ["#3B82F6", "#10B981", "#F59E0B", "#EC4899", "#8B5CF6", "#06B6D4"];

export function QuotaResetCelebration({
  event,
  onDone,
}: {
  readonly event: QuotaResetEvent | null;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const isZh = useLocale().toLowerCase().startsWith("zh");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs a finite 2.8s canvas fireworks burst and auto-dismisses when a quota reset event arrives
  useEffect(() => {
    if (!event) return;
    const dismissTimer = window.setTimeout(onDone, 3400);
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    const canvas = canvasRef.current;
    if (reducedMotion || !canvas) {
      return () => window.clearTimeout(dismissTimer);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return () => window.clearTimeout(dismissTimer);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const particles: Particle[] = [];
    const spawnBurst = (cx: number, cy: number, count: number) => {
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 2.4 + Math.random() * 5.2;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 1.4,
          size: 2 + Math.random() * 2.5,
          color:
            i % 4 === 0
              ? event.color
              : FIREWORK_PALETTE[Math.floor(Math.random() * FIREWORK_PALETTE.length)]!,
          alpha: 1,
          decay: 0.012 + Math.random() * 0.012,
        });
      }
    };

    spawnBurst(width * 0.28, height * 0.28, 42);
    const burst2 = window.setTimeout(() => spawnBurst(width * 0.72, height * 0.26, 42), 260);
    const burst3 = window.setTimeout(() => spawnBurst(width * 0.5, height * 0.22, 52), 520);

    let rafId = 0;
    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i]!;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.085;
        p.alpha -= p.decay;
        if (p.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (particles.length > 0) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(dismissTimer);
      window.clearTimeout(burst2);
      window.clearTimeout(burst3);
      window.cancelAnimationFrame(rafId);
    };
  }, [event, onDone]);

  if (!event) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-100 flex flex-col items-center">
      <canvas ref={canvasRef} className="fixed inset-0 h-full w-full" />
      <button
        type="button"
        onClick={onDone}
        className="pointer-events-auto relative mt-6 inline-flex items-center gap-2.5 rounded-2xl border border-border/80 bg-background/92 px-4 py-2.5 text-sm shadow-xl backdrop-blur-md transition-transform hover:scale-[1.02]"
      >
        {event.logoDataUrl ? (
          <img src={event.logoDataUrl} alt="" className="size-5 shrink-0 object-contain" />
        ) : (
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: event.color }}
          />
        )}
        <span className="font-semibold text-foreground">
          {event.agentLabel} · {event.windowLabel}
        </span>
        <span className="text-muted-foreground">{isZh ? RESET_ZH.resetDone : gt`quota reset`}</span>
        <span className="rounded-full bg-success/12 px-2 py-0.5 text-xs font-semibold text-success tabular-nums">
          {event.prevPercent}% → {event.nextPercent}%
        </span>
      </button>
    </div>
  );
}
