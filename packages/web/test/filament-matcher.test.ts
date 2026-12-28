import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, DEFAULTS, to3MF } from '@pixel3d/core';
import type { Grid } from '@pixel3d/core';

// tools/filament-matcher.html is one file that opens by itself; these tests run its logic block and check its list.
const html = readFileSync(new URL('../../../tools/filament-matcher.html', import.meta.url), 'utf8');
const block = (id: string) => new RegExp(`<script[^>]* ?id="${id}">([\\s\\S]*?)</script>`).exec(html)![1]!;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const FM: any = new Function(`${block('logic')}; return FM;`)();
const catalog = FM.fromCatalog(JSON.parse(block('catalog')));
const PLA = new Set(['PLA Basic', 'PLA Matte']);
const names = (m: { f: { name: string } }[]) => m.map((x) => x.f.name);

describe('color distance', () => {
  // from the test data of Sharma, Wu and Dalal, "The CIEDE2000 Color-Difference Formula"
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ])('%j to %j is %d', (a, b, want) => {
    expect(FM.deltaE(a, b)).toBeCloseTo(want, 4);
    expect(FM.deltaE(b, a)).toBeCloseTo(want, 4);
  });
  it('puts white at L 100 and black at L 0', () => {
    expect(FM.lab('#ffffff')[0]).toBeCloseTo(100, 3);
    expect(FM.lab('#000000')[0]).toBeCloseTo(0, 3);
  });
});

describe('filament list', () => {
  it('has Bambu\'s own codes and colors, each code once', () => {
    expect(catalog.length).toBeGreaterThan(300);
    expect(new Set(catalog.map((f: { id: string }) => f.id)).size).toBe(catalog.length);
    const by = (code: string) => catalog.find((f: { code: string }) => f.code === code);
    expect(by('10402')).toMatchObject({ type: 'PLA Basic', name: 'Sunflower Yellow', hex: ['#fec600'] });
    expect(by('13405')).toMatchObject({ type: 'PLA Silk+', name: 'Gold', hex: ['#f4a925'] });
  });
  it('suggests no gradients, see-through or support filaments', () => {
    const got = new Set(catalog.filter(FM.matchable).map((f: { type: string }) => f.type));
    expect([...got].filter((t) => /Support|PVA|Translucent/.test(t as string))).toEqual([]);
    expect(FM.matchable(catalog.find((f: { name: string }) => f.name === 'Cotton Candy Cloud'))).toBe(false);
  });
});

describe('matching', () => {
  const run = (hex: string, over = {}) => FM.match(hex, catalog, { types: PLA, mode: 'all', n: 3, stock: new Map(), ...over });
  it('finds the filament of an exact color first', () => {
    const [m] = run('#c12e1f');
    expect(m.f).toMatchObject({ name: 'Red', code: '10200' });
    expect(m.d).toBe(0);
  });
  it('suggests only the chosen materials, plus anything on hand', () => {
    expect(new Set(run('#f4a925', { n: 60 }).map((m: { f: { type: string } }) => m.f.type))).toEqual(PLA);
    expect(run('#f4a925', { stock: new Map([['b:13405', 1]]) })[0].f.type).toBe('PLA Silk+');
  });
  it('puts a close filament on hand first, but not a far one, nor one with no spools left', () => {
    const near = run('#c12e1f', { n: 400, types: new Set(catalog.map((f: { type: string }) => f.type)) }).filter((m: { d: number }) => m.d > 0 && m.d < 6).at(-1);
    expect(near.d).toBeGreaterThan(0);
    const first = (id: string, count: number) => run('#c12e1f', { mode: 'mine', stock: new Map([[id, count]]) })[0].f.id;
    expect(first(near.f.id, 1)).toBe(near.f.id);
    expect(first(near.f.id, 0)).toBe('b:10200');
    expect(first('b:10601', 1)).toBe('b:10200'); // Blue
  });
  it('lists only what is on hand when asked', () => {
    expect(names(run('#c12e1f', { mode: 'only', stock: new Map([['b:10601', 2], ['b:10101', 0]]) }))).toEqual(['Blue']);
  });
});

