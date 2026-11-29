export function Container({ className = '', ...props }) {
  return <div className={`shell ${className}`} {...props} />;
}
export function Stack({ className = '', ...props }) {
  return <div className={`mh-stack ${className}`} {...props} />;
}
export function Inline({ className = '', ...props }) {
  return <div className={`mh-inline ${className}`} {...props} />;
}
export function ResponsiveGrid({ className = '', ...props }) {
  return <div className={`mh-grid ${className}`} {...props} />;
}
export function PageSection({ className = '', ...props }) {
  return <section className={`mh-stack ${className}`} {...props} />;
}
export function Divider(props) {
  return <hr className="border-border" {...props} />;
}
export function SectionHeader({
  title,
  description,
  actions,
  as: Heading = 'h2',
  id,
}) {
  return (
    <div className="mh-card-header">
      <div>
        <Heading
          id={id}
          className={
            Heading === 'h1' ? 'text-page font-bold' : 'text-section font-bold'
          }
        >
          {title}
        </Heading>
        {description && <p className="text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
export function PageHeader(props) {
  return <SectionHeader {...props} as="h1" />;
}
