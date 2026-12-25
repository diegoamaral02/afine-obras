// Regras de status da importação automática (sem dependências, para poder testar)
export const STATUS_PROTEGIDOS = ["AGUARDANDO VALIDAÇÃO", "CONCLUÍDA", "CONCLUÍDO"];

// No automático, o Salesforce não troca o status dessas demandas; só registra a divergência
export function protegerStatus(analise) {
  const itens = analise.itens.map(i => {
    if (!i.atual || !i.mudancas.status || !STATUS_PROTEGIDOS.includes(i.atual.status)) return i;
    const { status, ...resto } = i.mudancas;
    const nova = i.atual.statusSalesforce !== status; // avisa uma vez só
    const mudancas = nova ? { ...resto, statusSalesforce: status } : resto;
    return { ...i, mudancas, reabre: false, tipo: Object.keys(mudancas).length ? "dados" : "igual" };
  });
  return { ...analise, itens };
}

// Concluída no Salesforce não encerra direto: o fiscal valida antes (robô e importação manual).
// Demandas novas que já chegam concluídas são histórico e ficam como estão.
export function exigirValidacao(analise) {
  const itens = analise.itens.map(i => {
    const lido = i.mudancas.status;
    if (!i.atual || !["CONCLUÍDA", "CONCLUÍDO"].includes(lido)) return i;
    const atual = i.atual.status;
    if (["CONCLUÍDA", "CONCLUÍDO", "CANCELADA", "CANCELADO"].includes(atual)) return i;
    const { status, ...resto } = i.mudancas;
    const nova = i.atual.statusSalesforce !== lido; // avisa uma vez só
    const mudancas = {
      ...resto,
      ...(nova ? { statusSalesforce: lido } : {}),
      ...(atual === "AGUARDANDO VALIDAÇÃO" ? {} : { status: "AGUARDANDO VALIDAÇÃO" }),
    };
    const tipo = mudancas.status ? "status" : Object.keys(mudancas).length ? "dados" : "igual";
    return { ...i, mudancas, reabre: false, tipo };
  });
  return { ...analise, itens };
}

export function mudancasDeStatus(gravar) {
  return gravar.filter(i => i.atual && (i.mudancas.status || i.mudancas.statusSalesforce)).map(i => ({
    ot: i.atual.numeroCaso || i.atual.numeroOT || i.dados.salesforceId,
    de: i.atual.status,
    para: i.mudancas.status || i.mudancas.statusSalesforce,
    aplicado: !!i.mudancas.status,
    responsavelId: i.atual.responsavelId || "",
  }));
}
