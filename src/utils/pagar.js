// Conta a pagar criada pela compra aprovada: uma por compra, atualizada até a nota fiscal
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { hojeBrasilia } from "./hojeBrasilia";

const CANCELA = ["RECUSADA", "EM REVISÃO", "SOLICITAÇÃO", "COTAÇÃO"];
const mais30 = dia => new Date(Date.parse(`${dia}T12:00:00Z`) + 30 * 864e5).toISOString().slice(0, 10);

export function valorDaCompra(c) {
  const cotado = c.grupos?.length
    ? c.grupos.reduce((s, g) => s + (Number(g.cotacoes?.[0]?.valorCotado) || 0), 0)
    : Number(c.valorCotado) || 0;
  return Number(c.valorNF) || Number(c.valorAprovado) || cotado;
}

// devolve o que gravar na conta (ou null se não há o que mudar)
export function contaDaCompra(id, c, atual, hoje) {
  if (atual && ["PAGO", "PARCIAL"].includes(atual.status)) return null; // paga não se altera
  if (!c || CANCELA.includes(c.status)) {
    return atual && atual.status !== "CANCELADO" ? { status: "CANCELADO", canceladoPelaCompra: true } : null;
  }
  const valor = valorDaCompra(c);
  if (!atual && (!c.gerarPagar || !valor)) return null;
  if (atual?.status === "CANCELADO" && !atual.canceladoPelaCompra) return null; // cancelada à mão
  const definitivo = c.status === "NF VINCULADA";
  const vencimento = mais30((definitivo && c.dataNF) || hoje);
  const conta = {
    valor,
    fornecedor: c.fornecedorNome || "",
    numeroNF: c.numeroNF || "",
    previsto: !definitivo,
    descricao: `Compra: ${c.titulo || ""}${definitivo ? (c.numeroNF ? ` - NF ${c.numeroNF}` : "") : " (previsto)"}`,
  };
  if (!atual) {
    return {
      ...conta, tipo: "PAGAR", categoria: "Materiais", status: "ABERTO", origem: "compra", compraId: id,
      obraId: c.demandaTipo === "obra" ? c.demandaId || "" : "",
      obraNome: c.demandaTipo === "obra" ? c.demandaNome || "" : "",
      manutencaoId: c.demandaTipo === "manutencao" ? c.demandaId || "" : "",
      demandaNome: c.demandaNome || "", tipoValor: "realizado", valorPago: 0,
      vencimento, vencimentoSugerido: vencimento, competencia: hoje.slice(0, 7),
    };
  }
  if (atual.status === "CANCELADO") Object.assign(conta, { status: "ABERTO", canceladoPelaCompra: false });
  // o vencimento só muda com a nota, e se ninguém o ajustou
  if (definitivo && atual.previsto && atual.vencimento === atual.vencimentoSugerido) Object.assign(conta, { vencimento, vencimentoSugerido: vencimento });
  return Object.keys(conta).some(k => conta[k] !== atual[k]) ? conta : null;
}

export async function sincronizarPagar(compraId) {
  const compra = (await getDoc(doc(db, "compras", compraId))).data();
  // sem marca, a compra é anterior a esta função: não lê o Financeiro à toa
  if (compra && !compra.gerarPagar) return null;
  const ref = doc(db, "financeiro", `pag_${compraId}`);
  const snap = await getDoc(ref);
  const dados = contaDaCompra(compraId, compra, snap.exists() ? snap.data() : null, hojeBrasilia());
  if (!dados) return null;
  const agora = new Date().toISOString();
  await setDoc(ref, { ...dados, updatedAt: agora, ...(snap.exists() ? {} : { createdAt: agora, autorNome: "Sistema" }) }, { merge: true });
  return snap.exists() ? "atualizada" : "criada";
}
