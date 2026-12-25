// src/pages/PainelManutencao.js — Painel Gerencial de Manutenção
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { rotuloStatus } from "../constants/manutencao";
import React, { useEffect, useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, limit } from "firebase/firestore";
import { db } from "../firebase";
import { fmtDate } from "../utils/helpers";
import DesempenhoCpaCpc from "../components/DesempenhoCpaCpc";
import Faturamento from "../components/Faturamento";
import { aprovada } from "../utils/faturamento";

const fmt = v => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const maiorValor = lista => lista.filter(m => Number(m.valorServico) > 0).sort((a, b) => Number(b.valorServico) - Number(a.valorServico));

const prio = m => String(m.prioridade || "").toLowerCase();

// ── Status helpers ────────────────────────────────────────────────────────────
const STATUS_COR = {
  "ABERTA":       "#F5C800",
  "EM ANDAMENTO": "#1A6B8A",
  "PAUSADO":      "#8B5CF6",
  "PENDÊNCIAS":   "#EA580C",
  "AGUARDANDO VALIDAÇÃO": "#0E7490",
  "CONCLUÍDA":    "#2E7D32",
  "CANCELADA":    "#B0B0B0",
  "AGUARDANDO":   "#E65100",
};

const PRIORIDADE_COR = {
  "ALTA":   "#C62828",
  "MÉDIA":  "#F57C00",
  "BAIXA":  "#388E3C",
  "URGENTE":"#6A1B9A",
};

