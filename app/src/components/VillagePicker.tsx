import { useEffect, useMemo, useState } from 'react';
import {
  cellById,
  districtById,
  provinceById,
  scopeCells,
  scopeDistricts,
  scopeProvinces,
  scopeSectors,
  sectorById,
  villageById,
  villagesIn,
  type GeoVillage,
} from '../db/geography';
import { useT } from '../lib/i18n';

/**
 * Province → district → sector → cell → village, limited to the officer's scope.
 *
 * One picker serves session planning, roster import, feed publishing, public
 * notices and officer provisioning so they cannot disagree about which places
 * exist. `villages === null` means national scope; otherwise only provinces,
 * districts, sectors, cells and villages that contain one of the allowed
 * village ids are offered. Keys are NISR ids because names repeat nationwide.
 */
export function VillagePicker({
  villages,
  value,
  onChange,
  required = true,
}: {
  villages: string[] | null;
  value: string;
  onChange: (villageId: string) => void;
  required?: boolean;
}) {
  const t = useT();
  const selected = value ? villageById(value) : undefined;
  const allowed = useMemo(
    () => (villages === null ? null : new Set(villages)),
    [villages],
  );

  const provinces = useMemo(
    () =>
      scopeProvinces(villages)
        .map((id) => provinceById(id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [villages],
  );

  const defaultCell = (sectorId: string): string => {
    const cells = scopeCells(villages, sectorId);
    return cells.length === 1 ? cells[0] : '';
  };

  const initialProvince = selected?.provinceId ?? provinces[0]?.id ?? '';
  const initialDistrict = selected?.districtId ?? scopeDistricts(villages, initialProvince)[0] ?? '';
  const initialSector = selected?.sectorId ?? scopeSectors(villages, initialDistrict)[0] ?? '';
  const initialCell = selected?.cellId ?? (initialSector ? defaultCell(initialSector) : '');

  const [province, setProvince] = useState(initialProvince);
  const [district, setDistrict] = useState(initialDistrict);
  const [sector, setSector] = useState(initialSector);
  const [cell, setCell] = useState(initialCell);

  // A value set elsewhere (or a feed row clicked) must move every picker.
  useEffect(() => {
    const current = value ? villageById(value) : undefined;
    if (!current) return;
    setProvince(current.provinceId);
    setDistrict(current.districtId);
    setSector(current.sectorId);
    setCell(current.cellId);
  }, [value]);

  // Keep the hierarchy valid when the allowed scope changes (for example when
  // an administrator switches the role being provisioned).
  useEffect(() => {
    if (!province && provinces[0]) setProvince(provinces[0].id);
  }, [province, provinces]);

  const districts = useMemo(
    () =>
      scopeDistricts(villages, province)
        .map((id) => districtById(id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [villages, province],
  );
  const sectors = useMemo(
    () =>
      scopeSectors(villages, district)
        .map((id) => sectorById(id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [villages, district],
  );
  const cells = useMemo(
    () =>
      scopeCells(villages, sector)
        .map((id) => cellById(id))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [villages, sector],
  );

  const options = useMemo(() => {
    if (!sector || !cell) return [];
    return villagesIn(sector, cell).filter((village) => !allowed || allowed.has(village.id));
  }, [sector, cell, allowed]);

  function chooseProvince(next: string) {
    const nextDistrict = scopeDistricts(villages, next)[0] ?? '';
    const nextSector = scopeSectors(villages, nextDistrict)[0] ?? '';
    setProvince(next);
    setDistrict(nextDistrict);
    setSector(nextSector);
    setCell(nextSector ? defaultCell(nextSector) : '');
    onChange('');
  }

  function chooseDistrict(next: string) {
    const nextSector = scopeSectors(villages, next)[0] ?? '';
    setDistrict(next);
    setSector(nextSector);
    setCell(nextSector ? defaultCell(nextSector) : '');
    onChange('');
  }

  function chooseSector(next: string) {
    setSector(next);
    setCell(defaultCell(next));
    onChange('');
  }

  function chooseCell(next: string) {
    setCell(next);
    onChange('');
  }

  return (
    <div className="village-picker">
      <label className="field">
        <span className="field-label">{t('Province')}</span>
        <select
          className="input"
          value={province}
          disabled={provinces.length === 0}
          onChange={(event) => chooseProvince(event.target.value)}
        >
          {provinces.length === 0 && <option value="">{t('No province in scope')}</option>}
          {provinces.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">{t('District')}</span>
        <select
          className="input"
          value={district}
          disabled={districts.length === 0}
          onChange={(event) => chooseDistrict(event.target.value)}
        >
          {districts.length === 0 && <option value="">{t('No district in scope')}</option>}
          {districts.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">{t('Sector')}</span>
        <select
          className="input"
          value={sector}
          disabled={sectors.length === 0}
          onChange={(event) => chooseSector(event.target.value)}
        >
          {sectors.length === 0 && <option value="">{t('No sector in scope')}</option>}
          {sectors.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">{t('Cell')}</span>
        <select
          className="input"
          value={cell}
          disabled={cells.length === 0}
          onChange={(event) => chooseCell(event.target.value)}
        >
          <option value="">{t('Choose a cell')}</option>
          {cells.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">{t('Village')}</span>
        <select
          className="input"
          value={value}
          required={required}
          disabled={!cell}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{t('Choose a village')}</option>
          {options.map((village: GeoVillage) => (
            <option key={village.id} value={village.id}>
              {village.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
