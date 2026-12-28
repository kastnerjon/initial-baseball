import React from 'react';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { DailyAdminAuthorizationError } from '../../../dailyAdminAuthorization';
import { DAILY_ADMIN_AUTH_PATH, DAILY_ADMIN_PATH } from '../../../dailyAdminPaths';
import { isFirstPartyDailyAdminNavigation } from '../../../dailyAdminRequestSecurity';
import { communityAdmin } from '../../../serverCommunityAdmin';

export const dynamic = 'force-dynamic';

export default async function CommunityAdminPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const request = await headers();
  if (!isFirstPartyDailyAdminNavigation(request.get('sec-fetch-site'))) notFound();
  const { result } = await searchParams;
  const back = <a href={DAILY_ADMIN_PATH}>‹ Daily administration</a>;
  try {
    const rows = await communityAdmin(request.get('authorization')).list();
    return (
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '24px 16px' }}>
        {back}
        <h1>Community lineups</h1>
        {result === 'removed' && <p role="status">Removed from Discover. The game link still works.</p>}
        {result === 'stale' && <p role="alert">Listing changed. Check the updated list before trying again.</p>}
        {!rows.length && <p>No public lineups.</p>}
        {rows.map(row => (
          <article key={row.puzzle_id} style={{ borderTop: '1px solid #b9c6b8', padding: '16px 0', overflowWrap: 'anywhere' }}>
            <strong><a href={'/custom/' + row.puzzle_id}>{row.title}</a></strong> by {row.byline}
            {row.reports > 0 && <strong> · {row.reports} {row.reports === 1 ? 'report' : 'reports'}</strong>}
            <details>
              <summary style={{ padding: '12px 0', cursor: 'pointer' }}>Remove from Discover</summary>
              <p>The link, gameplay and scores stay intact. The creator can’t relist this lineup.</p>
              <form method="post" action="/admin/daily/community/remove">
                <input type="hidden" name="puzzle" value={row.puzzle_id} />
                <input type="hidden" name="revision" value={row.revision} />
                <button style={{ minHeight: 44, background: '#8e3527', color: 'white', border: 0, borderRadius: 8, padding: '8px 16px' }}>
                  Confirm removal
                </button>
              </form>
            </details>
          </article>
        ))}
      </main>
    );
  } catch (error) {
    if (error instanceof DailyAdminAuthorizationError && error.kind === 'unauthorized') redirect(DAILY_ADMIN_AUTH_PATH);
    return <main style={{ padding: 24 }}>{back}<h1>Community list unavailable</h1><p>Please try again later.</p></main>;
  }
}
