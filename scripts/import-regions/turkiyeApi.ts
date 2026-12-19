// Turns the TurkiyeAPI dataset (github.com/ubeydeozdmr/turkiye-api, MIT; data from TÜİK MEDAS
// and PTT) into the importer's CSV. Villages share the neighbourhood id space in the source, so
// they move to their own range and carry "Köyü" in the name, which also tells apart a village
// and a neighbourhood of the same name in one district.
import { csvColumns } from './regions.ts';

export const villageIdOffset = 1_000_000;

type Province = { id: number; name: string };
type District = { id: number; name: string; provinceId: number };
type Place = { id: number; name: string; provinceId: number; districtId: number };

export type TurkiyeApiData = {
  provinces: Province[];
  districts: District[];
  neighborhoods: Place[];
  villages: Place[];
};

// The source title-cases Ottoman compounds as "Kuva-İ Milliye"; the suffix is lower case
export function fixName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/-İ(?= )/g, '-i')
    .replace(/-I(?= )/g, '-ı');
}

function csvField(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function turkiyeApiToCsv(data: TurkiyeApiData): string {
  const provinces = new Map(data.provinces.map((p) => [p.id, p]));
  const districts = new Map(data.districts.map((d) => [d.id, d]));
  const places = [
    ...data.neighborhoods.map((n) => ({ ...n, code: n.id, label: fixName(n.name) })),
    ...data.villages.map((v) => ({
      ...v,
      code: v.id + villageIdOffset,
      label: `${fixName(v.name)} Köyü`,
    })),
  ].sort((a, b) => a.code - b.code);

  const lines = [csvColumns.join(',')];
  for (const place of places) {
    const district = districts.get(place.districtId);
    const province = provinces.get(place.provinceId);
    if (!district || !province || district.provinceId !== province.id) {
      throw new Error(`${place.label} (${place.id}): ilçe veya il kaynakta yok ya da uyuşmuyor`);
    }
    lines.push(
      [
        province.id,
        fixName(province.name),
        district.id,
        fixName(district.name),
        place.code,
        place.label,
      ]
        .map(csvField)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
