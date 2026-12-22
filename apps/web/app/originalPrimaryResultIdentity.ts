/** This namespace belongs exclusively to the server-owned Original Primary ledger.
 * The legacy consistency-only public ingestion services must never accept it. */
export function isReservedOriginalPrimaryResultId(id: unknown): boolean {
  return typeof id === 'string' && id.startsWith('original-primary-');
}
