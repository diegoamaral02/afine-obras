import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { fmtDate } from "../utils/helpers";
import { META, REGIOES, regiaoDe, ultimosMeses } from "../utils/cpaCpc";

const COR = { obra: "#185FA5", emerg: "#E0A800" };
const NOME = { obra: "Obras", emerg: "Emergenciais" };
const nomeMes = m => ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][Number(m.slice(5)) - 1] + "/" + m.slice(2, 4);
const num = v => String(v).replace(".", ",");
const dia = v => String(v || "").slice(0, 10);

// true no prazo, false fora do prazo, null fora da conta (sem data ou ainda no prazo)
export function noPrazo(d, hoje) {
  if (!d.prazo) return null;
  if (d.concluida) return d.conclusao ? d.conclusao <= d.prazo : null;
  return d.prazo < hoje ? false : null;
}

function indicador(lista, hoje) {
  const r = lista.map(d => noPrazo(d, hoje)).filter(x => x !== null);
  const ok = r.filter(Boolean).length;
  return { ok, total: r.length, pct: r.length ? Math.floor((ok / r.length) * 1000) / 10 : null };
}

const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const mesDe = d => d.prazo.slice(0, 7);
const semanaDe = d => Math.ceil(Number(d.prazo.slice(8, 10)) / 7);

