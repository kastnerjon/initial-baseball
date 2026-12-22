// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmGiveUp } from './ConfirmGiveUp';

let root: Root, host: HTMLDivElement;
const onConfirm = vi.fn();
function render(disabled = false, panel = false) {
  act(() => root.render(<div className="at-bat-actions">
    <ConfirmGiveUp className="button-secondary button-give-up" disabled={disabled} onConfirm={onConfirm} panel={panel} />
    <div className="at-bat-actions-right"><button>Reveal Next Hint</button><button>Submit Guess</button></div>
  </div>));
}
function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === label);
  expect(button).toBeDefined();
  act(() => button!.click());
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host); onConfirm.mockReset(); render();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('compact Give Up confirmation', () => {
  it('replaces the original action with Cancel and one distinct confirmation without disturbing primary action nodes', () => {
    const actions = host.querySelector('.at-bat-actions-right');
    click('Give up');
    const group = host.querySelector('[role="group"][aria-label="Confirm give up"]')!;
    expect(Array.from(group.querySelectorAll('button')).map(b => b.textContent)).toEqual(['Cancel', 'Yes, give up']);
    expect(group.textContent).not.toContain('Are you sure?');
    expect(host.querySelector('.at-bat-actions-right')).toBe(actions);
    expect(onConfirm).not.toHaveBeenCalled();
    click('Cancel');
    expect(host.querySelector('[role="group"]')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    click('Give up'); click('Yes, give up');
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="group"]')).toBeNull();
  });
  it('keeps the original trigger and opens the confirmation panel without submitting', () => {
    render(false, true);
    const original = host.querySelector('.button-give-up');
    click('Give up');
    const group = host.querySelector('.refined-give-up-panel')!;
    expect(group.textContent).toContain('Are you sure?');
    expect(group.textContent).toContain('0 points');
    expect(host.querySelector('.button-give-up')).toBe(original);
    expect(original?.getAttribute('aria-expanded')).toBe('true');
    expect(onConfirm).not.toHaveBeenCalled();
    click('Cancel');
    expect(document.activeElement).toBe(original);
    expect(host.querySelector('.refined-give-up-panel')).toBeNull();
    click('Give up'); click('Give up');
    expect(onConfirm).not.toHaveBeenCalled();
    click('Give up');
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true})));
    expect(host.querySelector('.refined-give-up-panel')).toBeNull();
    click('Give up'); render(true, true); render(false, true);
    expect(host.querySelector('.refined-give-up-panel')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    click('Give up'); click('Yes, give up');
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('dismisses on Escape or a pending gameplay request without submitting', () => {
    click('Give up');
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(host.querySelector('[role="group"]')).toBeNull();
    click('Give up'); render(true); render(false);
    expect(host.querySelector('[role="group"]')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