describe('reading colors', () => {
  const art: Grid = { w: 2, h: 1, cells: Int16Array.from([0, 1]), palette: [{ hex: '#c12e1f', height: 1 }, { hex: '#0a2989', height: 1 }] };
  it.each(['bambu', 'orca', 'generic'] as const)('reads the colors of a pixel3d 3MF for %s', async (slicer) => {
    const s = structuredClone(DEFAULTS);
    s.base.enabled = false;
    const bytes = await to3MF(await buildModel(art, s), { slicer, mono: false, name: 'x' } as never);
    expect((await FM.colors3mf(Uint8Array.from(bytes).buffer)).sort()).toEqual(['#0a2989', '#c12e1f']);
  });
  it('refuses a file that is not a zip', async () => {
    await expect(FM.colors3mf(new ArrayBuffer(200))).rejects.toThrow('not a readable 3MF');
    await expect(FM.colors3mf(new ArrayBuffer(3))).rejects.toThrow('not a readable 3MF');
  });
  it('keeps pixel art colors exactly, most used first, without see-through pixels', () => {
    expect(FM.colorsPicture([1, 2, 3, 255, 200, 0, 0, 255, 200, 0, 0, 255, 9, 9, 9, 0])).toEqual(['#c80000', '#010203']);
  });
  it('gathers the shades of a photo', () => {
    const px: number[] = [];
    for (let i = 0; i < 3000; i++) px.push(200 + (i % 12), 20 + (i % 7), 20, 255, 10, 20 + (i % 5), 150 + (i % 11), 255);
    const got = FM.colorsPicture(px);
    expect(got.length).toBeLessThan(5);
    expect(got.length).toBeGreaterThan(1);
  });
});

describe('saved data', () => {
  const mine = { items: [{ id: 'b:10200', brand: 'Bambu Lab', type: 'PLA Basic', name: 'Red', code: '10200', hex: ['#c12e1f'], clear: false, count: 2, location: 'PLA 12', notes: '' }], links: { 'b:10200': 'https://example.com/red' } };
  it('comes back as it was saved', () => expect(FM.parseSaved(FM.toSaved(mine))).toEqual(mine));
  it('refuses other files and drops links that are not web addresses', () => {
    expect(() => FM.parseSaved('{"a":1}')).toThrow('not a filament matcher backup');
    expect(() => FM.parseSaved(FM.toSaved({ items: [{ id: 'x', hex: ['red;}'] }], links: {} }))).toThrow('damaged');
    expect(FM.parseSaved(FM.toSaved({ items: [], links: { a: 'javascript:alert(1)' } })).links).toEqual({});
  });
});

describe('buy links', () => {
  const by = (code: string) => catalog.find((f: { code: string }) => f.code === code);
  it('goes to the color itself where its store number is known', () => {
    expect(FM.buyLink(by('10100'), {})).toMatchObject({ url: 'https://us.store.bambulab.com/products/pla-basic-filament?id=40475106640008', exact: true });
    const latte = catalog.find((f: { name: string }) => /Latte Brown/.test(f.name));
    expect(FM.buyLink(latte, {}).url).toBe('https://us.store.bambulab.com/products/pla-matte?id=40489682010248');
  });
  it('else goes to the material, else searches', () => {
    expect(FM.buyLink({ ...by('10101'), code: '99999' }, {})).toMatchObject({ url: 'https://us.store.bambulab.com/products/pla-basic-filament', exact: false });
    expect(FM.buyLink({ id: 'c:1', brand: 'Inland', type: 'PLA Basic', name: 'Tan', code: '' }, {}).url).toContain('google.com/search?q=buy%20Inland');
  });
  it('never gives two colors the same page as exact', () => {
    const exact = catalog.map((f: object) => FM.buyLink(f, {})).filter((b: { exact: boolean }) => b.exact).map((b: { url: string }) => b.url);
    expect(exact.length).toBeGreaterThan(200);
    expect(new Set(exact).size).toBe(exact.length);
  });
  it('reads every color of a saved store page, the first link of each', () => {
    const v = (name: string, id: string, host = 'us.store.bambulab.com') => ({ '@type': 'Product', name, offers: { url: `https://${host}/products/pla-matte?id=${id}` } });
    const page = `<script type="application/ld+json">{bad</script><script type="application/ld+json">${JSON.stringify([{ hasVariant: [v('PLA Matte - Charcoal (11101) / Refill / 1kg', '1'), v('PLA Matte - Charcoal (11101) / Filament with spool / 1kg', '2'), v('Fake (10200)', '3', 'store.bambulab.com.evil.com')] }])}</script>`;
    expect(FM.linksFromStore(page)).toEqual({ 11101: 'https://us.store.bambulab.com/products/pla-matte?id=1' });
    expect(FM.linksFromStore('<p>nothing</p>')).toEqual({});
  });
  it('uses your own link when there is one', () => expect(FM.buyLink(by('10100'), { 'b:10100': 'https://example.com/w' }).url).toBe('https://example.com/w'));
});
