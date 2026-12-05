import React from 'react';
import { Eye, CarFront, Radio, Smartphone } from 'lucide-react';
import type { AppTab } from '../../types/edge';

interface TabBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
}

const TABS: Array<{
  id: AppTab;
  label: string;
  hotkey: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dms', label: 'Cabin DMS (Live AI)', hotkey: '1', badge: 'LIVE AI', icon: Eye },
  { id: 'road', label: 'Road Vision (TTC + IMU)', hotkey: '2', badge: 'LIVE AI / SIM', icon: CarFront },
  { id: 'mesh', label: 'V2V / V2I Mesh', hotkey: '3', badge: 'SIMULATED', icon: Radio },
  { id: 'companion', label: 'Companion & Benchmarks', hotkey: '4', badge: 'EVIDENCE', icon: Smartphone },
];

export const TabBar: React.FC<TabBarProps> = ({ activeTab, onSelectTab }) => {
  return (
    <nav
      aria-label="Primary modules"
      className="bg-cockpit-card/70 border-b border-cockpit-border px-4 lg:px-6"
    >
      <div className="max-w-[1920px] mx-auto flex items-center gap-2 overflow-x-auto py-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all border ${
                active
                  ? 'bg-cockpit-cyan/15 border-cockpit-cyan/60 text-cockpit-text shadow-cyan-glow'
                  : 'bg-transparent border-transparent text-cockpit-muted hover:text-cockpit-text hover:bg-white/5'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-cockpit-cyan' : 'text-cockpit-muted'}`} />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  tab.id === 'dms'
                    ? 'bg-cockpit-emerald/20 text-cockpit-emerald'
                    : 'bg-white/5 text-cockpit-muted'
                }`}
              >
                {tab.badge}
              </span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-cockpit-bg border border-cockpit-border text-cockpit-muted">
                {tab.hotkey}
              </kbd>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
