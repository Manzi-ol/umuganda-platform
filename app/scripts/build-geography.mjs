#!/usr/bin/env node
/**
 * Build the bundled reference geography from NISR's authoritative open data.
 *
 * Source: National Institute of Statistics of Rwanda (NISR), "Village Boundary
 * 2022 (Open Data)", FeatureServer layer 3:
 *   https://gis-server.statistics.gov.rw/server/rest/services/Hosted/Village_Boundary_2022/FeatureServer/3
 *
 * The layer is the NISR 2022 census-mapping village boundary set: every record
 * carries the village, cell, sector, district and province names and the
 * official NISR hierarchical ids. We keep the ids as keys and the names as
 * published, with one documented spelling correction (`Estern` -> `Eastern`).
 *
 * The output is `src/db/geography.json`, read by both the client and the server
 * so a village id cannot mean two different places.
 *
 *   node scripts/build-geography.mjs [--out path]
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_URL =
  'https://gis-server.statistics.gov.rw/server/rest/services/Hosted/Village_Boundary_2022/FeatureServer/3/query';
const FIELDS =
  'province,province_id,district,district_id,sector,sector_id,cell,cell_id,village,village_id';
const PAGE = 2000;

const here = dirname(fileURLToPath(import.meta.url));
const outFlag = process.argv.indexOf('--out');
const outPath =
  outFlag !== -1 && process.argv[outFlag + 1]
    ? resolve(process.argv[outFlag + 1])
    : resolve(here, '../src/db/geography.json');

// The government service publishes the standard English province name with a
// typo in this layer. Correct the display name and record that in `source`.
const PROVINCE_NAME_FIXES = new Map([['Estern Province', 'Eastern Province']]);

const provinceName = (raw) => PROVINCE_NAME_FIXES.get(raw) ?? raw;

async function fetchAll() {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const query = new URLSearchParams({
      where: '1=1',
      outFields: FIELDS,
      returnGeometry: 'false',
      orderByFields: 'village_id',
      resultOffset: String(offset),
      resultRecordCount: String(PAGE),
      f: 'json',
    });
    const res = await fetch(`${SOURCE_URL}?${query}`);
    if (!res.ok) throw new Error(`NISR geography request failed: HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`NISR geography error: ${JSON.stringify(body.error)}`);
    const batch = (body.features ?? []).map((feature) => feature.attributes);
    rows.push(...batch);
    if (!batch.length || !body.exceededTransferLimit) break;
  }
  return rows;
}

function clean(value, field, row) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`Missing ${field} in NISR row ${JSON.stringify(row)}`);
  return text;
}

function build(rows) {
  const provinces = new Map();
  const districts = new Map();
  const sectors = new Map();
  const cells = new Map();
  const villages = new Map();

  for (const row of rows) {
    const provinceId = clean(row.province_id, 'province_id', row);
    const districtId = clean(row.district_id, 'district_id', row);
    const sectorId = clean(row.sector_id, 'sector_id', row);
    const cellId = clean(row.cell_id, 'cell_id', row);
    const villageId = clean(row.village_id, 'village_id', row);

    const pName = provinceName(clean(row.province, 'province', row));
    const dName = clean(row.district, 'district', row);
    const sName = clean(row.sector, 'sector', row);
    const cName = clean(row.cell, 'cell', row);
    const vName = clean(row.village, 'village', row);

    const put = (map, id, value, label) => {
      const existing = map.get(id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(value)) {
        throw new Error(`Conflicting ${label} ${id}: ${JSON.stringify(existing)} vs ${JSON.stringify(value)}`);
      }
      map.set(id, value);
    };

    put(provinces, provinceId, { id: provinceId, name: pName }, 'province');
    put(districts, districtId, { id: districtId, name: dName, provinceId }, 'district');
    put(sectors, sectorId, { id: sectorId, name: sName, districtId }, 'sector');
    put(cells, cellId, { id: cellId, name: cName, sectorId }, 'cell');
    put(villages, villageId, { id: `vil_${villageId}`, name: vName, cellId }, 'village');
  }

  // Referential integrity: every parent must exist. The ids are hierarchical
  // codes, so this also catches a malformed page from the service.
  for (const d of districts.values()) {
    if (!provinces.has(d.provinceId)) throw new Error(`District ${d.id} has no province ${d.provinceId}`);
  }
  for (const s of sectors.values()) {
    if (!districts.has(s.districtId)) throw new Error(`Sector ${s.id} has no district ${s.districtId}`);
  }
  for (const c of cells.values()) {
    if (!sectors.has(c.sectorId)) throw new Error(`Cell ${c.id} has no sector ${c.sectorId}`);
  }
  for (const v of villages.values()) {
    if (!cells.has(v.cellId)) throw new Error(`Village ${v.id} has no cell ${v.cellId}`);
  }

  const byId = (a, b) => a.id.localeCompare(b.id);
  return {
    source: {
      name: 'National Institute of Statistics of Rwanda (NISR) — Village Boundary 2022 (Open Data)',
      url: 'https://gis-server.statistics.gov.rw/server/rest/services/Hosted/Village_Boundary_2022/FeatureServer/3',
      description:
        'NISR 2022 census-mapping village boundaries under the administrative structure in force since 2006.',
      retrieved: new Date().toISOString().slice(0, 10),
      notes: [
        'Provinces, districts, sectors, cells and villages are keyed by the NISR hierarchical ids.',
        'The layer contains 14,823 mapped village records; NISR and MINALOC put the gazetted total at 14,837 villages.',
        'Source attribute “Estern Province” is normalised to “Eastern Province”.',
      ],
      csv: false,
      counts: {
        provinces: provinces.size,
        districts: districts.size,
        sectors: sectors.size,
        cells: cells.size,
        villages: villages.size,
      },
    },
    provinces: [...provinces.values()].sort(byId),
    districts: [...districts.values()].sort(byId),
    sectors: [...sectors.values()].sort(byId),
    cells: [...cells.values()].sort(byId),
    villages: [...villages.values()].sort(byId),
  };
}

const rows = await fetchAll();
if (rows.length < 14000) throw new Error(`Only ${rows.length} villages returned; refusing a partial file`);
const data = build(rows);
writeFileSync(outPath, `${JSON.stringify(data)}\n`, 'utf8');
console.log(`Wrote ${outPath}`);
console.log(JSON.stringify(data.source.counts));
