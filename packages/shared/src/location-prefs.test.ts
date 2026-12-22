import { describe, expect, it } from 'vitest';
import { COUNTRY_PRESETS, DEFAULT_LOCATION_PREFERENCES, classifyLocation, cleanLocationPreferences, tierLabels, tierSearchLocations, type LocationPreferences } from './location';

const uk = COUNTRY_PRESETS.find((c) => c.code === 'gb')!;
const london: LocationPreferences = { homeCountry: uk, areas: [{ label: 'London', terms: ['london', 'canary wharf'] }, { label: 'Manchester', terms: ['manchester', 'salford'] }] };

describe('configurable location preferences', () => {
  it('defaults keep the original owner tiers', () => {
    expect(classifyLocation({ location: 'Ahmedabad, Gujarat' }).tier).toBe(1);
    expect(tierLabels()[1]).toBe(DEFAULT_LOCATION_PREFERENCES.areas[0].label);
  });
  it('a UK user with London and Manchester areas', () => {
    expect(classifyLocation({ location: 'London, UK' }, london)).toMatchObject({ tier: 1, city: 'London' });
    expect(classifyLocation({ location: 'Canary Wharf' }, london).tier).toBe(1);
    expect(classifyLocation({ location: 'Salford, Greater Manchester' }, london).tier).toBe(2);
    expect(classifyLocation({ location: 'Edinburgh, United Kingdom' }, london).tier).toBe(5);
    expect(classifyLocation({ location: 'Remote - UK', remote: true }, london).tier).toBe(4);
    expect(classifyLocation({ location: 'Ahmedabad, India' }, london).tier).not.toBe(1); // the owner's city means nothing here
  });
  it('labels and search phrases follow the preferences', () => {
    const l = tierLabels(london);
    expect(l[1]).toBe('London');
    expect(l[3]).toMatch(/not set/);
    expect(l[4]).toBe(`Remote ${uk.name}`);
    expect(tierSearchLocations(london)[1]).toContain('London');
  });
  it('cleaning lower-cases, de-duplicates and caps areas', () => {
    const c = cleanLocationPreferences({ homeCountry: uk, areas: [{ label: 'A1', terms: ['Xy', 'xy', 'z'] }, { label: 'A2', terms: [] }, { label: 'A3', terms: [] }, { label: 'A4', terms: [] }] });
    expect(c.areas).toHaveLength(3);
    expect(c.areas[0].terms).toEqual(['a1', 'xy']); // label always counts; one-letter terms dropped
    expect(new Set(c.areas[0].terms).size).toBe(c.areas[0].terms.length);
  });
  it('a US user with no areas: home and remote tiers still work', () => {
    const us: LocationPreferences = { homeCountry: COUNTRY_PRESETS.find((c) => c.code === 'us')!, areas: [] };
    expect(classifyLocation({ location: 'Austin, TX, United States' }, us).tier).toBe(5);
    expect(classifyLocation({ location: 'Remote (US only)', remote: true }, us).tier).toBe(4);
  });
});
