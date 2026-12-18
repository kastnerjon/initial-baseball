import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OfficialDateHeading } from './OfficialDateHeading';

describe('official lineup heading', () => {
  it.each([
    ['Daily Nine (All Eras)', '2026-12-18', '12/18'],
    ['Random Appreciated Mets (2010s/2020s)', '2026-12-17', '12/17'],
    ['Daily Nine (All Eras)', '2026-12-06', '12/6'],
  ])('shows full title %s and its own date, without a navigation control', (title, date, label) => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate={date} title={title} />);
    expect(html).toContain('<h1>'+title+'</h1>');
    expect(html).toContain('<p class="compact-puzzle-meta"><time dateTime="'+date+'">'+label+'</time></p>');
    expect(html).not.toMatch(/<details|<summary|<a\b|<button\b|Practice/);
  });
  it('preserves the practice warning separately from the puzzle title', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate="2026-12-17" title="Retro" practice />);
    expect(html).toContain('<h1>Retro</h1>');
    expect(html).toContain('<time dateTime="2026-12-17">12/17</time> · Practice — scores are not submitted');
  });
  it('renders untrusted title as text', () => {
    const html = renderToStaticMarkup(<OfficialDateHeading puzzleDate="2026-12-17" title="<script>alert(1)</script>" />);
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
