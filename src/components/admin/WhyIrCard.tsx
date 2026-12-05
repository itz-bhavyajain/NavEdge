import React from 'react';
import { Eye } from 'lucide-react';

export const WhyIrCard: React.FC = () => {
  return (
    <div className="cockpit-card p-4 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-cockpit-text">
          <Eye className="w-4 h-4 text-cockpit-amber" />
          <span>Why Production Uses 940 nm Cabin IR</span>
        </span>
        <span className="px-2 py-0.5 rounded-full bg-cockpit-amber/15 border border-cockpit-amber/40 text-cockpit-amber font-mono text-[10px]">
          [PROPOSED — validate in pilot]
        </span>
      </div>
      <p className="text-cockpit-muted leading-relaxed">
        Visible-light RGB webcams degrade at dawn/dusk and under oncoming headlight glare because
        passive ambient illumination drops sharply. Production automotive DMS pairs active{' '}
        <strong className="text-cockpit-text">940 nm near-infrared LED illumination</strong> with
        an IR-pass sensor so the face image stays consistent regardless of cabin darkness.
      </p>
      <div className="space-y-1 text-[11px] font-mono text-cockpit-muted bg-cockpit-bg/70 p-2.5 rounded-xl border border-cockpit-border">
        <div>
          • <strong className="text-cockpit-text">940 nm vs 850 nm:</strong> 940 nm eliminates
          visible red LED glow to the driver, trading slightly lower silicon quantum efficiency
          [PROPOSED — validate in pilot].
        </div>
        <div>
          • <strong className="text-cockpit-text">Spectacle reflections:</strong> IR LEDs still
          create specular reflections on flat lenses; mitigated by off-axis camera placement and
          multi-signal fusion [PROPOSED — validate in pilot].
        </div>
        <div>
          • <strong className="text-cockpit-text">Sunglasses IR transmission:</strong> IR
          transmittance varies widely by lens coating/tint; cannot assume all sunglasses are
          transparent to 940 nm [PROPOSED — validate in pilot].
        </div>
      </div>
    </div>
  );
};
