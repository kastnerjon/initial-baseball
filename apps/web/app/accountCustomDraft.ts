import { parseCustomLineupDraft, type CustomLineupDraft } from './admin/custom-nine/customLineupDraftSession';

export type SavedAccountDraft = Readonly<{ kind: 'saved'; id: string; revision: number; updatedAt: string; payload: CustomLineupDraft }>;
export type IssuedAccountDraft = Readonly<{ kind: 'issued'; puzzleId: string; revision: number }>;
export type AccountDraft = SavedAccountDraft | IssuedAccountDraft;
export type AccountDraftSummary = Readonly<{ id: string; revision: number; updatedAt: string; title: string; selected: number; slots: number }>;

export function isAccountDraftId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}
export function isAccountDraftRevision(value: unknown, allowNew = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= (allowNew ? 0 : 1) && value < 1000000000;
}
export function decodeAccountDraft(value: unknown, id: string): AccountDraft | null {
  if (!isAccountDraftId(id) || !value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.kind === 'issued') return row.puzzleId === 'custom-lineup-v2-' + id && isAccountDraftRevision(row.revision)
    ? { kind:'issued', puzzleId: row.puzzleId as string, revision:row.revision } : null;
  if (row.kind !== 'saved' || row.id !== id || !isAccountDraftRevision(row.revision)
    || typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) return null;
  const payload = parseCustomLineupDraft(row.payload);
  return payload ? { kind:'saved', id, revision:row.revision, updatedAt:row.updatedAt, payload } : null;
}
export function parseAccountDraftSave(value: unknown): { id: string; revision: number; payload: CustomLineupDraft } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== 3 || !isAccountDraftId(row.id) || !isAccountDraftRevision(row.revision, true)) return null;
  const payload = parseCustomLineupDraft(row.payload);
  return payload ? {id:row.id,revision:row.revision,payload} : null;
}
export function summarizeAccountDraft(draft: SavedAccountDraft): AccountDraftSummary {
  return { id:draft.id, revision:draft.revision, updatedAt:draft.updatedAt,
    title:draft.payload.title.trim() || 'Untitled lineup', selected:draft.payload.slots.filter(Boolean).length,
    slots:draft.payload.slots.length };
}
export function parseAccountDraftSummaries(value: unknown): { accountScope: string; drafts: AccountDraftSummary[] } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const page = value as Record<string, unknown>;
  if (typeof page.accountScope !== 'string' || !/^[0-9a-f]{64}$/.test(page.accountScope)
    || !Array.isArray(page.drafts) || page.drafts.length > 100) return null;
  const drafts: AccountDraftSummary[] = [];
  const seen = new Set<string>();
  for (const item of page.drafts) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const d = item as Record<string, unknown>;
    if (!isAccountDraftId(d.id) || seen.has(d.id) || !isAccountDraftRevision(d.revision)
      || typeof d.updatedAt !== 'string' || !Number.isFinite(Date.parse(d.updatedAt))
      || typeof d.title !== 'string' || !d.title || d.title.length > 100
      || typeof d.slots !== 'number' || !Number.isInteger(d.slots) || d.slots < 1 || d.slots > 10
      || typeof d.selected !== 'number' || !Number.isInteger(d.selected) || d.selected < 0 || d.selected > d.slots) return null;
    seen.add(d.id);
    drafts.push({ id:d.id,revision:d.revision,updatedAt:d.updatedAt,title:d.title,slots:d.slots,selected:d.selected });
  }
  return { accountScope:page.accountScope,drafts };
}
