// Ícones desenhados à mão em SVG: traço único de 1.6px, cantos em esquadria
// (coerente com o zero arredondamento), cor herdada de `currentColor`.

const PATHS = {
  bell: (
    <>
      <path d="M6 16V10a6 6 0 0 1 12 0v6l1.5 2h-15L6 16Z" />
      <path d="M10 20.5h4" />
    </>
  ),
  calendar: (
    <>
      <path d="M4 6h16v14H4z" />
      <path d="M4 10h16M8 3.5v5M16 3.5v5" />
    </>
  ),
  rewind: (
    <>
      <path d="M4 5v5h5" />
      <path d="M4.6 10A8 8 0 1 1 6 16.2" />
    </>
  ),
  logout: (
    <>
      <path d="M10 4H4v16h6" />
      <path d="M14 8l4 4-4 4M18 12H9" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3 22 20H2L12 3Z" />
      <path d="M12 10v4.5M12 16.8v.4" />
    </>
  ),
  arrowRight: <path d="M4 12h15M14 7l5 5-5 5" />,
  clock: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  check: <path d="M4.5 12.5l5 5 10-11" />,
  xCircle: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  search: (
    <>
      <path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z" />
      <path d="M15.5 15.5 20 20" />
    </>
  ),
  arrowOut: <path d="M7 17 17 7M9 7h8v8" />,
  archive: (
    <>
      <path d="M3.5 4.5h17v4h-17z" />
      <path d="M5 8.5V19.5h14V8.5M10 12h4" />
    </>
  ),
  info: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z" />
      <path d="M12 11v5.5M12 7.6v.4" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
      <path d="M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z" />
    </>
  ),
  moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />,
  sun: (
    <>
      <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.6A10.6 10.6 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17 17 0 0 1-3.2 3.9M6.3 7.3C3.6 9.1 2 12 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.2-1" />
    </>
  ),
};

export default function Icon({ name, size = 18, title, className = "" }) {
  return (
    <svg
      className={`icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title ? <title>{title}</title> : null}
      {PATHS[name]}
    </svg>
  );
}
