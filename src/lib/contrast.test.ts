import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const root = /:root\s*{([^}]*)}/.exec(css)![1];
const v = (name: string): string => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(root);
  if (!m) throw new Error(`Missing --${name}`);
  return m[1];
};

// Every text/background pair actually used in styles.css. Normal text needs >= 4.5.
const pairs: [string, string, string][] = [
  ['body text on page', v('text'), v('case')],
  ['body text on panel', v('text'), v('panel')],
  ['muted text on page (lede)', v('muted'), v('case')],
  ['muted text on panel', v('muted'), v('panel')],
  ['amber headings on page', v('amber'), v('case')],
  ['amber headings on panel', v('amber'), v('panel')],
  ['ok text on panel', v('ok'), v('panel')],
  ['ok text on page (badge)', v('ok'), v('case')],
  ['ok text on banner', v('ok'), '#15140f'],
  ['error text on panel', v('bad'), v('panel')],
  ['error text on banner', v('bad'), '#15140f'],
  ['info text on banner', v('text'), '#15140f'],
  ['sound sub-heading on panel', v('text'), v('panel')],
  ['sound fit line on card', v('ink'), v('paper')],
  ['file input text on page', v('text'), v('case')],
  ['input text on paper', v('ink'), v('paper')],
  ['card text on paper', v('ink'), v('paper')],
  ['help heading on paper', v('help'), v('paper')],
  ['card id text on paper', '#4a4638', v('paper')],
  ['button text on amber', '#000000', v('amber')],
  ['button text on hover amber', '#000000', '#ffc85c'],
  ['selected segment text', v('text'), '#3a3320'],
];

describe('color contrast (WCAG AA, normal text >= 4.5:1)', () => {
  for (const [name, fg, bg] of pairs) {
    it(`${name}: ${fg} on ${bg}`, () => {
      const r = contrastRatio(fg, bg);
      console.log(`${name}: ${r.toFixed(2)}:1`);
      expect(r).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('focus outline (#fff) vs page and panel is >= 3:1', () => {
    expect(contrastRatio('#ffffff', v('case'))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio('#ffffff', v('panel'))).toBeGreaterThanOrEqual(3);
  });

  it('input fill (paper) stands out from the panel by >= 3:1 (field boundary)', () => {
    expect(contrastRatio(v('paper'), v('panel'))).toBeGreaterThanOrEqual(3);
  });
});
