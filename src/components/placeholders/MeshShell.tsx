import React from 'react';
import { Radio, MapPin, ShieldCheck, MessageSquare, WifiOff, Layers } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

export const MeshShell: React.FC = () => {
  const { state } = useEdge();

  return (
    <div className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-6">
      <div className="cockpit-card p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Radio className="w-5 h-5 text-cockpit-cyan" />
            <h2 className="text-xl font-bold text-cockpit-text">
              V2V / V2I Hazard Mesh (500 m Cellular Range)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber text-xs font-mono">
              [PROPOSED] / [PHASE 2 — MODULE 3]
            </span>
          </div>
          <p className="text-sm text-cockpit-muted max-w-3xl">
            SHARE pillar: Geo-fenced 500 m V2V/V2I hazard sharing over the tethered Suzuki Connect
            4G link. Multi-car corroboration prevents spoofing; when 4G drops, outbound hazards
            queue safely on-device without interrupting local safety alerts.
          </p>
        </div>

        <div
          className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
            state.isOnline
              ? 'bg-cockpit-emerald/15 border-cockpit-emerald/40 text-cockpit-emerald'
              : 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
          }`}
        >
          {!state.isOnline && <WifiOff className="w-4 h-4" />}
          <span>{state.isOnline ? 'Mesh Link: Online [SIMULATED]' : 'Queued / Offline Safe'}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 cockpit-card p-5 space-y-3">
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-cockpit-cyan" />
              <span>500 m Geo-Fenced Hazard Map</span>
            </span>
            <span className="text-xs font-mono text-cockpit-muted">MODULE 3 WIREFRAME</span>
          </div>
          <div className="aspect-[16/10] rounded-xl bg-cockpit-bg/80 border border-dashed border-cockpit-border flex items-center justify-center text-cockpit-muted text-sm">
            500 m Radar / Corridor Map • Ego Vehicle + Corroborated V2V Hazards
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="w-4 h-4 text-cockpit-emerald" />
              <span>Multi-Car Corroboration (Anti-Spoofing)</span>
            </div>
            <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border text-xs text-cockpit-muted">
              Requires &ge; 2 independent Suzuki Connect Edge+ nodes within 500 m before promoting
              stalled-vehicle or pothole alerts to high-priority V2V broadcast.
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="w-4 h-4 text-cockpit-cyan" />
              <span>Geo-Fenced MQTT Log &amp; Adaptive Signal Queue</span>
            </div>
            <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border text-xs text-cockpit-muted flex justify-between">
              <span>Outbound Queue Status</span>
              <span className="font-mono text-cockpit-text">
                {state.isOnline ? 'Synced (0 queued)' : 'Queued / Offline Safe'}
              </span>
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cockpit-cyan">
              <Layers className="w-4 h-4" />
              <span>Typed Integration Contract</span>
            </div>
            <pre className="text-[11px] font-mono text-cockpit-muted bg-cockpit-bg/80 p-3 rounded-xl overflow-x-auto border border-cockpit-border">
{`EdgeContext.state.mesh:
  hazards: MeshHazard[]
  vehicles: MeshVehicle[]
  queuedMessages: QueuedMqttMsg[]
eventBus:
  'mesh:hazard-received' -> { id, type, distanceM }`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
