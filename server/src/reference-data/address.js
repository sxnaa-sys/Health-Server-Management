import { readFile } from 'node:fs/promises';
import {
  addressLocalities,
  catalogSchema,
} from '../auth/registration/validation.js';

let catalogPromise;
function loadCatalog() {
  catalogPromise ??= readFile(
    new URL('./psgc-2026-10-12.json', import.meta.url),
    'utf8',
  )
    .then((contents) => catalogSchema.parse(JSON.parse(contents)))
    .catch((error) => {
      catalogPromise = undefined;
      throw error;
    });
  return catalogPromise;
}

export async function addressLabels(address) {
  if (!address) return undefined;
  const catalog = await loadCatalog();
  const region = catalog.regions.find((entry) => entry.code === address.region);
  const province = region?.provinces.find(
    (entry) => entry.code === address.province,
  );
  const locality = addressLocalities(
    catalog,
    address.region,
    address.province,
  ).find((entry) => entry.code === address.municipality);
  const barangay = locality?.barangays.find(
    (entry) => entry.code === address.barangay,
  );
  const submunicipality = locality?.submunicipalities.find((group) =>
    group.barangays.some(({ code }) => code === address.barangay),
  );
  const nestedBarangay = submunicipality?.barangays.find(
    ({ code }) => code === address.barangay,
  );
  const barangayName = barangay?.name ?? nestedBarangay?.name;
  return {
    ...(region && { region: region.name }),
    ...(province && { province: province.name }),
    ...(locality && { municipality: locality.name }),
    ...(barangayName && {
      barangay: [barangayName, submunicipality?.name]
        .filter(Boolean)
        .join(' · '),
    }),
  };
}
