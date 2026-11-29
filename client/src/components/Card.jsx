export function Surface({
  as: Element = 'div',
  variant = 'bordered',
  className = '',
  ...props
}) {
  return (
    <Element
      {...props}
      data-surface={variant}
      className={`panel ${className}`}
    />
  );
}
export function Card(props) {
  return <Surface as="section" {...props} />;
}
export function CardHeader({ actions, children }) {
  return (
    <header className="mh-card-header">
      <div>{children}</div>
      {actions}
    </header>
  );
}
export function CardTitle({ as: Heading = 'h3', children }) {
  return <Heading className="text-card font-bold">{children}</Heading>;
}
export function CardDescription(props) {
  return <p className="text-small text-muted" {...props} />;
}
export function CardContent(props) {
  return <div className="mt-3" {...props} />;
}
export function CardFooter(props) {
  return <div className="mh-card-footer" {...props} />;
}
export function SectionCard({
  title,
  description,
  actions,
  children,
  ...props
}) {
  return (
    <Card {...props}>
      <CardHeader actions={actions}>
        <CardTitle as="h2">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
