export class MissingPreparedDaily extends Error {
  constructor(readonly day: string) { super('Unable to read authoritative Daily puzzle.'); }
}
