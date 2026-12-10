import { useEffect, useId, useState } from "react";
import SafeImage from "./SafeImage.jsx";

/** Prendedor metálico (binder clip) visto de frente, em SVG. */
function BinderClip() {
  // ids únicos: várias fichas na mesma página não podem compartilhar gradientes.
  const uid = useId().replace(/:/g, "");
  const wire = `wire-${uid}`;
  const body = `body-${uid}`;
  const sheen = `sheen-${uid}`;
  return (
    <svg className="binder-clip" viewBox="0 0 56 44" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={wire} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#8E8A85" />
          <stop offset="0.45" stopColor="#F4F1EC" />
          <stop offset="0.6" stopColor="#C9C4BC" />
          <stop offset="1" stopColor="#77726C" />
        </linearGradient>
        <linearGradient id={body} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#5A5350" />
          <stop offset="0.18" stopColor="#2E2826" />
          <stop offset="0.7" stopColor="#1E1918" />
          <stop offset="1" stopColor="#3A3330" />
        </linearGradient>
        <linearGradient id={sheen} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="0.35" stopColor="#FFFFFF" stopOpacity="0.32" />
          <stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Alças de arame dobradas para cima */}
      <path
        d="M17 24 L14 4 Q14 1.5 16.5 1.5 L39.5 1.5 Q42 1.5 42 4 L39 24"
        fill="none"
        stroke={`url(#${wire})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Corpo de aço preto (trapézio) com reflexo */}
      <path d="M6 20 L50 20 L46 42 L10 42 Z" fill={`url(#${body})`} />
      <path d="M6 20 L50 20 L46 42 L10 42 Z" fill={`url(#${sheen})`} />
      <path d="M6 20 L50 20" stroke="#7A726D" strokeWidth="1.2" />
      <path d="M10 42 L46 42" stroke="#0F0C0B" strokeWidth="1" />
      {/* Olhais onde o arame entra no corpo */}
      <rect x="14.5" y="21.5" width="5" height="3.2" fill="#0F0C0B" />
      <rect x="36.5" y="21.5" width="5" height="3.2" fill="#0F0C0B" />
    </svg>
  );
}

/**
 * Foto vertical (3:4) em moldura reta, presa por um prendedor metálico no topo.
 * Sem `src` mostra o placeholder "sem foto"; se a imagem falhar, o SafeImage
 * troca pela imagem local /sem-foto.svg (e, se até ela falhar, volta ao placeholder).
 */
export default function ClippedPhoto({ src, alt, className = "" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const empty = !src || failed;

  return (
    <figure className={`clipped-photo${empty ? " clipped-photo--empty" : ""} ${className}`.trim()}>
      <BinderClip />
      <span className="clipped-photo__frame">
        {empty ? (
          <span className="clipped-photo__placeholder">
            <span aria-hidden="true" className="clipped-photo__glyph">
              ▢
            </span>
            sem foto
          </span>
        ) : (
          <SafeImage src={src} alt={alt} loading="lazy" onFallbackError={() => setFailed(true)} />
        )}
      </span>
    </figure>
  );
}
