import { publicSearch } from '../publicSearch';

// Only these public, roster-only responses are generated at build time.
// A missing key must never trigger a new dynamic search or an ISR write.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const keys: { key: string }[] = [];
  for (const a of alphabet) {
    keys.push({ key: 'v1-guess-' + a });
    for (const b of alphabet) {
      keys.push({ key: 'v1-guess-' + a + b }, { key: 'v1-lineup-' + a + b });
    }
  }
  return keys;
}

export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;
  const match = /^v1-(?:guess-([a-z]{1,2})|lineup-([a-z]{2}))$/.exec(key);
  if (!match) return new Response(null, { status: 404 });
  return Response.json(publicSearch(match[1] ?? match[2]!, match[2] !== undefined));
}
