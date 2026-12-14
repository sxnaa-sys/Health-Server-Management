import { useSearchParams } from 'react-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { guardianRead, guardianWrite } from '../auth/login-api.js';

const base = '/admin/guardian-relationships';
const statuses = ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REVOKED'];
const reasons = [
  'INSUFFICIENT_VERIFICATION',
  'REQUEST_WITHDRAWN',
  'AUTHORITY_CHANGED',
];

export function GuardianReview({ passwordOnly }) {
  const { t, i18n } = useTranslation();
  const copy = (key, options) => t('guardianAccess.' + key, options);
  const [params] = useSearchParams();
  const selected = params.get('relationship');
  const [filter, setFilter] = useState({});
  const [view, setView] = useState();
  const [details, setDetails] = useState();
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reload = useCallback(async () => {
    try {
      setView(await guardianRead(base, filter));
    } catch (failure) {
      setView(undefined);
      setError(failure.status === 403 ? 'disabled' : 'loadFailed');
    }
  }, [filter]);
  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!selected || !/^[a-f0-9]{24}$/i.test(selected)) return;
    let active = true;
    guardianRead(base + '/' + selected).then(
      (row) => {
        if (active) setDetails(row);
      },
      () => {
        if (active) setError('loadFailed');
      },
    );
    return () => {
      active = false;
    };
  }, [selected]);

  async function open(row) {
    try {
      setError('');
      setDetails(await guardianRead(base + '/' + row.id));
    } catch {
      setError('loadFailed');
    }
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = form.elements.namedItem('currentPassword');
    if (password) password.value = '';
    setBusy(true);
    setError('');
    try {
      const body = {
        confirmed: true,
        ...(passwordOnly && { currentPassword: values.get('currentPassword') }),
        ...(action === 'approve'
          ? {
              verificationConfirmed: true,
              approvedScopes: values.getAll('approved'),
            }
          : { reason: values.get('reason') }),
      };
      setDetails(
        await guardianWrite(base + '/' + details.id + '/' + action, body),
      );
      setAction('');
      setNotice('reviewSaved');
      await reload();
    } catch (failure) {
      setError(
        {
          MFA_REQUIRED: 'staffAuth.reauthenticate',
          REAUTHENTICATION_FAILED: 'staffAuth.live.passwordFailed',
        }[failure.code] ?? 'guardianAccess.transitionFailed',
      );
    } finally {
      setBusy(false);
    }
  }
  const date = new Intl.DateTimeFormat(
    i18n.resolvedLanguage === 'fil' ? 'fil-PH' : 'en-PH',
    { dateStyle: 'medium', timeZone: 'Asia/Manila' },
  );

  return (
    <div className="admin-stack">
      <SectionCard title={copy('reviewTitle')} description={copy('reviewHelp')}>
        <div className="mh-stack">
          {view && (
            <p role="status">{copy('pendingCount', { count: view.pending })}</p>
          )}
          <form
            className="mh-inline items-end"
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              setDetails(undefined);
              setFilter(
                Object.fromEntries(
                  [...new FormData(event.currentTarget)].filter(
                    ([, value]) => value,
                  ),
                ),
              );
            }}
          >
            <label className="mh-field">
              {t('staffAuth.search')}
              <input
                className="mh-control mh-select"
                name="search"
                maxLength={100}
              />
            </label>
            <label className="mh-field">
              {t('staffAuth.accountStatus')}
              <select className="mh-control mh-select" name="status">
                <option value="">{t('staffAuth.all')}</option>
                {statuses.map((status) => (
                  <option value={status} key={status}>
                    {copy('status.' + status)}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit">{t('staffAuth.search')}</Button>
          </form>
          {!view && !error && <p role="status">{t('ui.loading')}</p>}
          {view?.rows.length === 0 && <p>{copy('empty')}</p>}
          {view && (
            <ul className="divide-y divide-border">
              {view.rows.map((row) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                  key={row.id}
                >
                  <div>
                    <strong>
                      {row.guardianName} ·{' '}
                      {row.dependentName ?? copy('identityReview')}
                    </strong>
                    <p>
                      {copy('relation.' + row.relationshipType)} ·{' '}
                      {copy('status.' + row.status)} ·{' '}
                      {date.format(new Date(row.requestedAt))}
                    </p>
                    <p className="text-small text-muted">
                      {row.requestedScopes
                        .map((scope) => copy('scope.' + scope))
                        .join(' · ')}
                    </p>
                  </div>
                  <Button onClick={() => void open(row)}>
                    {copy('details')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {view?.rows.length === 25 && (
            <Button
              onClick={() =>
                setFilter({ ...filter, before: view.rows.at(-1).id })
              }
            >
              {t('staffAuth.nextPage')}
            </Button>
          )}
          {notice && <p role="status">{copy(notice)}</p>}
          {error && !action && (
            <p role="alert">
              {t(error.includes('.') ? error : 'guardianAccess.' + error)}
            </p>
          )}
        </div>
      </SectionCard>
      {details && (
        <SectionCard
          title={copy('details')}
          description={copy('status.' + details.status)}
        >
          <dl className="patient-facts">
            <div>
              <dt>{copy('guardian')}</dt>
              <dd>{details.guardianName}</dd>
            </div>
            <div>
              <dt>{copy('dependent')}</dt>
              <dd>{details.dependentName ?? copy('identityReview')}</dd>
              {details.dependentBirthDate && (
                <dd className="text-small text-muted">
                  {copy('dateOfBirth')} ·{' '}
                  {date.format(new Date(details.dependentBirthDate))}
                </dd>
              )}
            </div>
            <div>
              <dt>{copy('relationship')}</dt>
              <dd>{copy('relation.' + details.relationshipType)}</dd>
            </div>
            <div>
              <dt>{copy('requested')}</dt>
              <dd>
                {details.requestedScopes
                  .map((scope) => copy('scope.' + scope))
                  .join(' · ')}
              </dd>
            </div>
            {details.approvedScopes.length > 0 && (
              <div>
                <dt>{copy('approved')}</dt>
                <dd>
                  {details.approvedScopes
                    .map((scope) => copy('scope.' + scope))
                    .join(' · ')}
                </dd>
              </div>
            )}
            {details.reviewReason && (
              <div>
                <dt>{copy('reason')}</dt>
                <dd>{copy('reasonCode.' + details.reviewReason)}</dd>
              </div>
            )}
            {details.revocationReason && (
              <div>
                <dt>{copy('reason')}</dt>
                <dd>{copy('reasonCode.' + details.revocationReason)}</dd>
              </div>
            )}
          </dl>
          {details.identityReviewRequired && (
            <p className="patient-note">{copy('identityReviewHelp')}</p>
          )}
          {details.reviewRequired && (
            <p className="patient-note">{copy('adultReview')}</p>
          )}
          <div className="mh-inline mt-3">
            {details.status === 'PENDING_REVIEW' &&
              !details.reviewRequired &&
              !details.identityReviewRequired && (
                <Button
                  onClick={() => {
                    setError('');
                    setAction('approve');
                  }}
                >
                  {copy('approve')}
                </Button>
              )}
            {details.status === 'PENDING_REVIEW' && (
              <Button
                onClick={() => {
                  setError('');
                  setAction('reject');
                }}
              >
                {copy('reject')}
              </Button>
            )}
            {details.status === 'APPROVED' && (
              <Button
                onClick={() => {
                  setError('');
                  setAction('revoke');
                }}
              >
                {copy('revoke')}
              </Button>
            )}
          </div>
        </SectionCard>
      )}
      {action && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setAction('');
          }}
          title={copy(action)}
          description={copy('reviewHelp')}
        >
          <form className="mh-stack" onSubmit={submit}>
            {action === 'approve' ? (
              <>
                <fieldset className="mh-form-section">
                  <legend>{copy('approved')}</legend>
                  {details.requestedScopes.map((scope) => (
                    <label className="flex gap-2" key={scope}>
                      <input
                        type="checkbox"
                        name="approved"
                        value={scope}
                        defaultChecked={scope === 'ADMINISTRATIVE_PROFILE'}
                      />
                      {copy('scope.' + scope)}
                    </label>
                  ))}
                </fieldset>
                <label className="flex gap-2">
                  <input type="checkbox" required />
                  {copy('verification')}
                </label>
              </>
            ) : (
              <label className="mh-field">
                {copy('reason')}
                <select
                  className="mh-control mh-select"
                  name="reason"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    {copy('chooseReason')}
                  </option>
                  {reasons.map((reason) => (
                    <option value={reason} key={reason}>
                      {copy('reasonCode.' + reason)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex gap-2">
              <input type="checkbox" required />
              {copy('confirm')}
            </label>
            {passwordOnly && (
              <PasswordInput
                name="currentPassword"
                label={t('staffAuth.live.currentPassword')}
                required
              />
            )}
            {error && (
              <p role="alert">
                {t(error.includes('.') ? error : 'guardianAccess.' + error)}
              </p>
            )}
            <div className="mh-inline">
              <Button type="submit" variant="primary" loading={busy}>
                {t('staffAuth.save')}
              </Button>
              <Button onClick={() => setAction('')} disabled={busy}>
                {t('staffAuth.cancel')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
