import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CustomLineupScorecard } from './CustomLineupScorecard';
(globalThis as Record<string, unknown>).React = React;

function pitches(n:number){
  return Array.from({length:n},(_,i)=>({pitchNumber:i+1,initials:'P'+(i+1)}));
}
function facts(n:number){
  return Array.from({length:n},(_,i)=>({
    pitchNumber:i+1,initials:'P'+(i+1),outcome:'HR' as const,
    hintsRevealed:0 as const,wrongGuesses:0,resolution:'correct' as const,
  }));
}
const render=(n:number,completed:number,current:number|null)=>
  renderToStaticMarkup(<CustomLineupScorecard atBats={pitches(n)}
    completedAtBats={facts(completed)} currentPitch={current} />);

describe('Custom v2 responsive scorecard 1–10 presentations',()=>{
  it.each([1,5,9,10])('renders N=%i exact numbered rows without future answers',n=>{
    const html=render(n,0,1);
    expect(html).toContain('At bat 1 of '+n);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('At bat');
    expect(html).not.toContain('PRIVATE_ANSWER');
    expect(html).not.toContain('Final Score');
  });
  it.each([1,5,9,10])('shows N=%i completed earned points using engine rules',n=>{
    const html=render(n,n,null);
    expect(html).toContain('class="completed-comparison-score">'+4*n+'</strong>');
    expect(html).not.toContain('pts · 100%');
    expect(html).not.toContain('aria-current="step"');
    expect(html).toContain('HR');
    expect(html).not.toContain('At bat</span>');
  });
  it('identifies current fifth batter and only past four point contributions',()=>{
    const html=render(10,4,5);
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('16 PTS');
    expect(html).toContain('P5');
    expect(html).not.toContain('Upcoming');
    expect(html).not.toContain('Reveal players');
    expect(html).not.toContain('P10');
  });
});
