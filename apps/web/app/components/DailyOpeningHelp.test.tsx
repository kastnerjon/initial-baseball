// @vitest-environment jsdom
import React, { act, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DailyBannerHelp } from './DailyBannerHelp';
import { DailyHowToDialog, DailyTutorialReady } from './DailyHowToDialog';

it.each(['first', 'seen', 'unsupported'] as const)('releases only the first automatic tutorial through the banner (%s)', async mode => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const key = 'opening-' + mode;
  const storage = 'initial-baseball:how-to:' + key;
  const target = document.createElement('div');
  target.id = 'daily-navigation-help';
  document.body.append(target);
  const root = createRoot(document.createElement('div'));
  const prior = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const read = vi.fn();
  const show = vi.fn(function (this: HTMLDialogElement) {
    if (mode === 'unsupported') throw new Error('Unsupported dialog');
    this.open = true;
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: show });

  function Probe() {
    const [ready, setReady] = useState(false);
    useEffect(() => { if (ready) read(); }, [ready]);
    return <DailyBannerHelp><DailyTutorialReady.Provider value={setReady}>
      <DailyHowToDialog content={{ title: 'Help', intro: '', footer: '', steps: [], tutorialKey: key }} />
    </DailyTutorialReady.Provider></DailyBannerHelp>;
  }
  try {
    if (mode === 'seen') localStorage.setItem(storage, '1');
    await act(async () => root.render(<StrictMode><Probe /></StrictMode>));
    const dialog = target.querySelector('dialog')!;
    const dismiss = () => act(async () => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    });
    expect(dialog.open).toBe(mode === 'first');
    if (mode === 'first') {
      expect(read).not.toHaveBeenCalled();
      await dismiss();
    }
    expect(read).toHaveBeenCalledTimes(1);
    if (mode === 'unsupported') {
      expect(localStorage.getItem(storage)).toBeNull();
    } else {
      const trigger = target.querySelector<HTMLButtonElement>('.daily-how-to-trigger')!;
      await act(async () => trigger.click());
      expect(dialog.open).toBe(true);
      await dismiss();
      expect(document.activeElement).toBe(trigger);
      expect(read).toHaveBeenCalledTimes(1);
    }
  } finally {
    await act(async () => root.unmount());
    if (prior) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', prior);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    localStorage.removeItem(storage);
    target.remove();
    vi.unstubAllGlobals();
  }
});
