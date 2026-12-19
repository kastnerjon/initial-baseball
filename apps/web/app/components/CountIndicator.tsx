import type { JSX } from 'react';

export function CountIndicator({
  label,
  filledCount,
  total,
}: {
  label: string;
  filledCount: number;
  total: number;
}): JSX.Element {
  return (
    <div className="at-bat-count">
      <span className="at-bat-count-label">{label}</span>
      <div className="at-bat-count-markers" aria-label={`${filledCount} of ${total} ${label.toLowerCase()}`} role="img">
        {Array.from({ length: total }, (_, index) => (
          <span
            key={`${label}-${index}`}
            className={index < filledCount ? 'at-bat-count-marker filled' : 'at-bat-count-marker'}
            aria-hidden="true"
          >
            {index < filledCount ? '●' : '○'}
          </span>
        ))}
      </div>
    </div>
  );
}
