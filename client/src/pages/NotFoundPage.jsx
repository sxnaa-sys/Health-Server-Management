import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section className="panel">
      <h1 className="text-page font-bold">{t('notFound')}</h1>
      <p className="my-4 text-muted">{t('notFoundDescription')}</p>
      <Link to="/" className="action">
        {t('home')}
      </Link>
    </section>
  );
}
