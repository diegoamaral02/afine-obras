// Tira o emoji do começo do rótulo no computador (no celular fica como está)
export function semEmoji(texto) {
  if (typeof texto !== "string" || !window.matchMedia("(min-width: 769px)").matches) return texto;
  return texto.replace(/^[^\p{L}\p{N}(]+/u, "");
}
