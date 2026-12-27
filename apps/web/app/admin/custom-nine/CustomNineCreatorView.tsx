'use client';

import { CUSTOM_LINEUP_HINT_OPTIONS, DEFAULT_CUSTOM_LINEUP_HINTS, isCustomLineupHintType,
  usesDefaultCustomLineupHints, validCreationLength } from '../../customCreationRules';
import React, { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react';
import { parseCustomLineupTitle, type HintType } from '@initial-baseball/shared';
import type { CustomLineupStrikeLimit } from '@initial-baseball/daily';
import { CustomLineupShareLink } from '../custom-lineup/CustomLineupShareLink';
import { CustomLineupSlotPicker } from './CustomLineupSlotPicker';
import { CUSTOM_LINEUP_DRAFT_KEY, creatorDraftStorage, parseCustomLineupDraft, type CustomLineupDraft } from './customLineupDraftSession';
import { beginDurableGuestDraft, listDurableGuestDrafts, clearDurableGuestDraft, withAccountDraftDeadline, type GuestDraftEditor } from '../../accountCustomDraftBrowser';
import { createCustomNineCreatorIssueGate } from './customNineCreatorIssueGate';
import {
  appendCustomNinePlayer,
  isCompleteCustomNineSelection,
  isCompleteCustomLineupSlots,
  isCustomNineDraftEditable,
  moveCustomNinePlayer,
  removeCustomNinePlayer,
  type ChosenCustomNinePlayer,
  type CustomLineupSlots,
} from './customNineCreatorSelection';

type SearchCandidate = {
  playerId: string;
  displayName: string;
  metadata?: { firstYear?: number | null; lastYear?: number | null; primaryPosition?: string };
};

function isCandidate(value: unknown): value is SearchCandidate {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.playerId === 'string' && candidate.playerId.length > 0
    && typeof candidate.displayName === 'string' && candidate.displayName.trim().length > 0;
}

// A dropped issuance response is ambiguous even though the creator is signed in.
const AMBIGUOUS_PUBLIC_CREATION = 'Could not confirm whether your lineup was created. '
  + 'A retry may create a second challenge and use another creation attempt. '
  + 'Check My Creations once available before retrying.';

function playerLabel(player: SearchCandidate): string {
  const first = player.metadata?.firstYear;
  const last = player.metadata?.lastYear;
  const years = typeof first === 'number' && typeof last === 'number'
    ? ' · ' + first + '–' + last : '';
  return player.displayName + years;
}

export type CloudDraftBinding = {
  initial:CustomLineupDraft;
  onChange(payload:CustomLineupDraft):void;
  prepareIssue(payload:CustomLineupDraft):Promise<{accountId:string;draftId:string;draftRevision:number}>;
  onIssued(puzzleId:string, submitted?:boolean):void;
  sharing?: { byline: string | null | undefined; control: (disabled:boolean) => JSX.Element };
  afterIssue?(puzzleId:string):JSX.Element|null;
  onStartAnother():void;
  readOnly:boolean;
  notice:JSX.Element;
};

/** Reuses the exact tested ordered picker for admin and no-sign-in creators. */
export function CustomNineCreatorView({ mode = 'v1', gameplayAvailable = false, audience = 'admin',
  variableStrikesAvailable = false, visualOnly = false, cloudDraft, durableGuestDraft = false }: {
  mode?: 'v1' | 'v2';
  gameplayAvailable?: boolean;
  audience?: 'admin' | 'public';
  /** Do not enable until server issuance and client progression accept this rule. */
  variableStrikesAvailable?: boolean;
  /** Credential-free protected visual review; never issue a challenge. */
  visualOnly?: boolean;
  cloudDraft?: CloudDraftBinding;
  durableGuestDraft?: boolean;
} = {}): JSX.Element {
  const isV2 = mode === 'v2';
  const isPublic = audience === 'public' && isV2;
  const issueGate = useRef(createCustomNineCreatorIssueGate());
  const maximumPlayers = isV2 ? 10 : 9;
  const creationEndpoint = isPublic ? '/api/custom-lineup/create'
    : isV2 ? '/api/custom-lineup/challenges' : '/api/custom-nine/challenges';
  const [query, setQuery] = useState('');
  const submitListing = isPublic && cloudDraft?.sharing?.byline;
  const [title, setTitle] = useState(cloudDraft?.initial.title ?? '');
  const [hintTypes, setHintTypes] = useState<readonly HintType[]>(cloudDraft?.initial.hintTypes ?? DEFAULT_CUSTOM_LINEUP_HINTS);
  const [strikeLimit, setStrikeLimit] = useState<CustomLineupStrikeLimit>(cloudDraft?.initial.strikeLimit ?? 3);
  const [suggestions, setSuggestions] = useState<SearchCandidate[]>([]);
  const [players, setPlayers] = useState<readonly ChosenCustomNinePlayer[]>([]);
  const [slots, setSlots] = useState<CustomLineupSlots>(() => cloudDraft?.initial.slots ?? Array.from({ length: 9 }, () => null));
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const guestIdentity=useRef<GuestDraftEditor|null>(null);
  const [guestDurable,setGuestDurable]=useState(true);
  const [,refreshGuestList]=useState(0);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const draftEditable = isCustomNineDraftEditable(createdId, issuing) && !cloudDraft?.readOnly && (!durableGuestDraft||draftHydrated);
  const cloudEnabled = cloudDraft !== undefined;
  const onCloudChange = cloudDraft?.onChange;
  const titleValid = parseCustomLineupTitle(title).ok;
  const validSelection = isV2
    ? isCompleteCustomLineupSlots(slots) && (!isPublic || validCreationLength(slots.length))
    : isCompleteCustomNineSelection(players);
  const displayedSlots = maximumPlayers;

  useEffect(() => {
    if (!isPublic || cloudEnabled) return;
    const controller=new AbortController();
    function hydrate(value:string|null){
      if(controller.signal.aborted)return;
      try{
        if(value&&value.length<=6000){
          const draft=parseCustomLineupDraft(JSON.parse(value));
          if(draft){
            setHintTypes(draft.hintTypes??DEFAULT_CUSTOM_LINEUP_HINTS);
            setTitle(draft.title);setSlots(draft.slots);
            setStrikeLimit(variableStrikesAvailable?draft.strikeLimit:3);
          }
        }
      }catch{/* Browser storage is optional. */}
      setDraftHydrated(true);
    }
    if(!durableGuestDraft){
      try{hydrate(creatorDraftStorage()?.getItem(CUSTOM_LINEUP_DRAFT_KEY)??null);}
      catch{hydrate(null);}
      return;
    }
    let pageHidden=false;
    const close=()=>{pageHidden=true;guestIdentity.current?.close();};
    const reopen=()=>{
      pageHidden=false;
      const guest=guestIdentity.current;
      if(!guest)return;
      setDraftHydrated(false);
      void guest.resume().finally(()=>{
        if(!controller.signal.aborted&&!pageHidden&&guestIdentity.current===guest)setDraftHydrated(true);
      });
    };
    window.addEventListener('pagehide',close);
    window.addEventListener('pageshow',reopen);
    const requested=new URL((globalThis as unknown as {location:{href:string}}).location.href).searchParams.get('guestDraft')??undefined;
    void beginDurableGuestDraft(requested,controller.signal).then(guest=>{
      if(controller.signal.aborted){guest.close();return;}
      guestIdentity.current=guest;if(pageHidden)guest.close();setGuestDurable(guest.durable);
      hydrate(guest.payload?JSON.stringify(guest.payload):null);
    }).catch(()=>{if(!controller.signal.aborted){setGuestDurable(false);hydrate(null);}});
    return()=>{controller.abort();close();guestIdentity.current=null;window.removeEventListener('pagehide',close);window.removeEventListener('pageshow',reopen);};
  }, [isPublic, variableStrikesAvailable, cloudEnabled, durableGuestDraft]);

  useLayoutEffect(() => {
    if (!isPublic || !draftHydrated || cloudEnabled) return;
    try {
      if(durableGuestDraft){
        const identity=guestIdentity.current;
        if(!identity)return;
        if(createdId!==null){identity.close();void clearDurableGuestDraft(identity.id).catch(()=>{});return;}
        const payload=parseCustomLineupDraft({title,slots,hintTypes,strikeLimit:variableStrikesAvailable?strikeLimit:3});
        if(!payload)return;
        identity.save(payload);setGuestDurable(identity.durable);return;
      }
      if (createdId !== null) creatorDraftStorage()?.removeItem(CUSTOM_LINEUP_DRAFT_KEY);
      else creatorDraftStorage()?.setItem(CUSTOM_LINEUP_DRAFT_KEY, JSON.stringify({
        title, slots, hintTypes, strikeLimit: variableStrikesAvailable ? strikeLimit : 3,
      }));
    } catch { /* Storage is best-effort and contains only public player selection. */ }
  }, [isPublic, draftHydrated, createdId, title, slots, hintTypes, strikeLimit, variableStrikesAvailable, cloudEnabled, durableGuestDraft]);

  useLayoutEffect(() => {
    if (onCloudChange && createdId === null) onCloudChange({title,slots,hintTypes,strikeLimit});
  }, [onCloudChange,createdId,title,slots,hintTypes,strikeLimit]);

  useEffect(() => {
    const trimmed = query.trim();
    setSearchError(false);
    if (trimmed.length < 2 || isV2 || players.length === maximumPlayers || !draftEditable) {
      setSuggestions([]);
      setSearchBusy(false);
      return;
    }
    const controller = new AbortController();
    setSearchBusy(true);
    const timer = setTimeout(() => {
      void fetch('/api/players/search?q=' + encodeURIComponent(trimmed), {
        credentials: 'same-origin', signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error('search unavailable');
        const value: unknown = await response.json();
        if (value === null || typeof value !== 'object'
          || !('results' in value) || !Array.isArray(value.results)) {
          throw new Error('invalid search response');
        }
        if (!controller.signal.aborted) setSuggestions(value.results.filter(isCandidate).slice(0, 12));
      }).catch(() => {
        if (!controller.signal.aborted) { setSuggestions([]); setSearchError(true); }
      }).finally(() => {
        if (!controller.signal.aborted) setSearchBusy(false);
      });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, players.length, draftEditable, maximumPlayers]);

  function add(candidate: SearchCandidate): void {
    if (!draftEditable) return;
    setPlayers(current => appendCustomNinePlayer(current, {
      playerId: candidate.playerId,
      displayName: candidate.displayName,
      label: playerLabel(candidate),
    }, maximumPlayers));
    setQuery('');
    setSuggestions([]);
    setIssueError(null);
  }

  async function issue(): Promise<void> {
    if (visualOnly || !draftEditable || !validSelection || (isPublic && !titleValid)) return;
    await issueGate.current.run(async () => {
      setIssuing(true);
      setIssueError(null);
      setCopyMessage(null);
      try {
        let draftRequest:{accountId:string;draftId:string;draftRevision:number}|undefined;
        if(cloudDraft){
          try{draftRequest=await cloudDraft.prepareIssue({title,slots,hintTypes,strikeLimit});}
          catch{setIssueError('Save your draft successfully before sharing.');return false;}
        }
        const submit=async(signal?:AbortSignal)=>{
        const response = await fetch(creationEndpoint, {
          ...(signal?{signal}:{}),
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', ...(draftRequest?{'x-expected-account-id':draftRequest.accountId}:durableGuestDraft?{'x-expected-account-id':'guest'}:{}) },
          body: JSON.stringify(draftRequest?{draftId:draftRequest.draftId,draftRevision:draftRequest.draftRevision,
            ...(submitListing ? { communityByline: submitListing } : {})}:{
            canonicalPlayerIds: isV2 ? slots.map(player => player!.playerId) : players.map(player => player.playerId),
            ...(isPublic ? { title: parseCustomLineupTitle(title).ok ? title : '' } : {}),
            ...(isPublic && !usesDefaultCustomLineupHints(hintTypes) ? { hintTypes } : {}),
            ...(isPublic && variableStrikesAvailable ? { strikeLimit } : {}),
          }),
        });
        if (isPublic && (response.status === 401 || (durableGuestDraft && response.status === 409))) {
          setNeedsSignIn(true);
          setIssueError(response.status === 409 ? 'Your sign-in changed. Open My Account to resume your draft before sharing.' : 'Sign in to save and share this lineup. Your unsaved draft stays on this device.');
          return false;
        }
        if (!isPublic && response.status === 401) {
          setIssueError('Administrator authorization is required. Sign in to the admin dashboard again.');
          return false;
        }
        if (!response.ok) {
          setIssueError(response.status === 429 && isPublic
            ? 'You have reached the creation limit. Try again later.'
            : response.status === 422
            ? 'At least one player does not have the required four-hint game data. Replace that player.'
            : response.status === 400
              ? isV2 ? isPublic ? 'Enter a name and select 3–9 distinct players.' : 'Choose 1–10 distinct players and try again.' : 'The nine-player selection is invalid. Verify all slots and try again.'
              : isPublic && response.status >= 500
                ? cloudDraft ? 'Could not confirm issuance. Retry safely; this draft can only be issued once.' : AMBIGUOUS_PUBLIC_CREATION
                : 'Challenge could not be issued. Try again later.');
          return false;
        }
        const value: unknown = await response.json();
        if (value === null || typeof value !== 'object'
          || !('puzzleId' in value) || typeof value.puzzleId !== 'string'
          || !(isV2
            ? /^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.puzzleId)
            : /^custom-nine-v1-[a-f0-9-]{36}$/.test(value.puzzleId))) {
          throw new Error('Invalid issue response');
        }
        if(draftRequest&&value.puzzleId!=='custom-lineup-v2-'+draftRequest.draftId)throw new Error('Unexpected draft receipt');
        if (isPublic && ('ownerCapability' in value || 'creatorAccountId' in value)) {
          throw new Error('Unexpected private ownership data in public issue response');
        }
        setNeedsSignIn(false);
        cloudDraft?.onIssued(value.puzzleId, submitListing ? 'community' in value && value.community === 'pending' : undefined);
        setCreatedId(value.puzzleId);
        return true;
        };
        return cloudDraft||durableGuestDraft?await withAccountDraftDeadline(submit):await submit();
      } catch {
        setIssueError(isPublic
          ? cloudDraft ? 'Could not confirm issuance. Retry safely; this draft can only be issued once.' : AMBIGUOUS_PUBLIC_CREATION
          : 'Challenge could not be issued. Try again later.');
        return false;
      } finally {
        setIssuing(false);
      }
    });
  }

  async function copyId(): Promise<void> {
    if (createdId === null) return;
    try {
      const clipboard = (navigator as Navigator & { clipboard?: { writeText: (text: string) => Promise<void> } }).clipboard;
      if (!clipboard) throw new Error('Clipboard unavailable');
      await clipboard.writeText(createdId);
      setCopyMessage('Challenge ID copied.');
    } catch {
      setCopyMessage('Could not copy automatically. Select the challenge ID below.');
    }
  }

  const otherGuestDrafts=durableGuestDraft&&draftHydrated?listDurableGuestDrafts().filter(d=>d.id!==guestIdentity.current?.id):[];
  const openSlots = slots.filter(player => player === null).length;

  return (
    <main className={isPublic ? "custom-nine-creator custom-lineup-public-creator" : "custom-nine-creator"}>
      <header>
        {!isPublic ? (
          <p className="eyebrow">Authorized operations · {isV2 ? 'Custom Lineup v2' : 'Staged Custom Nine'}</p>
        ) : null}
        {isPublic ? <div className="custom-lineup-masthead"><h1>Create a Lineup</h1></div>
          : <h1>{isV2 ? 'Create a Custom Lineup' : 'Create a Custom Nine'}</h1>}
        <p>{isPublic
          ? 'Build a 3–9 player lineup to share with friends.'
          : isV2
          ? 'Choose 1–10 different canonical players in batting order. Players and clues are frozen when issued.'
          : 'Select exactly nine different canonical players in batting order. Players and their clues are frozen when you issue the challenge.'}</p>
        {!isPublic ? <>
          <p><a href="/admin/daily">Back to Daily administration</a></p>
          <p><a href={isV2 ? '/admin/custom-nine' : '/admin/custom-lineup'}>
            {isV2 ? 'Legacy Custom Nine creator' : 'Custom Lineup 1–10 creator'}
          </a></p>
        </> : null}
      </header>
      {cloudDraft && createdId===null && cloudDraft.notice}
      {otherGuestDrafts.length>0&&<details><summary>Other drafts on this browser</summary><ul>{otherGuestDrafts.map(d=><li key={d.id}><a href={'/create?guestDraft='+encodeURIComponent(d.id)}>{d.title}</a> <button type="button" onClick={()=>{void clearDurableGuestDraft(d.id).then(()=>refreshGuestList(n=>n+1)).catch(()=>setIssueError('Close the other editing tab before discarding this draft.'));}}>Discard browser copy</button></li>)}</ul></details>}
      {durableGuestDraft&&!guestDurable&&<p role="alert">Could not save this draft to browser storage. Keep this page open or sign in to save it.</p>}
      {isPublic && !validCreationLength(slots.length) ? <p role="status">
        Choose 3–9 slots to save this draft. Remove extra players first.
      </p> : null}
      {isPublic && variableStrikesAvailable ? (
        <section className="custom-nine-creator-card" aria-labelledby="custom-lineup-strike-heading">
          <h2 id="custom-lineup-strike-heading">Game rules</h2>
          <label htmlFor="custom-lineup-strike-limit">Strikes per out</label>
          <select id="custom-lineup-strike-limit" value={strikeLimit}
            disabled={!draftEditable}
            onChange={event => {
              if ('value' in event.target && typeof event.target.value === 'string') {
                const selected = Number(event.target.value);
                if (selected === 1 || selected === 2 || selected === 3) setStrikeLimit(selected);
              }
            }}>
            <option value={1}>1 strike</option>
            <option value={2}>2 strikes</option>
            <option value={3}>3 strikes (default)</option>
          </select>
          <p>The same strike limit applies to every at-bat in your issued lineup.</p>
        </section>
      ) : null}
      <section className="custom-nine-creator-card" aria-label={isPublic ? 'Build your lineup' : undefined}
        aria-labelledby={isPublic ? undefined : 'custom-nine-lineup-heading'}>
        {!isPublic ? <div className="custom-nine-creator-heading">
          <h2 id="custom-nine-lineup-heading">Your lineup</h2>
          <span>{isV2 ? slots.filter(Boolean).length : players.length} / {isV2 ? slots.length : maximumPlayers} chosen</span>
        </div> : null}
        {isV2 ? <CustomLineupSlotPicker slots={slots} setSlots={setSlots} editable={draftEditable}
          searchFirst={isPublic} /> : <>
        <ol className="custom-nine-creator-players">
          {Array.from({ length: displayedSlots }, (_, index) => {
            const player = players[index];
            return (
              <li key={player?.playerId ?? 'empty-' + index}>
                <span className="custom-nine-slot-number">{index + 1}</span>
                {player === undefined ? (
                  <span className="custom-nine-slot-empty">Choose a player</span>
                ) : (
                  <>
                    <span className="custom-nine-player-name">{player.label}</span>
                    <div className="custom-nine-slot-actions">
                      <button type="button" aria-label={'Move ' + player.displayName + ' up'}
                        disabled={index === 0 || !draftEditable}
                        onClick={() => { setPlayers(current => moveCustomNinePlayer(current, index, -1)); }}>↑</button>
                      <button type="button" aria-label={'Move ' + player.displayName + ' down'}
                        disabled={index === players.length - 1 || !draftEditable}
                        onClick={() => { setPlayers(current => moveCustomNinePlayer(current, index, 1)); }}>↓</button>
                      <button type="button" aria-label={'Remove ' + player.displayName}
                        disabled={!draftEditable}
                        onClick={() => { setPlayers(current => removeCustomNinePlayer(current, player.playerId)); }}>Remove</button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ol>
        <div className="custom-nine-search">
          <label htmlFor="custom-nine-player-search">Find a player</label>
          <input id="custom-nine-player-search" type="search" autoComplete="off"
            placeholder="Search a player by name" value={query}
            disabled={players.length === maximumPlayers || !draftEditable}
            onChange={event => {
              if ('value' in event.target && typeof event.target.value === 'string') setQuery(event.target.value);
            }} />
          {searchBusy ? <p role="status">Searching…</p> : null}
          {searchError ? <p role="status">Player search unavailable. Try again.</p> : null}
          {query.trim().length >= 2 && !searchBusy && !searchError && suggestions.length === 0
            ? <p>No matches. Try a full name.</p> : null}
          {suggestions.length > 0 && !searchBusy ? (
            <ul aria-label="Matching canonical players">
              {suggestions.map(candidate => (
                <li key={candidate.playerId}>
                  <button type="button"
                    disabled={players.some(player => player.playerId === candidate.playerId) || !draftEditable}
                    onClick={() => add(candidate)}>
                    <span>{playerLabel(candidate)}</span>
                    <span>{players.some(player => player.playerId === candidate.playerId) ? 'Added' : 'Add'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        </>}
        {isPublic ? <fieldset disabled={!draftEditable} className="custom-lineup-hint-choices" aria-label="Hint order">
          <legend className="custom-lineup-step-heading">Choose hints</legend>
          {hintTypes.map((type, index) => <div key={index}>
            <label htmlFor={'custom-lineup-hint-' + index}>Hint {index + 1}</label>
            <select id={'custom-lineup-hint-' + index} value={type} onChange={event => {
              const selected = 'value' in event.target ? event.target.value : null;
              if (!isCustomLineupHintType(selected)) return;
              setHintTypes(previous => previous.map((hint, slot) => {
                if (slot === index) return selected;
                return hint === selected ? previous[index]! : hint;
              }));
            }}>
              {CUSTOM_LINEUP_HINT_OPTIONS.map(hint => <option key={hint.hintType} value={hint.hintType}>
                {hint.hintType === 'main_decade' ? 'Decade' : hint.hintType === 'debut_year' ? 'Debut year' : hint.displayLabel}
              </option>)}
            </select>
          </div>)}
        </fieldset> : null}
        {isPublic ? (
          <div className="custom-lineup-name">
            <h2 className="custom-lineup-step-heading">Name your lineup</h2>
            <label htmlFor="custom-lineup-puzzle-title">Lineup name</label>
            <input id="custom-lineup-puzzle-title" type="text"
              autoComplete="off" maxLength={60} value={title} disabled={!draftEditable}
              placeholder="e.g. 2000s Legends"
              onChange={event => {
                if ('value' in event.target && typeof event.target.value === 'string') {
                  setTitle(event.target.value);
                }
              }} />
            {title.length > 0 && !titleValid
              ? <p role="status">Use a name of 3–60 visible characters.</p> : null}
          </div>
        ) : null}
        {isPublic && createdId === null && cloudDraft?.sharing?.control(!draftEditable)}
        <div className="custom-nine-create-action">
          <button type="button" disabled={visualOnly || !validSelection || !draftEditable || (isPublic && !titleValid) || (!!cloudDraft?.sharing && submitListing===undefined)}
            onClick={() => { void issue(); }}>
            {issuing ? (isPublic ? 'Saving lineup…' : 'Creating challenge…') : submitListing ? 'Save & submit for review' : isPublic ? 'Save & share' : 'Issue immutable challenge'}
          </button>
          {isPublic && createdId === null && !validSelection ? (
            <p>Fill {openSlots} more {openSlots === 1 ? 'spot' : 'spots'} to continue.</p>
          ) : null}
          {visualOnly ? <p role="status">Visual preview only. Saving is disabled.</p> : null}
          <p>{isPublic ? <>{!cloudDraft && 'Sign in to save and share. '}Friends can play from your link. No account required.</> : 'Admin-only staging. Issuing does not activate public competitive participation.'}</p>
          {issueError !== null ? <p role="alert">{issueError}</p> : null}
          {isPublic && needsSignIn && createdId === null
            ? <p><a href="/account">Sign in to save this lineup</a></p> : null}
          {createdId !== null ? (
            <div className="custom-nine-created" role="status">
              <strong>Challenge issued.</strong>
              {isV2 && gameplayAvailable ? <CustomLineupShareLink key={createdId} puzzleId={createdId} />
                : <p>{isV2 ? 'This challenge is issued privately. Gameplay links remain disabled until a separately approved release.' : 'The opaque challenge ID is ready. Playable challenge links are a separate upcoming stage.'}</p>}
              {isPublic ? <>
                <p>This challenge is now owned by your signed-in account. Use the link above to share it.</p>
                {cloudDraft?.afterIssue?.(createdId)}
              </> : <>
                <code>{createdId}</code>
                <button type="button" onClick={() => { void copyId(); }}>Copy challenge ID</button>
                {copyMessage !== null ? <span>{copyMessage}</span> : null}
                <p>Save or copy this ID before starting another challenge. Your issued lineup is locked.</p>
              </>}
              <button type="button" onClick={() => {
                if(cloudDraft){cloudDraft.onStartAnother();return;}
                issueGate.current.reset();
                setPlayers([]);
                setSlots(Array.from({ length: 9 }, () => null));
                setQuery('');
                setTitle(''); setHintTypes(DEFAULT_CUSTOM_LINEUP_HINTS);
                setStrikeLimit(3);
                setSuggestions([]);
                setCreatedId(null);
                setNeedsSignIn(false);
                setIssueError(null);
                setCopyMessage(null);
              }}>Start another challenge</button>
            </div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
