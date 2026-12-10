import { useEffect, useState } from "react";
import { mediaUrl } from "../services/api.js";

export const FALLBACK_IMAGE = "/sem-foto.svg";

/**
 * <img> que nunca aparece quebrado: se a imagem falhar (404, URL externa fora
 * do ar, formato inválido), troca para uma imagem local de `public/`. Se até o
 * fallback falhar, chama `onFallbackError` (ou se esconde).
 * Caminhos do upload ("/uploads/…") são resolvidos para o endereço da API.
 */
export default function SafeImage({ src, fallback = FALLBACK_IMAGE, onFallbackError, alt = "", ...props }) {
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
  return <img {...props} src={current} alt={alt} onError={handleError} />;
}
