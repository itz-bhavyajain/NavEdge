import React, { useEffect, useState } from 'react';
import {
  Play,
  ChevronLeft,
  ChevronRight,
  X,
  SlidersHorizontal,
  Keyboard,
} from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { AppTab, RoadScenarioId } from '../../types/edge';

interface GuidedStep {
  title: string;
  tab: AppTab;
  caption: string;
  onEnter?: () => void;
}

interface GuidedDemoOverlayProps {
  active: boolean;
  onClose: () => void;
  onSelectTab: (tab: AppTab) => void;
  onTriggerBackupScenario: (s: 'MICROSLEEP' | 'YAWN' | 'PHONE_ON_EAR' | 'NORMAL') => void;
}

export const GuidedDemoOverlay: React.FC<GuidedDemoOverlayProps> = ({
  active,
  onClose,
  onSelectTab,
  onTriggerBackupScenario,
}) => {
  const { state, dispatch } = useEdge();
  const [stepIdx, setStepIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hotkeysOpen, setHotkeysOpen] = useState(false);
  const [toolsCollapsed, setToolsCollapsed] = useState(false);

  const steps: GuidedStep[] = [
    {
      title: '1/5 — Cabin DMS Live AI',
      tab: 'dms',
      caption:
        'Prompt the driver to blink normally (suppressed), close eyes for 2.2s (Chime → Voice → Urgent), or look away. Note: 0 frames saved to disk.',
    },
    {
      title: '2/5 — 100% Offline Edge Resilience',
      tab: 'dms',
      caption:
        'Network toggled OFFLINE. All local MediaPipe WASM/TFLite models and WebAudio alerts continue running with zero cloud dependency.',
      onEnter: () => dispatch({ type: 'SET_ONLINE', payload: false }),
    },
    {
      title: '3/5 — Road Vision Cut-In + IMU Filter',
      tab: 'road',
      caption:
        'Testing Two-Wheeler Sudden Cut-In and Safe Parallel Pass: IMU Filter suppresses adjacent lane traffic while catching ego-corridor hazards.',
      onEnter: () => {
        dispatch({ type: 'SET_ONLINE', payload: true });
        dispatch({
          type: 'UPDATE_ROAD',
          payload: { activeScenario: 'TWO_WHEELER_CUT_IN', source: 'SIMULATOR' },
        });
      },
    },
    {
      title: '4/5 — V2V Verified 500 m Broadcast',
      tab: 'mesh',
      caption:
        '1-car pings stay UNVERIFIED (spoof-blocked); 2nd independent Maruti node promotes to VERIFIED 500 m broadcast and extends B2G green light.',
    },
    {
      title: '5/5 — Companion Score & Judge Evidence',
      tab: 'companion',
      caption:
        'Reward-Only Safety Score (+0 penalty for defensive braking), Commercial Fleet View, and measured-only Judge Evidence JSON export.',
    },
  ];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' || e.key === 'F1') {
        e.preventDefault();
        setHotkeysOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goToStep = (idx: number) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, idx));
    setStepIdx(clamped);
    const s = steps[clamped]!;
    onSelectTab(s.tab);
    s.onEnter?.();
  };

  const triggerRoadScenario = (scenario: RoadScenarioId) => {
    onSelectTab('road');
    dispatch({
      type: 'UPDATE_ROAD',
      payload: { activeScenario: scenario, source: 'SIMULATOR', activeRoadAlert: null },
    });
  };

  return (
    <>
      {/* Floating Judge Scenarios & Hotkeys triggers (collapsible) */}
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2 print:hidden">
        {toolsCollapsed ? (
          <button
            type="button"
            onClick={() => setToolsCollapsed(false)}
            className="px-3 py-1.5 rounded-xl bg-cockpit-card/95 border border-cockpit-border text-xs text-cockpit-cyan shadow-lg"
          >
            Demo Tools
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setHotkeysOpen((v) => !v)}
              className="px-3 py-2 rounded-xl bg-cockpit-card/95 border border-cockpit-border text-xs text-cockpit-muted hover:text-cockpit-text shadow-lg flex items-center gap-1.5"
              title="Keyboard Shortcuts (? or F1)"
            >
              <Keyboard className="w-3.5 h-3.5 text-cockpit-cyan" />
              <span>Shortcuts (?)</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="px-3 py-2 rounded-xl bg-cockpit-card/95 border border-cockpit-cyan/50 text-xs font-semibold text-cockpit-cyan hover:bg-cockpit-cyan/15 shadow-lg flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Judge Scenarios</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolsCollapsed(true);
                setDrawerOpen(false);
              }}
              aria-label="Collapse demo tools"
              className="p-2 rounded-xl bg-cockpit-card/95 border border-cockpit-border text-cockpit-muted hover:text-cockpit-text shadow-lg"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>

      {/* Judge Scenarios Drawer */}
      {drawerOpen && (
        <div className="fixed bottom-16 right-4 z-50 w-72 cockpit-card p-4 space-y-2.5 shadow-2xl border-cockpit-cyan/50 print:hidden">
          <div className="flex items-center justify-between text-xs font-bold text-cockpit-text">
            <span>One-Click Judge Scenarios</span>
            <button type="button" onClick={() => setDrawerOpen(false)} aria-label="Close drawer">
              <X className="w-4 h-4 text-cockpit-muted" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                onSelectTab('dms');
                dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: true } });
                onTriggerBackupScenario('MICROSLEEP');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan text-left"
            >
              Cabin: Microsleep Escalation
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectTab('dms');
                dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: true } });
                onTriggerBackupScenario('PHONE_ON_EAR');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan text-left"
            >
              Cabin: Phone on Ear
            </button>
            <button
              type="button"
              onClick={() => triggerRoadScenario('TWO_WHEELER_CUT_IN')}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan text-left"
            >
              Road: Two-Wheeler Cut-In
            </button>
            <button
              type="button"
              onClick={() => triggerRoadScenario('SAFE_PARALLEL_PASS')}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan text-left"
            >
              Road: Safe Parallel Pass (Suppressed)
            </button>
            <button
              type="button"
              onClick={() => triggerRoadScenario('LANE_DRIFT')}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan text-left"
            >
              Road: Unsignalled Lane Drift
            </button>
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'SET_ONLINE', payload: !state.isOnline });
              }}
              className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-amber text-left"
            >
              Toggle Offline Mode ({state.isOnline ? 'Currently Online' : 'Currently Offline'})
            </button>
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'SET_ONLINE', payload: true });
                dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: false } });
                onTriggerBackupScenario('NORMAL');
                dispatch({
                  type: 'UPDATE_ROAD',
                  payload: { activeScenario: 'NORMAL_TRAFFIC', activeRoadAlert: null },
                });
                dispatch({ type: 'CLEAR_ALERT' });
                onSelectTab('dms');
                setDrawerOpen(false);
              }}
              className="mt-1 px-2.5 py-1.5 rounded-lg bg-cockpit-emerald/15 border border-cockpit-emerald/50 text-cockpit-emerald font-semibold hover:bg-cockpit-emerald/25 text-left"
            >
              Stop Judge Scenarios / Return to Normal
            </button>
          </div>
        </div>
      )}

      {/* Hotkey Cheat Sheet Modal (? / F1) */}
      {hotkeysOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 print:hidden"
          onClick={() => setHotkeysOpen(false)}
        >
          <div
            className="cockpit-card p-5 max-w-md w-full space-y-3 border-cockpit-cyan/50"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-cockpit-text">Keyboard Cheat Sheet</span>
              <button type="button" onClick={() => setHotkeysOpen(false)} aria-label="Close">
                <X className="w-4 h-4 text-cockpit-muted" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                ['1 – 4', 'Switch Modules'],
                ['B', 'Brake (Tab 2) / Backup (Tab 1)'],
                ['W', 'Accelerate (Tab 2)'],
                ['← / →', 'Adjust Speed ±5 km/h'],
                ['P / R / D', 'Park / Reverse / Drive'],
                ['T', 'Test Alert Ladder'],
                ['V', 'Toggle Voice Alerts'],
                ['M', 'Toggle Landmarks'],
                ['O', 'Toggle Offline Mode'],
                ['? / F1', 'Toggle This Cheat Sheet'],
              ].map(([k, desc]) => (
                <div key={k} className="p-2 rounded-lg bg-cockpit-bg border border-cockpit-border">
                  <span className="font-mono font-bold text-cockpit-cyan">{k}</span>
                  <div className="text-cockpit-muted text-[11px]">{desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Non-blocking Guided Demo Caption Bar */}
      {active && (
        <div className="fixed bottom-4 left-4 z-40 max-w-xl cockpit-card p-3.5 border-cockpit-cyan/70 shadow-2xl space-y-2 print:hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cockpit-cyan">
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{steps[stepIdx]!.title}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'SET_ONLINE', payload: true });
                onClose();
              }}
              className="text-xs text-cockpit-muted hover:text-cockpit-text"
            >
              Exit Tour
            </button>
          </div>
          <p className="text-xs text-cockpit-text leading-relaxed">{steps[stepIdx]!.caption}</p>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => goToStep(stepIdx - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cockpit-bg border border-cockpit-border text-xs disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <span className="text-[11px] font-mono text-cockpit-muted">
              Step {stepIdx + 1} / {steps.length}
            </span>
            {stepIdx < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => goToStep(stepIdx + 1)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cockpit-cyan text-cockpit-bg font-semibold text-xs"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'SET_ONLINE', payload: true });
                  onClose();
                }}
                className="px-3 py-1 rounded-lg bg-cockpit-emerald text-cockpit-bg font-semibold text-xs"
              >
                Finish Tour
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
