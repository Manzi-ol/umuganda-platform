import { readFileSync } from 'node:fs';

/**
 * Reference geography, read from the same NISR-derived JSON the client bundles.
 *
 * The server uses it for everything the client must not be trusted to decide
 * alone:
 *  - which villages exist, so an officer's allow-list cannot name a phantom;
 *  - which sector, cell, district and province each village belongs to, so a
 *    fine, announcement or officer scope cannot claim a different place from
 *    the record it describes;
 *  - the audience of a sector- or cell-wide announcement.
 *
 * Names repeat across Rwanda (Kigarama is both a sector and a cell in two
 * districts, for example), so every lookup here is by NISR id.
 */
const DATA = JSON.parse(
  readFileSync(new URL('../app/src/db/geography.json', import.meta.url), 'utf8'),
);

export const GEOGRAPHY = DATA;
export const PROVINCES = DATA.provinces;
const PROVINCE_BY_ID = new Map(PROVINCES.map((entry) => [entry.id, entry]));
const PROVINCE_NAME = new Map(PROVINCES.map((entry) => [entry.id, entry.name]));

export const DISTRICTS = DATA.districts.map((entry) => ({
  ...entry,
  province: PROVINCE_NAME.get(entry.provinceId) ?? '',
}));
const DISTRICT_BY_ID = new Map(DISTRICTS.map((entry) => [entry.id, entry]));

export const SECTORS = DATA.sectors.map((entry) => {
  const district = DISTRICT_BY_ID.get(entry.districtId);
  return {
    ...entry,
    district: district?.name ?? '',
    provinceId: district?.provinceId ?? '',
    province: district?.province ?? '',
  };
});
const SECTOR_BY_ID = new Map(SECTORS.map((entry) => [entry.id, entry]));

export const CELLS = DATA.cells.map((entry) => {
  const sector = SECTOR_BY_ID.get(entry.sectorId);
  return {
    ...entry,
    sector: sector?.name ?? '',
    districtId: sector?.districtId ?? '',
    district: sector?.district ?? '',
    provinceId: sector?.provinceId ?? '',
    province: sector?.province ?? '',
  };
});
const CELL_BY_ID = new Map(CELLS.map((entry) => [entry.id, entry]));

export const VILLAGES = DATA.villages.map((entry) => {
  const cell = CELL_BY_ID.get(entry.cellId);
  return {
    id: entry.id,
    name: entry.name,
    cellId: entry.cellId,
    cell: cell?.name ?? '',
    sectorId: cell?.sectorId ?? '',
    sector: cell?.sector ?? '',
    districtId: cell?.districtId ?? '',
    district: cell?.district ?? '',
    provinceId: cell?.provinceId ?? '',
    province: cell?.province ?? '',
  };
});
const VILLAGE_BY_ID = new Map(VILLAGES.map((entry) => [entry.id, entry]));

const VILLAGES_BY_SECTOR = new Map();
const VILLAGES_BY_CELL = new Map();
for (const village of VILLAGES) {
  if (!VILLAGES_BY_SECTOR.has(village.sectorId)) VILLAGES_BY_SECTOR.set(village.sectorId, []);
  VILLAGES_BY_SECTOR.get(village.sectorId).push(village);
  if (!VILLAGES_BY_CELL.has(village.cellId)) VILLAGES_BY_CELL.set(village.cellId, []);
  VILLAGES_BY_CELL.get(village.cellId).push(village);
}

export function provinceMeta(id) {
  return PROVINCE_BY_ID.get(id) ?? null;
}

export function districtMeta(id) {
  return DISTRICT_BY_ID.get(id) ?? null;
}

export function sectorMeta(id) {
  return SECTOR_BY_ID.get(id) ?? null;
}

export function cellMeta(id) {
  return CELL_BY_ID.get(id) ?? null;
}

export function villageMeta(id) {
  return VILLAGE_BY_ID.get(id) ?? null;
}

export function sectorNames() {
  return SECTORS.map((sector) => sector.name);
}

export function cellsOf(sectorId) {
  return CELLS.filter((cell) => cell.sectorId === sectorId);
}

export function villagesIn(sectorId, cellId = null) {
  if (cellId !== null && cellId !== undefined) {
    return (VILLAGES_BY_CELL.get(cellId) ?? []).filter((village) => village.sectorId === sectorId);
  }
  return [...(VILLAGES_BY_SECTOR.get(sectorId) ?? [])];
}

/** Human label for a village, disambiguated across the whole country. */
export function villageLabel(id) {
  const village = VILLAGE_BY_ID.get(id);
  if (!village) return id;
  return `${village.name} · ${village.cell} · ${village.sector} · ${village.district}`;
}

/** True when `sectorId` names a real sector and `cellId` belongs to it. */
export function isValidTarget(sectorId, cellId = null) {
  const sector = SECTOR_BY_ID.get(String(sectorId ?? ''));
  if (!sector) return false;
  if (cellId === null || cellId === undefined) return true;
  const cell = CELL_BY_ID.get(String(cellId));
  return Boolean(cell && cell.sectorId === sector.id);
}

/** The full village audience of a sector- or cell-wide message. */
export function targetVillageIds(sectorId, cellId = null) {
  if (!isValidTarget(sectorId, cellId)) return [];
  return villagesIn(sectorId, cellId).map((village) => village.id);
}

/** The sectors and cells covered by an officer's village allow-list. */
export function scopeOf(villages) {
  const sectors = new Set();
  const cells = new Set();
  for (const id of villages ?? []) {
    const meta = VILLAGE_BY_ID.get(id);
    if (!meta) continue;
    sectors.add(meta.sectorId);
    cells.add(`${meta.sectorId}\u0000${meta.cellId}`);
  }
  return { sectors: [...sectors].sort(), cells };
}

/** Public, cacheable description of the reference geography. */
export function publicGeography() {
  return {
    source: DATA.source,
    counts: DATA.source.counts,
    provinces: DATA.provinces,
    districts: DATA.districts,
    sectors: DATA.sectors,
    cells: DATA.cells,
    villages: DATA.villages,
  };
}
