import { handleCustomLineupV2GameplayPost } from '../../../../../../serverCustomLineupV2GameplayHttp';

type Context = { params: Promise<{ puzzleId: string }> };

/** Read-only, independently OFF by default; signed guest attempt required. */
export async function POST(request: Request, context: Context): Promise<Response> {
  return handleCustomLineupV2GameplayPost(request,context,'comparison');
}
