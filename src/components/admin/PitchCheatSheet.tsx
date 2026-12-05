import React from 'react';
import { Presentation } from 'lucide-react';

const PITCH_ITEMS = [
  {
    claim: 'DPDP-Aligned Zero-Frame-Storage Privacy',
    where: 'Header Privacy Pill + Companion Tab (PrivacyGuard Card)',
    say: 'Landmarks are processed strictly in volatile RAM and discarded each frame — 0 frames and 0 seconds of audio ever touch disk.',
    tag: 'LIVE',
  },
  {
    claim: 'Real-Time Cabin DMS with False-Alarm Suppression',
    where: 'Tab 1 (Cabin DMS) + /admin Suppression Breakdown',
    say: 'MediaPipe FaceLandmarker + HandLandmarker catch microsleep, yawn, phone-on-ear, and downward look while filtering natural blinks, shoulder checks, and glasses adjustments.',
    tag: 'LIVE',
  },
  {
    claim: 'Forward Road Vision (TTC + IMU Corridor Filter)',
    where: 'Tab 2 (Road Vision) — Cut-In vs Safe Parallel Pass',
    say: 'PoC runs EfficientDet-Lite0 INT8 locally; IMU Ego-Motion filter suppresses adjacent parallel passes while catching ego-corridor hazards early.',
    tag: 'LIVE + SIM',
  },
  {
    claim: 'Automotive Edge NPU Target (< 50 ms YOLOX-nano)',
    where: 'Companion Dashboard & Bundled Models Card',
    say: 'Production automotive deployment targets INT8 YOLOX-nano on an Edge NPU under 50 ms.',
    tag: 'PROPOSED',
  },
  {
    claim: '500 m V2V/V2I Anti-Spoofing & Offline Queue',
    where: 'Tab 3 (V2V / V2I Mesh) — Story Strip & Offline [O]',
    say: 'Single-car pings stay UNVERIFIED to block spoofing; 2nd independent car corroborates within 150 m/60 s to broadcast 500 m ahead.',
    tag: 'SIMULATED',
  },
  {
    claim: 'Reward-Only Insurance Tiers & Commercial Fleet View',
    where: 'Tab 4 (Companion & Benchmarks)',
    say: 'Proactive defensive braking carries +0 penalty; Gold/Silver tiers reward safe driving, alongside commercial Tour/Eeco/Super Carry fleet tracking.',
    tag: 'PROPOSED / SIM',
  },
];

export const PitchCheatSheet: React.FC = () => {
  return (
    <div className="cockpit-card p-4 space-y-3 text-xs">
      <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
        <Presentation className="w-4 h-4 text-cockpit-cyan" />
        <span>Pitch Cheat-Sheet (Slide-to-Live Mapping)</span>
      </div>
      <div className="space-y-2">
        {PITCH_ITEMS.map((item) => (
          <div
            key={item.claim}
            className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-1"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-cockpit-text">{item.claim}</span>
              <span className="px-1.5 py-0.5 rounded bg-cockpit-cyan/15 text-cockpit-cyan font-mono text-[10px] shrink-0">
                {item.tag}
              </span>
            </div>
            <div className="text-[11px] text-cockpit-emerald">See live: {item.where}</div>
            <div className="text-[11px] text-cockpit-muted">{item.say}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
