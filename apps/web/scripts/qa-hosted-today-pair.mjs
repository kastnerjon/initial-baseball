import assert from 'node:assert/strict';
import { assertQaDay } from './qa-hosted-account-guard.mjs';

// Only the public identity and publication metadata are needed by the browser runner.
// The operator separately checks ordered roster equality on the isolated database.
export const publicationFields =
  'puzzle_id,puzzle_date,puzzle_number,edition_number,edition_key,title,competition_mode,schema_version,ruleset_version';

export function admitTodayPair(request,feed,publication,now=new Date()){
  assert.equal(request.mode,'today-pair');
  assertQaDay(request,now);
  const {date,lineupId,namedId}=request;
  assert.ok(feed?.date===date&&Array.isArray(feed.rows)&&feed.rows.length===2,'Expected two released games');
  const [primary,named]=feed.rows;
  assert.ok(primary?.kind==='primary'&&primary.puzzleId===lineupId&&primary.puzzleDate===date
    && Number.isSafeInteger(primary.puzzleNumber)&&primary.puzzleNumber>0
    && primary.title===(date<'2027-01-04'?'Daily Nine (All Eras)':'All Eras'),'Unexpected primary');
  assert.ok(named?.kind==='ranked'&&named.puzzleId===namedId&&named.puzzleDate===date
    && named.puzzleNumber===primary.puzzleNumber&&named.title==='QA Today','Unexpected named game');
  assert.ok(publication?.puzzle_id===namedId&&publication.puzzle_date===date
    && publication.puzzle_number===primary.puzzleNumber&&publication.title===named.title
    && publication.edition_key==='qa-today'&&publication.edition_number===2
    && publication.competition_mode==='ranked'&&publication.ruleset_version==='points-v4'
    && publication.schema_version===1,'Unexpected QA publication');

  const game=(row,href)=>({puzzleId:row.puzzleId,puzzleNumber:row.puzzleNumber,puzzleDate:date,
    kind:row.kind,title:row.title,href});
  return {
    primary:game(primary,'/daily/main/'+date),
    named:game(named,'/daily/editions/'+namedId+'?date='+date),
  };
}
