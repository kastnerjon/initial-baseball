import React from 'react';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { inspectPrimaryPublication, previewOriginalPrimarySeal } from '../../../serverOriginalPrimarySealing';
import { ConfirmSeal } from './ConfirmSeal';

export async function PublicationReview({ date, revision }: { date: string; revision: number }) {
  try {
    const client = createServerSupabaseClient();
    if (await inspectPrimaryPublication(client, date, revision)) return <p>Permanent lineup verified.</p>;
    const approval = await previewOriginalPrimarySeal(client, date);
    if (approval.expectedRevision !== revision) throw new Error();
    return <ConfirmSeal key={approval.digest} approval={approval} />;
  } catch {
    return <p role="alert">Publication could not be verified. Reload and check the date and revision.</p>;
  }
}
