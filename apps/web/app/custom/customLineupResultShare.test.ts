import {expect,it} from 'vitest';
import {createCustomLineupResultShareText} from './customLineupResultShare';
import type {DailyCompletedAtBat} from '@initial-baseball/shared';
const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const bats:DailyCompletedAtBat[]=[{pitchNumber:1,initials:'SM',outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct'},
 {pitchNumber:2,initials:'XY',outcome:'BB',hintsRevealed:4,wrongGuesses:0,resolution:'correct'}];
it('shares points, validated initials and explicit unlisted friend URL',()=>{
 const text=createCustomLineupResultShareText(ID,'https://example.test',2,bats);
 expect(text).toBe(['Custom Lineup','by Initial Baseball','','4.5 PTS','','SM: 4 PTS','XY: 0.5 PTS','','https://example.test/custom/'+ID].join('\n'));
});
it('withholds a share from incomplete or mismatched facts and invalid URLs',()=>{
 expect(createCustomLineupResultShareText(ID,'https://example.test',3,bats)).toBeNull();
 expect(createCustomLineupResultShareText(ID,'https://example.test/private',2,bats)).toBeNull();
 expect(createCustomLineupResultShareText('daily-1','https://example.test',2,bats)).toBeNull();
 expect(createCustomLineupResultShareText(ID,'https://example.test',2,[bats[1]!,bats[0]!])).toBeNull();
});

it('uses the issued title for the share while rejecting line/control injection and retaining the legacy fallback',()=>{
 const title='Classic Mets and players they were traded for';
 const text=createCustomLineupResultShareText(ID,'https://example.test',2,bats,title);
 expect(text?.split('\n').slice(0,2)).toEqual([title,'by Initial Baseball']);
 expect(text).toContain('https://example.test/custom/'+ID);
 expect(text).toContain('SM: 4 PTS');
 for(const unsafe of [null,'', 'Fake title\nInjected score', 'Fake\u202E title', '<script>']) {
  expect(createCustomLineupResultShareText(ID,'https://example.test',2,bats,unsafe)?.split('\n')[0]).toBe('Custom Lineup');
 }
});

it('rejects injected labels and preserves duplicate initials in order',()=>{
 for(const initials of ['John Smith','AB\n','<X>','A B','']) {
  expect(createCustomLineupResultShareText(ID,'https://example.test',2,[{...bats[0]!,initials},bats[1]!])).toBeNull();
 }
 expect(createCustomLineupResultShareText(ID,'https://example.test',2,[bats[0]!,{...bats[1]!,initials:'SM'}])).toContain('SM: 4 PTS\nSM: 0.5 PTS');
});
it('preserves multi-part initials from completed Custom slots',()=>{
 const text=createCustomLineupResultShareText(ID,'https://example.test',2,
  [{...bats[0]!,initials:'HSK'},{...bats[1]!,initials:'EDLC'}]);
 expect(text).toContain('HSK: 4 PTS\nEDLC: 0.5 PTS');
});
