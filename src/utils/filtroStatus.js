// Filtros rápidos da manutenção. Dentro de um grupo as marcações somam (ou);
// entre grupos elas refinam (e).
export const SITUACOES = {
  abertas: "ABERTA", andamento: "EM ANDAMENTO", pausado: "PAUSADO", pendencias: "PENDÊNCIAS",
  pecas: "AGUARDANDO PEÇAS", validacao: "AGUARDANDO VALIDAÇÃO", canceladas: "CANCELADA", concluidas: "CONCLUÍDA",
};

export function temAlerta(m, alerta, hoje) {
  const aberta = m.status !== "CONCLUÍDA" && m.status !== "CANCELADA";
  if (alerta === "garantia") return m.garantia === "SIM";
  if (alerta === "atrasadas") return aberta && !!m.dataPrevista && m.dataPrevista < hoje;
  if (alerta === "urgentes") return aberta && m.prioridade === "urgente";
  if (alerta === "semOT") return !!m.semOT;
  return false;
}

export const passaSituacao = (m, situacoes) => !situacoes.length || situacoes.some(s => SITUACOES[s] === m.status);
export const passaAlerta = (m, alertas, hoje) => !alertas.length || alertas.some(a => temAlerta(m, a, hoje));
export const passaAprovacao = (m, marcadas, orcado) => !marcadas.length
  || marcadas.some(v => (v === "__sem_orcamento__" ? !orcado : m.statusAprovacao === v));
export const alternar = (lista, v) => (lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v]);
