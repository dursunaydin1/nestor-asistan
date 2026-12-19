// Usage: node scripts/import-regions/from-turkiye-api.ts <datasets-folder> <output.csv>
// Reads provinces/districts/neighborhoods/villages.json of a TurkiyeAPI checkout (see README.md).
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { turkiyeApiToCsv, type TurkiyeApiData } from './turkiyeApi.ts';

const [folder, output] = process.argv.slice(2);
if (!folder || !output) {
  console.error('Kullanım: node scripts/import-regions/from-turkiye-api.ts <datasets> <çıktı.csv>');
  process.exit(1);
}

const read = async (name: string): Promise<unknown> =>
  JSON.parse(await readFile(join(folder, `${name}.json`), 'utf8'));

const data = {
  provinces: await read('provinces'),
  districts: await read('districts'),
  neighborhoods: await read('neighborhoods'),
  villages: await read('villages'),
} as TurkiyeApiData;

await writeFile(output, turkiyeApiToCsv(data));
console.warn(`${output} yazıldı`);
