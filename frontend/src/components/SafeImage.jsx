import { useEffect, useState } from "react";
import { mediaUrl } from "../services/api.js";

export const FALLBACK_IMAGE = "/sem-foto.svg";

/**
 * <img> que nunca aparece quebrado: se a imagem falhar (404, URL externa fora
 * do ar, formato inválido), troca para uma imagem local de `public/`. Se até o
 * fallback falhar, chama `onFallbackError` (ou se esconde).
 * Caminhos do upload ("/uploads/…") são resolvidos para o endereço da API.
 * Com `srcSet`/`sizes`, eles são descartados ao cair no fallback (senão o
 * navegador continuaria escolhendo a imagem quebrada do srcset).
 */
export default function SafeImage({
  src,
  srcSet,
  sizes,
  fallback = FALLBACK_IMAGE,
  onFallbackError,
  alt = "",
  ...props
}) {
  const resolved = mediaUrl(src) || fallback;
  const [current, setCurrent] = useState(resolved);
  const [dead, setDead] = useState(false);

  useEffect(() => {
    setCurrent(resolved);
    setDead(false);
  }, [resolved]);

  const handleError = () => {
    if (current !== fallback) {
      setCurrent(fallback);
      return;
    }
    setDead(true);
    onFallbackError?.();
  };

  if (dead && !onFallbackError) return null;
  const usingFallback = current !== resolved;
  return (
    <img
      {...props}
      src={current}
      srcSet={usingFallback ? undefined : srcSet}
      sizes={usingFallback ? undefined : sizes}
      alt={alt}
      onError={handleError}
    />
  );
}
