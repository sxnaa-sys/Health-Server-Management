export function normalizePhilippineMobile(value) {
  if (typeof value !== 'string' || !/^[+0-9\s-]+$/.test(value)) return null;
  const match = /^(?:\+?63|0)?(9\d{9})$/.exec(value.replace(/[\s-]/g, ''));
  return match ? `+63${match[1]}` : null;
}
