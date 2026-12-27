// Conta a receber de manutenções e emergenciais concluídos com orçamento aprovado
import { comoManutencao } from "./emergencial";
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "../firebase";
import { aprovada, valorDe } from "./faturamento";
import { hojeBrasilia } from "./hojeBrasilia";

export function dadosReceber(id, m, hoje, origem = "manutencao") {
  const conclusao = String(m.dataConclusao || hoje).slice(0, 10);
  const [a, mes] = conclusao.split("-").map(Number);
  // vencimento sugerido: dia 15 do mês seguinte à conclusão
  const vencimento = new Date(Date.UTC(a, mes, 15)).toISOString().slice(0, 10);
  return {
    tipo: "RECEBER", categoria: "Medição / BM", status: "ABERTO", origem,
    descricao: [m.numeroOT && `OT ${m.numeroOT}`, m.agencia || m.agenciaNome, m.titulo].filter(Boolean).join(" - "),
    demandaId: id, demandaNome: m.titulo || "", obraId: "",
    obraNome: m.clienteNome || m.cliente || "", cliente: m.clienteNome || m.cliente || "",
    valor: valorDe(m), valorPago: 0, vencimento, competencia: conclusao.slice(0, 7),
  };
}

// criar: ids que acabaram de ficar faturáveis; atualizar: ids cujo valor mudou
export async function lancarReceber(criar = [], atualizar = [], colecao = "manutencoes") {
  let criadas = 0, atualizadas = 0;
  for (const id of new Set([...criar, ...atualizar])) {
    const dados = (await getDoc(doc(db, colecao, id))).data();
    const emergencial = colecao === "emergenciais";
    const m = dados && emergencial ? comoManutencao(dados) : dados;
    if (!m || m.status !== "CONCLUÍDA" || !aprovada(m)) continue;
    const ja = await getDocs(query(collection(db, "financeiro"), where("demandaId", "==", id)));
    const conta = ja.docs.find(d => d.data().tipo === "RECEBER");
    const agora = new Date().toISOString();
    if (conta) {
      // só mexe em conta ainda em aberto
      if (conta.data().status !== "ABERTO" || Number(conta.data().valor) === valorDe(m)) continue;
      await updateDoc(conta.ref, { valor: valorDe(m), updatedAt: agora });
      atualizadas++;
    } else if (criar.includes(id)) {
      await setDoc(doc(db, "financeiro", `rec_${id}`), { ...dadosReceber(id, m, hojeBrasilia(), emergencial ? "emergencial" : "manutencao"), createdAt: agora, updatedAt: agora, autorNome: "Sistema" });
      criadas++;
    }
  }
  return { criadas, atualizadas };
}

// quais itens de uma importação podem gerar ou corrigir conta
export function idsParaReceber(itens) {
  const criar = [], atualizar = [];
  itens.forEach(({ id, dados }) => {
    if (dados.statusAprovacao === "Aprovado" || dados.status === "CONCLUÍDA") criar.push(id);
    else if ("valorServico" in dados) atualizar.push(id);
  });
  return [criar, atualizar];
}
