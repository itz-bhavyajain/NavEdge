import React, { useEffect, useRef } from 'react';
import type { SparklineSample } from '../../hooks/useDmsLoop';

interface SparklinesProps {
  samplesRef: React.RefObject<SparklineSample[]>;
}

export const Sparklines: React.FC<SparklinesProps> = ({ samplesRef }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      const canvas = canvasRef.current;
      const samples = samplesRef.current;
      if (!canvas || !samples) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle grid
      ctx.strokeStyle = 'rgba(31, 45, 66, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
      ctx.stroke();

      if (samples.length < 2) return;

      const now = samples[samples.length - 1]!.t;
      const start = now - 60_000;

      const drawSeries = (
        getVal: (s: SparklineSample) => number,
        min: number,
        max: number,
        color: string,
      ) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        samples.forEach((s, idx) => {
          const x = Math.max(0, Math.min(w, ((s.t - start) / 60_000) * w));
          const norm = Math.max(0, Math.min(1, (getVal(s) - min) / (max - min)));
          const y = h - norm * (h - 8) - 4;
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      };

      drawSeries((s) => s.ear, 0.05, 0.45, '#06B6D4'); // Cyan EAR
      drawSeries((s) => Math.abs(s.yaw), 0, 45, '#F59E0B'); // Amber |Yaw|
      drawSeries((s) => s.perclos, 0, 100, '#EF4444'); // Coral PERCLOS
    }, 150);

    return () => clearInterval(id);
  }, [samplesRef]);

  return (
    <div className="cockpit-card p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-cockpit-text">60-Second Live Telemetry Sparklines</span>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5 text-cockpit-cyan">
            <span className="w-2.5 h-0.5 bg-cockpit-cyan inline-block" /> EAR
          </span>
          <span className="flex items-center gap-1.5 text-cockpit-amber">
            <span className="w-2.5 h-0.5 bg-cockpit-amber inline-block" /> |Yaw|
          </span>
          <span className="flex items-center gap-1.5 text-cockpit-coral">
            <span className="w-2.5 h-0.5 bg-cockpit-coral inline-block" /> PERCLOS %
          </span>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={720}
        height={84}
        className="w-full h-[84px] rounded-lg bg-cockpit-bg/70 border border-cockpit-border/60"
      />
    </div>
  );
};
