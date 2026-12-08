import type { JSX } from 'react';
import { notFound } from 'next/navigation';
import { CURRENT_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { DailyModePage } from '../../../components/DailyModePage';
import { isOfficialDailyEditionChooserVisible } from '../../../serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible } from '../../../serverOfficialDailyArchiveSection';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Daily Nine | Initial Baseball', robots: { index: false, follow: false } };
export default async function DatedMainPage({ params }: { params: Promise<{ puzzleDate: string }> }): Promise<JSX.Element> {
  if (!isOfficialDailyEditionChooserVisible() && !isOfficialDailyArchiveVisible()) notFound();
  const { puzzleDate } = await params;
  try { validateIssuedDailyCalendarDate(puzzleDate); } catch { notFound(); }
  return DailyModePage({ rulesetVersion: CURRENT_DAILY_RULESET_VERSION, requestedDate: puzzleDate });
}
