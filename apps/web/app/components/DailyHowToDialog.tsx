'use client';

import React, { createContext, useContext, useEffect, useId, useRef, type JSX, type MouseEvent } from 'react';
import type { DailyHowToContent } from '../dailyHowTo';

// Only the initial Daily opening waits for this decision. The banner portal
// keeps the session context, including when mounted after saved-state restore.
export const DailyTutorialReady = createContext<((ready: true) => void) | null>(null);

type DailyHowToDialogProps = {
  content: DailyHowToContent;
};

type ModalDialogControl = {
  open: boolean;
  showModal(): void;
  close(): void;
};

type FocusControl = {
  focus(): void;
};

// Document-local fallback when browser storage is unavailable. No attempt
// to coordinate exactly-once display across concurrently opening tabs.
const seenInDocument = new Set<string>();
const storageKey = (key: string): string => 'initial-baseball:how-to:' + key;

function hasSeen(key: string): boolean {
  if (seenInDocument.has(key)) return true;
  try { return window.localStorage.getItem(storageKey(key)) === '1'; }
  catch { return false; }
}

function markSeen(key: string): void {
  seenInDocument.add(key);
  try { window.localStorage.setItem(storageKey(key), '1'); }
  catch { /* Storage is optional; the native dialog remains usable. */ }
}

export function DailyHowToDialog({ content }: DailyHowToDialogProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const tutorialKey = content.tutorialKey;
  const markReady = useContext(DailyTutorialReady);
  useEffect(() => {
    if (tutorialKey === undefined || !hasSeen(tutorialKey)) openDialog();
    // Seen, unsupported or failed to open. A replayed effect must still wait
    // if this instance has already opened the native dialog and marked it seen.
    if (!dialogRef.current?.open) markReady?.(true);
  }, [tutorialKey, markReady]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="daily-how-to-trigger"
        aria-label="How to play"
        onClick={openDialog}
      >
        How to play
      </button>

      <dialog
        ref={dialogRef}
        className="daily-how-to-dialog"
        aria-labelledby={titleId}
        onClose={handleClose}
        onClick={handleBackdropClick}
      >
        <div className="daily-how-to-dialog-panel">
          <div className="daily-how-to-dialog-header">
            <h2 id={titleId}>{content.title}</h2>
            <button
              type="button"
              className="daily-how-to-dialog-close"
              aria-label="Close How to play"
              onClick={closeDialog}
            >
              ×
            </button>
          </div>

          <p className="daily-how-to-intro">{content.intro}</p>
          {content.lead === undefined ? null : (
            <p className="daily-how-to-lead"><strong>{content.lead}</strong></p>
          )}
          {content.scoringRows === undefined ? (
            <ol className="daily-how-to-steps">
              {content.steps.map(step => <li key={step}>{step}</li>)}
            </ol>
          ) : (
            <table className="daily-how-to-scoring-table">
              <caption className="sr-only">Points awarded for a correct guess</caption>
              <thead>
                <tr>
                  <th scope="col">When you guess correctly</th>
                  <th scope="col">Result</th>
                  <th scope="col">Points</th>
                </tr>
              </thead>
              <tbody>
                {content.scoringRows.map(row => (
                  <tr key={row.when}>
                    <td>{row.when}</td>
                    <td>{row.result}</td>
                    <td>{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {content.strikes === undefined ? null : (
            <section className="daily-how-to-strikes" aria-label="Strike rules">
              <h3>{content.strikes.heading}</h3>
              <ul>
                {content.strikes.rules.map(rule => <li key={rule}>{rule}</li>)}
              </ul>
            </section>
          )}
          <p className="daily-how-to-footer">
            {content.footerLabel === undefined ? null : <><strong>{content.footerLabel}</strong>{' '}</>}
            {content.footer}
          </p>

          <button type="button" className="button-primary daily-how-to-done" onClick={closeDialog}>
            Got it
          </button>
        </div>
      </dialog>
    </>
  );

  function openDialog(): void {
    const dialog = dialogRef.current as unknown as ModalDialogControl | null;
    if (dialog === null || dialog.open) return;
    // Never record a failed display (e.g. an unsupported dialog or a detached node).
    try { dialog.showModal(); } catch { return; }
    if (dialog.open && tutorialKey !== undefined) markSeen(tutorialKey);
  }

  function closeDialog(): void {
    const dialog = dialogRef.current as unknown as ModalDialogControl | null;
    if (dialog?.open) dialog.close();
  }

  function handleClose(): void {
    markReady?.(true);
    const trigger = triggerRef.current as unknown as FocusControl | null;
    trigger?.focus();
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>): void {
    if (event.target === event.currentTarget) closeDialog();
  }
}
