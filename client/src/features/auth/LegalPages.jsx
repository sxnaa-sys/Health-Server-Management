import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { acknowledgments } from './validation.js';

export function LegalContent({ kind }) {
  const { t } = useTranslation();
  const sections = t(`auth.legal.${kind}`, { returnObjects: true });
  return (
    <div className="auth-legal mt-3">
      <p>
        {t('auth.legal.draft')} · {acknowledgments[kind]}
      </p>
      {Object.entries(sections).map(([key, [title, body]]) => (
        <section key={key}>
          <h2>{title}</h2>
          <p>{body}</p>
        </section>
      ))}
    </div>
  );
}
export function LegalPage({ kind }) {
  const { t } = useTranslation();
  return (
    <>
      <h1>{t(`auth.${kind}`)}</h1>
      <LegalContent kind={kind} />
      <Link className="preview-link" to="/register">
        {t('auth.register')}
      </Link>
    </>
  );
}
