// Nome da agência de uma demanda, onde quer que o cadastro o tenha guardado
export function nomeAgencia(d, clientes = []) {
  if (!d) return "";
  const lista = (d.agencias || []).map(a => a.agenciaNome).filter(Boolean).join(", ");
  const direto = d.agencia || d.agenciaNome || lista;
  if (direto) return direto;
  // só o vínculo pelo código: procura no cadastro de clientes
  const ids = [d.agenciaId, ...(d.agencias || []).map(a => a.agenciaId)].filter(Boolean);
  const achadas = clientes.flatMap(c => c.agencias || []).filter(a => ids.includes(a.id));
  if (achadas.length) return achadas.map(a => [a.numero, a.nome].filter(Boolean).join(" - ")).join(", ");
  // importadas: às vezes a agência está no campo cliente ("0174 - SP-...")
  return /^\s*\d{3,6}\s*-/.test(d.cliente || "") ? d.cliente : "";
}
