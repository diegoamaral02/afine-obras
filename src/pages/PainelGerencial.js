// src/pages/PainelGerencial.js — v3: drag & drop + drill-down + comparativo multi-obra
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { fmtDate } from "../utils/helpers";
import DesempenhoPrazo from "../components/DesempenhoPrazo";

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmt = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0 })}`;

// ── Gráfico de barras (SVG puro) ──────────────────────────────────────────────
function EmptyChart({ altura = 80 }) {
  return <div style={{ height: altura, display: "flex", alignItems: "center", justifyContent: "center", color: "#7A7A7A", fontSize: 12, background: "var(--cinza-lt)", borderRadius: 6 }}>Sem dados ainda</div>;
}

function Gauge({ pct = 0, cor = "#F5C800", label = "" }) {
  const r = 36, cx = 44, cy = 44, circ = 2 * Math.PI * r;
  const dash = useMemo(() => (pct / 100) * circ, [pct, circ]);
  return (
    <div style={{ textAlign: "center" }}>
      <svg width={88} height={88} viewBox="0 0 88 88">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#E0DED8" strokeWidth={8} />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={cor} strokeWidth={8}
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
          style={{ transformOrigin: "44px 44px", transform: "rotate(-90deg)", transition: "stroke-dasharray .6s ease" }} />
        <text x={cx} y={cy + 1} textAnchor="middle" dominantBaseline="middle" fontSize={16} fontWeight={700} fill="#1A1A1A">{pct}%</text>
      </svg>
      <div style={{ fontSize: 11, color: "#7A7A7A", marginTop: 2 }}>{label}</div>
    </div>
  );
}

// ── KPICard — clicável para drill-down ────────────────────────────────────────
function KPICard({ label, valor, sub, cor = "#1A1A1A", icon, trend, onClick }) {
  const trendPos = trend > 0;
  return (
    <div className="kpi-proprio"
      onClick={onClick}
      style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 16px", position: "relative", overflow: "hidden", cursor: onClick ? "pointer" : "default", transition: "box-shadow .15s" }}
      onMouseEnter={e => { if (onClick) e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,.1)"; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = ""; }}
    >
      <div style={{ position: "absolute", top: 12, right: 14, fontSize: 22, opacity: .1 }}>{icon}</div>
      <div style={{ fontSize: 10, color: "#7A7A7A", marginBottom: 4, fontWeight: 500, textTransform: "uppercase", letterSpacing: ".04em" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: cor, marginBottom: 4, lineHeight: 1 }}>{valor}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        {trend != null && <span style={{ fontSize: 11, fontWeight: 600, color: trendPos ? "var(--verde)" : "var(--vermelho)" }}>{trendPos ? "↑" : "↓"}{Math.abs(trend)}%</span>}
        {sub && <span style={{ fontSize: 11, color: "#7A7A7A" }}>{sub}</span>}
      </div>
      {onClick && <div style={{ position: "absolute", bottom: 6, right: 10, fontSize: 9, color: "#C0C0C0" }}>ver detalhe →</div>}
    </div>
  );
}

function KPISkeleton() {
  return (
    <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 16px" }}>
      {[60, 100, 40].map((w, i) => (
        <div key={i} style={{ height: i === 1 ? 24 : 12, background: "var(--cinza-lt)", borderRadius: 4, marginBottom: 8, width: `${w}%`, animation: "pulse 1.5s ease-in-out infinite" }} />
      ))}
    </div>
  );
}

// ── Modal de drill-down ───────────────────────────────────────────────────────
function DrillModal({ titulo, colunas, linhas, onFechar }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 700, maxHeight: "80vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{titulo}</div>
          <button onClick={onFechar} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#7A7A7A" }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "12px 20px" }}>
          {linhas.length === 0
            ? <div style={{ color: "#7A7A7A", textAlign: "center", padding: 32 }}>Sem registros</div>
            : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    {colunas.map(c => (
                      <th key={c.key} style={{ textAlign: c.right ? "right" : "left", padding: "6px 8px", borderBottom: "2px solid var(--border)", color: "#7A7A7A", fontWeight: 600, fontSize: 11, textTransform: "uppercase" }}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((row, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid var(--cinza-lt)" }}>
                      {colunas.map(c => (
                        <td key={c.key} style={{ padding: "7px 8px", textAlign: c.right ? "right" : "left", color: c.cor ? c.cor(row) : "#1A1A1A" }}>{c.render ? c.render(row) : row[c.key]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </div>
      </div>
    </div>
  );
}

// ── Widget draggable ──────────────────────────────────────────────────────────
// ── Seção comparativa multi-obra ──────────────────────────────────────────────
function ComparativoObras({ obras, lancs }) {
  const [selecionadas, setSelecionadas] = useState([]);
  const [periodo, setPeriodo] = useState("6");

  const toggle = id => setSelecionadas(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  const hoje = new Date();
  const corte = new Date(hoje);
  corte.setMonth(corte.getMonth() - Number(periodo));
  const corteISO = hojeBrasilia(corte);

  const dados = useMemo(() => {
    return selecionadas.map(id => {
      const obra = obras.find(o => o.id === id);
      const lancsObra = lancs.filter(l => l.obraId === id && l.data >= corteISO);
      const pago    = s => ["PAGO","RECEBIDO"].includes(s);
      const emAberto= s => ["ABERTO","VENCIDO","PARCIAL"].includes(s);
      const rec  = lancsObra.filter(l => l.tipo === "RECEBER" && pago(l.status)).reduce((s, l) => s + (l.valor || 0), 0);
      const pag  = lancsObra.filter(l => l.tipo === "PAGAR"   && pago(l.status)).reduce((s, l) => s + (l.valor || 0), 0);
      const aRec = lancsObra.filter(l => l.tipo === "RECEBER" && emAberto(l.status)).reduce((s, l) => s + (l.valor || 0), 0);
      const aPag = lancsObra.filter(l => l.tipo === "PAGAR"   && emAberto(l.status)).reduce((s, l) => s + (l.valor || 0), 0);
      return { id, nome: obra?.nome || id, prog: obra?.progresso || 0, rec, pag, saldo: rec - pag, aRec, aPag };
    });
  }, [selecionadas, lancs, corteISO, obras]);

  const obrasAtivas = obras.filter(o => o.status === "EM ANDAMENTO");

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}><span className="emo">📐</span> Comparativo multi-obra</div>
          <div style={{ fontSize: 11, color: "#7A7A7A" }}>Selecione obras para comparar lado a lado</div>
        </div>
        <select value={periodo} onChange={e => setPeriodo(e.target.value)}
          style={{ fontSize: 12, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}>
          <option value="3">Últimos 3 meses</option>
          <option value="6">Últimos 6 meses</option>
          <option value="12">Últimos 12 meses</option>
        </select>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        {obrasAtivas.map(o => (
          <button key={o.id} onClick={() => toggle(o.id)}
            style={{ fontSize: 12, padding: "4px 10px", borderRadius: 20, border: "1px solid var(--border)", cursor: "pointer", fontWeight: selecionadas.includes(o.id) ? 700 : 400, background: selecionadas.includes(o.id) ? "var(--afine-yellow-dk)" : "#fff", color: selecionadas.includes(o.id) ? "#fff" : "#1A1A1A" }}>
            {o.nome?.slice(0, 20)}
          </button>
        ))}
        {obrasAtivas.length === 0 && <span style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhuma obra ativa</span>}
      </div>

      {dados.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr>
                {["Obra", "Progresso", "Recebido", "Pago", "Saldo", "A receber", "A pagar"].map(h => (
                  <th key={h} style={{ padding: "6px 10px", borderBottom: "2px solid var(--border)", textAlign: h === "Obra" ? "left" : "right", fontSize: 11, color: "#7A7A7A", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dados.map(d => (
                <tr key={d.id} style={{ borderBottom: "1px solid var(--cinza-lt)" }}>
                  <td style={{ padding: "8px 10px", fontWeight: 600 }}>{d.nome?.slice(0, 24)}</td>
                  <td style={{ padding: "8px 10px", textAlign: "right" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
                      <div style={{ width: 60, height: 6, background: "var(--cinza-lt)", borderRadius: 3 }}>
                        <div style={{ width: `${d.prog}%`, height: "100%", background: "var(--afine-yellow-dk)", borderRadius: 3 }} />
                      </div>
                      <span style={{ fontSize: 11 }}>{d.prog}%</span>
                    </div>
                  </td>
                  <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--verde)", fontWeight: 600 }}>{fmt(d.rec)}</td>
                  <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--vermelho)" }}>{fmt(d.pag)}</td>
                  <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 700, color: d.saldo >= 0 ? "var(--verde)" : "var(--vermelho)" }}>{fmt(d.saldo)}</td>
                  <td style={{ padding: "8px 10px", textAlign: "right", color: "#7A7A7A" }}>{fmt(d.aRec)}</td>
                  <td style={{ padding: "8px 10px", textAlign: "right", color: "#7A7A7A" }}>{fmt(d.aPag)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selecionadas.length === 0 && obrasAtivas.length > 0 && (
        <div style={{ textAlign: "center", color: "#7A7A7A", padding: "24px 0", fontSize: 13 }}>
          Clique nas obras acima para comparar
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// AGUARDANDO VALIDAÇÃO ainda está aberto para o escritório
const emergAberto = e => ["ABERTA", "ABERTO", "EM ANDAMENTO", "AGUARDANDO VALIDAÇÃO"].includes(e.status);

export default function PainelGerencial() {
  const [obras,   setObras]   = useState([]);
  const [lancs,   setLancs]   = useState([]);
  const [emerg,   setEmerg]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [drill,   setDrill]   = useState(null); // { titulo, colunas, linhas }
  useEffect(() => {
    const u1 = onSnapshot(collection(db, "obras"), snap => {
      setObras(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
    const u2 = onSnapshot(collection(db, "financeiro"), snap =>
      setLancs(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
    const u6 = onSnapshot(collection(db, "emergenciais"), snap =>
      setEmerg(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
    return () => { u1(); u2(); u6(); };
  }, []);

  const hoje = hojeBrasilia();

  const obrasStats = useMemo(() => {
    const em3dias = new Date(); em3dias.setDate(em3dias.getDate() + 3);
    const em3ISO  = hojeBrasilia(em3dias);
    const ativas  = obras.filter(o => o.status === "EM ANDAMENTO");
    return {
      ativas,
      concluidas:  obras.filter(o => o.status === "CONCLUÍDA"),
      paralisadas: obras.filter(o => ["PARALISADA","CANCELADA"].includes(o.status)),
      atrasadas:   ativas.filter(o => o.termino && o.termino < hoje && (o.progresso || 0) < 100),
      aVencer:     ativas.filter(o => o.termino && o.termino >= hoje && o.termino <= em3ISO && (o.progresso || 0) < 100),
      progMedio:   ativas.length > 0
        ? Math.round(ativas.reduce((s, o) => s + (o.progresso || 0), 0) / ativas.length)
        : 0,
    };
  }, [obras, hoje]);

  const atrasado = e => !!e.previsaoConclusao && String(e.previsaoConclusao).slice(0, 10) < hoje;

  const emergStats = useMemo(() => {
    const abertos = emerg.filter(emergAberto);
    return {
      abertos,
      abertas:    abertos.length,
      concluidas: emerg.filter(e => e.status === "CONCLUÍDA").length,
      atrasadas:  abertos.filter(atrasado),
    };
  }, [emerg, hoje]);

  const drillObras = useCallback(() => {
    setDrill({
      titulo: "🏗️ Obras ativas — detalhe",
      colunas: [
        { key: "nome", label: "Obra" },
        { key: "cliente", label: "Cliente" },
        { key: "termino", label: "Término", render: r => fmtDate(r.termino) },
        { key: "progresso", label: "Progresso", right: true, render: r => `${r.progresso || 0}%` },
      ],
      linhas: obrasStats.ativas,
    });
  }, [obrasStats]);

  const drillObrasConc = useCallback(() => {
    setDrill({
      titulo: "✅ Obras concluídas — detalhe",
      colunas: [
        { key: "nome", label: "Obra" },
        { key: "cliente", label: "Cliente" },
        { key: "termino", label: "Conclusão", render: r => fmtDate(r.termino) },
        { key: "valorOrcamento", label: "Orçamento", right: true, render: r => fmt(r.valorOrcamento) },
      ],
      linhas: obrasStats.concluidas,
    });
  }, [obrasStats]);

  const drillEmerg = useCallback(() => {
    setDrill({
      titulo: "🚨 Emergenciais abertos — detalhe",
      colunas: [
        { key: "processo", label: "Processo" },
        { key: "sintoma",  label: "Sintoma" },
        { key: "status",   label: "Status" },
        { key: "entrada",  label: "Entrada", render: r => fmtDate(r.entrada) },
        { key: "previsaoConclusao", label: "Prev. Conclusão", render: r => fmtDate(r.previsaoConclusao) },
      ],
      linhas: emerg.filter(emergAberto),
    });
  }, [emerg]);

  const drillEmergConc = useCallback(() => {
    setDrill({
      titulo: "✔️ Emergenciais concluídos — detalhe",
      colunas: [
        { key: "processo", label: "Processo" },
        { key: "sintoma",  label: "Sintoma" },
        { key: "conclusaoReal", label: "Conclusão Real", render: r => fmtDate(r.conclusaoReal) },
        { key: "gastos", label: "Gastos", right: true, render: r => fmt(r.gastos) },
      ],
      linhas: emerg.filter(e => e.status === "CONCLUÍDA"),
    });
  }, [emerg]);

  // ── Widgets ───────────────────────────────────────────────────────────────
  const widgets = {
    obras: (
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}><span className="emo">🏗️</span> Avanço físico por obra</div>
            <div style={{ fontSize: 11, color: "#7A7A7A" }}>{obrasStats.ativas.length} em andamento</div>
          </div>
          <Gauge pct={obrasStats.progMedio} cor="#F5C800" label="Média" />
        </div>
        {obrasStats.ativas.length === 0
          ? <EmptyChart altura={80} />
          : obrasStats.ativas.slice(0, 5).map(o => {
              const atrasada = o.termino && o.termino < hoje && (o.progresso || 0) < 100;
              return (
                <div key={o.id} style={{ marginBottom: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 2 }}>
                    <span style={{ fontWeight: 500, color: atrasada ? "var(--vermelho)" : "#1A1A1A" }}>{o.nome?.slice(0, 22)}{atrasada ? " ⚠️" : ""}</span>
                    <span style={{ fontWeight: 700 }}>{o.progresso || 0}%</span>
                  </div>
                  <div className="progress-bar" style={{ height: 5 }}>
                    <div className="progress-fill" style={{ width: `${o.progresso || 0}%`, background: o.progresso >= 100 ? "var(--verde)" : atrasada ? "var(--vermelho)" : "var(--afine-yellow-dk)" }} />
                  </div>
                </div>
              );
            })
        }
      </div>
    ),
    emergenciais: (
      <div className="card">
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}><span className="emo">🚨</span> Emergenciais em aberto</div>
          <div style={{ fontSize: 11, color: "#7A7A7A" }}>{emergStats.abertas} em aberto · {emergStats.atrasadas.length} atrasado(s)</div>
        </div>
        {emergStats.abertas === 0 && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhum emergencial em aberto.</div>}
        {[...emergStats.abertos].sort((a, b) => String(a.previsaoConclusao || "9999").localeCompare(String(b.previsaoConclusao || "9999"))).slice(0, 8).map(e => (
          <div key={e.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "6px 0", borderTop: "1px solid var(--border)", fontSize: 12 }}>
            <span><strong>{e.agencias?.[0]?.agenciaNome || e.processo || "–"}</strong> · {e.sintoma || ""}</span>
            <span style={{ whiteSpace: "nowrap", color: atrasado(e) ? "var(--vermelho)" : "#7A7A7A" }}>{fmtDate(e.previsaoConclusao) || "sem previsão"}</span>
          </div>
        ))}
      </div>
    ),
  };

  if (loading) return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <div style={{ height: 24, background: "var(--cinza-lt)", borderRadius: 6, width: 200, marginBottom: 8 }} />
        <div style={{ height: 14, background: "var(--cinza-lt)", borderRadius: 6, width: 300 }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginBottom: 20 }}>
        {Array(8).fill(0).map((_, i) => <KPISkeleton key={i} />)}
      </div>
    </div>
  );

  return (
    <div>
      {drill && (
        <DrillModal
          titulo={drill.titulo}
          colunas={drill.colunas}
          linhas={drill.linhas}
          onFechar={() => setDrill(null)}
        />
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <div className="panel-title" style={{ fontSize: 20 }}>Painel Gerencial</div>
          <div style={{ fontSize: 12, color: "#7A7A7A" }}>{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
        </div>
        <span style={{ fontSize: 11, background: "var(--verde-lt)", color: "var(--verde)", padding: "4px 10px", borderRadius: 20, fontWeight: 600 }}>● Online</span>
      </div>

      {/* KPIs — clicáveis para drill-down */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 20 }}>
        <KPICard label="Obras ativas"        valor={obrasStats.ativas.length}        icon="🏗️" cor={obrasStats.atrasadas.length > 0 ? "var(--vermelho)" : "#1A1A1A"} sub={`${obrasStats.atrasadas.length} atrasada(s) · ${obrasStats.aVencer.length} vence(m) em 3 dias`}    onClick={drillObras} />
        <KPICard label="Obras concluídas"    valor={obrasStats.concluidas.length}    icon="✅" cor="var(--verde)"                                             sub={`${obrasStats.paralisadas.length} paralisada/cancelada`}  onClick={drillObrasConc} />
        <KPICard label="Prog. médio obras"   valor={`${obrasStats.progMedio}%`}      icon="📊" cor="var(--afine-yellow-dk)"                                                                                                             />
        <KPICard label="Emergenciais abertos" valor={emergStats.abertas}              icon="🚨" cor={emergStats.atrasadas.length > 0 ? "var(--vermelho)" : "#1A1A1A"} sub={`${emergStats.atrasadas.length} atrasado(s)`} onClick={drillEmerg} />
        <KPICard label="Emergenciais concl." valor={emergStats.concluidas}            icon="✔️" cor="var(--verde)"                                             sub="concluídos"                                                          onClick={drillEmergConc} />
      </div>

      <DesempenhoPrazo obras={obras} emerg={emerg} hoje={hoje} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 16, marginBottom: 16, alignItems: "start" }}>
        {widgets.obras}
        {widgets.emergenciais}
      </div>

      {/* Comparativo multi-obra */}
      <ComparativoObras obras={obras} lancs={lancs} />

      {/* Alertas — Obras atrasadas */}
      {obrasStats.atrasadas.length > 0 && (
        <div className="card" style={{ borderLeft: "4px solid var(--vermelho)", marginBottom: 16 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}><span className="emo">🚨</span> Obras com desvio de prazo</div>
          {obrasStats.atrasadas.map(o => {
            const atrasada = o.termino < hoje;
            return (
              <div key={o.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--border)" }}>
                <div>
                  <div style={{ fontWeight: 500, fontSize: 13 }}>{o.nome}</div>
                  <div style={{ fontSize: 11, color: "#7A7A7A" }}>{o.cliente} · {o.progresso || 0}% concluído</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 11, color: atrasada ? "var(--vermelho)" : "var(--afine-yellow-dk)", fontWeight: 600 }}>
                    Término: {fmtDate(o.termino)}
                  </div>
                  {atrasada
                    ? <span className="badge badge-red">ATRASADA</span>
                    : <span className="badge badge-amber">⚠ A VENCER</span>
                  }
                </div>
              </div>
            );
          })}
        </div>
      )}

      {emergStats.atrasadas.length > 0 && (
        <div className="card" style={{ borderLeft: "4px solid var(--vermelho)" }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}><span className="emo">🚨</span> Emergenciais atrasados</div>
          {emergStats.atrasadas.map(e => (
            <div key={e.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
              <span>{e.agencias?.[0]?.agenciaNome || e.processo || "–"} · {e.sintoma || ""}</span>
              <span style={{ whiteSpace: "nowrap", color: "var(--vermelho)", fontWeight: 600 }}>Previsto: {fmtDate(e.previsaoConclusao)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
