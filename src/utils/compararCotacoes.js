// Cruza o relatório de cotações do Salesforce com as demandas já gravadas.
import { idDocumento, valorNumero } from "./compararImportacao";

const APROVACAO = { "aprovado": "Aprovado", "aguardando aprovação": "Aguardando Aprovação", "rejeitado": "Rejeitado" };

const coluna = (headers, re) => headers.find(h => re.test(h));

export function colunasCotacao(headers) {
  const c = {
    ot:     coluna(headers, /ordem de trabalho/i),
    numero: coluna(headers, /n[úu]mero da cota/i),
    valor:  coluna(headers, /valor total/i),
    status: coluna(headers, /^status$/i),
    data:   coluna(headers, /data de aprova/i),
  };
  return c.ot && c.numero && c.valor && c.status ? c : null;
}

const chaveData = v => {
  const m = String(v || "").match(/^(\d{2})\/(\d{2})\/(\d{4})\s*(.*)$/);
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : "";
};

// Uma cotação por OT: a aprovada mais recente; sem aprovada, a de maior número.
// Canceladas e rascunhos não contam.
export function escolherCotacoes(linhas, cols) {
  const porOt = new Map();
  linhas.forEach(l => {
    const ot = (l[cols.ot] || "").trim();
    const status = (l[cols.status] || "").trim().toLowerCase();
    const valor = valorNumero(l[cols.valor]);
    if (!/^\d{5,20}$/.test(ot) || !valor || status === "cancelado" || status === "rascunho") return;
    const nova = {
      ot, valor, numero: (l[cols.numero] || "").trim(),
      aprovacao: APROVACAO[status] || "",
      aprovada: status === "aprovado",
      data: chaveData(l[cols.data]),
    };
    const atual = porOt.get(ot);
    const vence = !atual
      || (nova.aprovada && !atual.aprovada)
      || (nova.aprovada === atual.aprovada && (nova.aprovada
        ? nova.data > atual.data
        : nova.numero > atual.numero));
    if (vence) porOt.set(ot, nova);
  });
  return [...porOt.values()];
}

export function compararCotacoes(linhas, cols, existentes) {
  const mapa = new Map();
  existentes.forEach(d => {
    if (d.numeroOT) mapa.set(d.numeroOT, d);
    if (d.salesforceId) mapa.set(d.salesforceId, d);
  });
  const porId = new Map(existentes.map(d => [d.id, d]));

  let semDemanda = 0;
  const itens = [];
  escolherCotacoes(linhas, cols).forEach(c => {
    let atual = porId.get(idDocumento(c.ot)) || mapa.get(c.ot);
    if (atual?.juntadaEm) atual = porId.get(atual.juntadaEm) || atual;
    if (!atual) { semDemanda++; return; }
    const antes = Number(atual.valorOrcamento) || 0;
    const mudancas = {};
    if (antes !== c.valor) mudancas.valorOrcamento = c.valor;
    if (atual.numeroCotacao !== c.numero) mudancas.numeroCotacao = c.numero;
    itens.push({
      tipo: antes === c.valor ? "igual" : antes ? "alterado" : "novo",
      id: atual.id, ot: c.ot, numero: c.numero, antes, valor: c.valor,
      agencia: atual.agenciaNome || atual.agencia || atual.cliente || "",
      // só preenche a aprovação de quem está sem nenhuma
      aprovacao: atual.statusAprovacao ? "" : c.aprovacao,
      statusAtual: atual.statusAprovacao || "",
      demandaStatus: atual.status || "",
      servicoAtual: atual.valorServico || "",
      mudancas,
    });
  });
  return { itens, semDemanda };
}
