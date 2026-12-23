// Material que saiu do estoque para uma demanda e ainda pode voltar
export const cancelada = d => /^CANCELAD/i.test(d?.status || "");

export function pendentes(movs, demandaId) {
  const porMaterial = new Map();
  movs.filter(m => m.demandaId === demandaId && m.materialId).forEach(m => {
    const item = porMaterial.get(m.materialId) || { materialId: m.materialId, nome: m.materialNome, saiu: 0, voltou: 0 };
    if (m.tipo === "saida") item.saiu += Number(m.quantidade) || 0;
    else if (m.devolucao) item.voltou += Number(m.quantidade) || 0; // entrada de compra não conta
    porMaterial.set(m.materialId, item);
  });
  return [...porMaterial.values()]
    .map(i => ({ ...i, saldo: Math.round((i.saiu - i.voltou) * 1000) / 1000 }))
    .filter(i => i.saldo > 0);
}

export const totalSaidas = (movs, demandaId) => movs.filter(m => m.demandaId === demandaId && m.tipo === "saida").length;

// Pendente: cancelada, com saldo, e sem decisão sobre as saídas atuais
export const aDevolver = (demandas, movs) => demandas.filter(d =>
  cancelada(d) && pendentes(movs, d.id).length > 0 && totalSaidas(movs, d.id) > (d.devolucaoVista || 0));
