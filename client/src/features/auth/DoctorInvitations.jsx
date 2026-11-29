import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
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
  const { t } = useTranslation();
  const [query, setQuery] = useSearchParams();
  const [items, setItems] = useState();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState();
  const adding = query.get('action') === 'add';
  const copy = (key) => t('staffAuth.live.' + key);

  useEffect(() => {
    let active = true;
    listInvitations().then(
      (result) => {
        if (active) setItems(result);
      },
      () => {
        if (active) setError('staffAuth.live.managementUnavailable');
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function submit(event, path, values) {
    event.preventDefault();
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
    setLink('');
    try {
      const result = await invitationWrite(path, body);
      if (result?.simulation) setLink(result.link);
      if (path) setRevoking(undefined);
      else {
        form.reset();
        setQuery({}, { replace: true });
      }
      setItems(await listInvitations());
    } catch (failure) {
      const key = {
        MFA_REQUIRED: 'staffAuth.reauthenticate',
        REAUTHENTICATION_FAILED: 'staffAuth.live.passwordFailed',
        INVITATION_UNAVAILABLE: 'staffAuth.live.invitationFailed',
      }[failure.code];
      setError(key ?? 'staffAuth.error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title={t('staffAuth.invitations')}
      actions={
        items &&
        !adding && (
          <Button variant="primary" onClick={() => setQuery({ action: 'add' })}>
            {copy('addDoctor')}
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <p className="text-muted">{t('staffAuth.simulation')}</p>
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
            {localPasswordOnly && (
              <PasswordInput
                label={copy('currentPassword')}
                name="currentPassword"
                required
              />
            )}
            <div className="mh-inline">
              <Button variant="primary" disabled={busy} type="submit">
                {t('staffAuth.create')}
              </Button>
              <Button onClick={() => setQuery({}, { replace: true })}>
                {t('staffAuth.cancel')}
              </Button>
            </div>
          </form>
        )}
        {link && (
          <div className="patient-note mh-stack">
            <label className="mh-field">
              {copy('newLink')}
              <input
                className="mh-control mh-select"
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
            <div className="mh-inline">
              <Button
                onClick={() =>
                  void navigator.clipboard.writeText(link).then(
                    () => setNotice(copy('copied')),
                    () => setNotice(copy('copyManually')),
                  )
                }
              >
                {t('staffAuth.copyLink')}
              </Button>
              <Button
                onClick={() => {
                  setLink('');
                  setNotice('');
                }}
              >
                {copy('hideLink')}
              </Button>
            </div>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {!items && !error && <p role="status">{t('ui.loading')}</p>}
        {items?.length === 0 && <p>{copy('noInvitations')}</p>}
        <ul className="divide-y divide-border">
          {items?.map((item) => {
            const expired =
              item.status === 'INVITED' &&
              Date.parse(item.expiresAt) <= Date.now();
            return (
              <li className="py-3" key={item._id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <strong>
                      {item.input.firstName} {item.input.lastName}
                    </strong>
                    {item.input.username && <p>{item.input.username}</p>}
                    <p className="text-small text-muted">
                      {t(
                        'staffAuth.status.' +
                          (expired ? 'EXPIRED' : item.status),
                      )}
                    </p>
                  </div>
                  {item.status === 'INVITED' &&
                    !expired &&
                    revoking !== item._id && (
                      <Button onClick={() => setRevoking(item._id)}>
                        {t('staffAuth.revoke')}
                      </Button>
                    )}
                </div>
                {revoking === item._id && (
                  <form
                    className="mh-stack mt-3"
                    onSubmit={(event) =>
                      void submit(event, '/revoke', { id: item._id })
                    }
                  >
                    {localPasswordOnly && (
                      <PasswordInput
                        label={copy('currentPassword')}
                        name="currentPassword"
                        required
                      />
                    )}
                    <div className="mh-inline">
                      <Button type="submit" disabled={busy}>
                        {copy('confirmRevoke')}
                      </Button>
                      <Button onClick={() => setRevoking(undefined)}>
                        {t('staffAuth.cancel')}
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </SectionCard>
  );
}
