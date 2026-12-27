// O emergencial guarda os mesmos dados da manutenção com outros nomes
const APROVACAO = { Aprovado: "Aprovado", Reprovado: "Rejeitado", Aguardando: "Aguardando Aprovação" };
const numero = v => typeof v === "number" ? v : Number(String(v || "").replace(/[^0-9,]/g, "").replace(",", ".")) || 0;

export const comoManutencao = e => ({
  ...e,
  valorServico: numero(e.valorOrc), valorOrcamento: 0,
  statusAprovacao: APROVACAO[e.statusOrc] || "",
  dataConclusao: e.conclusaoReal || String(e.concluidoCampoEm || "").slice(0, 10),
  dataPrevista: e.previsaoConclusao || "",
  numeroOT: e.processo || "",
  agencia: (e.agencias || []).map(a => a.agenciaNome).filter(Boolean).join(", "),
  clienteNome: e.agencias?.[0]?.clienteNome || "",
  titulo: e.sintoma || "",
});

export const faturavel = e => e?.status === "CONCLUÍDA" && e.statusOrc === "Aprovado" && numero(e.valorOrc) > 0;
