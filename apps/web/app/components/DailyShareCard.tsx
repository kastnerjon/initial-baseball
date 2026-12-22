'use client';

import { useState, type JSX } from 'react';

type ShareCopyState =
  | { status: 'idle' }
  | { status: 'copying' | 'copied' | 'error'; text: string };

export function DailyShareCard({ shareText, showHeading = true, compact = false }: { shareText: string; showHeading?: boolean; compact?: boolean }): JSX.Element {
  const [copyState, setCopyState] = useState<ShareCopyState>({ status: 'idle' });
  const copying = copyState.status === 'copying';
  const copied = copyState.status === 'copied' && copyState.text === shareText;
  const error = copyState.status === 'error' && copyState.text === shareText;

  const copyButton = (className: string) => (
    <button type="button" className={className} onClick={() => { void copy(); }} disabled={copying}>
      {copied ? 'Copied!' : copying ? 'Copying…' : 'Copy'}
    </button>
  );
  // Reserve space beside the first two lines for the compact control, without
  // changing the selectable text or the exact clipboard payload.
  const lines = shareText.split('\n');
  const lead = lines.slice(0, 2).join('\n');
  const tail = lines.length > 2 ? '\n' + lines.slice(2).join('\n') : '';

  return (
    <section className={compact ? "share-card share-card-compact" : "share-card"} aria-label="Spoiler-free share card">
      {compact ? (
        <>
          {showHeading ? <h2>Share result</h2> : null}
          <div className="share-card-panel">
            <pre className="share-text" tabIndex={0}><span className="share-text-lead">{lead}</span>{tail}</pre>
            {copyButton("share-copy-inline")}
          </div>
        </>
      ) : (
        <>
          <div className="share-card-header">
            {showHeading ? <h2>Share result</h2> : null}
            {copyButton(showHeading ? "button-secondary" : "button-primary")}
          </div>
          <pre className="share-text" tabIndex={0}>{shareText}</pre>
        </>
      )}
      <p className="share-copy-status" role="status">
        {copied ? 'Result copied. No answers included.' : error ? 'Could not copy. Select the text above to copy it manually.' : ''}
      </p>
    </section>
  );

  async function copy(): Promise<void> {
    const textToCopy = shareText;
    setCopyState({ status: 'copying', text: textToCopy });
    try {
      const clipboard = (globalThis as { navigator?: { clipboard?: { writeText(text: string): Promise<void> } } }).navigator?.clipboard;
      if (!clipboard) throw new Error('Clipboard unavailable');
      await clipboard.writeText(textToCopy);
      setCopyState({ status: 'copied', text: textToCopy });
    } catch {
      setCopyState({ status: 'error', text: textToCopy });
    }
  }
}
