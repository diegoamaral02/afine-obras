// Compara as linhas do CSV do Salesforce com as demandas já gravadas.

const CAMPOS_COMPARADOS = [
  "titulo", "cliente", "logradouro", "endereco", "numero", "cidade", "uf", "cep", "bairro",
  "enderecoCompleto", "sintoma", "tipoServico", "descricao", "descExtra", "dataPrevista",
  "dataCriacao", "dataLimiteAtendimento", "criadoPorSalesforce", "statusAprovacao",
  "cpcAtendido", "cpaAtendido", "slaAtendimento", "slaConclusao",
];

const CAMPOS_ENDERECO = ["logradouro", "numero", "bairro", "cidade", "uf", "cep"];
export const STATUS_FINAIS = ["CONCLUÍDA", "CONCLUÍDO", "CANCELADA", "CANCELADO"];

export function idDocumento(salesforceId) {
  return "sf_" + salesforceId.replace(/[\/\\.]/g, "-").replace(/\s+/g, "_").substring(0, 100);
}

// Aceita "R$ 1.234,56", "1,234.56" e "1234.56"; zero ou vazio viram ""
export function valorNumero(v) {
  let t = String(v || "").replace(/[^\d.,-]/g, "");
  if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  else t = t.replace(/,/g, "");
  const n = Number(t);
  return n > 0 ? Math.round(n * 100) / 100 : "";
}

// Valor do serviço conforme a aprovação: aguardando acompanha o orçamento,
// aprovado mantém (valor digitado à mão não é trocado), rejeitado zera.
export function valorServicoSugerido(status, orcamento, servico, orcamentoAnterior) {
  const orc = Number(orcamento) || 0;
  if (status === "Rejeitado") return "";
  if (status === "Aguardando Aprovação") return orc || servico || "";
  if (status === "Aprovado") {
    const automatico = !Number(servico) || Number(servico) === Number(orcamentoAnterior);
    return automatico ? orc || servico || "" : servico;
  }
  return servico || "";
}

const vazio = v => v === undefined || v === null || v === "" || v === "(sem título)";

// OT só com números, sem zeros à esquerda ("04241383" = "4241383")
export const chaveOT = v => (/^\s*\d{5,20}\s*$/.test(String(v || "")) ? String(v).trim().replace(/^0+/, "") : "");

export function compararImportacao(linhas, existentes) {
  const porId = new Map(existentes.map(d => [d.id, d]));
  const porSf = new Map(existentes.filter(d => d.salesforceId).map(d => [d.salesforceId, d]));

  // demandas criadas à mão, que recebem os dados do Sales quando a OT bate
  const manuais = new Map();
  existentes.forEach(d => {
    const k = !d.salesforceId && !d.juntadaEm && !/^CANCELAD/.test(d.status || "") && chaveOT(d.numeroOT || d.numeroCaso);
    if (k) manuais.set(k, d);
  });

  const unicas = new Map();
  let ignoradas = 0;
  linhas.forEach(l => {
    const sfId = (l.salesforceId || "").trim();
    if (!/^\d{5,20}$/.test(sfId)) { ignoradas++; return; }
    unicas.set(sfId, { ...l, salesforceId: sfId });
  });

  const itens = [...unicas.values()].map(linha => {
    const { statusLido, prioridadeLida, ...dados } = linha;
    let atual = porId.get(idDocumento(dados.salesforceId)) || porSf.get(dados.salesforceId);
    if (atual?.juntadaEm) atual = porId.get(atual.juntadaEm) || atual; // cópia já juntada: atualiza a que ficou
    const vincular = !atual && manuais.get(chaveOT(dados.salesforceId));
    if (vincular) atual = vincular;

    if (!atual) {
      const servico = valorServicoSugerido(dados.statusAprovacao, dados.valorOrcamento, "", "");
      if (servico) dados.valorServico = servico;
      return {
        tipo: "novo", id: idDocumento(dados.salesforceId), dados, mudancas: dados,
        enderecoMudou: true,
      };
    }

    const mudancas = vincular
      ? { salesforceId: dados.salesforceId, origem: "salesforce", numeroOT: dados.salesforceId, numeroCaso: dados.salesforceId, semOT: false }
      : {};
    CAMPOS_COMPARADOS.forEach(c => {
      if (!vazio(dados[c]) && String(dados[c]) !== String(atual[c] ?? "")) mudancas[c] = dados[c];
    });
    if (prioridadeLida && prioridadeLida !== atual.prioridade) mudancas.prioridade = prioridadeLida;
    if (!atual.dataAbertura && dados.dataCriacao) mudancas.dataAbertura = dados.dataCriacao;

    if (!vazio(dados.valorOrcamento) && dados.valorOrcamento !== Number(atual.valorOrcamento)) {
      mudancas.valorOrcamento = dados.valorOrcamento;
    }

    const servico = valorServicoSugerido(
      dados.statusAprovacao || atual.statusAprovacao,
      mudancas.valorOrcamento ?? atual.valorOrcamento,
      atual.valorServico, atual.valorOrcamento
    );
    if (Number(servico || 0) !== Number(atual.valorServico || 0)) mudancas.valorServico = servico;

    const mudouStatus = !!statusLido && statusLido !== atual.status;
    if (mudouStatus) mudancas.status = statusLido;

    return {
      tipo: mudouStatus ? "status" : Object.keys(mudancas).length ? "dados" : "igual",
      reabre: mudouStatus && STATUS_FINAIS.includes(atual.status) && !STATUS_FINAIS.includes(statusLido),
      id: atual.id, dados, atual, mudancas,
      enderecoMudou: CAMPOS_ENDERECO.some(c => c in mudancas),
    };
  });

  return { itens, ignoradas };
}
