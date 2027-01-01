import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OfficialDateHeading } from './OfficialDateHeading';

describe('official lineup heading', () => {
  it.each([
    ['Daily Nine (All Eras)', 'Daily Nine', '2026-12-18', '12/18/2026'],
    ['Random Appreciated Mets (2010s/2020s)', 'Random Appreciated Mets (2010s/2020s)', '2026-12-17', '12/17/2026'],
    ['Daily Nine (All Eras)', 'Daily Nine', '2026-12-06', '12/6/2026'],
  ])('shows presentation title %s and its own full date, without a navigation control', (title, display, date, label) => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate={date} title={title} primary={display === "Daily Nine"} />);
    expect(html).toContain('<h1>'+display+'</h1>');
    expect(html).toContain('<time dateTime="'+date+'">'+label+'</time>');
    expect(html).not.toMatch(/<details|<summary|<a\b|<button\b|Practice/);
  });
  it('resolves only the primary at the Pacific publication boundary', () => {
    const render = (date: string, primary: boolean) => renderToStaticMarkup(
      <OfficialDateHeading puzzleDate={date} title="Modern" primary={primary} />,
    );
    expect(render('2027-01-03', true)).toContain('<h1>Daily Nine</h1>');
    expect(render('2027-01-04', true)).toContain('<h1>All Eras</h1>');
    expect(render('2027-01-04', false)).toContain('<h1>Modern</h1>');
    expect(render('2027-01-04', false)).toContain('<time dateTime="2027-01-04">Jan 4, 2027</time>');
  });
  it('does not shorten a named lineup even when its title matches the canonical primary title', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate="2026-12-17" title="Daily Nine (All Eras)" />);
    expect(html).toContain('<h1>Daily Nine (All Eras)</h1>');
  });
  it('preserves the practice warning separately from the puzzle title', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate="2026-12-17" title="Retro" practice />);
    expect(html).toContain('<h1>Retro</h1>');
    expect(html).toContain('<time dateTime="2026-12-17">12/17/2026</time>');
    expect(html).toContain('Practice — scores are not submitted');
  });
  it('renders untrusted title as text', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate="2026-12-17" title="<script>alert(1)</script>" />);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
