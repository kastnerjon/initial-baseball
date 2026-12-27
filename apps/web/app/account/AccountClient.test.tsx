// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rememberCustomReturn, takeCustomReturn } from '../customAccountReturn';
import AccountClient from './AccountClient';
const mockFetch = vi.fn<typeof fetch>();
const owner = { accountId: 'owner', email: 'owner@example.test' };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  vi.stubGlobal('fetch',mockFetch); mockFetch.mockReset();
  vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(() => {act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function render(){await act(async()=>{root.render(<AccountClient profileEnabled accountResultsEnabled/>);});}
function button(name:string){return [...host.querySelectorAll('button')].find(b=>b.textContent===name)!;}
it('combines the private email and saved name; editing is collapsed by default', async()=>{
  mockFetch.mockResolvedValueOnce(Response.json(owner)).mockResolvedValueOnce(Response.json({alias:'Captain',showAnonymous:false}));
  await render();
  expect(host.textContent).toContain(owner.email);
  expect(host.textContent).toContain('Captain');
  expect(host.querySelector('input')).toBeNull();
  expect(host.textContent).not.toContain('Show as Anonymous');
  expect(host.querySelectorAll('.creator-account-menu-row')).toHaveLength(3);
  expect(host.querySelector('a[href="/create"]')).toBeNull();
  await act(async()=>button('Edit name').click());
  expect(host.querySelector('input')?.value).toBe('Captain');
  expect(host.textContent).toContain('Your email stays private.');
});
it('requires first-login name setup and never exposes legacy anonymous as a selectable setting', async()=>{
  mockFetch.mockResolvedValueOnce(Response.json(owner)).mockResolvedValueOnce(Response.json({alias:null,showAnonymous:true}));
  await render();
  expect(host.textContent).toContain('Choose a display name');
  expect(button('Save name').disabled).toBe(true);
  expect(host.querySelector('a[href="/account/creations"]')).toBeNull();
  expect(host.querySelector('input[type="checkbox"]')).toBeNull();
});
it('hides the verified identity while rechecking, then discards the old account on switch',async()=>{
  mockFetch.mockResolvedValueOnce(Response.json(owner)).mockResolvedValueOnce(Response.json({alias:'Captain',showAnonymous:false}));
  await render();
  let release!: (response:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.querySelector('.creator-account-dashboard')?.hasAttribute('hidden')).toBe(true);
  mockFetch.mockResolvedValueOnce(Response.json({alias:'Other player',showAnonymous:false}));
  await act(async()=>release(Response.json({accountId:'other',email:'other@example.test'})));
  expect(host.textContent).not.toContain(owner.email);
  expect(host.textContent).not.toContain('Captain');
  expect(host.textContent).toContain('other@example.test');
});

it('does not silently downgrade an unavailable or malformed private identity response to guest',async()=>{
  mockFetch.mockResolvedValueOnce(Response.json({accountId:null}));
  await render();
  expect(host.textContent).toContain('Could not verify your account.');
  expect(host.textContent).not.toContain('Continue with Google');
  mockFetch.mockResolvedValueOnce(Response.json({accountId:null,email:null}));
  await act(async()=>button('Try again').click());
  expect(host.textContent).toContain('Continue with Google');
});

const customPath='/custom/custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099';
it('offers the exact Custom lineup once after verified sign-in and clears it on account switch',async()=>{
  rememberCustomReturn(customPath);
  mockFetch.mockResolvedValueOnce(Response.json({accountId:null,email:null}));
  await act(async()=>{root.render(<AccountClient/>);});
  expect(host.querySelector('a[href="'+customPath+'"]')).toBeNull();
  mockFetch.mockResolvedValueOnce(Response.json(owner));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  expect(host.querySelector('a[href="'+customPath+'"]')?.textContent).toContain('Back to Custom Lineup');
  expect(takeCustomReturn()).toBeNull();
  mockFetch.mockResolvedValueOnce(Response.json({...owner,accountId:'other'}));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  expect(host.querySelector('a[href="'+customPath+'"]')).toBeNull();
  expect(mockFetch).toHaveBeenCalledTimes(3);
});
it('rejects tampered, expired and future return destinations and tolerates unavailable storage',()=>{
  for(const [path,at] of [['//example.com',Date.now()],[customPath+'?secret=x',Date.now()],[customPath,Date.now()-900001],[customPath,Date.now()+60000]]){
    sessionStorage.setItem('ib:custom-return:v1',JSON.stringify({path,at}));
    expect(takeCustomReturn()).toBeNull();
  }
  vi.spyOn(Storage.prototype,'removeItem').mockImplementation(()=>{throw new Error('blocked');});
  rememberCustomReturn(customPath);
  expect(takeCustomReturn()).toBeNull();
});
