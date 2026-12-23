import {expect,it} from 'vitest';
import {createCustomLineupResultShareText} from './customLineupResultShare';
import type {DailyCompletedAtBat} from '@initial-baseball/shared';
const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const bats:DailyCompletedAtBat[]=[{pitchNumber:1,initials:'PRIVATE_INITIALS',outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct'},
 {pitchNumber:2,initials:'XY',outcome:'BB',hintsRevealed:4,wrongGuesses:0,resolution:'correct'}];
it('shares only score, slot points and explicit unlisted friend URL',()=>{
 const text=createCustomLineupResultShareText(ID,'https://example.test',2,bats);
 expect(text).toContain('4.5/8 PTS · 56%');
 expect(text).toContain('AB 2: 0.5 PTS');
 expect(text).toContain('https://example.test/custom/'+ID);
 expect(text).not.toContain('PRIVATE_INITIALS');
 expect(text).not.toContain('XY');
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
 expect(text).not.toContain('PRIVATE_INITIALS');
 for(const unsafe of [null,'', 'Fake title\nInjected score', 'Fake\u202E title', '<script>']) {
  expect(createCustomLineupResultShareText(ID,'https://example.test',2,bats,unsafe)?.split('\n')[0]).toBe('Custom Lineup');
 }
});
