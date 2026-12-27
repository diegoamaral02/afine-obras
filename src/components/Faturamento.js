// Quadro "Faturamento" do Painel Manutenção
import React, { useMemo, useState } from "react";
import { resumoFaturamento, somar, valorDe } from "../utils/faturamento";
import { exportarExcel } from "../utils/exportExcel";
import { rotuloStatus } from "../constants/manutencao";
import { fmtDate } from "../utils/helpers";

const fmt = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const nomeMes = m => new Date(`${m}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

export default function Faturamento({ manuts, hoje, onAbrir, rotuloNumero = "OT" }) {
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [aberto, setAberto] = useState("");
  const r = useMemo(() => resumoFaturamento(manuts, mes, hoje), [manuts, mes, hoje]);
  const quadros = [
    { id: "faturar", titulo: "Faturar no mês", sub: "concluídas e aprovadas", cor: "#2D6A1F" },
    { id: "previsto", titulo: "Previsto no mês", sub: "aprovadas, ainda não concluídas", cor: "#1A6B8A" },
    { id: "emAprovacao", titulo: "Em aprovação", sub: "orçadas, todos os meses", cor: "#8A5A00" },
    { id: "semAprovacao", titulo: "Concluídas sem aprovação", sub: "no mês, não faturam", cor: "#B83232" },
  ];
  const lista = aberto ? [...r[aberto]].sort((a, b) => valorDe(b) - valorDe(a)) : [];
  const linhas = () => lista.map(m => ({
    ot: m.numeroOT || "", agencia: m.agencia || m.agenciaNome || m.cliente || "", titulo: m.titulo || "",
    status: rotuloStatus(m.status), data: m.dataFat ? fmtDate(m.dataFat) + (m.estimada ? " (estimada)" : "") : fmtDate(m.dataPrevista) || "", valor: valorDe(m),
  }));
  const excel = () => exportarExcel(linhas(), `faturamento_${aberto}_${mes}`, [
    { key: "ot", header: rotuloNumero }, { key: "agencia", header: "Agência" }, { key: "titulo", header: "Título" },
    { key: "status", header: "Status" }, { key: "data", header: "Data" }, { key: "valor", header: "Valor", format: v => Number(v).toFixed(2).replace(".", ",") },
  ]);
  const celula = { padding: "6px 8px", borderTop: "1px solid var(--border)", textAlign: "left" };

  return (
    <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 10, padding: 14, marginBottom: 20 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <strong style={{ fontSize: 14 }}>Faturamento</strong>
        <input type="month" value={mes} onChange={e => setMes(e.target.value || mes)} aria-label="Mês" style={{ width: 180 }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10 }}>
        {quadros.map(q => (
          <button key={q.id} type="button" onClick={() => setAberto(a => a === q.id ? "" : q.id)}
            style={{ textAlign: "left", cursor: "pointer", borderRadius: 10, padding: 12, background: aberto === q.id ? "#FFFBEA" : "#fff", border: `1px solid ${aberto === q.id ? "#F5C800" : "var(--border)"}` }}>
            <div style={{ fontSize: 11, textTransform: "uppercase", color: "#7A7A7A" }}>{q.titulo}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: q.cor, margin: "4px 0" }}>{fmt(somar(r[q.id]))}</div>
            <div style={{ fontSize: 11, color: "#7A7A7A" }}>{r[q.id].length} demanda(s) · {q.sub}</div>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 10, fontSize: 13 }}>
        <span>Projeção do mês (faturar + previsto): <strong>{fmt(somar(r.faturar) + somar(r.previsto))}</strong></span>
        {r.proximos.map(p => <span key={p.mes} style={{ color: "#555" }}>{nomeMes(p.mes)}: <strong>{fmt(p.valor)}</strong></span>)}
      </div>
      {r.faturar.some(m => m.estimada) && (
        <div style={{ fontSize: 11, color: "#8A5A00", marginTop: 6 }}>
          {r.faturar.filter(m => m.estimada).length} demanda(s) sem data de conclusão: o mês foi estimado pela data limite.
        </div>
      )}
      {aberto && (
        <div style={{ marginTop: 10, maxHeight: 340, overflow: "auto" }}>
          <button type="button" className="btn btn-sm" onClick={excel} disabled={!lista.length}>Excel</button>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, marginTop: 6 }}>
            <thead><tr>{[rotuloNumero, "Agência", "Título", "Status", "Data", "Valor"].map(h => <th key={h} style={celula}>{h}</th>)}</tr></thead>
            <tbody>
              {linhas().map((l, i) => (
                <tr key={lista[i].id} onClick={() => onAbrir(lista[i])} style={{ cursor: "pointer" }}>
                  {[l.ot, l.agencia, l.titulo, l.status, l.data, fmt(l.valor)].map((v, k) => <td key={k} style={celula}>{v}</td>)}
                </tr>
              ))}
              {!lista.length && <tr><td style={celula} colSpan={6}>Nenhuma demanda.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
