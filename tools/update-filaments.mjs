// Refreshes the filament list inside filament-matcher.html from the color table that ships with Bambu Studio.
//   node tools/update-filaments.mjs [path to filaments_color_codes.json]
import { readFileSync, writeFileSync } from 'node:fs';

const from = process.argv[2] ?? 'C:/Program Files/Bambu Studio/resources/profiles/BBL/filament/filaments_color_codes.json';
const page = new URL('./filament-matcher.html', import.meta.url);

// [material, name, order code, colors as rrggbb, 1 if see-through]
const rows = JSON.parse(readFileSync(from, 'utf8')).data.map((f) => [
  f.fila_type, f.fila_color_name.en, f.fila_color_code,
  f.fila_color.map((c) => c.slice(1, 7).toLowerCase()), f.fila_color.some((c) => !/ff$/i.test(c.slice(7))) ? 1 : 0,
]).sort((a, b) => a[0].localeCompare(b[0], 'en') || a[2].localeCompare(b[2], 'en'));
if (rows.length < 100) throw new Error(`only ${rows.length} filaments in ${from}`);

const html = readFileSync(page, 'utf8');
const block = /(<script type="application\/json" id="catalog">)[\s\S]*?(<\/script>)/;
if (!block.test(html)) throw new Error('no catalog block in the page');
const json = `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`.replaceAll('<', '\\u003c');
writeFileSync(page, html.replace(block, (_, a, b) => `${a}\n${json}\n${b}`));
console.log(`${rows.length} filaments`);
