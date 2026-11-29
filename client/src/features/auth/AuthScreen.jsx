import { useLocation } from 'react-router';
import { Recovery } from './Recovery.jsx';
import { CredentialPage } from './Credentials.jsx';
import { Registration } from './Registration.jsx';
import { Verification } from './Verification.jsx';
import { LegalPage } from './LegalPages.jsx';

export default function AuthScreen({ path }) {
  const { search, state } = useLocation();
  const preview =
    import.meta.env.DEV &&
    (new URLSearchParams(search).get('preview') === '1' ||
      state?.recoveryPreview === true);
  if (['forgot-password', 'reset-password'].includes(path) && !preview)
    return <Recovery key={path} reset={path === 'reset-password'} />;
  if (path === 'register') return <Registration />;
  if (path === 'verify-account') return <Verification />;
  if (path === 'privacy' || path === 'terms') return <LegalPage kind={path} />;
  const mode =
    path === 'forgot-password'
      ? 'recovery'
      : path === 'reset-password'
        ? 'reset'
        : 'login';
  return <CredentialPage key={mode} mode={mode} />;
}
