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
  ['ok text on banner', v('ok'), v('ok-bg')],
  ['error text on panel', v('bad'), v('panel')],
  ['error text on banner', v('bad'), v('bad-bg')],
  ['info text on banner', v('text'), v('raised')],
  ['sound sub-heading on panel', v('text'), v('panel')],
  ['sound fit line on card', v('muted'), v('panel')],
  ['file input text on page', v('text'), v('case')],
  ['input text on charcoal', v('text'), v('case')],
  ['card text on charcoal', v('text'), v('panel')],
  ['help heading on card', v('amber'), v('panel')],
  ['card id text', v('muted'), v('panel')],
  ['button text on amber', v('ink'), v('amber')],
  ['button text on hover amber', v('ink'), '#ffd18a'],
  ['selected segment text', v('amber'), '#302b20'],
];

describe('color contrast (WCAG AA, normal text >= 4.5:1)', () => {
  for (const [name, fg, bg] of pairs) {
    it(`${name}: ${fg} on ${bg}`, () => {
      const r = contrastRatio(fg, bg);
      console.log(`${name}: ${r.toFixed(2)}:1`);
      expect(r).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('actual amber focus outline vs page and panel is >= 3:1', () => {
    expect(contrastRatio(v('amber'), v('case'))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(v('amber'), v('panel'))).toBeGreaterThanOrEqual(3);
  });

  it('actual input border stands out from fill and panel by >= 3:1', () => {
    expect(contrastRatio(v('edge'), v('panel'))).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(v('edge'), v('case'))).toBeGreaterThanOrEqual(3);
  });
});
