// Troca, dentro do documento, as fotos pendentes `id` pela URL enviada.
// Devolve só os campos de primeiro nível que mudaram.
const simples = v => v && Object.getPrototypeOf(v) === Object.prototype;

export default function trocarPendente(dados, id, url) {
  const andar = v => {
    if (Array.isArray(v)) {
      const novo = v.map(andar);
      return novo.some((x, i) => x !== v[i]) ? novo : v;
    }
    if (!simples(v)) return v;
    if (v.pendente === id) {
      const { pendente, ...resto } = v;
      return { ...resto, url };
    }
    let mudou = false;
    const novo = {};
    for (const [k, x] of Object.entries(v)) { novo[k] = andar(x); if (novo[k] !== x) mudou = true; }
    return mudou ? novo : v;
  };
  const campos = {};
  for (const [k, v] of Object.entries(dados)) {
    const n = andar(v);
    if (n !== v) campos[k] = n;
  }
  return campos;
}
