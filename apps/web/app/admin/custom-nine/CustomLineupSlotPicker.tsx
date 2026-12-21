'use client';

import React, { useEffect, useRef, useState, type Dispatch, type JSX, type SetStateAction } from 'react';
import {
  chooseCustomLineupSlot, resizeCustomLineupSlots, swapCustomLineupSlots,
  type ChosenCustomNinePlayer, type CustomLineupSlots,
} from './customNineCreatorSelection';

const PLAYER_SEARCH_DEBOUNCE_MS = 80;

type Candidate = {
  playerId: string;
  displayName: string;
  metadata?: { firstYear?: number | null; lastYear?: number | null; teamsDisplay?: string };
};

function isCandidate(value: unknown): value is Candidate {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.playerId === 'string' && item.playerId.length > 0
    && typeof item.displayName === 'string' && item.displayName.trim().length > 0;
}

function yearLabel(candidate: Candidate): string {
  const { firstYear, lastYear } = candidate.metadata ?? {};
  return typeof firstYear === 'number' && typeof lastYear === 'number'
    ? firstYear + '–' + lastYear : '';
}

/** Canonical search is provided by the existing game endpoint/engine, not the creator UI. */
export function CustomLineupSlotPicker({ slots, setSlots, editable, searchFirst = false }: {
  slots: CustomLineupSlots;
  setSlots: Dispatch<SetStateAction<CustomLineupSlots>>;
  editable: boolean;
  searchFirst?: boolean;
}): JSX.Element {
  const [editing, setEditing] = useState<number | null>(null);
  const [swapFrom, setSwapFrom] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Candidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<{ x: number; y: number; frame: number } | null>(null);
  const dragStart = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressActionClick = useRef(false);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const focusAfterSearch = useRef<number | null>(null);
  const firstEmpty = slots.indexOf(null);
  const target = editing ?? (searchFirst && firstEmpty >= 0 ? firstEmpty : null);
  const canSearch = target !== null && editable;

  useEffect(() => {
    const trimmed = query.trim();
    setError(false);
    if (!canSearch || trimmed.length < 2 || trimmed.length > 100) {
      setResults([]);
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    const timer = setTimeout(() => {
      void fetch('/api/players/search?context=lineup&q=' + encodeURIComponent(trimmed), {
        credentials: 'same-origin', signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error('search unavailable');
        const payload: unknown = await response.json();
        if (payload === null || typeof payload !== 'object'
          || !('results' in payload) || !Array.isArray(payload.results)) {
          throw new Error('invalid response');
        }
        if (!controller.signal.aborted) setResults(payload.results.filter(isCandidate).slice(0, 10));
      }).catch(() => {
        if (!controller.signal.aborted) { setResults([]); setError(true); }
      }).finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    }, PLAYER_SEARCH_DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, canSearch]);

  useEffect(() => {
    if (!searchFirst || !editable || focusAfterSearch.current === null) return;
    const previous = focusAfterSearch.current;
    focusAfterSearch.current = null;
    if (target !== null) searchInput.current?.focus();
    else list.current?.querySelector<HTMLButtonElement>(
      '[data-lineup-slot="' + previous + '"] .custom-lineup-select-slot',
    )?.focus();
  }, [searchFirst, target, slots, editable]);

  function cancelSearch(): void {
    setEditing(null);
    setQuery('');
    setResults([]);
  }

  function finishSearch(): void {
    if (searchFirst && target !== null) focusAfterSearch.current = target;
    cancelSearch();
  }

  function pressSlot(index: number): void {
    if (!editable) return;
    if (swapFrom !== null) {
      setSlots(current => swapCustomLineupSlots(current, swapFrom, index));
      setSwapFrom(null);
      return;
    }
    if (searchFirst && target === index) { searchInput.current?.focus(); return; }
    if (searchFirst) focusAfterSearch.current = index;
    setEditing(searchFirst && !slots[index] ? null : index);
    setQuery('');
    setResults([]);
  }

  function movePlayer(playerId: string, destination: number): void {
    if (!editable || !Number.isInteger(destination)) return;
    cancelSearch();
    setSlots(current => {
      const source = current.findIndex(player => player?.playerId === playerId);
      if (source < 0 || source === destination || destination < 0 || destination >= current.length) return current;
      const next = [...current];
      const [player] = next.splice(source, 1);
      if (!player) return current;
      next.splice(destination, 0, player);
      return next;
    });
  }

  function slotAtPointer(x: number, y: number): number | null {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-lineup-slot]');
    return row && list.current?.contains(row) ? Number(row.dataset.lineupSlot) : null;
  }

  function trackDrag(): void {
    const current = drag.current;
    if (!current) return;
    const edge = 56;
    const viewport = window.innerHeight;
    if (current.y < edge) window.scrollBy({ top: -12, behavior: 'instant' });
    else if (current.y > viewport - edge) window.scrollBy({ top: 12, behavior: 'instant' });
    setDropSlot(slotAtPointer(current.x, current.y));
    current.frame = window.requestAnimationFrame(trackDrag);
  }

  function stopDrag(): void {
    if (drag.current) window.cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    dragStart.current = null;
    setDropSlot(null);
  }

  useEffect(() => () => {
    if (drag.current) window.cancelAnimationFrame(drag.current.frame);
    drag.current = null;
  }, []);

  function selectPlayer(candidate: Candidate): void {
    if (target === null || !editable) return;
    const label = [candidate.displayName, yearLabel(candidate)].filter(Boolean).join(' · ');
    setSlots(current => chooseCustomLineupSlot(current, editing ?? current.indexOf(null), {
      playerId: candidate.playerId, displayName: candidate.displayName, label,
    }));
    finishSearch();
  }

  const search = (
    <div className="custom-lineup-slot-search">
      <input ref={searchInput} type="search" autoComplete="off" autoFocus={!searchFirst} maxLength={100} disabled={!canSearch}
        aria-label={searchFirst ? 'Find a player' : 'Search player for slot ' + ((target ?? 0) + 1)}
        placeholder={searchFirst ? 'Search for a player' : 'Search player name'} value={query}
        onChange={event => {
          if ('value' in event.target && typeof event.target.value === 'string') {
            setQuery(event.target.value); setResults([]);
          }
        }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            if (editing !== null) finishSearch();
            else cancelSearch();
          }
        }} />
      {canSearch && busy ? <p role="status">Searching…</p> : null}
      {canSearch && error ? <p role="status">Player search unavailable. Try again.</p> : null}
      {canSearch && query.trim().length >= 2 && !busy && !error && results.length === 0
        ? <p>No matches. Try another name.</p> : null}
      {canSearch && results.length > 0 && !busy ? (
        <ul aria-label={searchFirst ? 'Matching players' : 'Matching players for slot ' + ((target ?? 0) + 1)}>
          {results.map(candidate => {
            const alreadyChosen = slots.some((existing, i) =>
              i !== target && existing?.playerId === candidate.playerId);
            return (
              <li key={candidate.playerId}>
                <button type="button" disabled={alreadyChosen}
                  onMouseDown={searchFirst ? event => event.preventDefault() : undefined}
                onClick={() => selectPlayer(candidate)}>
                  <strong>{candidate.displayName}</strong>
                  {yearLabel(candidate) ? <span>{yearLabel(candidate)}</span> : null}
                  {candidate.metadata?.teamsDisplay
                    ? <span>Teams: {candidate.metadata.teamsDisplay}</span> : null}
                  {alreadyChosen ? <small>Already selected</small> : searchFirst ? <small>{editing === null ? '+ Add' : 'Replace'}</small> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {(!searchFirst || editing !== null) && editable ? (
      <button type="button" className="custom-lineup-cancel" onClick={finishSearch}>
          {searchFirst ? 'Cancel replacement' : 'Cancel'}
        </button>
      ) : null}
    </div>
  );

  return (
    <div className={searchFirst ? "custom-lineup-slot-picker custom-lineup-search-first" : "custom-lineup-slot-picker"}>
      <div className={searchFirst ? "custom-lineup-builder-fields" : undefined}>
      {searchFirst ? <h2 className="custom-lineup-step-heading"><span aria-hidden="true">1</span>Choose players</h2> : null}
      <div className="custom-lineup-length">
        <label htmlFor="custom-lineup-length">{searchFirst ? 'Players' : 'Number of players'}</label>
        <select id="custom-lineup-length" aria-label={searchFirst ? 'Number of players' : undefined} value={slots.length} disabled={!editable}
          onChange={event => {
            if ('value' in event.target && typeof event.target.value === 'string') {
              const chosenLength = Number(event.target.value);
              setSlots(current => resizeCustomLineupSlots(current, chosenLength));
              cancelSearch();
              setSwapFrom(null);
            }
          }}>
          {searchFirst && (slots.length < 3 || slots.length > 9)
            ? <option disabled value={slots.length}>{slots.length} (old draft)</option> : null}
          {Array.from({ length: 10 }, (_, i) => searchFirst && (i < 2 || i > 8) ? null : (
            <option key={i + 1} value={i + 1}
              disabled={searchFirst && slots.slice(i + 1).some(Boolean)}>{i + 1}</option>
          ))}
        </select>
      </div>
      </div>
      {!searchFirst ? <p className="custom-lineup-slot-help">Search each spot to choose a player. Use Swap to exchange two spots.</p> : null}
      {swapFrom !== null ? (
        <div className="custom-lineup-swap-notice" role="status">
          Choose another spot to swap with #{swapFrom + 1}.
          <button type="button" onClick={() => setSwapFrom(null)}>Cancel swap</button>
        </div>
      ) : null}
      <ol className="custom-lineup-slots" aria-label={searchFirst ? "Batting order" : undefined} ref={list}>
        {slots.map((player, index) => (!searchFirst || player || index === firstEmpty) ? (
          <li key={searchFirst ? player?.playerId ?? 'empty-' + index : index}
            value={searchFirst ? index + 1 : undefined}
            data-lineup-slot={searchFirst ? index : undefined}
            data-drop-target={dropSlot === index ? true : undefined}
            className={swapFrom === index ? 'custom-lineup-swap-source' : ''}
            data-inline-search={searchFirst && target === index ? true : undefined}
            data-empty={searchFirst && !player ? true : undefined}>
            <span className="custom-nine-slot-number">{index + 1}{searchFirst ? '' : '.'}</span>
            <div className="custom-lineup-slot-main">
              {(searchFirst ? target === index : editing === index) && editable ? (
                search
              ) : (
                <button type="button" className="custom-lineup-select-slot" disabled={!editable}
                  aria-label={swapFrom !== null
                    ? 'Swap slot ' + (swapFrom + 1) + ' with slot ' + (index + 1)
                    : player ? 'Change player in slot ' + (index + 1) : 'Choose player for slot ' + (index + 1)}
                  onClick={() => pressSlot(index)}>
                  {player ? searchFirst && player.label.startsWith(player.displayName + ' · ') ? <>
                    <span>{player.displayName}</span>
                    <small className="custom-lineup-career-years"> ({player.label.slice(player.displayName.length + 3)})</small>
                  </> : player.label : <span className="custom-nine-slot-empty">{searchFirst ? 'Add player' : 'Search for a player…'}</span>}
                  {swapFrom !== null && index !== swapFrom ? <small>Swap here</small> : null}
                </button>
              )}
            </div>
            {searchFirst && player && editable && editing !== index ? (
              <details className="custom-lineup-player-actions">
                <summary aria-label={'Actions for slot ' + (index + 1) + ': ' + player.displayName}
                  aria-description="Tap for player actions. Drag or use up and down arrows to reorder."
                  title="Drag to reorder; tap for actions"
                  data-reorderable={slots.filter(Boolean).length > 1 ? true : undefined}
                  onKeyDown={event => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    const destination = index + (event.key === 'ArrowUp' ? -1 : 1);
                    if (slots[destination]) movePlayer(player.playerId, destination);
                  }}
                  onPointerDown={event => {
                    if (!event.isPrimary || event.button !== 0) return;
                    suppressActionClick.current = false;
                    if (slots.filter(Boolean).length < 2) return;
                    dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={event => {
                    const start = dragStart.current;
                    if (!start || start.pointerId !== event.pointerId
                      || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    const { clientX: x, clientY: y } = event;
                    if (drag.current) {
                      drag.current.x = x;
                      drag.current.y = y;
                    } else if (Math.hypot(x - start.x, y - start.y) >= 6) {
                      suppressActionClick.current = true;
                      drag.current = { x, y, frame: window.requestAnimationFrame(trackDrag) };
                    }
                  }}
                  onPointerUp={event => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    if (drag.current) {
                      const destination = slotAtPointer(event.clientX, event.clientY);
                      if (destination !== null && slots[destination] && destination !== index) {
                        movePlayer(player.playerId, destination);
                      }
                    }
                    stopDrag();
                  }}
                  onPointerCancel={stopDrag}
                  onLostPointerCapture={stopDrag}
                  onClick={event => {
                    if (suppressActionClick.current && event.detail !== 0) {
                      event.preventDefault();
                      event.stopPropagation();
                    }
                    suppressActionClick.current = false;
                  }}>⋯</summary>
                <div className="custom-lineup-action-tray">
                  <button type="button" className="custom-lineup-action-replace" onClick={() => pressSlot(index)}>Replace</button>
                  <label>
                    Move to
                    <select aria-label={'Move player in slot ' + (index + 1)} value={index}
                      onChange={event => {
                        if (!('value' in event.target) || typeof event.target.value !== 'string') return;
                        movePlayer(player.playerId, Number(event.target.value));
                      }}>
                      {slots.map((_, position) => <option key={position} value={position}>{position + 1}</option>)}
                    </select>
                  </label>
                  <button type="button" className="custom-lineup-action-remove" onClick={() => {
                    cancelSearch();
                    setSlots(current => resizeCustomLineupSlots(current.filter((_, position) => position !== index), current.length));
                  }}>Remove</button>
                </div>
              </details>
            ) : null}
            {!searchFirst && player && editable && swapFrom === null && editing !== index ? (
              <button type="button" className="custom-lineup-swap"
                aria-label={'Swap ' + player.displayName + ' from slot ' + (index + 1)}
                onClick={() => { cancelSearch(); setSwapFrom(index); }}>
                ↔ <span>Swap</span>
              </button>
            ) : null}
          </li>
        ) : null)}
      </ol>
    </div>
  );
}
