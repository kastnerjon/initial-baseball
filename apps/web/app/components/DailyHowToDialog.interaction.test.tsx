// @vitest-environment jsdom
import React, { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_DAILY_RULESET_VERSION, POINTS_V3_DAILY_RULESET_VERSION, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { getDailyHowToContent, type DailyHowToContent } from '../dailyHowTo';
import { DailyHowToDialog } from './DailyHowToDialog';
import { DailyBannerHelp } from './DailyBannerHelp';

const v4 = getDailyHowToContent(POINTS_V4_DAILY_RULESET_VERSION);
const v3 = getDailyHowToContent(POINTS_V3_DAILY_RULESET_VERSION);
const prefix = 'initial-baseball:how-to:';
let root: Root, host: HTMLDivElement;
const showModal = vi.fn(function(this: HTMLDialogElement) { this.open = true; });
const close = vi.fn(function(this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
});
const savedShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const savedClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');

function render(content: DailyHowToContent, key = 'first') {
  act(() => root.render(<StrictMode><DailyHowToDialog key={key} content={content} /></StrictMode>));
}
function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === label);
  expect(button).toBeDefined();
  act(() => button!.click());
}
function dialog() { return host.querySelector('dialog')!; }
function testContent(key: string): DailyHowToContent { return { ...v4, tutorialKey: key }; }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  showModal.mockClear(); close.mockClear();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: showModal });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: close });
  host = document.createElement('div');
  document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.restoreAllMocks();
  if (savedShow) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', savedShow);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (savedClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', savedClose);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

describe('first-visit Daily Nine instructions', () => {
  it('opens once under Strict Mode, persists after display, and keeps manual help and focus restoration across puzzle remounts', () => {
    render(v4);
    expect(dialog().open).toBe(true);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(prefix + v4.tutorialKey)).toBe('1');
    click('Got it');
    expect(dialog().open).toBe(false);
    expect(document.activeElement?.textContent).toBe('How to play');
    render(v4, 'different-edition-or-date');
    expect(dialog().open).toBe(false);
    click('How to play');
    expect(dialog().open).toBe(true);
    expect(showModal).toHaveBeenCalledTimes(2);
  });
  it('mounts the same tutorial in the banner, persists first display, restores focus and removes help on exit', () => {
    const content = testContent('banner-portal');
    act(() => root.render(<StrictMode><nav><span id="daily-navigation-help" /></nav><DailyBannerHelp><DailyHowToDialog content={content} /></DailyBannerHelp></StrictMode>));
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog().open).toBe(true);
    expect(localStorage.getItem(prefix + content.tutorialKey)).toBe('1');
    expect(host.querySelectorAll('nav .daily-how-to-trigger')).toHaveLength(1);
    click('Got it');
    expect(document.activeElement).toBe(host.querySelector('nav .daily-how-to-trigger'));
    click('How to play');
    expect(dialog().open).toBe(true);
    act(() => root.render(<nav><span id="daily-navigation-help" /></nav>));
    expect(host.querySelector('.daily-how-to-trigger')).toBeNull();
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('honors an existing persisted marker on first mount in a new page', () => {
    const content = testContent('already-seen');
    localStorage.setItem(prefix + content.tutorialKey, '1');
    render(content);
    expect(dialog().open).toBe(false);
    expect(showModal).not.toHaveBeenCalled();
    click('How to play');
    expect(dialog().open).toBe(true);
  });
  it('uses a different version for legacy points rules and does not change Classic automatic help', () => {
    expect(v3.tutorialKey).not.toBe(v4.tutorialKey);
    render(v3);
    expect(dialog().open).toBe(true);
    expect(localStorage.getItem(prefix + v3.tutorialKey)).toBe('1');
    const classic = getDailyHowToContent(CLASSIC_DAILY_RULESET_VERSION);
    expect(classic.tutorialKey).toBeUndefined();
    render(classic, 'classic-one');
    expect(dialog().open).toBe(true);
    render(classic, 'classic-two');
    expect(dialog().open).toBe(true);
  });
  it('remains usable without storage and does not auto-open on remount', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const content = testContent('blocked-storage');
    render(content);
    expect(dialog().open).toBe(true);
    render(content, 'another-puzzle');
    expect(dialog().open).toBe(false);
    click('How to play');
    expect(dialog().open).toBe(true);
  });
  it('does not mark a failed native display and allows manual recovery', () => {
    const content = testContent('display-failure');
    showModal.mockImplementationOnce(() => { throw new Error('unavailable'); })
      .mockImplementationOnce(() => { throw new Error('unavailable'); });
    render(content);
    expect(localStorage.getItem(prefix + content.tutorialKey)).toBeNull();
    expect(dialog().open).toBe(false);
    click('How to play');
    expect(dialog().open).toBe(true);
    expect(localStorage.getItem(prefix + content.tutorialKey)).toBe('1');
  });
});
