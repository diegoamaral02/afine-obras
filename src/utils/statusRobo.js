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

export function mudancasDeStatus(gravar) {
  return gravar.filter(i => i.atual && (i.mudancas.status || i.mudancas.statusSalesforce)).map(i => ({
    ot: i.atual.numeroCaso || i.atual.numeroOT || i.dados.salesforceId,
    de: i.atual.status,
    para: i.mudancas.status || i.mudancas.statusSalesforce,
    aplicado: !!i.mudancas.status,
    responsavelId: i.atual.responsavelId || "",
  }));
}
