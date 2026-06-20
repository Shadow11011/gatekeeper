import { describe, expect, it } from 'vitest';
import { slugify, withSuffix } from '../../src/lib/slug.js';

describe('slugify', () => {
  it('lowercases and hyphenates', () => {
    expect(slugify('Friday Rooftop Sessions')).toBe('friday-rooftop-sessions');
  });

  it('strips punctuation and the @ in venue names', () => {
    expect(slugify('Friday Rooftop Sessions @ Lime On The Roof')).toBe(
      'friday-rooftop-sessions-lime-on-the-roof',
    );
  });

  it('collapses repeated separators and trims edges', () => {
    expect(slugify('  --Hello,   World!!  ')).toBe('hello-world');
  });

  it('strips diacritics', () => {
    expect(slugify('Café Olé')).toBe('cafe-ole');
  });
});

describe('withSuffix', () => {
  it('appends a suffix', () => {
    expect(withSuffix('rooftop', 'x9z2a')).toBe('rooftop-x9z2a');
  });

  it('falls back to a base when the slug is empty', () => {
    expect(withSuffix('', 'ab12')).toBe('event-ab12');
  });
});
