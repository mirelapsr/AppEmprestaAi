// Selo "EA" em moldura dupla, como um carimbo de biblioteca.
export default function BrandMark({ size = 46 }) {
  return (
    <span className="brand-mark" style={{ "--mark-size": `${size}px` }} aria-hidden="true">
      EA
    </span>
  );
}
