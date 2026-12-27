// Abas "Manutenção" e "Emergencial" do Financeiro: valores faturados, totais e previsão
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { aprovada } from "../utils/faturamento";
import Faturamento from "./Faturamento";

const soma = l => l.reduce((s, m) => s + (Number(m.valorServico) || 0), 0);
const fmt = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const APROVACAO = { Aprovado: "Aprovado", Reprovado: "Rejeitado", Aguardando: "Aguardando Aprovação" };
const numero = v => typeof v === "number" ? v : Number(String(v || "").replace(/[^0-9,]/g, "").replace(",", ".")) || 0;
// o emergencial guarda os mesmos dados com outros nomes
const comoManutencao = e => ({
  ...e,
  valorServico: numero(e.valorOrc), valorOrcamento: 0,
  statusAprovacao: APROVACAO[e.statusOrc] || "",
  dataConclusao: e.conclusaoReal || String(e.concluidoCampoEm || "").slice(0, 10),
  dataPrevista: e.previsaoConclusao || "",
  numeroOT: e.processo || "",
  agencia: (e.agencias || []).map(a => a.agenciaNome).filter(Boolean).join(", "),
  titulo: e.sintoma || "",
});

export default function FinanceiroManutencao({ emergencial = false }) {
  const [manuts, setManuts] = useState(null);
  const navigate = useNavigate();
  useEffect(() => onSnapshot(collection(db, emergencial ? "emergenciais" : "manutencoes"), s => setManuts(s.docs.map(d => {
    const item = { id: d.id, ...d.data() };
    return emergencial ? comoManutencao(item) : item;
  }))), [emergencial]);
  if (!manuts) return <div style={{ color: "#7A7A7A", padding: 16 }}>Carregando...</div>;

  const faturado = manuts.filter(m => m.status === "CONCLUÍDA" && aprovada(m));
  const validas = manuts.filter(m => m.status !== "CANCELADA");
  const quadros = [
    { titulo: "Valor faturado", valor: soma(faturado), sub: "concluídas e aprovadas", cor: "#2D6A1F" },
    { titulo: "Valor total", valor: soma(validas), sub: "sem canceladas", cor: "#1A1A1A" },
  ];

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10, marginBottom: 14 }}>
        {quadros.map(q => (
          <div key={q.titulo} style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11, textTransform: "uppercase", color: "#7A7A7A" }}>{q.titulo}</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: q.cor, margin: "4px 0" }}>{fmt(q.valor)}</div>
            <div style={{ fontSize: 11, color: "#7A7A7A" }}>{q.sub}</div>
          </div>
        ))}
      </div>
      <Faturamento manuts={manuts} hoje={hojeBrasilia()} rotuloNumero={emergencial ? "Processo" : "OT"}
        onAbrir={m => emergencial ? navigate("/emergencial") : navigate("/manutencao", { state: { abrirId: m.id } })} />
    </div>
  );
}
