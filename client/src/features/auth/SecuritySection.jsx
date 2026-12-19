import { CardTitle, CardDescription } from '../../components/Card.jsx';

export function SecuritySection({ icon: Icon, title, description, children }) {
  return (
    <section className="security-section">
      <header className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          size={21}
          className="mt-1 shrink-0 text-interactive"
        />
        <div className="grid gap-1">
          <CardTitle as="h2">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </header>
      <div className="mh-stack">{children}</div>
    </section>
  );
}
