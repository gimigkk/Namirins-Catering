import React from 'react';
import { ForecastPanel } from './ForecastPanel.jsx';
import { SkipPanel } from './SkipPanel.jsx';

export function AnalyticsDashboard({ isPreviewMode = false }) {
  return (
    <div className="space-y-6 min-w-0">
      <ForecastPanel isPreviewMode={isPreviewMode} />
      <SkipPanel isPreviewMode={isPreviewMode} />
    </div>
  );
}
