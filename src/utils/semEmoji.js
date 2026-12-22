// Tira o emoji do começo do rótulo
export function semEmoji(texto) {
  if (typeof texto !== "string") return texto;
  return texto.replace(/^[^\p{L}\p{N}(]+/u, "");
}
