// Demandas em aberto vinculadas ao login (manutenções, emergenciais e obras)
import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../firebase";

export const hojeLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split("T")[0];
};

// "AGUARDANDO VALIDAÇÃO" sai da lista do campo: já foi entregue ao escritório
const ENCERRADO = ["AGUARDANDO VALIDAÇÃO", "CONCLUÍDA", "CONCLUÍDO", "CANCELADA", "CANCELADO"];
const endereco = (...partes) => (partes[0] ? partes.filter(Boolean).join(", ") : "");

const FONTES = [
  ["manutencoes", "alocadoIds", "array-contains"],
  ["manutencoes", "alocadoId", "=="],
  ["emergenciais", "alocadoIds", "array-contains"],
  ["obras", "equipeIds", "array-contains"],
];

function normalizar(colecao, d) {
  if (colecao === "manutencoes") return {
    tipo: "manutencao", id: d.id, doc: d,
    local: d.agencia || d.agenciaNome || d.cliente || "Manutenção",
    titulo: d.titulo || d.sintoma || "",
    endereco: endereco(d.logradouro || d.endereco, d.numero, d.cidade),
    prazo: d.dataPrevista || "", urgente: d.prioridade === "urgente",
  };
  if (colecao === "emergenciais") return {
    tipo: "emergencial", id: d.id, doc: d,
    local: d.agencias?.[0]?.agenciaNome || d.processo || "Emergencial",
    titulo: d.sintoma || d.processo || "",
    endereco: endereco(d.endereco, d.endNumero, d.endCidade),
    prazo: d.previsaoConclusao || "", urgente: true,
  };
  return {
    tipo: "obra", id: d.id, doc: d,
    local: d.agenciaNome || d.nome || "Obra",
    titulo: d.nome || "",
    endereco: endereco(d.logradouro || d.endereco, d.numero, d.cidade),
    prazo: d.prazo || d.dataPrevista || d.dataFim || "", urgente: false,
  };
}

export default function useMeusServicos(uid) {
  const [porFonte, setPorFonte] = useState({});

  useEffect(() => {
    if (!uid) return;
    const parar = FONTES.map(([colecao, campo, op], i) => onSnapshot(
      query(collection(db, colecao), where(campo, op, uid)),
      s => setPorFonte(p => ({ ...p, [i]: s.docs.map(d => normalizar(colecao, { id: d.id, ...d.data() })) })),
      () => setPorFonte(p => ({ ...p, [i]: [] }))
    ));
    return () => parar.forEach(f => f());
  }, [uid]);

  const unicos = new Map();
  Object.values(porFonte).flat().forEach(s => {
    if (!ENCERRADO.includes(s.doc.status)) unicos.set(s.tipo + s.id, s);
  });
  return { servicos: [...unicos.values()], carregando: Object.keys(porFonte).length < FONTES.length };
}
