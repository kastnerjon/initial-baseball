import React from 'react';
import { DailyShareCard } from './DailyShareCard';

export function ResultShareSection({ shareText, description }: { shareText: string; description?: string }) {
  return (
    <section className="refined-share-result" aria-label="Share Result">
      <h2 className="your-nine-heading">Share Result</h2>
      {description && <p>{description}</p>}
      <DailyShareCard shareText={shareText} showHeading={false} compact />
    </section>
  );
}
