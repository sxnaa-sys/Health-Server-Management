function count(value) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid reporting count.');
  return value;
}

export function percentage(numerator, denominator) {
  count(numerator);
  count(denominator);
  if (numerator > denominator) throw new Error('Invalid reporting proportion.');
  return denominator === 0
    ? { availability: 'not_applicable', value: null, numerator, denominator }
    : {
        availability: 'available',
        value: Number(((numerator / denominator) * 100).toFixed(2)),
        numerator,
        denominator,
      };
}

// This helper is intentionally restricted to an approved, fixed partition.
// Withhold the whole partition if totals or other returned cells could disclose
// a small positive value. Never use it to authorize overlapping queries.
export function sensitivePartition(
  cells,
  { threshold = 5, fixedPartition = false } = {},
) {
  if (!Number.isSafeInteger(threshold) || threshold < 5)
    throw new Error('Invalid reporting threshold.');
  for (const cell of cells) count(cell.value);
  if (!fixedPartition)
    return { availability: 'unavailable', cells: [], total: null };
  if (cells.some(({ value }) => value > 0 && value < threshold))
    return {
      availability: 'suppressed',
      total: null,
      cells: cells.map(({ key }) => ({
        key,
        availability: 'suppressed',
        value: null,
      })),
    };
  return {
    availability: 'available',
    cells: cells.map(({ key, value }) => ({
      key,
      value,
      availability: 'available',
    })),
    total: count(cells.reduce((sum, cell) => sum + cell.value, 0)),
  };
}

export function normalizeSeries(buckets, rows, availability = 'available') {
  const values = new Map(rows.map(({ _id, value }) => [_id, count(value)]));
  return buckets.map((bucket) => ({
    ...bucket,
    availability,
    value: availability === 'available' ? (values.get(bucket.key) ?? 0) : null,
  }));
}
