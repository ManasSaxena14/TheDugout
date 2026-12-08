import { describe, expect, it } from 'vitest';
import { thumbnail } from './image';

describe('thumbnail', () => {
  it('asks the image host for a Commons file linked through Special:FilePath', () => {
    expect(
      thumbnail(
        'https://commons.wikimedia.org/wiki/Special:FilePath/Rohit_Sharma_in_PMO_New_Delhi.jpg#focus=50,20,1.4',
        200,
      ),
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b9/Rohit_Sharma_in_PMO_New_Delhi.jpg/250px-Rohit_Sharma_in_PMO_New_Delhi.jpg',
    );
  });

  it('renders an SVG logo as a PNG of the requested width', () => {
    expect(
      thumbnail('https://upload.wikimedia.org/wikipedia/en/7/72/Adelaide_Strikers_logo.svg', 90),
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/en/thumb/7/72/Adelaide_Strikers_logo.svg/120px-Adelaide_Strikers_logo.svg.png',
    );
  });

  it('stays below the width of the original photo', () => {
    const url =
      'https://commons.wikimedia.org/wiki/Special:FilePath/Rohit_Sharma_in_PMO_New_Delhi.jpg';
    expect(thumbnail(url, 900, 800)).toContain('/500px-');
    expect(thumbnail(url, 100, 50)).toBe(url);
  });

  it('leaves other hosts alone', () => {
    expect(thumbnail('/presets/ipl/players/a.png', 120)).toBe('/presets/ipl/players/a.png');
  });
});
