import { Component } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button.jsx';

function ErrorScreen() {
  const { t } = useTranslation();
  return (
    <main className="shell py-16">
      <h1 className="text-page font-bold">{t('unexpected')}</h1>
      <p className="my-4 text-muted">{t('unexpectedDescription')}</p>
      <Button onClick={() => window.location.reload()}>{t('reload')}</Button>
    </main>
  );
}

export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <ErrorScreen /> : this.props.children;
  }
}