// ── Componentes base ──────────────────────────────────────────────────────────
function KPICard({ label, valor, sub, cor = "#1A1A1A", icon, onClick }) {
  return (
    <div className="kpi-proprio"
      onClick={onClick}
      style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 16px",
        position: "relative", overflow: "hidden", cursor: onClick ? "pointer" : "default", transition: "box-shadow .15s" }}
      onMouseEnter={e => { if (onClick) e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,.1)"; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = ""; }}
    >
      <div style={{ position: "absolute", top: 12, right: 14, fontSize: 22, opacity: .1 }}>{icon}</div>
      <div style={{ fontSize: 10, color: "#7A7A7A", marginBottom: 4, fontWeight: 500, textTransform: "uppercase", letterSpacing: ".04em" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: cor, marginBottom: 4, lineHeight: 1 }}>{valor}</div>
      {sub && <div style={{ fontSize: 11, color: "#7A7A7A" }}>{sub}</div>}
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

function DrillModal({ titulo, colunas, linhas, onFechar, onRowClick }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 760, maxHeight: "82vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{titulo}</div>
            {onRowClick && <div style={{ fontSize: 11, color: "#7A7A7A", marginTop: 2 }}>Clique em uma linha para abrir a demanda</div>}
          </div>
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
                    {onRowClick && <th style={{ width: 32 }} />}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((row, i) => (
                    <tr key={i}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      style={{ borderBottom: "1px solid var(--cinza-lt)", cursor: onRowClick ? "pointer" : "default", transition: "background .1s" }}
                      onMouseEnter={e => { if (onRowClick) e.currentTarget.style.background = "#F5F5F0"; }}
                      onMouseLeave={e => { e.currentTarget.style.background = ""; }}
                    >
                      {colunas.map(c => (
                        <td key={c.key} style={{ padding: "8px 8px", textAlign: c.right ? "right" : "left", color: c.cor ? c.cor(row) : "#1A1A1A" }}>
                          {c.render ? c.render(row) : row[c.key]}
                        </td>
                      ))}
                      {onRowClick && <td style={{ padding: "8px 4px", color: "#C0C0C0", fontSize: 12 }}>→</td>}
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

// ── Barra de progresso por status ─────────────────────────────────────────────
function StatusBar({ manuts }) {
  const total = manuts.length || 1;
  const grupos = [
    { label: "Novo",         cor: STATUS_COR["ABERTA"],        count: manuts.filter(m => m.status === "ABERTA").length },
    { label: "Em andamento", cor: STATUS_COR["EM ANDAMENTO"],  count: manuts.filter(m => m.status === "EM ANDAMENTO").length },
    { label: "Pausado",      cor: STATUS_COR["PAUSADO"],       count: manuts.filter(m => m.status === "PAUSADO").length },
    { label: "Pendências",   cor: STATUS_COR["PENDÊNCIAS"],    count: manuts.filter(m => m.status === "PENDÊNCIAS").length },
    { label: "Aguardando validação", cor: STATUS_COR["AGUARDANDO VALIDAÇÃO"], count: manuts.filter(m => m.status === "AGUARDANDO VALIDAÇÃO").length },
    { label: "Concluída",    cor: STATUS_COR["CONCLUÍDA"],      count: manuts.filter(m => m.status === "CONCLUÍDA").length },
    { label: "Cancelada",    cor: STATUS_COR["CANCELADA"],      count: manuts.filter(m => m.status === "CANCELADA").length },
  ].filter(g => g.count > 0);

  return (
    <div>
      <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", marginBottom: 8 }}>
        {grupos.map(g => (
          <div key={g.label} style={{ width: `${(g.count / total) * 100}%`, background: g.cor, transition: "width .4s" }} />
        ))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px" }}>
        {grupos.map(g => (
          <span key={g.label} style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: g.cor }} />
            {g.label}: <strong>{g.count}</strong> ({Math.round(g.count / total * 100)}%)
          </span>
        ))}
      </div>
    </div>
  );
}

// ── Grafico de barras mini ────────────────────────────────────────────────────
function MiniBarChart({ dados, cor = "#1A6B8A", altura = 80 }) {
  const max = Math.max(...(dados || []).map(d => d.valor || 0), 1);
  if (!dados || dados.length === 0)
    return <div style={{ height: altura, display: "flex", alignItems: "center", justifyContent: "center", color: "#7A7A7A", fontSize: 12, background: "var(--cinza-lt)", borderRadius: 6 }}>Sem dados</div>;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: altura }}>
      {dados.map((d, i) => (
        <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
          <div style={{ width: "100%", background: cor, borderRadius: "3px 3px 0 0", height: `${Math.max(4, (d.valor / max) * altura * 0.85)}px`, opacity: .8 }} />
          <span style={{ fontSize: 9, color: "#7A7A7A", whiteSpace: "nowrap", textAlign: "center" }}>{d.label}</span>
          <span style={{ fontSize: 9, fontWeight: 700, color: "#1A1A1A" }}>{d.valor}</span>
        </div>
      ))}
    </div>
  );
}

