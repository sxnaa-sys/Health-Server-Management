import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { Badge } from '../../components/data-display/Identity.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';
import { invitationWrite, listInvitations } from './login-api.js';

const fields = [
  'username',
  'firstName',
  'lastName',
  'middleName',
  'suffix',
  'email',
  'mobileNumber',
];

export function DoctorInvitations({ localPasswordOnly }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useSearchParams();
  const [items, setItems] = useState();
  const [link, setLink] = useState();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState();
  const [regenerating, setRegenerating] = useState();
  const adding = query.get('action') === 'add';
  const copy = (key, options) => t('staffAuth.live.' + key, options);
  const [revision, reload] = useState(0);
  const [listFailed, setListFailed] = useState(false);
  const language = i18n.resolvedLanguage === 'fil' ? 'fil' : 'en';

  function refresh() {
    setItems(undefined);
    setListFailed(false);
    reload((value) => value + 1);
  }

  useEffect(() => {
    let active = true;
    listInvitations().then(
      (result) => {
        if (active) setItems(result);
      },
      () => {
        if (active) setListFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [revision]);

  async function submit(event, path, values) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      ...values,
      ...Object.fromEntries(
        [...data.entries()].filter(([, value]) => value !== ''),
      ),
    };
    const password = form.elements.namedItem('currentPassword');
    if (password) password.value = '';
    setBusy(true);
    setError('');
    setNotice('');
    setLink(undefined);
    try {
      const result = await invitationWrite(path, body);
      if (result?.simulation) setLink({ id: result.id, value: result.link });
      if (path === '/revoke') {
        setRevoking(undefined);
        setNotice('revoked');
      } else if (path === '/regenerate') {
        setRegenerating(undefined);
        setNotice('linkRegenerated');
      } else {
        form.reset();
        setQuery({}, { replace: true });
        setNotice('invitationCreated');
      }
      refresh();
    } catch (failure) {
      const key = {
        MFA_REQUIRED: 'staffAuth.reauthenticate',
        REAUTHENTICATION_FAILED: 'staffAuth.live.passwordFailed',
        INVITATION_UNAVAILABLE: 'staffAuth.live.invitationFailed',
        INVITATION_REGENERATION_LIMIT:
          'staffAuth.live.invitationRegenerationLimit',
      }[failure.code];
      if (path) refresh();
      setError(key ?? 'staffAuth.error');
      setRegenerating(undefined);
      setRevoking(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!link?.value) return;
    try {
      await navigator.clipboard.writeText(link.value);
      setNotice('copied');
    } catch {
      setNotice('copyManually');
    }
  }

  return (
    <>
      <SectionCard
        title={t('staffAuth.invitations')}
        actions={
          items &&
          !adding && (
            <Button
              variant="primary"
              onClick={() => setQuery({ action: 'add' })}
            >
              {copy('addDoctor')}
            </Button>
          )
        }
      >
        <div className="space-y-4">
          <p className="text-muted">{t('staffAuth.simulation')}</p>
          <p className="text-small text-muted">{copy('linkMfaRequirement')}</p>
          {adding && items && (
            <form
              className="mh-form-section"
              onSubmit={(event) => void submit(event, '', {})}
            >
              <fieldset className="mh-grid">
                {fields.map((field) => (
                  <label key={field} className="mh-field">
                    {field === 'username'
                      ? copy('username')
                      : t('staffAuth.' + field)}
                    <input
                      className="mh-control mh-select"
                      name={field}
                      type={
                        field === 'email'
                          ? 'email'
                          : field === 'mobileNumber'
                            ? 'tel'
                            : 'text'
                      }
                      minLength={field === 'username' ? 4 : undefined}
                      maxLength={field === 'username' ? 32 : undefined}
                      required={['username', 'firstName', 'lastName'].includes(
                        field,
                      )}
                      autoComplete="off"
                    />
                  </label>
                ))}
              </fieldset>
              <div className="mh-inline">
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={busy}
                  type="submit"
                >
                  {t('staffAuth.create')}
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => setQuery({}, { replace: true })}
                >
                  {t('staffAuth.cancel')}
                </Button>
              </div>
            </form>
          )}

          {link && (
            <div
              className="admin-invitation-link mh-stack"
              role="region"
              aria-label={t('staffAuth.invitations')}
            >
              <p className="font-semibold">{copy('newLink')}</p>
              <p className="text-small text-muted">
                {copy('linkOneTimeNotice')}
              </p>
              <label className="mh-field">
                {copy('newLink')}
                <input
                  className="mh-control mh-select"
                  readOnly
                  autoComplete="off"
                  value={link.value}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
              <div className="mh-inline">
                <Button onClick={() => void copyLink()}>
                  {t('staffAuth.copyLink')}
                </Button>
                <Button
                  onClick={() => {
                    setLink(undefined);
                    setNotice('');
                  }}
                >
                  {copy('hideLink')}
                </Button>
              </div>
            </div>
          )}

          {notice && <p role="status">{copy(notice)}</p>}
          {listFailed ? (
            <div role="alert" className="mh-stack">
              <p>{copy('listFailed')}</p>
              <Button onClick={refresh}>{copy('retryList')}</Button>
            </div>
          ) : (
            !items && <p role="status">{t('ui.loading')}</p>
          )}
          {error && <p role="alert">{t(error)}</p>}
          {items?.length === 0 && <p>{copy('noInvitations')}</p>}
          {items?.length > 0 && (
            <ul className="admin-invitation-list">
              {items.map((item) => {
                const status = item.status;
                const statusTone =
                  status === 'INVITED'
                    ? 'warning'
                    : status === 'ACCEPTED'
                      ? 'success'
                      : status === 'EXPIRED'
                        ? 'error'
                        : 'neutral';
                const canManageLink = item.canRegenerate === true;
                const createdAt = formatOperationalDate(
                  new Date(item.createdAt),
                  language,
                );
                const expiresAt = formatOperationalDate(
                  new Date(item.expiresAt),
                  language,
                );
                return (
                  <li className="admin-invitation-row" key={item._id}>
                    <div className="admin-invitation-identity">
                      <strong>
                        {item.input.firstName} {item.input.lastName}
                      </strong>
                      <span className="text-small text-muted">
                        {item.input.username}
                      </span>
                      <Badge variant={statusTone}>
                        {t('staffAuth.status.' + status)}
                      </Badge>
                    </div>
                    <dl className="admin-invitation-dates">
                      <div>
                        <dt>{copy('createdAt')}</dt>
                        <dd>
                          <time dateTime={item.createdAt}>{createdAt}</time>
                        </dd>
                      </div>
                      <div>
                        <dt>{copy('expiresAt')}</dt>
                        <dd>
                          <time dateTime={item.expiresAt}>{expiresAt}</time>
                        </dd>
                      </div>
                    </dl>
                    {status === 'EXPIRED' && canManageLink && (
                      <p className="text-small text-warning-text">
                        {copy('expiredHelp', { date: expiresAt })}
                      </p>
                    )}
                    {status === 'ACCEPTED' && (
                      <p className="text-small text-muted">
                        {copy('acceptedSetupHelp')}
                      </p>
                    )}
                    {canManageLink && (
                      <p className="text-small text-muted">
                        {copy('linkCount', {
                          count: item.regenerationCount ?? 0,
                        })}
                      </p>
                    )}
                    <div className="mh-inline admin-invitation-actions">
                      {canManageLink && (
                        <Button
                          onClick={() => setRegenerating(item)}
                          disabled={busy}
                        >
                          {copy('regenerateLink')}
                        </Button>
                      )}
                      {status === 'INVITED' && (
                        <Button
                          variant="destructive"
                          onClick={() => setRevoking(item)}
                          disabled={busy}
                        >
                          {t('staffAuth.revoke')}
                        </Button>
                      )}
                      {['INVITED', 'EXPIRED'].includes(status) &&
                        !item.canRegenerate && (
                          <p className="text-small text-muted">
                            {copy(
                              status === 'INVITED'
                                ? 'activeLinkLimit'
                                : 'invitationRegenerationLimit',
                            )}
                          </p>
                        )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SectionCard>

      <Dialog
        open={Boolean(regenerating)}
        onOpenChange={(open) => !open && !busy && setRegenerating(undefined)}
        title={copy('regenerateTitle')}
        description={copy('regenerateDescription')}
      >
        <form
          className="mh-stack mt-3"
          onSubmit={(event) =>
            void submit(event, '/regenerate', {
              id: regenerating?._id,
              version: regenerating?.regenerationCount ?? 0,
            })
          }
        >
          {regenerating && (
            <p className="text-small">
              {regenerating.input.firstName} {regenerating.input.lastName} ·{' '}
              {regenerating.input.username}
            </p>
          )}
          <div className="mh-inline justify-end">
            <Button
              variant="primary"
              type="submit"
              disabled={busy}
              loading={busy}
            >
              {copy('confirmRegenerate')}
            </Button>
            <Button onClick={() => setRegenerating(undefined)} disabled={busy}>
              {t('staffAuth.cancel')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(revoking)}
        onOpenChange={(open) => !open && !busy && setRevoking(undefined)}
        title={copy('revokeTitle')}
        description={copy('revokeDescription')}
      >
        <form
          className="mh-stack mt-3"
          onSubmit={(event) =>
            void submit(event, '/revoke', { id: revoking?._id })
          }
        >
          {localPasswordOnly && (
            <PasswordInput
              label={copy('currentPassword')}
              name="currentPassword"
              required
            />
          )}
          <div className="mh-inline justify-end">
            <Button
              variant="destructive"
              type="submit"
              disabled={busy}
              loading={busy}
            >
              {copy('confirmRevoke')}
            </Button>
            <Button onClick={() => setRevoking(undefined)} disabled={busy}>
              {t('staffAuth.cancel')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
