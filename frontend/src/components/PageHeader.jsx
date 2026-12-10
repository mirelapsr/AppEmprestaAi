export default function PageHeader({ title, description, children }) {
  return (
    <div className="section-head">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="section-head__actions">{children}</div> : null}
    </div>
  );
}
