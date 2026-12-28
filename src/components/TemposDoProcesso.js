// Aba "Tempos do processo" de Manutenção, Obras e Emergencial (só escritório)
import React, { useState } from "react";
import { ETAPAS, marcosDe, duracoes, media, mesAnterior, naJanela } from "../utils/tempos";
import { clientesDoModulo, ehDoCliente } from "../utils/clientesModulo";
import { exportarExcel } from "../utils/exportExcel";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { useAuth } from "../contexts/AuthContext";
import { isCampo, isExterno } from "../constants/departamentos";

const num = v => v === null ? "–" : v.toFixed(1).replace(".", ",");
const nomeMes = m => new Date(`${m}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const caixa = { background: "#fff", border: "1px solid var(--border)", borderRadius: 10, padding: 12 };
const celula = { padding: "6px 8px", borderTop: "1px solid var(--border)", textAlign: "left" };

export function AbasTempos({ tempos, onMudar, extra }) {
  const { userProfile } = useAuth();
  // só escritório
  if (isCampo(userProfile) || isExterno(userProfile)) return null;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
      {[["Demandas", false], ["⏱ Tempos do processo", true]].map(([nome, v]) => (
        <button key={nome} type="button" className={`btn btn-sm${tempos === v ? " btn-primary" : ""}`} aria-pressed={tempos === v} onClick={() => onMudar(v)}>{nome}</button>
      ))}
      {extra}
    </div>
  );
}

const MODULO = { manutencoes: "manutencao", obras: "obras", emergenciais: "emergencial" };
const doCliente = (colecao, d, c) => colecao === "emergenciais" ? (d.agencias || []).some(a => a.clienteId === c.id) : ehDoCliente(d, c);
const rotulo = (colecao, d) => colecao === "manutencoes"
  ? [d.numeroOT && `OT ${d.numeroOT}`, d.agencia || d.agenciaNome, d.titulo]
  : colecao === "obras" ? [d.nome, d.agenciaNome]
  : [d.processo, (d.agencias || []).map(a => a.agenciaNome).filter(Boolean).join(", "), d.sintoma];

export default function TemposDoProcesso({ colecao, demandas, clientes, clienteInicial = "" }) {
  const hoje = hojeBrasilia();
  const lista = clientesDoModulo(clientes, MODULO[colecao]);
  const [clienteId, setClienteId] = useState(clienteInicial);
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [semana, setSemana] = useState(0);
  const cliente = clienteId === "todos" ? null : lista.find(c => c.id === clienteId) || lista[0] || null;

  const linhas = demandas
    .filter(d => !["CANCELADA", "CANCELADO"].includes(d.status) && (!cliente || doCliente(colecao, d, cliente)))
    .map(d => { const marcos = marcosDe(colecao, d, hoje); return { id: d.id, nome: rotulo(colecao, d).filter(Boolean).join(" · ") || "Demanda", marcos, dias: duracoes(marcos) }; });
  const antes = mesAnterior(mes);
  const quadros = ETAPAS.map(e => ({ ...e, atual: media(linhas, e.id, mes, semana), passado: media(linhas, e.id, antes, semana) }));
  const total = media(linhas, "total", mes, semana), totalAntes = media(linhas, "total", antes, semana);
  const maior = Math.max(1, ...quadros.flatMap(q => [q.atual.media || 0, q.passado.media || 0]));
  // demandas que entraram ou avançaram na janela
  const daJanela = linhas.filter(l => Object.values(l.marcos).some(d => d && naJanela(d, mes, semana)))
    .sort((a, b) => b.marcos.entrada.localeCompare(a.marcos.entrada));
  const data = d => d ? d.split("-").reverse().join("/") : "–";
  const comparar = (a, p) => {
    if (a === null || p === null) return <span style={{ color: "#7A7A7A" }}>sem comparação</span>;
    const d = a - p;
    if (Math.abs(d) < 0.05) return <span style={{ color: "#7A7A7A" }}>igual ao mês anterior</span>;
    return <span style={{ color: d < 0 ? "#2D6A1F" : "#B83232" }}>{d < 0 ? "↓" : "↑"} {num(Math.abs(d))} que no mês anterior</span>;
  };
  const excel = () => exportarExcel(daJanela.map(l => ({ nome: l.nome, entrada: data(l.marcos.entrada), ...l.dias })), `tempos_${mes}`, [
    { key: "nome", header: "Demanda" }, { key: "entrada", header: "Entrada" },
    ...ETAPAS.map(e => ({ key: e.id, header: e.nome })), { key: "total", header: "Total (dias úteis)" },
  ]);

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {[...lista, ...(lista.length > 1 ? [{ id: "todos", nome: "Todos" }] : [])].map(c => {
          const ativo = c.id === "todos" ? clienteId === "todos" : cliente?.id === c.id;
          return <button key={c.id} type="button" className={`btn btn-sm${ativo ? " btn-primary" : ""}`} aria-pressed={ativo} onClick={() => setClienteId(c.id)}>{c.razaoSocial || c.nomeFantasia || c.nome}</button>;
        })}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <input type="month" aria-label="Mês" value={mes} onChange={e => setMes(e.target.value || mes)} style={{ width: 180 }} />
        <select aria-label="Semana" value={semana} onChange={e => setSemana(Number(e.target.value))} style={{ width: 220 }}>
          <option value={0}>Mês inteiro</option>
          {["1 a 7", "8 a 14", "15 a 21", "22 a 28", "29 a 31"].map((d, i) => <option key={d} value={i + 1}>Semana {i + 1} (dias {d})</option>)}
        </select>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10, marginBottom: 10 }}>
        {[...quadros, { id: "total", nome: "Total: entrada à conclusão", atual: total, passado: totalAntes }].map(q => (
          <div key={q.id} style={caixa}>
            <div style={{ fontSize: 12, color: "#555" }}>{q.nome}</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{num(q.atual.media)}{q.atual.media !== null && <span style={{ fontSize: 12, fontWeight: 400 }}> dias úteis</span>}</div>
            <div style={{ fontSize: 11 }}>{comparar(q.atual.media, q.passado.media)}</div>
            <div style={{ fontSize: 11, color: "#7A7A7A" }}>{q.atual.qtd} demanda(s)</div>
          </div>
        ))}
      </div>

      <div style={{ ...caixa, marginBottom: 10 }}>
        <strong style={{ fontSize: 14 }}>Dias por etapa</strong>
        <div style={{ fontSize: 11, color: "#7A7A7A", marginBottom: 8 }}>Escuro: {nomeMes(mes)}. Claro: {nomeMes(antes)}.</div>
        {quadros.map(q => (
          <div key={q.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ width: 150, fontSize: 12 }}>{q.nome}</span>
            <span style={{ flex: 1 }}>
              {[[q.atual.media, "#1A1A1A"], [q.passado.media, "#C9C9C9"]].map(([v, cor]) => (
                <span key={cor} style={{ display: "block", height: 8, width: `${((v || 0) / maior) * 100}%`, background: cor }} />
              ))}
            </span>
            <span style={{ width: 80, fontSize: 11, textAlign: "right" }}>{num(q.atual.media)} / {num(q.passado.media)}</span>
          </div>
        ))}
      </div>

      <div style={{ ...caixa, overflowX: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <strong style={{ fontSize: 14 }}>Por demanda ({daJanela.length})</strong>
          <button type="button" className="btn btn-sm" onClick={excel} disabled={!daJanela.length}>Excel</button>
        </div>
        <div style={{ maxHeight: 420, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead><tr>{["Demanda", "Entrada", ...ETAPAS.map(e => e.nome), "Total"].map(h => <th key={h} style={celula}>{h}</th>)}</tr></thead>
            <tbody>
              {daJanela.slice(0, 300).map(l => (
                <tr key={l.id}>
                  <td style={celula}>{l.nome}</td><td style={celula}>{data(l.marcos.entrada)}</td>
                  {[...ETAPAS.map(e => e.id), "total"].map(k => <td key={k} style={celula}>{l.dias[k] ?? "–"}</td>)}
                </tr>
              ))}
              {!daJanela.length && <tr><td style={celula} colSpan={9}>Nenhuma demanda no período.</td></tr>}
            </tbody>
          </table>
        </div>
        {daJanela.length > 300 && <div style={{ fontSize: 11, color: "#7A7A7A" }}>Mostrando 300 de {daJanela.length}. O Excel traz todas.</div>}
      </div>
      <div style={{ fontSize: 11, color: "#7A7A7A", marginTop: 8 }}>
        Dias úteis (segunda a sexta, sem descontar feriados). "–" significa que falta uma das datas. O registro automático das datas começou em 25/12/2026.
      </div>
    </div>
  );
}
