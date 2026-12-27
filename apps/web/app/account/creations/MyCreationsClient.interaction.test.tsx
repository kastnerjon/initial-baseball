// @vitest-environment jsdom
import React,{act} from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import MyCreationsClient from './MyCreationsClient';
import { CUSTOM_LINEUP_DRAFT_KEY } from '../../admin/custom-nine/customLineupDraftSession';
const mockFetch=vi.fn<typeof fetch>();
const saved={puzzleId:'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000',title:'Mets Legends',issuedAt:'2026-12-23T12:00:00Z'};
const response=(creations:unknown[],accountScope='a'.repeat(64))=>Response.json({creations,nextCursor:null,accountScope});
let host:HTMLDivElement,root:Root;
beforeEach(()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  vi.stubGlobal('fetch',mockFetch);mockFetch.mockReset();
  vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{window.history.replaceState(null,'','/');act(()=>root.unmount());host.remove();window.sessionStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function render(){await act(async()=>{root.render(<MyCreationsClient/>);});}
function button(name:string){return [...host.querySelectorAll('button')].find(b=>b.textContent===name)!;}
it('opens Drafts directly from Create and keeps the selected tab on reload',async()=>{
  window.history.replaceState(null,'','/account/creations?tab=drafts');
  mockFetch.mockResolvedValueOnce(response([saved]));
  await act(async()=>root.render(<MyCreationsClient initialTab="drafts"/>));
  expect(button('Drafts').getAttribute('aria-pressed')).toBe('true');
  expect(host.textContent).toContain('No draft in this tab.');
  await act(async()=>button('Saved (1)').click());
  expect(window.location.search).toBe('');
  await act(async()=>button('Drafts').click());
  expect(window.location.search).toBe('?tab=drafts');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
it('uses the existing current-tab draft and keeps saved lineup rows image-free',async()=>{
  window.sessionStorage.setItem(CUSTOM_LINEUP_DRAFT_KEY,JSON.stringify({title:'Draft Mets',slots:[null,null,null]}));
  mockFetch.mockResolvedValueOnce(response([saved]));await render();
  expect(host.textContent).toContain('Mets Legends');expect(host.querySelector('img')).toBeNull();
  expect(host.querySelector('input[type="search"]')).not.toBeNull();
  await act(async()=>button('Drafts (1)').click());
  expect(host.textContent).toContain('Draft Mets');expect(host.textContent).toContain('this browser tab');
  expect(host.querySelector('[hidden][inert]')?.textContent).toContain('Mets Legends');
  expect([...host.querySelectorAll('strong')].filter(e=>!e.closest('[hidden]')).map(e=>e.textContent)).toEqual(['Draft Mets']);
  expect(host.querySelector('a[href="/create"]')?.textContent).toBe('Open builder');
  expect([...host.querySelectorAll('a[href="/create"]')].some(a=>a.textContent==='Resume draft')).toBe(true);
});
it('submits title search to the server and removes stale results while checking a switched account',async()=>{
  mockFetch.mockResolvedValueOnce(response([saved]));await render();
  const input=host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Yankees');input.dispatchEvent(new Event('input',{bubbles:true}));});
  mockFetch.mockResolvedValueOnce(response([]));
  await act(async()=>host.querySelector('form[role="search"]')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/creations?q=Yankees');
  expect(host.textContent).toContain('No matching lineups.');
  let release!: (r:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.textContent).toContain('Loading creations');
  await act(async()=>release(response([{...saved,title:'Yankees lineup'}],'b'.repeat(64))));
  expect(host.textContent).toContain('Yankees lineup');expect(host.textContent).not.toContain('Mets Legends');
});
