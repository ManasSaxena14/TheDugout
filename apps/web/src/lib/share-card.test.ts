import { describe, expect, it } from 'vitest';
import { cardFileName, fitText, rowsThatFit, whatsappLink, wrapLines } from './share-card';

// Every character 10 wide, so widths are easy to reason about
const measure = (text: string) => text.length * 10;

describe('share cards', () => {
  it('keeps text that fits and shortens text that does not', () => {
    expect(fitText('Rhinos', 100, measure)).toBe('Rhinos');
    expect(fitText('Riverside Rhinos', 100, measure)).toBe('Riverside…');
  });

  it('wraps a title onto lines and shortens the last one', () => {
    expect(wrapLines('Riverside Rhinos win the cup', 120, measure, 3)).toEqual([
      'Riverside',
      'Rhinos win',
      'the cup',
    ]);
    expect(wrapLines('Riverside Rhinos win the cup', 120, measure, 2)).toEqual([
      'Riverside',
      'Rhinos win…',
    ]);
  });

  it('leaves room for fewer rows under a strip of figures', () => {
    expect(rowsThatFit({ eyebrow: '', title: '', rows: [] })).toBeGreaterThan(
      rowsThatFit({ eyebrow: '', title: '', rows: [], stats: [{ label: 'a', value: '1' }] }),
    );
  });

  it('names the file and the WhatsApp link safely', () => {
    expect(cardFileName('Rhinos beat Tigers!')).toBe('rhinos-beat-tigers.png');
    expect(cardFileName('???')).toBe('the-dugout.png');
    expect(whatsappLink('Final & table\nhttps://x.test/a')).toBe(
      'https://wa.me/?text=Final%20%26%20table%0Ahttps%3A%2F%2Fx.test%2Fa',
    );
  });
});
