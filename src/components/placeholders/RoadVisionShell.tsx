import React from 'react';
import { CarFront, Gauge, Activity, ShieldCheck, Layers } from 'lucide-react';

export const RoadVisionShell: React.FC = () => {
  return (
    <div className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-6">
      {/* Header Card */}
      <div className="cockpit-card p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <CarFront className="w-5 h-5 text-cockpit-cyan" />
            <h2 className="text-xl font-bold text-cockpit-text">
              Road Vision (TTC + IMU Ego-Motion)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber text-xs font-mono">
              [PROPOSED] / [PHASE 2 — MODULE 2]
            </span>
          </div>
          <p className="text-sm text-cockpit-muted max-w-3xl">
            DECIDE pillar: Forward-facing monocular road hazard vision running YOLOv8-nano on-device
            to detect Indian road actors (two-wheelers, pedestrians, auto-rickshaws, stalled
            vehicles), compute Time-To-Collision (TTC), and suppress false cut-in beeps using IMU
            ego-motion gating.
          </p>
        </div>
      </div>

      {/* Wireframe Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 space-y-4">
          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Forward Camera Panel (YOLOv8-nano)</span>
              <span className="text-xs font-mono text-cockpit-muted">MODULE 2 WIREFRAME</span>
            </div>
            <div className="aspect-video rounded-xl bg-cockpit-bg/80 border border-dashed border-cockpit-border flex items-center justify-center text-cockpit-muted text-sm">
              Forward ADAS Video + Bounding Boxes (Two-wheelers, Pedestrians, Stalled Vehicles)
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="w-4 h-4 text-cockpit-cyan" />
              <span>IMU Ego-Motion Strip</span>
            </div>
            <div className="grid grid-cols-4 gap-3">
              {['Accel X', 'Accel Y', 'Accel Z', 'Yaw Rate'].map((label) => (
                <div
                  key={label}
                  className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border animate-pulse"
                >
                  <div className="text-xs text-cockpit-muted">{label}</div>
                  <div className="mt-2 h-5 w-16 rounded bg-white/10" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Gauge className="w-4 h-4 text-cockpit-amber" />
              <span>TTC Gauge &amp; Cut-In Filter</span>
            </div>
            <div className="p-4 rounded-xl bg-cockpit-bg/70 border border-cockpit-border text-center">
              <div className="text-xs text-cockpit-muted">Time-To-Collision (TTC)</div>
              <div className="text-3xl font-mono font-bold text-cockpit-muted mt-1">--.- s</div>
            </div>
            <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border flex items-center justify-between text-xs">
              <span className="text-cockpit-muted">False cut-in beep suppressed</span>
              <span className="font-mono font-bold text-cockpit-emerald">0</span>
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="w-4 h-4 text-cockpit-emerald" />
              <span>YOLOv8-nano Detections</span>
            </div>
            <div className="space-y-2">
              {['Two-wheeler', 'Pedestrian', 'Stalled vehicle'].map((actor) => (
                <div
                  key={actor}
                  className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border flex justify-between text-xs text-cockpit-muted"
                >
                  <span>{actor}</span>
                  <span className="font-mono">-- m</span>
                </div>
              ))}
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cockpit-cyan">
              <Layers className="w-4 h-4" />
              <span>Typed Integration Contract</span>
            </div>
            <pre className="text-[11px] font-mono text-cockpit-muted bg-cockpit-bg/80 p-3 rounded-xl overflow-x-auto border border-cockpit-border">
{`EdgeContext.state.road:
  ttcSeconds: number | null
  imu: { ax, ay, az, yawRate } | null
  detections: RoadDetection[]
eventBus:
  'road:ttc-warning' -> { ttcSeconds, label }`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
