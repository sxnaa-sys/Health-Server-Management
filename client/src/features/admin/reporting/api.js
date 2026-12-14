import { AuthError, patientAdminRead } from '../../auth/login-api.js';

export const reportingRoot = '/admin/reporting';

export function reportRead(selection, params, signal) {
  const routes = {
    registrations: 'patients/registrations',
    demographics: 'patients/demographics',
  };
  const query = new URLSearchParams({ ...selection.input, ...params });
  return patientAdminRead(
    reportingRoot +
      '/' +
      (routes[selection.route] ?? selection.route) +
      (query.size ? '?' + query : ''),
    signal,
  );
}

export async function requestReportFile(format, body, signal) {
  const types = { csv: 'text/csv', pdf: 'application/pdf', print: 'text/html' };
  if (!Object.hasOwn(types, format))
    throw new AuthError('REPORTING_EXPORT_GENERATION');
  const { csrfToken } = await patientAdminRead('/csrf', signal);
  const response = await fetch(
    '/api/auth' +
      reportingRoot +
      (format === 'print' ? '/print' : '/export/' + format),
    {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: {
        'X-CSRF-Token': csrfToken,
        'Content-Type': 'application/json',
        Accept: types[format],
      },
      body: JSON.stringify(body),
    },
  );
  const type = response.headers.get('Content-Type')?.split(';')[0];
  if (!response.ok || type !== types[format]) {
    const envelope =
      type === 'application/json' ? await response.json() : undefined;
    throw new AuthError(
      envelope?.error?.code ?? 'REPORTING_EXPORT_GENERATION',
      response.status,
    );
  }
  if (format === 'print') return response.text();
  return response.blob();
}
