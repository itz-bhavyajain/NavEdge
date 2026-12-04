import React, { useState } from 'react';
import { Wifi, WifiOff, Bluetooth, ShieldCheck, Info } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import { eventBus } from '../../state/eventBus';

interface StatusPillsProps {
  onOpenPrivacy: () => void;
}

export const StatusPills: React.FC<StatusPillsProps> = ({ onOpenPrivacy }) => {
  const { state, dispatch } = useEdge();
  const [showTetherInfo, setShowTetherInfo] = useState(false);

  const toggleOffline = () => {
    const nextOnline = !state.isOnline;
    dispatch({ type: 'SET_ONLINE', payload: nextOnline });
    eventBus.emit('system:network-change', { isOnline: nextOnline, timestamp: Date.now() });
    dispatch({
      type: 'PUSH_EVENT',
      payload: {
        module: 'SYSTEM',
        severity: 'INFO',
        title: nextOnline
          ? 'Network restored — queued items flushed [SIMULATED]'
          : 'Rural No-Network Mode active — Offline Core running [SIMULATED]',
        detail: nextOnline
          ? '4G link recovered; V2V/V2I mesh queue synced'
          : '4G dropped; Cabin DMS & local alerts continue at full on-device speed',
        latencyMs: null,
        suppressedByFilter: false,
      },
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* 1. OFFLINE CORE + 4G Drop Toggle [SIMULATED] */}
      <button
        type="button"
        onClick={toggleOffline}
        title="Shortcut [O]: Simulate 4G Drop / Rural No-Network Mode"
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
          state.isOnline
            ? 'bg-cockpit-emerald/15 border-cockpit-emerald/40 text-cockpit-emerald hover:bg-cockpit-emerald/20'
            : 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber hover:bg-cockpit-amber/25'
        }`}
      >
        {state.isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
        <span>
          {state.isOnline ? 'OFFLINE CORE: ACTIVE' : 'OFFLINE CORE: ACTIVE • NO NETWORK'}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] tracking-wide uppercase">
          [SIMULATED]
        </span>
      </button>

      {/* 2. BLE/OBD TETHER [SIMULATED] */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowTetherInfo((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-cockpit-cyan/10 border border-cockpit-cyan/35 text-cockpit-cyan hover:bg-cockpit-cyan/20 transition-colors"
        >
          <Bluetooth className="w-3.5 h-3.5" />
          <span>BLE/OBD TETHER: LINKED (0 EXTRA SIMs)</span>
          <span className="px-1.5 py-0.5 rounded bg-black/30 text-[10px] uppercase">
            [SIMULATED]
          </span>
          <Info className="w-3.5 h-3.5 opacity-75" />
        </button>

        {showTetherInfo && (
          <div className="absolute left-0 mt-2 w-72 p-3 rounded-xl bg-cockpit-card border border-cockpit-border shadow-xl z-40 text-xs text-cockpit-muted">
            <p className="text-cockpit-text font-medium mb-1">Suzuki Connect TCU Tether</p>
            <p>
              Production design tethers to existing Suzuki Connect TCU/phone over BLE/OBD; simulated
              in this PoC.
            </p>
          </div>
        )}
      </div>

      {/* 3. PRIVACY: RAM-ONLY */}
      <button
        type="button"
        onClick={onOpenPrivacy}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-cockpit-emerald/10 border border-cockpit-emerald/35 text-cockpit-emerald hover:bg-cockpit-emerald/20 transition-colors"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>
          PRIVACY: RAM-ONLY ({state.metrics.framesSavedToDisk} FRAMES SAVED)
        </span>
      </button>
    </div>
  );
};
