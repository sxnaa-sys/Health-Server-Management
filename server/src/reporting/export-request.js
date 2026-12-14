const path =
  /^\/api\/auth\/admin\/reporting\/(?:export\/(?:csv|pdf)|print)\/?$/i;

// Export bodies accept only scalar fields. Inspect member names before parsing
// so the ordinary JSON decoder cannot silently collapse repeated names.
export function inspectExportBody(req, _res, buffer, encoding) {
  if (req.method !== 'POST' || !path.test(req.originalUrl.split('?')[0]))
    return;
  const names = new Set();
  for (const match of buffer
    .toString(encoding)
    .matchAll(/"(?:[^"\\]|\\[\s\S])*"(\s*:)?/gu)) {
    if (!match[1]) continue;
    let name;
    try {
      name = JSON.parse(match[0].slice(0, match[0].lastIndexOf(':')).trimEnd());
    } catch {
      return; // Express supplies the usual malformed JSON response.
    }
    if (names.has(name)) {
      req.hasDuplicateReportFields = true;
      return;
    }
    names.add(name);
  }
}
