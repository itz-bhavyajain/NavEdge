import React from 'react';
import { useEdge } from '../../state/EdgeContext';

export const UrgentFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { state } = useEdge();
  const isUrgent = state.activeCabinAlert?.level === 'URGENT';

  return (
    <div className="relative min-h-screen bg-cockpit-bg text-cockpit-text flex flex-col">
      {isUrgent && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 urgent-frame-pulse"
        />
      )}
      {children}
    </div>
  );
};
