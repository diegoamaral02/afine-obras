// Regras de faturamento das manutenções
// Fatura no mês: concluída no mês (dia 1 ao 30/31) com orçamento aprovado.
// Previsão: aprovada e ainda não concluída, no mês da data limite (atrasadas entram no mês atual).
export const valorDe = m => Number(m.valorServico) || Number(m.valorOrcamento) || 0;
export const aprovada = m => m.statusAprovacao === "Aprovado" && valorDe(m) > 0;
const concluida = m => m.status === "CONCLUÍDA";
const dia = v => String(v || "").slice(0, 10);

// Sem data de conclusão (antigas do Salesforce) vale a data limite, nunca no futuro
export function dataFaturamento(m, hoje) {
  if (m.dataConclusao) return { data: dia(m.dataConclusao), estimada: false };
  const limite = dia(m.dataPrevista);
  return { data: limite && limite < hoje ? limite : limite ? hoje : "", estimada: true };
}

export function resumoFaturamento(manuts, mes, hoje) {
  const atual = hoje.slice(0, 7);
  const mesPrevisto = m => { const p = dia(m.dataPrevista).slice(0, 7); return p > atual ? p : atual; };
  const noMes = manuts.filter(concluida).map(m => ({ ...m, ...(({ data, estimada }) => ({ dataFat: data, estimada }))(dataFaturamento(m, hoje)) }))
    .filter(m => m.dataFat.startsWith(mes));
  const abertas = manuts.filter(m => !concluida(m) && m.status !== "CANCELADA" && aprovada(m));
  const faturar = noMes.filter(aprovada);
  const previsto = abertas.filter(m => mesPrevisto(m) === mes);
  const emAprovacao = manuts.filter(m => m.status !== "CANCELADA" && m.statusAprovacao === "Aguardando Aprovação" && valorDe(m) > 0);
  const [a, n] = mes.split("-").map(Number);
  const proximos = [1, 2, 3].map(k => {
    const chave = new Date(Date.UTC(a, n - 1 + k, 1)).toISOString().slice(0, 7);
    return { mes: chave, valor: somar(abertas.filter(m => mesPrevisto(m) === chave)) };
  });
  return { faturar, previsto, emAprovacao, semAprovacao: noMes.filter(m => !aprovada(m)), proximos };
}

export const somar = lista => Math.round(lista.reduce((s, m) => s + valorDe(m), 0) * 100) / 100;
