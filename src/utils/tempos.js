// Tempos do processo: marcos de cada demanda e dias úteis entre eles (sem feriados)
export const ETAPAS = [
  { id: "triagem", nome: "Triagem", de: "entrada", ate: "fiscal" },
  { id: "vistoria", nome: "Vistoria", de: "fiscal", ate: "vistoria" },
  { id: "orcamento", nome: "Orçamento", de: "vistoria", ate: "enviado" },
  { id: "resposta", nome: "Resposta gerenciadora", de: "enviado", ate: "resposta" },
  { id: "inicio", nome: "Início da execução", de: "resposta", ate: "inicio" },
  { id: "execucao", nome: "Execução", de: "inicio", ate: "fim" },
];

const RESPONDIDO = ["Aprovado", "Rejeitado", "Reprovado"];
const ENTREGUE = ["AGUARDANDO VALIDAÇÃO", "CONCLUÍDA", "CONCLUÍDO"];
const ENCERRADO = ["CONCLUÍDA", "CONCLUÍDO", "CANCELADA", "CANCELADO"];

// o que já aconteceu na demanda, pelo que está gravado nela
const SITUACAO = {
  manutencoes: d => ({
    fiscal: !!d.responsavelId,
    enviado: !!d.dataOrcamento || ["Aguardando Aprovação", "Aguardando aprovação", ...RESPONDIDO].includes(d.statusAprovacao),
    resposta: RESPONDIDO.includes(d.statusAprovacao),
    inicio: d.status === "EM ANDAMENTO",
    fim: !!d.concluidoCampoEm || ENTREGUE.includes(d.status),
  }),
  emergenciais: d => ({
    fiscal: !!(d.gestorAfineId || d.responsavelId),
    enviado: !!d.dataUltimoOrc || !!Number(d.valorOrc) || RESPONDIDO.includes(d.statusOrc),
    resposta: RESPONDIDO.includes(d.statusOrc),
    inicio: d.status === "EM ANDAMENTO",
    fim: !!d.concluidoCampoEm || ENTREGUE.includes(d.status),
  }),
  obras: d => ({
    fiscal: !!d.responsavelId,
    enviado: d.orcamentoEnviado === "SIM" || ["Aguardando Aprovação", "Aguardando aprovação", ...RESPONDIDO].includes(d.statusAprovacao),
    resposta: RESPONDIDO.includes(d.statusAprovacao),
    fim: !!d.concluidoCampoEm || ENTREGUE.includes(d.status),
  }),
};

// datas novas a registrar: só o que passou a ser verdade nesta gravação, em demanda ainda aberta
export function carimbar(colecao, antes, depois, agora) {
  const ler = SITUACAO[colecao];
  if (!ler || ENCERRADO.includes(antes.status)) return {};
  const a = antes.id || antes.status || antes.statusAprovacao !== undefined ? ler(antes) : {};
  const b = ler(depois);
  const novos = {};
  Object.keys(b).forEach(k => { if (b[k] && !a[k] && !antes.marcos?.[k]) novos[k] = agora; });
  return novos;
}

export function diaDe(v) {
  if (!v) return "";
  if (typeof v === "string") {
    const br = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return `${br[3]}-${br[2]}-${br[1]}`;
    if (!/^\d{4}-\d{2}-\d{2}/.test(v)) return "";
    return v.length > 10 ? diaLocal(new Date(v)) : v;
  }
  return v.toDate ? diaLocal(v.toDate()) : "";
}
const diaLocal = d => isNaN(d) ? "" : d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export function marcosDe(colecao, d, hoje) {
  const m = d.marcos || {};
  const campos = {
    manutencoes: { entrada: [d.dataAbertura, d.createdAt], vistoria: [d.dataVistoria, m.vistoria], enviado: [d.dataOrcamento, m.enviado], fim: [d.concluidoCampoEm, m.fim, d.dataConclusao], inicio: [m.inicio] },
    emergenciais: { entrada: [d.entrada, d.createdAt], vistoria: [d.dataVistoria, m.vistoria], enviado: [d.dataUltimoOrc, m.enviado], inicio: [d.inicioObra, m.inicio], fim: [d.concluidoCampoEm, d.conclusaoReal, m.fim] },
    obras: { entrada: [d.createdAt], vistoria: [d.dataVistoria, m.vistoria], enviado: [m.enviado], inicio: [d.inicio, m.inicio], fim: [d.concluidoCampoEm, d.conclusaoReal, m.fim] },
  }[colecao];
  const r = {};
  // data futura é só previsão, não conta
  const primeira = lista => lista.map(diaDe).find(x => x && x <= hoje) || "";
  Object.entries({ ...campos, fiscal: [m.fiscal], resposta: [m.resposta] }).forEach(([k, v]) => { r[k] = primeira(v); });
  return r;
}

export function diasUteis(de, ate) {
  if (!de || !ate || ate < de) return null;
  let n = 0;
  for (let t = Date.parse(de) + 864e5; t <= Date.parse(ate); t += 864e5) {
    const dia = new Date(t).getUTCDay();
    if (dia !== 0 && dia !== 6) n++;
  }
  return n;
}

export const duracoes = marcos => ({
  ...Object.fromEntries(ETAPAS.map(e => [e.id, diasUteis(marcos[e.de], marcos[e.ate])])),
  total: diasUteis(marcos.entrada, marcos.fim),
});

export const mesAnterior = mes => {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7);
};
// semana do mês: 1 = dias 1 a 7, 2 = 8 a 14...
export const naJanela = (dia, mes, semana) => dia.startsWith(mes) && (!semana || Math.ceil(Number(dia.slice(8, 10)) / 7) === semana);

// média da etapa entre as demandas que a terminaram dentro da janela
export function media(linhas, etapa, mes, semana) {
  const ate = etapa === "total" ? "fim" : ETAPAS.find(e => e.id === etapa).ate;
  const v = linhas.filter(l => l.dias[etapa] !== null && naJanela(l.marcos[ate], mes, semana)).map(l => l.dias[etapa]);
  return { media: v.length ? v.reduce((s, x) => s + x, 0) / v.length : null, qtd: v.length };
}
