import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Printer } from 'lucide-react';
import { Button } from '../../../components/Button.jsx';
import { Dialog } from '../../../components/overlays/Overlays.jsx';
import { Alert } from '../../../components/feedback/Feedback.jsx';
import { useSession } from '../../auth/SessionProvider.jsx';
import { requestReportFile } from './api.js';

export default function ReportActions({
  selected,
  params,
  locale,
  title,
  period,
}) {
  const { t } = useTranslation();
  const { logout, endRevokedSession, refresh } = useSession();
  const tr = (key) => t('analytics.' + key);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState('csv');
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState(null);
  const [print, setPrint] = useState(null);
  const [printReady, setPrintReady] = useState(false);
  const controller = useRef(null);
  const frame = useRef(null);
  const download = useRef(null);
  const timer = useRef(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      clearTimeout(timer.current);
      if (download.current) URL.revokeObjectURL(download.current);
    },
    [],
  );

  function toggle(visible) {
    setOpen(visible);
    if (!visible) {
      controller.current?.abort();
      controller.current = null;
      setPending(false);
      setPrint(null);
      setPrintReady(false);
      setProblem(null);
    }
  }

  async function generate(event) {
    event.preventDefault();
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setProblem(null);
    setPrint(null);
    setPrintReady(false);
    try {
      const file = await requestReportFile(
        format,
        { ...params, report: selected.id, locale },
        request.signal,
      );
      if (request.signal.aborted) return;
      if (format === 'print') {
        setPrint(file);
      } else {
        if (download.current) URL.revokeObjectURL(download.current);
        clearTimeout(timer.current);
        download.current = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = download.current;
        link.download = 'manito-' + selected.id + '.' + format;
        document.body.append(link);
        link.click();
        link.remove();
        timer.current = setTimeout(() => {
          if (download.current) URL.revokeObjectURL(download.current);
          download.current = null;
        }, 10_000);
        setOpen(false);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setProblem(error.code ?? 'REPORTING_EXPORT_GENERATION');
        if (error.status === 401 || error.code === 'REPORTING_DENIED')
          endRevokedSession?.();
        else if (error.code === 'REPORTING_EXPORT_DENIED') refresh?.();
      }
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setPending(false);
      }
    }
  }
  const requiresMfa = ['MFA_REQUIRED', 'REPORTING_EXPORT_DENIED'].includes(
    problem,
  );
  return (
    <Dialog
      title={tr('export')}
      description={tr('exportScope')}
      open={open}
      onOpenChange={toggle}
      trigger={
        <Button leadingIcon={<Download size={16} aria-hidden="true" />}>
          {tr('export')}
        </Button>
      }
    >
      <form onSubmit={generate} className="grid gap-4">
        <div className="rounded-md bg-light-teal p-3 text-dark-teal">
          <p className="font-semibold">{title}</p>
          <p>{period}</p>
          <p>{locale === 'fil' ? tr('filipino') : tr('english')}</p>
        </div>
        <label className="grid gap-1 font-semibold">
          {tr('format')}
          <select
            aria-label={tr('format')}
            value={format}
            onChange={(event) => setFormat(event.target.value)}
            disabled={pending}
            className="mh-input w-full"
          >
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
            <option value="print">{tr('printable')}</option>
          </select>
        </label>
        {problem && (
          <Alert
            variant="error"
            announce
            title={tr('exportError')}
            description={tr(
              requiresMfa
                ? 'freshMfa'
                : problem === 'REPORTING_EXPORT_LIMIT'
                  ? 'limit'
                  : 'retry',
            )}
            action={
              requiresMfa ? (
                <Button onClick={() => void logout().catch(() => {})}>
                  {t('session.signOut')}
                </Button>
              ) : undefined
            }
          />
        )}
        <div className="mh-inline">
          <Button type="submit" variant="primary" loading={pending}>
            {tr('prepare')}
          </Button>
          {print && (
            <Button
              disabled={!printReady}
              leadingIcon={<Printer size={16} aria-hidden="true" />}
              onClick={() => frame.current?.contentWindow?.print()}
            >
              {tr('print')}
            </Button>
          )}
        </div>
        {pending && <p role="status">{tr('generating')}</p>}
      </form>
      {print && (
        <iframe
          srcDoc={print}
          ref={frame}
          onLoad={() => setPrintReady(true)}
          className="mt-4 h-96 w-full rounded border border-border"
          sandbox="allow-same-origin allow-modals"
          title={tr('printable')}
        />
      )}
    </Dialog>
  );
}
