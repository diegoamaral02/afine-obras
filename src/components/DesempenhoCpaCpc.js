import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { fmtDate } from "../utils/helpers";
import { META, REGIOES, regiaoDe, resultado, indicador, mesDe, semanaDe, ultimosMeses } from "../utils/cpaCpc";

const COR = { cpa: "#185FA5", cpc: "#E0A800" };
const nomeMes = m => ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][Number(m.slice(5)) - 1] + "/" + m.slice(2, 4);
const agenciaDe = m => m.agencia || m.agenciaNome || "";
const num = v => String(v).replace(".", ",");

export default function DesempenhoCpaCpc({ manuts, hoje, onAbrir }) {
  const [clientes, setClientes] = useState([]);
  const [f, setF] = useState({ cliente: "", agencia: "", regiao: "", demanda: "" });
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [visao, setVisao] = useState("mes");
  const [semana, setSemana] = useState(0);

  useEffect(() => onSnapshot(collection(db, "clientes"), s => setClientes(s.docs.map(d => ({ id: d.id, ...d.data() })))), []);

  const base = useMemo(() => {
    const agencias = new Map(clientes.flatMap(c => c.agencias || []).map(a => [a.id, a]));
    return manuts.filter(m => m.status !== "CANCELADA").map(m => {
      const a = agencias.get(m.agenciaId) || {};
      return { ...m, regiao: regiaoDe(m.cep || a.cep, m.cidade || a.cidade) };
    });
  }, [manuts, clientes]);

  const unicos = fn => [...new Set(base.map(fn).filter(Boolean))].sort();
  const busca = f.demanda.trim().toLowerCase();
  const lista = base.filter(m =>
    (!f.cliente || m.cliente === f.cliente) &&
    (!f.agencia || agenciaDe(m) === f.agencia) &&
    (!f.regiao || m.regiao === f.regiao) &&
    (!busca || [m.titulo, m.numeroOT, m.numeroCaso].some(v => String(v || "").toLowerCase().includes(busca))));

  const meses = ultimosMeses(hoje);
  const doMes = lista.filter(m => mesDe(m) === mes);
  const anterior = ultimosMeses(mes + "-01", 2)[0];
  const grupos = visao === "mes"
    ? meses.map(k => ({ id: k, rotulo: nomeMes(k), itens: lista.filter(m => mesDe(m) === k) }))
    : [1, 2, 3, 4, 5].map(n => ({ id: n, rotulo: `Sem ${n}`, itens: doMes.filter(m => semanaDe(m) === n) }));
  const recorte = visao === "semana" && semana ? doMes.filter(m => semanaDe(m) === semana) : doMes;
  const falhas = recorte.filter(m => resultado(m, "cpa", hoje) === false || resultado(m, "cpc", hoje) === false);
  const semInfo = recorte.filter(m => resultado(m, "cpa", hoje) === null && resultado(m, "cpc", hoje) === null).length;

  const mudar = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const campo = { padding: "6px 9px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 12, minWidth: 130 };
  const botao = ativo => ({ ...campo, minWidth: 0, cursor: "pointer", background: ativo ? "#1A1A1A" : "#fff", color: ativo ? "#F5C800" : "#333" });

  const cartao = tipo => {
    const agora = indicador(doMes, tipo, hoje), antes = indicador(lista.filter(m => mesDe(m) === anterior), tipo, hoje);
    const dif = agora.pct === null || antes.pct === null ? null : Math.round((agora.pct - antes.pct) * 10) / 10;
    const abaixo = agora.pct !== null && agora.pct < META;
    return (
      <div key={tipo} style={{ border: `1px solid ${abaixo ? "#B83232" : "var(--border)"}`, borderRadius: 8, padding: "10px 14px", background: abaixo ? "#FCEAEA" : "#fff" }}>
        <div style={{ fontSize: 11, color: "#7A7A7A" }}>{tipo.toUpperCase()} · {nomeMes(mes)}{mes === hoje.slice(0, 7) ? " (parcial)" : ""}</div>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{agora.pct === null ? "–" : `${num(agora.pct)}%`}</div>
        <div style={{ fontSize: 12 }}>{agora.ok} de {agora.total} atendidas</div>
        {dif !== null && (
          <div style={{ fontSize: 12, fontWeight: 600, color: dif > 0 ? "#2D6A1F" : dif < 0 ? "#B83232" : "#555" }}>
            {dif > 0 ? `▲ melhorou ${num(dif)} pontos` : dif < 0 ? `▼ piorou ${num(-dif)} pontos` : "= igual"} vs {nomeMes(anterior)}
          </div>
        )}
        {abaixo && <div style={{ fontSize: 12, fontWeight: 700, color: "#B83232" }}>⚠ Abaixo da meta de {META}%</div>}
      </div>
    );
  };

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 14, marginBottom: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Desempenho CPA e CPC <span style={{ fontSize: 11, fontWeight: 400, color: "#7A7A7A" }}>meta {META}% · pelo mês do Limite de Conclusão</span></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        <select value={f.cliente} onChange={mudar("cliente")} style={campo}><option value="">Todos os clientes</option>{unicos(m => m.cliente).map(v => <option key={v}>{v}</option>)}</select>
        <select value={f.agencia} onChange={mudar("agencia")} style={{ ...campo, maxWidth: 240 }}><option value="">Todas as agências</option>{unicos(agenciaDe).map(v => <option key={v}>{v}</option>)}</select>
        <select value={f.regiao} onChange={mudar("regiao")} style={campo}><option value="">Todas as regiões</option>{REGIOES.map(v => <option key={v}>{v}</option>)}</select>
        <input value={f.demanda} onChange={mudar("demanda")} placeholder="Demanda (OT ou título)" style={campo} />
        <select value={mes} onChange={e => { setMes(e.target.value); setSemana(0); }} style={campo}>{meses.map(k => <option key={k} value={k}>{nomeMes(k)}</option>)}</select>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 8, marginBottom: 10 }}>{["cpa", "cpc"].map(cartao)}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6 }}>
        <button type="button" style={botao(visao === "mes")} onClick={() => { setVisao("mes"); setSemana(0); }}>Por mês</button>
        <button type="button" style={botao(visao === "semana")} onClick={() => setVisao("semana")}>Semanas de {nomeMes(mes)}</button>
        {["cpa", "cpc"].map(t => <span key={t} style={{ fontSize: 11 }}><span style={{ display: "inline-block", width: 9, height: 9, background: COR[t], marginRight: 4 }} />{t.toUpperCase()}</span>)}
        <span style={{ fontSize: 11, color: "#B83232" }}>- - - meta</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <div style={{ display: "flex", gap: 6, minWidth: grupos.length * 64 }}>
          {grupos.map(g => {
            const ativo = visao === "mes" ? g.id === mes : g.id === semana;
            return (
              <button key={g.id} type="button" aria-pressed={ativo}
                onClick={() => { if (visao === "mes") setMes(g.id); else setSemana(s => (s === g.id ? 0 : g.id)); }}
                style={{ flex: 1, border: "none", borderRadius: 6, background: ativo ? "#F1EFE8" : "none", cursor: "pointer", padding: "4px 2px" }}>
                <div style={{ position: "relative", height: 140, display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 3 }}>
                  <div style={{ position: "absolute", left: 0, right: 0, bottom: `${META}%`, borderTop: "1px dashed #B83232" }} />
                  {["cpa", "cpc"].map(t => {
                    const { pct } = indicador(g.itens, t, hoje);
                    return <div key={t} style={{ width: 26, height: `${pct || 0}%`, background: COR[t], borderRadius: "3px 3px 0 0" }} />;
                  })}
                </div>
                <div style={{ display: "flex", justifyContent: "center", gap: 6, fontSize: 11 }}>
                  {["cpa", "cpc"].map(t => {
                    const { pct } = indicador(g.itens, t, hoje);
                    return <span key={t} style={{ color: pct !== null && pct < META ? "#B83232" : "#333", fontWeight: 600 }}>{pct === null ? "–" : Math.floor(pct)}</span>;
                  })}
                </div>
                <div style={{ fontSize: 11, color: "#7A7A7A" }}>{g.rotulo}</div>
              </button>
            );
          })}
        </div>
      </div>
      {visao === "semana" && <div style={{ fontSize: 11, color: "#7A7A7A" }}>Semana 1 = dias 1 a 7, semana 2 = 8 a 14, e assim por diante.</div>}
      <div style={{ fontSize: 12, fontWeight: 700, marginTop: 10 }}>
        Não atendidas em {nomeMes(mes)}{semana && visao === "semana" ? ` · semana ${semana}` : ""} ({falhas.length})
        {semInfo > 0 && <span style={{ fontWeight: 400, color: "#7A7A7A" }}> · {semInfo} fora da conta (sem informação ou ainda no prazo)</span>}
      </div>
      <div style={{ maxHeight: 260, overflowY: "auto" }}>
        {falhas.map(m => (
          <button key={m.id} type="button" onClick={() => onAbrir(m)}
            style={{ display: "flex", flexWrap: "wrap", gap: 10, width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--border)", background: "none", padding: "7px 2px", fontSize: 12, cursor: "pointer" }}>
            <strong style={{ color: "#185FA5" }}>{m.numeroCaso || m.numeroOT || "S/OT"}</strong>
            <span style={{ flex: 1, minWidth: 140 }}>{agenciaDe(m) || m.cliente || m.titulo}</span>
            <span style={{ color: "#B83232", fontWeight: 700 }}>{["cpa", "cpc"].filter(t => resultado(m, t, hoje) === false).join(" + ").toUpperCase()}</span>
            <span style={{ color: "#7A7A7A" }}>{m.regiao} · limite {fmtDate(m.dataPrevista)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
