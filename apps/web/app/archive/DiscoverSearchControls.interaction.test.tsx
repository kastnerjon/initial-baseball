// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ replace: vi.fn(), route: '' }));
vi.mock('next/navigation', () => ({ useRouter: () => mock, useSearchParams: () => new URLSearchParams(mock.route) }));
import { DiscoverBrowser } from './DiscoverStatus';
import { DiscoverSearchControls } from './DiscoverSearchControls';

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers(); mock.replace.mockReset(); mock.route = '';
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
  it('synchronizes on same-route navigation and cancels pending input without remounting', () => {
    const input = host.querySelector('input[type="search"]') as HTMLInputElement;
    input.focus(); type('stale');
    mock.route = 'q=Retro&date=2026-12-06&sort=oldest';
    act(() => root.render(<DiscoverSearchControls initialText="Retro" initialOrder="oldest" fixedDate="2026-12-06" initialLiteralTitle />));
    expect(input.value).toBe('Retro');
    expect(input.name).toBe('q');
    expect(host.querySelector('select')!.value).toBe('oldest');
    expect(host.querySelector('.discover-active-date')?.textContent).toContain('2026-12-06');
    expect(document.activeElement).toBe(input);
    act(() => vi.advanceTimersByTime(500));
    expect(mock.replace).not.toHaveBeenCalled();
  });
  it('preserves trailing whitespace when the current owned search is acknowledged', () => {
    type('Mets '); act(() => vi.advanceTimersByTime(300));
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=Mets', { scroll: false });
    mock.route = 'search=Mets';
    act(() => root.render(<DiscoverSearchControls initialText="Mets" initialOrder="newest" initialLiteralTitle />));
    expect((host.querySelector('input[type="search"]') as HTMLInputElement).value).toBe('Mets ');
    type('Mets Legends'); act(() => vi.advanceTimersByTime(300));
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=Mets+Legends', { scroll: false });
  });
  it('does not lose newer edits when an earlier search arrives', () => {
    type('Met'); act(() => vi.advanceTimersByTime(300));
    type('Mets');
    mock.route = 'search=Met';
    act(() => root.render(<DiscoverSearchControls initialText="Met" initialOrder="newest" initialLiteralTitle />));
    expect((host.querySelector('input[type="search"]') as HTMLInputElement).value).toBe('Mets');
    act(() => vi.advanceTimersByTime(300));
    expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=Mets', { scroll: false });
  });
  it('cancels a pending debounce immediately on browser back or forward', () => {
    type('stale');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    act(() => vi.advanceTimersByTime(500));
    expect(mock.replace).not.toHaveBeenCalled();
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

it('keeps All lineups while editing, reordering or clearing and drops the old page', () => {
  mock.route = 'tab=all&afterDate=2026-12-22&afterEdition=2';
  act(() => root.render(<DiscoverSearchControls initialText="" initialOrder="newest" all />));
  type('A & B');
  act(() => vi.advanceTimersByTime(300));
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=A+%26+B',{ scroll:false });
  const select = host.querySelector('select')!;
  act(() => { select.value = 'oldest'; select.dispatchEvent(new Event('change',{bubbles:true})); });
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=A+%26+B&sort=oldest',{ scroll:false });
  act(() => (host.querySelector('[aria-label="Clear search"]') as HTMLButtonElement).click());
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&sort=oldest',{ scroll:false });
});

it('combines the pending search with status, preserves it on sort and clears it without changing source',async()=>{
  act(()=>root.render(<DiscoverSearchControls all controls initialText="" initialOrder="newest"/>));
  type('Mets');
  const select=host.querySelector('.discover-progress select[name=status]') as HTMLSelectElement;
  const choose=(value:string)=>act(()=>{select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));});
  choose('active');
  act(()=>vi.advanceTimersByTime(500));
  expect(mock.replace).toHaveBeenCalledOnce();
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=Mets&status=active',{scroll:false});
  const order=host.querySelector('select[name=sort]') as HTMLSelectElement;
  act(()=>{order.value='oldest';order.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=Mets&sort=oldest&status=active',{scroll:false});
  choose('');
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=Mets&sort=oldest',{scroll:false});
});

it.each(['all','official'] as const)('updates %s source links before the server responds and on Back', selected => {
  const view = (status: '' | 'complete') => <DiscoverBrowser selected={selected} initial={status}>
    <DiscoverSearchControls all={selected === 'all'} controls status={status} initialText="" initialOrder="newest" />
  </DiscoverBrowser>;
  act(() => root.render(view('')));
  type('Mets');
  const choice = host.querySelector<HTMLSelectElement>('.discover-progress select[name=status]')!;
  const community = () => host.querySelector('a[href*="tab=community"]')?.getAttribute('href');
  act(() => { choice.value='active'; choice.dispatchEvent(new Event('change',{bubbles:true})); });
  expect(community()).toBe('/archive?tab=community&status=active');
  act(() => { choice.value=''; choice.dispatchEvent(new Event('change',{bubbles:true})); });
  expect(community()).toBe('/archive?tab=community');
  mock.route='status=complete';
  act(() => { window.dispatchEvent(new PopStateEvent('popstate')); root.render(view('complete')); });
  expect(community()).toBe('/archive?tab=community&status=complete');
  expect(choice.value).toBe('complete');
});

it('draws with a pending search, restores the exact cursor on return and explains incompatible filters',()=>{
  const controls = (pick=false) => <DiscoverBrowser initial="" selected="all" pick={pick}>
    <DiscoverSearchControls controls all initialText="" initialOrder="newest"/>
  </DiscoverBrowser>;
  act(()=>root.render(controls()));
  const button = () => host.querySelector<HTMLButtonElement>('.discover-pick')!;
  type('Mets');
  act(()=>button().click());
  act(()=>vi.advanceTimersByTime(350));
  expect(mock.replace).toHaveBeenCalledOnce();
  expect(mock.replace).toHaveBeenCalledWith('/archive?tab=all&search=Mets&pick=1',{scroll:false});
  mock.route='tab=all&afterDate=2026-12-11&afterEdition=3&pick=1';
  act(()=>root.render(controls(true)));
  act(()=>button().click());
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&afterDate=2026-12-11&afterEdition=3',{scroll:false});
  const select=host.querySelector<HTMLSelectElement>('.discover-progress select[name=status]')!;
  act(()=>{select.value='complete';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(button().disabled).toBe(true);
  expect(host.textContent).toContain('Choose All statuses or Unplayed');
});

it('interprets a retyped date as a date on a pick even when the old literal title was identical',()=>{
  mock.route='tab=all&q=12%2F6';
  act(()=>root.render(<DiscoverSearchControls controls all initialText="12/6" initialLiteralTitle initialOrder="newest"/>));
  type(''); type('12/6');
  act(()=>host.querySelector<HTMLButtonElement>('.discover-pick')!.click());
  act(()=>vi.advanceTimersByTime(350));
  expect(mock.replace).toHaveBeenCalledOnce();
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=12%2F6&pick=1',{scroll:false});
});

it.each(['pick','draft pick','return'])('keeps newer edits when a delayed %s arrives',operation=>{
  const back = operation==='return';
  const view = (pick:boolean, text:string) => <DiscoverBrowser initial="" selected="all" pick={pick}>
    <DiscoverSearchControls controls all initialText={text} initialOrder="newest"/>
  </DiscoverBrowser>;
  mock.route='tab=all'+(back?'&pick=1':'');
  act(()=>root.render(view(back,'')));
  const old = operation==='draft pick' ? 'Met' : '';
  if (old) type(old);
  act(()=>host.querySelector<HTMLButtonElement>('.discover-pick')!.click());
  type('Mets');
  mock.route='tab=all'+(old?'&search=Met':'')+(back?'':'&pick=1');
  act(()=>root.render(view(!back,old)));
  expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('Mets');
  act(()=>vi.advanceTimersByTime(350));
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=all&search=Mets',{scroll:false});
});

it('keeps the selected Hot source and status on search and restores focus on Escape',()=>{
  act(()=>root.render(<DiscoverBrowser ranked initial="" selected="hot">
    <DiscoverSearchControls hot controls initialOrder="newest" initialText=""/>
  </DiscoverBrowser>));
  const open=host.querySelector<HTMLButtonElement>('.discover-filter-button')!;
  expect(open.getAttribute('aria-expanded')).toBe('false');
  act(()=>open.click());
  expect(open.getAttribute('aria-expanded')).toBe('true');
  const select=host.querySelector<HTMLSelectElement>('select[name=status]')!;
  act(()=>{select.value='complete';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=hot&status=complete',{scroll:false});
  act(()=>select.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(document.activeElement).toBe(open);
  expect(host.querySelector('.discover-status-chip')?.textContent).toMatch(/Completed/);
  type('Reds');
  act(()=>vi.advanceTimersByTime(310));
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=Reds&tab=hot&status=complete',{scroll:false});
  expect(host.querySelector('.discover-pick')).toBeNull();
});
it('drops a pending title search when selecting a different day',()=>{
  act(()=>root.render(<DiscoverSearchControls selectedDay="2027-01-04" controls landing initialOrder="newest" initialText=""/>));
  type('Modern');
  act(()=>{window.dispatchEvent(new Event('ib:official-day'));vi.advanceTimersByTime(310);});
  expect(mock.replace).not.toHaveBeenCalled();
});
it('returns to the exact Official date strip when clearing search or status',()=>{
  const day='2027-01-04';
  act(()=>root.render(<DiscoverSearchControls selectedDay={day} controls status="complete" initialOrder="newest" initialText="Modern"/>));
  act(()=>host.querySelector<HTMLButtonElement>('.discover-clear')!.click());
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=official&day='+day+'&status=complete',{scroll:false});
  act(()=>host.querySelector<HTMLButtonElement>('.discover-status-chip')!.click());
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?tab=official&day='+day,{scroll:false});
});
it('updates the selected Official day in the search URL',()=>{
  vi.setSystemTime(new Date('2027-01-04T17:00:00Z'));
  act(()=>root.render(<DiscoverSearchControls selectedDay="2027-01-04" landing initialOrder="newest" initialText=""/>));
  type('1/3');
  act(()=>vi.advanceTimersByTime(310));
  expect(mock.replace).toHaveBeenLastCalledWith('/archive?search=1%2F3&tab=official&day=2027-01-03',{scroll:false});
});