export default function DesempenhoPrazo({ obras, emerg, hoje }) {
  const [clientes, setClientes] = useState([]);
  const [f, setF] = useState({ tipo: "", cliente: "", agencia: "", regiao: "", demanda: "" });
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [visao, setVisao] = useState("mes");
  const [semana, setSemana] = useState(0);

  useEffect(() => onSnapshot(collection(db, "clientes"), s => setClientes(s.docs.map(d => ({ id: d.id, ...d.data() })))), []);

  const base = useMemo(() => {
    const agencias = new Map(clientes.flatMap(c => c.agencias || []).map(a => [a.id, a]));
    const regiao = (id, cidade) => {
      const a = agencias.get(id) || {};
      return regiaoDe(a.cep, a.cidade || cidade);
    };
    return [
      ...obras.map(o => ({
        id: o.id, tipo: "obra", status: o.status || "",
        clientes: [o.cliente].filter(Boolean), agencias: [o.agenciaNome].filter(Boolean),
        regiao: regiao(o.agenciaId), nome: o.nome || "", numero: o.numeroOT || "",
        prazo: dia(o.termino), conclusao: dia(o.conclusaoReal),
      })),
      ...emerg.map(e => {
        const ags = e.agencias || [];
        return {
          id: e.id, tipo: "emerg", status: e.status || "",
          clientes: [...new Set(ags.map(a => a.clienteNome).filter(Boolean))], agencias: ags.map(a => a.agenciaNome).filter(Boolean),
          regiao: regiao(ags[0]?.agenciaId, ags[0]?.cidade), nome: e.sintoma || "", numero: e.processo || "",
          prazo: dia(e.previsaoConclusao), conclusao: dia(e.conclusaoReal),
        };
      }),
    ].filter(d => d.status !== "CANCELADA").map(d => ({ ...d, concluida: d.status === "CONCLUÍDA" }));
  }, [obras, emerg, clientes]);

  const unicos = fn => [...new Set(base.flatMap(fn).filter(Boolean))].sort();
  const busca = f.demanda.trim().toLowerCase();
  const lista = base.filter(d =>
    (!f.tipo || d.tipo === f.tipo) &&
    (!f.cliente || d.clientes.includes(f.cliente)) &&
    (!f.agencia || d.agencias.includes(f.agencia)) &&
    (!f.regiao || d.regiao === f.regiao) &&
    (!busca || [d.nome, d.numero].some(v => String(v).toLowerCase().includes(busca))));
  const tipos = f.tipo ? [f.tipo] : ["obra", "emerg"];

  const meses = ultimosMeses(hoje);
  const doMes = lista.filter(d => mesDe(d) === mes);
  const anterior = ultimosMeses(mes + "-01", 2)[0];
  const grupos = visao === "mes"
    ? meses.map(k => ({ id: k, rotulo: nomeMes(k), itens: lista.filter(d => mesDe(d) === k) }))
    : [1, 2, 3, 4, 5].map(n => ({ id: n, rotulo: `Sem ${n}`, itens: doMes.filter(d => semanaDe(d) === n) }));
  const recorte = visao === "semana" && semana ? doMes.filter(d => semanaDe(d) === semana) : doMes;
  const atraso = d => diasEntre(d.prazo, d.concluida ? d.conclusao : hoje);
  const falhas = recorte.filter(d => noPrazo(d, hoje) === false).sort((a, b) => atraso(b) - atraso(a));
  const semConta = recorte.filter(d => noPrazo(d, hoje) === null).length;

  const abertos = lista.filter(d => !d.concluida);
  const situacoes = Object.entries(abertos.reduce((r, d) => ({ ...r, [d.status || "SEM SITUAÇÃO"]: (r[d.status || "SEM SITUAÇÃO"] || 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1]);

  const mudar = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  const campo = { padding: "6px 9px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 12, minWidth: 130 };
  const botao = ativo => ({ ...campo, minWidth: 0, cursor: "pointer", background: ativo ? "#1A1A1A" : "#fff", color: ativo ? "#F5C800" : "#333" });
  const caixa = { border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 14 };

  const cartao = tipo => {
    const doTipo = l => l.filter(d => d.tipo === tipo);
    const agora = indicador(doTipo(doMes), hoje), antes = indicador(doTipo(lista.filter(d => mesDe(d) === anterior)), hoje);
    const dif = agora.pct === null || antes.pct === null ? null : Math.round((agora.pct - antes.pct) * 10) / 10;
    const abaixo = agora.pct !== null && agora.pct < META;
    return (
      <div key={tipo} style={{ border: `1px solid ${abaixo ? "#B83232" : "var(--border)"}`, borderRadius: 8, padding: "10px 14px", background: abaixo ? "#FCEAEA" : "#fff" }}>
        <div style={{ fontSize: 11, color: "#7A7A7A" }}>{NOME[tipo].toUpperCase()} NO PRAZO · {nomeMes(mes)}{mes === hoje.slice(0, 7) ? " (parcial)" : ""}</div>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{agora.pct === null ? "–" : `${num(agora.pct)}%`}</div>
        <div style={{ fontSize: 12 }}>{agora.ok} de {agora.total} no prazo</div>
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
    <div style={{ marginBottom: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={caixa}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Desempenho de prazo <span style={{ fontSize: 11, fontWeight: 400, color: "#7A7A7A" }}>meta {META}% · pelo mês do prazo</span></div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          <select aria-label="Tipo" value={f.tipo} onChange={mudar("tipo")} style={campo}><option value="">Obras e emergenciais</option><option value="obra">Só obras</option><option value="emerg">Só emergenciais</option></select>
          <select aria-label="Cliente" value={f.cliente} onChange={mudar("cliente")} style={campo}><option value="">Todos os clientes</option>{unicos(d => d.clientes).map(v => <option key={v}>{v}</option>)}</select>
          <select aria-label="Agência" value={f.agencia} onChange={mudar("agencia")} style={{ ...campo, maxWidth: 240 }}><option value="">Todas as agências</option>{unicos(d => d.agencias).map(v => <option key={v}>{v}</option>)}</select>
          <select aria-label="Região" value={f.regiao} onChange={mudar("regiao")} style={campo}><option value="">Todas as regiões</option>{REGIOES.map(v => <option key={v}>{v}</option>)}</select>
          <input aria-label="Demanda" value={f.demanda} onChange={mudar("demanda")} placeholder="Demanda (nome ou número)" style={campo} />
          <select aria-label="Mês" value={mes} onChange={e => { setMes(e.target.value); setSemana(0); }} style={campo}>{meses.map(k => <option key={k} value={k}>{nomeMes(k)}</option>)}</select>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 8, marginBottom: 10 }}>{tipos.map(cartao)}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 6 }}>
          <button type="button" style={botao(visao === "mes")} onClick={() => { setVisao("mes"); setSemana(0); }}>Por mês</button>
          <button type="button" style={botao(visao === "semana")} onClick={() => setVisao("semana")}>Semanas de {nomeMes(mes)}</button>
          {tipos.map(t => <span key={t} style={{ fontSize: 11 }}><span style={{ display: "inline-block", width: 9, height: 9, background: COR[t], marginRight: 4 }} />{NOME[t]}</span>)}
          <span style={{ fontSize: 11, color: "#B83232" }}>- - - meta</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <div style={{ display: "flex", gap: 6, minWidth: grupos.length * 64 }}>
            {grupos.map(g => {
              const ativo = visao === "mes" ? g.id === mes : g.id === semana;
              const barras = tipos.map(t => ({ t, pct: indicador(g.itens.filter(d => d.tipo === t), hoje).pct }));
              return (
                <button key={g.id} type="button" aria-pressed={ativo}
                  onClick={() => { if (visao === "mes") setMes(g.id); else setSemana(s => (s === g.id ? 0 : g.id)); }}
                  style={{ flex: 1, border: "none", borderRadius: 6, background: ativo ? "#F1EFE8" : "none", cursor: "pointer", padding: "4px 2px" }}>
                  <div style={{ position: "relative", height: 140, display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 3 }}>
                    <div style={{ position: "absolute", left: 0, right: 0, bottom: `${META}%`, borderTop: "1px dashed #B83232" }} />
                    {barras.map(b => <div key={b.t} style={{ width: 26, height: `${b.pct || 0}%`, background: COR[b.t], borderRadius: "3px 3px 0 0" }} />)}
                  </div>
                  <div style={{ display: "flex", justifyContent: "center", gap: 6, fontSize: 11 }}>
                    {barras.map(b => <span key={b.t} style={{ color: b.pct !== null && b.pct < META ? "#B83232" : "#333", fontWeight: 600 }}>{b.pct === null ? "–" : Math.floor(b.pct)}</span>)}
                  </div>
                  <div style={{ fontSize: 11, color: "#7A7A7A" }}>{g.rotulo}</div>
                </button>
              );
            })}
          </div>
        </div>
        {visao === "semana" && <div style={{ fontSize: 11, color: "#7A7A7A" }}>Semana 1 = dias 1 a 7, semana 2 = 8 a 14, e assim por diante.</div>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))", gap: 10, alignItems: "start" }}>
        <div style={caixa}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Abertos por situação ({abertos.length})</div>
          {situacoes.length === 0 && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nada em aberto.</div>}
          {situacoes.map(([nome, qtd]) => (
            <div key={nome} style={{ fontSize: 12, padding: "4px 0" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>{nome}</span><strong>{qtd}</strong></div>
              <div style={{ height: 5, background: "#F1EFE8", borderRadius: 3 }}><div style={{ width: `${(qtd / abertos.length) * 100}%`, height: "100%", background: "#185FA5", borderRadius: 3 }} /></div>
            </div>
          ))}
        </div>
        <div style={caixa}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
            Fora do prazo em {nomeMes(mes)}{semana && visao === "semana" ? ` · semana ${semana}` : ""} ({falhas.length})
            {semConta > 0 && <span style={{ fontWeight: 400, color: "#7A7A7A" }}> · {semConta} fora da conta (sem data de conclusão ou ainda no prazo)</span>}
          </div>
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {falhas.map(d => (
              <div key={d.tipo + d.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, borderBottom: "1px solid var(--border)", padding: "7px 2px", fontSize: 12 }}>
                <strong style={{ color: "#185FA5" }}>{d.numero || (d.tipo === "obra" ? "Obra" : "Emergencial")}</strong>
                <span style={{ flex: 1, minWidth: 120 }}>{d.agencias.join(", ") || d.nome}</span>
                <span style={{ color: "#B83232", fontWeight: 700 }}>{atraso(d)} dia(s)</span>
                <span style={{ color: "#7A7A7A" }}>{d.tipo === "obra" ? "Obra" : "Emergencial"} · prazo {fmtDate(d.prazo)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
