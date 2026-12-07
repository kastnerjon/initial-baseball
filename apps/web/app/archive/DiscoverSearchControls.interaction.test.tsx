// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => mock }));
import { DiscoverSearchControls } from './DiscoverSearchControls';

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); mock.replace.mockReset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DiscoverSearchControls initialText="" initialOrder="newest" />));
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.useRealTimers();
});
function type(value: string) {
  const input = host.querySelector('input[type="search"]') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
describe('Discover search interactions', () => {
  it.each(['12/6', '2/30'])('preserves an existing literal title %s until the user edits it', title => {
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(<DiscoverSearchControls initialText={title} initialOrder="newest" initialLiteralTitle />));
    const input = host.querySelector('input[type="search"]') as HTMLInputElement;
    expect(input.name).toBe('q');
    const select = host.querySelector('select')!;
    act(() => { select.value = 'oldest'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?q=' + encodeURIComponent(title) + '&sort=oldest', { scroll: false });
    type('12/7');
    act(() => vi.advanceTimersByTime(300));
    expect(input.name).toBe('search');
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=12%2F7&sort=oldest', { scroll: false });
  });
  it('removing a combined date filter does not reinterpret its title as a date', () => {
    act(() => root.unmount()); root = createRoot(host);
    act(() => root.render(<DiscoverSearchControls initialText="Retro" initialOrder="newest" fixedDate="2026-12-06" initialLiteralTitle />));
    type('12/7');
    const chip = host.querySelector('.discover-active-date button') as HTMLButtonElement;
    act(() => chip.click());
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?q=12%2F7', { scroll: false });
    act(() => vi.advanceTimersByTime(500)); expect(mock.replace).toHaveBeenCalledOnce();
  });
  it('debounces typing and navigates the global library without losing input focus', () => {
    const input = host.querySelector('input[type="search"]') as HTMLInputElement;
    input.focus(); type('Me'); act(() => vi.advanceTimersByTime(200)); type('Mets');
    act(() => vi.advanceTimersByTime(299)); expect(mock.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(mock.replace).toHaveBeenCalledOnce();
    expect(mock.replace).toHaveBeenCalledWith('/archive?search=Mets', { scroll: false });
    expect(document.activeElement).toBe(input);
  });
  it('sorts immediately using the pending text and cancels stale navigation', () => {
    type('12/6'); const select = host.querySelector('select')!;
    act(() => { select.value = 'oldest'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(mock.replace).toHaveBeenCalledWith('/archive?search=12%2F6&sort=oldest', { scroll: false });
    act(() => vi.advanceTimersByTime(500)); expect(mock.replace).toHaveBeenCalledOnce();
    const clear = host.querySelector('[aria-label="Clear search"]') as HTMLButtonElement;
    act(() => clear.click());
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?sort=oldest', { scroll: false });
  });
});
