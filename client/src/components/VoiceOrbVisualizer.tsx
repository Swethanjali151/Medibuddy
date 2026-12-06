import { useEffect, useRef } from 'react';

export type VoiceOrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface VoiceOrbVisualizerProps {
  mode: VoiceOrbState;
  modelName: string;
}

/**
 * Interactive 60fps HTML5 Canvas waveform & clinical orb reacting to Dr. MediBuddy's live state.
 */
export function VoiceOrbVisualizer({ mode, modelName }: VoiceOrbVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const speed =
        mode === 'speaking'
          ? 0.14
          : mode === 'listening'
            ? 0.11
            : mode === 'thinking'
              ? 0.08
              : 0.03;

      const amplitude =
        mode === 'speaking'
          ? 16
          : mode === 'listening'
            ? 14
            : mode === 'thinking'
              ? 8
              : 4;

      const primaryColor =
        mode === 'listening'
          ? 'rgba(225, 29, 72, 0.85)'
          : mode === 'thinking'
            ? 'rgba(2, 132, 199, 0.85)'
            : 'rgba(13, 148, 136, 0.9)';

      const secondaryColor =
        mode === 'listening'
          ? 'rgba(244, 63, 94, 0.35)'
          : mode === 'thinking'
            ? 'rgba(56, 189, 248, 0.42)'
            : 'rgba(20, 184, 166, 0.35)';

      // Draw 3 layered harmonic waves across the clinical audio strip
      for (let layer = 0; layer < 3; layer += 1) {
        ctx.beginPath();
        const freq = 0.025 + layer * 0.011;
        const layerAmp = amplitude * (1 - layer * 0.22);
        const offset = phase * (1 + layer * 0.35);

        for (let x = 0; x <= width; x += 4) {
          const envelope = Math.sin((x / width) * Math.PI);
          const y =
            height / 2 +
            Math.sin(x * freq + offset) * layerAmp * envelope +
            Math.cos(x * (freq * 1.7) - offset * 0.7) * (layerAmp * 0.35) * envelope;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = layer === 0 ? primaryColor : secondaryColor;
        ctx.lineWidth = layer === 0 ? 2.4 : 1.4;
        ctx.stroke();
      }

      if (!prefersReduced) {
        phase += speed;
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [mode]);

  const statusConfig = {
    idle: {
      badge: 'Ready for Voice or Text',
      dot: 'bg-emerald-500',
      ring: 'border-teal-200/80 bg-gradient-to-r from-teal-50/80 via-white to-sky-50/80',
      text: 'text-teal-900',
    },
    listening: {
      badge: 'Listening to Patient...',
      dot: 'bg-rose-500 animate-ping',
      ring: 'border-rose-300 bg-gradient-to-r from-rose-50/90 via-white to-orange-50/70',
      text: 'text-rose-900',
    },
    thinking: {
      badge: 'Analyzing Symptoms...',
      dot: 'bg-sky-500 animate-ping',
      ring: 'border-sky-300 bg-gradient-to-r from-sky-50/90 via-white to-cyan-50/80',
      text: 'text-sky-900',
    },
    speaking: {
      badge: 'Dr. MediBuddy Speaking...',
      dot: 'bg-teal-500 animate-pulse',
      ring: 'border-teal-300 bg-gradient-to-r from-teal-50/95 via-white to-emerald-50/80',
      text: 'text-teal-900',
    },
  }[mode];

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border px-4 py-2.5 shadow-sm transition-all duration-300 ${statusConfig.ring}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-slate-200/80">
            <span className={`h-2.5 w-2.5 rounded-full ${statusConfig.dot}`} />
          </div>
          <div>
            <div className={`text-xs font-bold ${statusConfig.text}`}>{statusConfig.badge}</div>
            <div className="font-mono text-[10px] text-slate-500">Engine: {modelName}</div>
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={240}
          height={44}
          className="h-11 w-48 sm:w-60"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
