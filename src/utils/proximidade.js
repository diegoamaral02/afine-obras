// Identifica demandas da mesma agência, com ou sem localização no mapa

// Agências da demanda (emergencial pode ter várias)
export function agenciasDe(d) {
  const lista = [{ id: d.agenciaId, nome: d.agenciaNome || d.agencia }, ...(d.agencias || []).map(a => ({ id: a.agenciaId, nome: a.agenciaNome }))];
  return lista.filter(a => a.id || a.nome);
}

const simples = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// "6311 - S B C PB VOLKSWAGEN" → número 6311
const numero = nome => (String(nome || "").match(/^\s*(?:ag\.?\s*)?0*(\d{2,6})\b/i) || [])[1] || "";

export function mesmaAgencia(a, b) {
  const [ca, cb] = [simples(a.cliente), simples(b.cliente)];
  const clientesDiferentes = ca && cb && ca !== cb;
  return agenciasDe(a).some(x => agenciasDe(b).some(y => {
    if (x.id && x.id === y.id) return true;
    if (clientesDiferentes) return false; // o mesmo número pode existir em outro cliente
    const n = numero(x.nome);
    if (n && numero(y.nome)) return n === numero(y.nome);
    return !!simples(x.nome) && simples(x.nome) === simples(y.nome);
  }));
}
