// @vitest-environment jsdom
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import AccountCustomLineupBuilder from './AccountCustomLineupBuilder';
import { AccountDraftBrowserError, writeBrowserAccountDraft } from '../accountCustomDraftBrowser';

vi.mock('../accountCustomDraftBrowser', async importOriginal => ({
  ...await importOriginal<typeof import('../accountCustomDraftBrowser')>(),
  verifyDraftSession: async () => 'synthetic-owner',
  writeBrowserAccountDraft: vi.fn(),
  persistDraftRecovery: () => false,
}));
vi.mock('../components/CommunityVisibility', () => ({useCommunityByline: () => null}));
vi.mock('../admin/custom-nine/CustomNineCreatorView', () => ({
  CustomNineCreatorView: ({cloudDraft}: {cloudDraft: {notice:React.ReactNode;onChange:(payload:unknown)=>void}}) =>
    <div>{cloudDraft.notice}<button id="edit" onClick={() => cloudDraft.onChange({
      title:'Unsynced',slots:[null,null,null],strikeLimit:3,
    })}>Edit</button><button onClick={()=>cloudDraft.onChange({
      title:'More edits',slots:[null,null,null],strikeLimit:3,
    })}>Keep editing</button></div>,
}));

function expectCreateHeading(host: HTMLElement) {
  const headings = host.querySelectorAll('h1');
  expect(headings).toHaveLength(1);
  expect(headings[0]!.classList.contains('sr-only')).toBe(true);
  expect(headings[0]!.textContent).toBe('Create a Lineup');
  expect(headings[0]!.closest('[hidden],[inert],[aria-hidden="true"]')).toBeNull();
}

it('keeps a single screen-reader heading while checking the draft session', () => {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<AccountCustomLineupBuilder gameplayAvailable variableStrikesAvailable={false}/>);
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Checking draft…');
  expectCreateHeading(host);
});

it('keeps the same accessible heading when a draft link is blocked', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const original = location.href;
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    history.replaceState(null, '', '/create?draft=invalid');
    await act(async () => {
      root.render(<AccountCustomLineupBuilder gameplayAvailable variableStrikesAvailable={false}/>);
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('This draft link is invalid.');
    expectCreateHeading(host);
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})); });
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      window.dispatchEvent(new Event('focus'));
    });
    expect(host.textContent).not.toContain('Checking draft');
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('This draft link is invalid.');
    expect(host.querySelector('a[href="/account/creations"]')?.closest('[hidden],[inert]')).toBeNull();
    expectCreateHeading(host);
  } finally {
    await act(async () => { root.unmount(); });
    history.replaceState(null, '', original);
    vi.unstubAllGlobals();
  }
});

it.each(['limit','conflict'] as const)('keeps edits usable while resolving %s in another tab',async kind=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host=document.createElement('div');
  const root=createRoot(host);
  const write=vi.mocked(writeBrowserAccountDraft);
  write.mockReset().mockRejectedValueOnce(new AccountDraftBrowserError(kind));
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  const click=async (label:string)=>{
    const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label);
    expect(button).toBeTruthy();
    await act(async()=>{button!.click();});
  };
  const original=location.href;
  try{
    history.replaceState(null,'','/create?new=1');
    await act(async()=>{root.render(<AccountCustomLineupBuilder gameplayAvailable variableStrikesAvailable={false}/>);});
    await click('Edit');
    const drafts=host.querySelector<HTMLAnchorElement>('.builder-drafts')!;
    await act(async()=>{drafts.click();});
    expect(write).toHaveBeenCalledTimes(1);
    const manage=host.querySelector<HTMLAnchorElement>('.builder-drafts')!;
    expect(manage.target).toBe('_blank');
    expect(manage.rel).toContain('noopener');
    expect(manage.getAttribute('href')).toBe('/account/creations?tab=drafts');
    const unload=new Event('beforeunload',{cancelable:true});
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    expect(host.textContent).toContain('Browser recovery storage is unavailable');
    if(kind==='conflict'){
      const before=location.href;
      await click('Discard unsaved edits and reload');
      expect(confirm).toHaveBeenCalledOnce();
      expect(location.href).toBe(before);
      write.mockRejectedValue(new AccountDraftBrowserError('limit'));
      await click('Save a copy');
      expect(host.textContent).toContain('100-draft limit');
      await click('Retry saving copy');
      expect(write.mock.calls[2]).toEqual(write.mock.calls[1]);
      expect(write.mock.calls[1]![1]).not.toBe(write.mock.calls[0]![1]);
      write.mockRejectedValueOnce(new AccountDraftBrowserError('account_changed'));
      await click('Retry saving copy');
      expect(host.textContent).toContain('Your account changed');
      expect(host.textContent).not.toContain('Retry saving copy');
    }else{
      expect(host.textContent).toContain('100-draft limit');
      vi.useFakeTimers();
      await click('Keep editing');
      await act(async()=>{window.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(500);});
      vi.useRealTimers();
      expect(write).toHaveBeenCalledTimes(1);
      await act(async()=>{window.dispatchEvent(new Event('pagehide'));});
      expect(write).toHaveBeenCalledTimes(1);
      await act(async()=>{window.dispatchEvent(new Event('focus'));});
      write.mockImplementation(async (_owner,id,revision,payload)=>({
        kind:'saved' as const,id,revision:revision+1,updatedAt:'2026-12-27T01:00:00Z',payload,
      }));
      await click('Retry save');
      expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
      expect(write.mock.calls[2]?.[3].title).toBe('More edits');
      expect(host.textContent).toContain('Draft saved to your account');
    }
  } finally {
    await act(async()=>{root.unmount();});
    localStorage.clear();sessionStorage.clear();
    history.replaceState(null,'',original);
    vi.useRealTimers(); write.mockReset(); confirm.mockRestore();vi.unstubAllGlobals();
  }
});