// ── Comparativo multi-manutenção ──────────────────────────────────────────────
function ComparativoManuts({ manuts }) {
  const [campo, setCampo] = useState("cliente");
  const [filtro, setFiltro] = useState("todas");

  const manutsFiltradas = useMemo(() => {
    if (filtro === "todas") return manuts;
    return manuts.filter(m => m.status === filtro);
  }, [manuts, filtro]);

  const grupos = useMemo(() => {
    const mapa = {};
    manutsFiltradas.forEach(m => {
      const chave = m[campo] || "(sem " + campo + ")";
      if (!mapa[chave]) mapa[chave] = { label: chave, count: 0, valorTotal: 0, concluidas: 0 };
      mapa[chave].count++;
      mapa[chave].valorTotal += m.valorServico || 0;
      if (m.status === "CONCLUÍDA") mapa[chave].concluidas++;
    });
    return Object.values(mapa).sort((a, b) => b.count - a.count).slice(0, 10);
  }, [manutsFiltradas, campo]);

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}><span className="emo">📐</span> Comparativo por grupo</div>
          <div style={{ fontSize: 11, color: "#7A7A7A" }}>Agrupe manutenções por cliente, cidade ou agência</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <select value={campo} onChange={e => setCampo(e.target.value)}
            style={{ fontSize: 12, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}>
            <option value="cliente">Por cliente</option>
            <option value="cidade">Por cidade</option>
            <option value="agencia">Por agência</option>
            <option value="prioridade">Por prioridade</option>
            <option value="tipoServico">Por tipo de serviço</option>
          </select>
          <select value={filtro} onChange={e => setFiltro(e.target.value)}
            style={{ fontSize: 12, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}>
            <option value="todas">Todas</option>
            <option value="ABERTA">Novas</option>
            <option value="EM ANDAMENTO">Em andamento</option>
            <option value="PAUSADO">Pausado</option>
            <option value="PENDÊNCIAS">Pendências</option>
            <option value="AGUARDANDO VALIDAÇÃO">Aguardando validação</option>
            <option value="CONCLUÍDA">Concluídas</option>
          </select>
        </div>
      </div>
      {grupos.length === 0
        ? <div style={{ textAlign: "center", color: "#7A7A7A", padding: "24px 0", fontSize: 13 }}>Sem dados para exibir</div>
        : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr>
                  {[campo === "cliente" ? "Cliente" : campo === "cidade" ? "Cidade" : campo === "agencia" ? "Agência" : campo === "prioridade" ? "Prioridade" : "Tipo", "Total", "Concluídas", "Taxa", "Valor total"].map(h => (
                    <th key={h} style={{ padding: "6px 10px", borderBottom: "2px solid var(--border)", textAlign: h === (campo === "cliente" ? "Cliente" : campo) ? "left" : "right", fontSize: 11, color: "#7A7A7A", textTransform: "uppercase" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grupos.map(g => {
                  const taxa = g.count > 0 ? Math.round(g.concluidas / g.count * 100) : 0;
                  return (
                    <tr key={g.label} style={{ borderBottom: "1px solid var(--cinza-lt)" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 600 }}>{g.label}</td>
                      <td style={{ padding: "8px 10px", textAlign: "right" }}>{g.count}</td>
                      <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--verde)" }}>{g.concluidas}</td>
                      <td style={{ padding: "8px 10px", textAlign: "right" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6 }}>
                          <div style={{ width: 50, height: 5, background: "var(--cinza-lt)", borderRadius: 3 }}>
                            <div style={{ width: `${taxa}%`, height: "100%", background: "var(--verde)", borderRadius: 3 }} />
                          </div>
                          <span>{taxa}%</span>
                        </div>
                      </td>
                      <td style={{ padding: "8px 10px", textAlign: "right", color: "#1A6B8A", fontWeight: 600 }}>{fmt(g.valorTotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      }
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
export default function PainelManutencao() {
  const navigate = useNavigate();
  const [manuts,  setManuts]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [drill,   setDrill]   = useState(null);

  const abrirManut = useCallback((row) => {
    navigate("/manutencao", { state: { abrirId: row.id } });
  }, [navigate]);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, "manutencoes"), limit(10000)),
      snap => {
        setManuts(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      err => {
        console.error("Firestore manutencoes error:", err.code, err.message);
        setLoading(false);
      }
    );
    return unsub;
  }, []);

  const hoje = hojeBrasilia();

  const stats = useMemo(() => {
    const abertas       = manuts.filter(m => m.status === "ABERTA");
    const emAndamento   = manuts.filter(m => m.status === "EM ANDAMENTO");
    const concluidas    = manuts.filter(m => m.status === "CONCLUÍDA");
    const canceladas    = manuts.filter(m => m.status === "CANCELADA");
    // mesma regra da tela Manutenções: tudo que não foi concluído nem cancelado
    const ativas        = manuts.filter(m => m.status !== "CONCLUÍDA" && m.status !== "CANCELADA");

    const em3dias = new Date(); em3dias.setDate(em3dias.getDate() + 3);
    const em3ISO  = hojeBrasilia(em3dias);
    const atrasadas     = ativas.filter(m => m.dataPrevista && m.dataPrevista < hoje);
    const aVencer       = ativas.filter(m => m.dataPrevista && m.dataPrevista >= hoje && m.dataPrevista <= em3ISO);

    const urgentes      = ativas.filter(m => ["urgente","alta"].includes(prio(m)));
    const valorServicos = concluidas.filter(aprovada).reduce((s, m) => s + (Number(m.valorServico) || 0), 0);
    const valorTotal    = manuts.filter(m => m.status !== "CANCELADA").reduce((s, m) => s + (Number(m.valorServico) || 0), 0);

    // por prioridade
    const porPrioridade = ["URGENTE","ALTA","NORMAL","BAIXA"].map(p => ({
      label: p.slice(0, 3),
      valor: ativas.filter(m => prio(m) === p.toLowerCase()).length,
    }));

    // por mês (últimos 6 meses)
    const porMes = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(); d.setMonth(d.getMonth() - (5 - i));
      const mes = hojeBrasilia(d).slice(0,7);
      const label = d.toLocaleDateString("pt-BR", { month: "short" });
      return {
        label,
        abertas:   manuts.filter(m => { const v=m.createdAt?.toDate?.()?.toISOString()||m.dataAbertura||""; return v.startsWith(mes); }).length,
        conc:      concluidas.filter(m => (m.dataConclusao || "").startsWith(mes)).length,
      };
    });

    // tempo médio resolução (dias)
    const resolvidas = concluidas.filter(m => m.dataConclusao && m.dataAbertura);
    const tmr = resolvidas.length > 0
      ? Math.round(resolvidas.reduce((s, m) => {
          const diff = (new Date(m.dataConclusao) - new Date(m.dataAbertura)) / 86400000;
          return s + Math.max(0, diff);
        }, 0) / resolvidas.length)
      : null;

    return {
      total: manuts.length, abertas, emAndamento, concluidas, canceladas, ativas,
      atrasadas, aVencer, urgentes, valorServicos, valorTotal, porPrioridade, porMes, tmr,
      txConclusao: manuts.length > 0 ? Math.round(concluidas.length / manuts.length * 100) : 0,
    };
  }, [manuts, hoje]);

  // ── Drill-downs ─────────────────────────────────────────────────────────────
  const colValor = [
    { key: "numeroOT",     label: "OT",      render: r => r.numeroOT || "–" },
    { key: "agencia",      label: "Agência", render: r => r.agencia || r.agenciaNome || r.cliente || "–" },
    { key: "titulo",       label: "Título",  render: r => r.titulo || r.nome || "–" },
    { key: "status",       label: "Status",  render: r => rotuloStatus(r.status) },
    { key: "valorServico", label: "Valor", right: true, render: r => fmt(r.valorServico), cor: () => "var(--verde)" },
  ];
  const colBase = [
    { key: "titulo",         label: "Título", render: r => r.titulo || r.nome || "–" },
    { key: "cliente",        label: "Cliente" },
    { key: "cidade",         label: "Cidade" },
    { key: "responsavelNome",label: "Responsável", render: r => r.responsavelNome || "–" },
    { key: "dataPrevista",   label: "Previsão", render: r => fmtDate(r.dataPrevista) },
    { key: "status",         label: "Status", render: r => rotuloStatus(r.status),
      cor: r => STATUS_COR[r.status] || "#1A1A1A" },
  ];

  const drillAbertas = useCallback(() => setDrill({
    titulo: "🔓 Manutenções abertas",
    colunas: colBase,
    linhas: stats.abertas.sort((a, b) => (a.dataPrevista || "").localeCompare(b.dataPrevista || "")),
  }), [stats.abertas]);

  const drillAndamento = useCallback(() => setDrill({
    titulo: "⚙️ Em andamento",
    colunas: colBase,
    linhas: stats.emAndamento,
  }), [stats.emAndamento]);

  const drillConcluidas = useCallback(() => setDrill({
    titulo: "✅ Concluídas",
    colunas: [
      { key: "titulo",         label: "Título", render: r => r.titulo || r.nome || "–" },
      { key: "cliente",        label: "Cliente" },
      { key: "responsavelNome",label: "Responsável", render: r => r.responsavelNome || "–" },
      { key: "dataConclusao",  label: "Conclusão", render: r => fmtDate(r.dataConclusao) },
      { key: "valorServico",   label: "Valor", right: true, render: r => fmt(r.valorServico), cor: () => "var(--verde)" },
    ],
    linhas: stats.concluidas.sort((a, b) => (b.dataConclusao || "").localeCompare(a.dataConclusao || "")),
  }), [stats.concluidas]);

  const drillAtrasadas = useCallback(() => setDrill({
    titulo: "⚠️ Atrasadas",
    colunas: [
      ...colBase.slice(0, 4),
      { key: "dataPrevista", label: "Prev.", render: r => fmtDate(r.dataPrevista), cor: () => "var(--vermelho)" },
      { key: "prioridade",   label: "Prioridade", cor: r => PRIORIDADE_COR[prio(r).toUpperCase()] || "#1A1A1A" },
    ],
    linhas: stats.atrasadas.sort((a, b) => (a.dataPrevista || "").localeCompare(b.dataPrevista || "")),
  }), [stats.atrasadas]);

  const drillUrgentes = useCallback(() => setDrill({
    titulo: "🚨 Alta prioridade / Urgentes",
    colunas: [
      { key: "titulo",         label: "Título", render: r => r.titulo || r.nome || "–" },
      { key: "cliente",        label: "Cliente" },
      { key: "responsavelNome",label: "Responsável", render: r => r.responsavelNome || "–" },
      { key: "prioridade",     label: "Prioridade", cor: r => PRIORIDADE_COR[prio(r).toUpperCase()] || "#1A1A1A" },
      { key: "dataPrevista",   label: "Previsão", render: r => fmtDate(r.dataPrevista) },
      { key: "status",         label: "Status", render: r => rotuloStatus(r.status) },
    ],
    linhas: stats.urgentes,
  }), [stats.urgentes]);

  if (loading) return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <div style={{ height: 24, background: "var(--cinza-lt)", borderRadius: 6, width: 240, marginBottom: 8 }} />
        <div style={{ height: 14, background: "var(--cinza-lt)", borderRadius: 6, width: 320 }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 20 }}>
        {Array(8).fill(0).map((_, i) => <KPISkeleton key={i} />)}
      </div>
    </div>
  );

  return (
    <div>
      {drill && <DrillModal titulo={drill.titulo} colunas={drill.colunas} linhas={drill.linhas} onFechar={() => setDrill(null)} onRowClick={abrirManut} />}

      {/* Cabeçalho */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <div>
          <div className="panel-title" style={{ fontSize: 20 }}>Painel de Manutenção</div>
          <div style={{ fontSize: 12, color: "#7A7A7A" }}>{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</div>
        </div>
        <span style={{ fontSize: 11, background: "var(--verde-lt)", color: "var(--verde)", padding: "4px 10px", borderRadius: 20, fontWeight: 600 }}>● Online</span>
      </div>

      {/* KPIs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 20 }}>
        <KPICard label="Total"           valor={stats.total}                icon="🔧" onClick={() => setDrill({ titulo:"🔧 Todas as manutenções", colunas: colBase, linhas: manuts })} />
        <KPICard label="Novas"           valor={stats.abertas.length}       icon="🔓" cor="#F5C800"            sub="aguardando início"       onClick={drillAbertas} />
        <KPICard label="Em andamento"    valor={stats.emAndamento.length}   icon="⚙️" cor="#1A6B8A"            sub="em execução"             onClick={drillAndamento} />
        <KPICard label="Concluídas"      valor={stats.concluidas.length}    icon="✅" cor="var(--verde)"       sub={`${stats.txConclusao}% do total`} onClick={drillConcluidas} />
        <KPICard label="Atrasadas"       valor={stats.atrasadas.length}     icon="⚠️" cor={stats.atrasadas.length > 0 ? "var(--vermelho)" : "var(--verde)"} sub="prazo vencido" onClick={stats.atrasadas.length > 0 ? drillAtrasadas : undefined} />
        <KPICard label="A vencer (3 dias)" valor={stats.aVencer.length}    icon="⏰" cor={stats.aVencer.length > 0 ? "#E65100" : "var(--verde)"} sub="próximo vencimento" />
        <KPICard label="Alta prioridade" valor={stats.urgentes.length}      icon="🚨" cor={stats.urgentes.length > 0 ? "#C62828" : "var(--verde)"} sub="urgente ou alta"  onClick={stats.urgentes.length > 0 ? drillUrgentes : undefined} />
        <KPICard label="Valor faturado"  valor={fmt(stats.valorServicos)}   icon="💰" cor="var(--verde)"       sub="concluídos e aprovados" onClick={() => setDrill({ titulo:"💰 Valor faturado, do maior para o menor", colunas: colValor, linhas: maiorValor(stats.concluidas.filter(aprovada)) })} />
        <KPICard label="TMR"             valor={stats.tmr != null ? `${stats.tmr} dias` : "–"} icon="⏱️" sub="tempo médio resolução" />
        <KPICard label="Valor total"     valor={fmt(stats.valorTotal)}      icon="📊" sub="sem canceladas" onClick={() => setDrill({ titulo:"📊 Valor total, do maior para o menor", colunas: colValor, linhas: maiorValor(manuts.filter(m => m.status !== "CANCELADA")) })} />
      </div>

      <Faturamento manuts={manuts} hoje={hoje} onAbrir={abrirManut} />

      <DesempenhoCpaCpc manuts={manuts} hoje={hoje} onAbrir={abrirManut} />

      {/* Alertas */}
      {stats.atrasadas.length > 0 && (
        <div className="alert alert-danger" style={{ marginBottom: 16, cursor: "pointer" }} onClick={drillAtrasadas}>
          ⚠️ <strong>{stats.atrasadas.length} manutenção(ões) com prazo vencido</strong> — clique para ver detalhes.
        </div>
      )}
      {stats.urgentes.length > 0 && (
        <div className="alert" style={{ background: "#FFF3E0", border: "1px solid #FFB300", borderRadius: 8, padding: "10px 16px", marginBottom: 16, cursor: "pointer", color: "#E65100" }} onClick={drillUrgentes}>
          🚨 <strong>{stats.urgentes.length} manutenção(ões) urgentes/alta prioridade</strong> em aberto.
        </div>
      )}

      {/* Distribuição por status */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14 }}><span className="emo">📊</span> Distribuição por status</div>
        <StatusBar manuts={manuts} />
      </div>

      {/* Widgets — 2 colunas */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>

        {/* Por prioridade */}
        <div className="card">
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14 }}><span className="emo">🚦</span> Ativas por prioridade</div>
          <MiniBarChart dados={stats.porPrioridade} cor="#1A6B8A" altura={90} />
        </div>

        {/* Volume mensal */}
        <div className="card">
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14 }}><span className="emo">📅</span> Volume mensal (6 meses)</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 90 }}>
            {stats.porMes.map((m, i) => {
              const max = Math.max(...stats.porMes.map(x => Math.max(x.abertas, x.conc)), 1);
              return (
                <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                  <div style={{ width: "100%", display: "flex", gap: 2, alignItems: "flex-end", height: 70 }}>
                    <div style={{ flex: 1, background: "#1A6B8A", borderRadius: "2px 2px 0 0", height: `${(m.abertas / max) * 68}px`, opacity: .8 }} />
                    <div style={{ flex: 1, background: "var(--verde)", borderRadius: "2px 2px 0 0", height: `${(m.conc / max) * 68}px`, opacity: .8 }} />
                  </div>
                  <span style={{ fontSize: 9, color: "#7A7A7A" }}>{m.label}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 6, fontSize: 11 }}>
            <span><span style={{ display: "inline-block", width: 8, height: 8, background: "#1A6B8A", borderRadius: 2, marginRight: 4 }} />Abertas</span>
            <span><span style={{ display: "inline-block", width: 8, height: 8, background: "var(--verde)", borderRadius: 2, marginRight: 4 }} />Concluídas</span>
          </div>
        </div>

        {/* Próximas a vencer */}
        <div className="card">
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}><span className="emo">📋</span> Próximas manutenções</div>
          {stats.ativas
            .filter(m => m.dataPrevista)
            .sort((a, b) => (a.dataPrevista||"").localeCompare(b.dataPrevista||""))
            .slice(0, 6)
            .map(m => {
              const atrasada = m.dataPrevista < hoje;
              return (
                <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--cinza-lt)" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.titulo || m.nome || "–"}</div>
                    <div style={{ fontSize: 11, color: "#7A7A7A" }}>{m.cliente}{m.cidade ? ` · ${m.cidade}` : ""}</div>
                  </div>
                  <div style={{ textAlign: "right", marginLeft: 12, flexShrink: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: atrasada ? "var(--vermelho)" : "#1A6B8A" }}>{fmtDate(m.dataPrevista)}</div>
                    {atrasada
                      ? <span className="badge badge-red">ATRASADA</span>
                      : <span className="badge" style={{ background: "#E3F2FD", color: "#1A6B8A" }}>PENDENTE</span>
                    }
                  </div>
                </div>
              );
            })
          }
          {stats.ativas.filter(m => m.dataPrevista).length === 0 && (
            <div style={{ color: "#7A7A7A", fontSize: 13, textAlign: "center", padding: "16px 0" }}>Nenhuma previsão cadastrada</div>
          )}
        </div>

        {/* Recentes concluídas */}
        <div className="card">
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}><span className="emo">✅</span> Recém concluídas</div>
          {stats.concluidas
            .sort((a, b) => (b.dataConclusao || "").localeCompare(a.dataConclusao || ""))
            .slice(0, 6)
            .map(m => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--cinza-lt)" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.titulo || m.nome || "–"}</div>
                  <div style={{ fontSize: 11, color: "#7A7A7A" }}>{m.cliente}{m.cidade ? ` · ${m.cidade}` : ""}</div>
                </div>
                <div style={{ textAlign: "right", marginLeft: 12, flexShrink: 0 }}>
                  <div style={{ fontSize: 11, color: "#7A7A7A" }}>{fmtDate(m.dataConclusao)}</div>
                  {m.valorServico > 0 && <div style={{ fontSize: 12, fontWeight: 700, color: "var(--verde)" }}>{fmt(m.valorServico)}</div>}
                </div>
              </div>
            ))
          }
          {stats.concluidas.length === 0 && (
            <div style={{ color: "#7A7A7A", fontSize: 13, textAlign: "center", padding: "16px 0" }}>Nenhuma concluída ainda</div>
          )}
        </div>
      </div>

      {/* Comparativo por grupo */}
      <ComparativoManuts manuts={manuts} />

      {/* Alertas atrasadas detalhado */}
      {stats.atrasadas.length > 0 && (
        <div className="card" style={{ borderLeft: "4px solid var(--vermelho)" }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}><span className="emo">🔧</span> Manutenções com desvio de prazo</div>
          {stats.atrasadas.map(m => (
            <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid var(--border)" }}>
              <div>
                <div style={{ fontWeight: 500, fontSize: 13 }}>{m.titulo || m.nome || "–"}</div>
                <div style={{ fontSize: 11, color: "#7A7A7A" }}>
                  {m.cliente}{m.agencia ? ` · ${m.agencia}` : ""}{m.cidade ? ` · ${m.cidade}` : ""}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 11, color: "var(--vermelho)", fontWeight: 600 }}>Previsto: {fmtDate(m.dataPrevista)}</div>
                <span className="badge badge-red">ATRASADA</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
