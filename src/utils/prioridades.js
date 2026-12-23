// Prioridades da manutenção, na ordem em que devem ser resolvidas.
export const ETAPAS = [
  { id: "fiscal",    rotulo: "1. Sem fiscal alocado" },
  { id: "vistoria",  rotulo: "2. Aguardando vistoria" },
  { id: "orcamento", rotulo: "3. Aguardando orçamento" },
];

// As pendências são independentes: a mesma demanda pode contar em mais de uma linha
export function pendente(m, etapa, orcado) {
  if (etapa === "fiscal") return !m.responsavelId && !m.responsavelNome;
  if (orcado) return false; // já orçada: a vistoria ficou para trás
  return etapa === "orcamento" || !m.dataVistoria;
}

// Na vistoria vale o que vencer primeiro: 1º atendimento ou conclusão
export function prazoPrioridade(m, etapa) {
  const datas = [m.dataPrevista, etapa === "vistoria" && !m.dataVistoria && m.dataLimiteAtendimento]
    .filter(Boolean).map(d => String(d).slice(0, 10));
  return datas.sort()[0] || "";
}

export const diasAte = (prazo, hoje) => Math.round((Date.parse(prazo) - Date.parse(hoje)) / 86400000);

export function textoPrazo(prazo, hoje) {
  const d = diasAte(prazo, hoje);
  if (Number.isNaN(d)) return "";
  if (d === 0) return "vence hoje";
  const n = Math.abs(d), dias = n === 1 ? "1 dia" : `${n} dias`;
  return d < 0 ? `${dias} atrás` : `em ${dias}`;
}

// tipo: "v" vencidas, "a3" vencem em até 3 dias, "a7" de 4 a 7 dias, "t" todas da etapa
export function noFunil(m, etapa, tipo, hoje, orcado) {
  if (!pendente(m, etapa, orcado)) return false;
  if (tipo === "t") return true;
  const prazo = prazoPrioridade(m, etapa);
  if (!prazo) return false;
  const d = diasAte(prazo, hoje);
  if (tipo === "v") return d < 0;
  return tipo === "a3" ? d >= 0 && d <= 3 : d >= 4 && d <= 7;
}
