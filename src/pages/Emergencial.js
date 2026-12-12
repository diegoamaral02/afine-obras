// src/pages/Emergencial.js — Demandas Emergenciais (múltiplos clientes)
import React, { useEffect, useState, useMemo } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { isGestorOuAdm } from "../constants/departamentos";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { fmtDate } from "../utils/helpers";
import Modal from "../components/Modal";
import { useToast } from "../hooks/useToast";

const STATUS_OPTS = ["ABERTA","EM ANDAMENTO","CONCLUÍDA","CANCELADA"];
const STATUS_ORC_OPTS = ["Pendente","Aprovado","Reprovado","Aguardando"];
const RECEBIMENTO_OPTS = ["–","FATURAMENTO OK","FATURAMENTO PENDENTE","NF EMITIDA","A FATURAR"];
const RELATORIO_OPTS = ["–","ENVIADO","PENDENTE","NÃO ENVIADO"];
const SINTOMAS = [
  "EMERGENCIAL/CIVIL","EMERGENCIAL/ELÉTRICO","EMERGENCIAL/HIDRÁULICO",
  "EMERGENCIAL/AR CONDICIONADO","EMERGENCIAL/INCÊNDIO","EMERGENCIAL/FACHADA",
  "EMERGENCIAL/COBERTURA","OUTRO"
];

function statusColor(s) {
  if (!s) return "var(--cinza-lt)";
  if (s === "CONCLUÍDA") return "#E8F5E9";
  if (s === "EM ANDAMENTO") return "#FFF8E1";
  if (s === "CANCELADA") return "#FEEBEE";
  return "#E3F2FD";
}
function statusTextColor(s) {
  if (s === "CONCLUÍDA") return "#2E7D32";
  if (s === "EM ANDAMENTO") return "#F57F17";
  if (s === "CANCELADA") return "#C62828";
  return "#1565C0";
}

function fmtMoeda(v) {
  if (!v && v !== 0) return "–";
  return "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
}

// ── Modal de edição ──────────────────────────────────────────────────────────
function EmergencialModal({ item, clientes, funcionarios, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const isEdicao = !!item?.id;

  const FORM_VAZIO = {
    agencias: [],           // [{clienteId, clienteNome, agenciaNome, agenciaId}]
    processo: "",
    sintoma: "",
    gestorAfineId: "",
    gestorAfineName: "",
    status: "ABERTA",
    entrada: "",
    inicioObra: "",
    previsaoConclusao: "",
    conclusaoReal: "",
    agenda: "",
    responsavel: "",
    observacao: "",
    tecnico: "",
    gastos: "",
    valorOrc: "",
    statusOrc: "Pendente",
    dataUltimoOrc: "",
    recebimento: "–",
    relatorio: "–",
  };

  const [form, setForm] = useState(isEdicao ? { ...FORM_VAZIO, ...item } : FORM_VAZIO);
  const [saving, setSaving] = useState(false);
  const [buscaAg, setBuscaAg] = useState("");
  const [clienteFiltro, setClienteFiltro] = useState("");

  function set(f, v) { setForm(p => ({ ...p, [f]: v })); }

  // Agências disponíveis para seleção (todas as agências de todos os clientes)
  const todasAgencias = useMemo(() => {
    const lista = [];
    clientes.forEach(c => {
      (c.agencias || []).forEach(a => {
        lista.push({
          clienteId: c.id,
          clienteNome: c.razaoSocial || c.nomeFantasia || "",
          agenciaId: a.id,
          agenciaNome: a.nome || "",
          agenciaFilial: a.agenciaFilial || "",
        });
      });
    });
    return lista;
  }, [clientes]);

  const agsFiltradas = useMemo(() => {
    let lista = todasAgencias;
    if (clienteFiltro) lista = lista.filter(a => a.clienteId === clienteFiltro);
    if (buscaAg.trim()) {
      const q = buscaAg.toLowerCase();
      lista = lista.filter(a =>
        a.agenciaNome.toLowerCase().includes(q) ||
        a.agenciaFilial.toLowerCase().includes(q)
      );
    }
    return lista.slice(0, 80);
  }, [buscaAg, clienteFiltro, todasAgencias]);

  function toggleAgencia(ag) {
    setForm(p => {
      const jaTem = p.agencias.some(a => a.agenciaId === ag.agenciaId);
      return {
        ...p,
        agencias: jaTem
          ? p.agencias.filter(a => a.agenciaId !== ag.agenciaId)
          : [...p.agencias, ag],
      };
    });
  }

  async function save() {
    if (!form.processo.trim()) { alert("Informe o número do processo."); return; }
    if (!form.sintoma) { alert("Informe o sintoma."); return; }
    setSaving(true);
    const payload = {
      ...form,
      gastos: form.gastos ? Number(String(form.gastos).replace(/[^0-9,]/g,"").replace(",",".")) : null,
      valorOrc: form.valorOrc ? Number(String(form.valorOrc).replace(/[^0-9,]/g,"").replace(",",".")) : null,
      updatedAt: new Date().toISOString(),
    };
    try {
      if (isEdicao) {
        await updateComAuditoria("emergenciais", item.id, payload, currentUser?.uid, userProfile?.nome);
        addToast("✓ Emergencial atualizado!");
      } else {
        await addComAuditoria("emergenciais", payload, currentUser?.uid, userProfile?.nome);
        addToast("✓ Emergencial cadastrado!");
      }
      onClose();
    } catch (err) { addToast("Erro: " + err.message, "error"); }
    setSaving(false);
  }

  const gestores = funcionarios.filter(f => f.departamento === "gestão" || f.funcao?.toLowerCase().includes("gestor") || f.departamento === "gestao");

  return (
    <Modal title={isEdicao ? "Editar Emergencial" : "Novo Emergencial"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar"}</button></>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* Agências — topo */}
        <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4A4A4A", marginBottom: 8 }}>🏢 Cliente / Agências Atendidas</div>

          {/* Tags selecionadas */}
          {form.agencias.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
              {form.agencias.map(a => (
                <span key={a.agenciaId} style={{
                  fontSize: 12, background: "var(--afine-yellow-lt)", color: "var(--afine-yellow-dk)",
                  border: "1px solid var(--afine-yellow-dk)", borderRadius: 20, padding: "3px 10px",
                  display: "inline-flex", alignItems: "center", gap: 6
                }}>
                  {a.agenciaFilial ? `${a.agenciaFilial} – ${a.agenciaNome}` : a.agenciaNome}
                  <span style={{ color: "#888", fontSize: 10 }}>({a.clienteNome})</span>
                  <span onClick={() => toggleAgencia(a)} style={{ cursor: "pointer", fontWeight: 700 }}>✕</span>
                </span>
              ))}
            </div>
          )}

          {/* Filtro de cliente */}
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <select value={clienteFiltro} onChange={e => { setClienteFiltro(e.target.value); setBuscaAg(""); }}
              style={{ flex: "0 0 220px", fontSize: 13 }}>
              <option value="">Todos os clientes</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.razaoSocial || c.nomeFantasia}</option>)}
            </select>
            <input
              value={buscaAg}
              onChange={e => setBuscaAg(e.target.value)}
              placeholder="Digitar para buscar agência..."
              style={{ flex: 1 }}
            />
          </div>

          {/* Lista de agências */}
          <div style={{ maxHeight: 200, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3,
            border: "1px solid var(--border)", borderRadius: 6, padding: 6, background: "#fff" }}>
            {agsFiltradas.map(a => {
              const sel = form.agencias.some(x => x.agenciaId === a.agenciaId);
              return (
                <label key={a.agenciaId} style={{
                  display: "flex", alignItems: "center", gap: 8, padding: "5px 8px",
                  background: sel ? "var(--afine-yellow-lt)" : "transparent",
                  border: `1px solid ${sel ? "var(--afine-yellow-dk)" : "transparent"}`,
                  borderRadius: 5, cursor: "pointer", fontSize: 12
                }}>
                  <input type="checkbox" checked={sel} onChange={() => toggleAgencia(a)} style={{ width: 14, height: 14 }} />
                  <span style={{ fontWeight: 600 }}>{a.agenciaFilial ? `${a.agenciaFilial} – ` : ""}{a.agenciaNome}</span>
                  {!clienteFiltro && <span style={{ color: "#aaa", fontSize: 11, marginLeft: "auto" }}>{a.clienteNome}</span>}
                </label>
              );
            })}
            {agsFiltradas.length === 0 && <div style={{ color: "#aaa", fontSize: 12, padding: 8 }}>Nenhuma agência encontrada</div>}
          </div>
        </div>

        {/* Processo e Sintoma */}
        <div className="form-grid">
          <div className="form-group">
            <label className="required">Nº Processo</label>
            <input value={form.processo} onChange={e => set("processo", e.target.value)} placeholder="Ex: 2026009381" />
          </div>
          <div className="form-group">
            <label className="required">Sintoma</label>
            <select value={form.sintoma} onChange={e => set("sintoma", e.target.value)}>
              <option value="">Selecione...</option>
              {SINTOMAS.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Gestor Afine</label>
            <select value={form.gestorAfineId} onChange={e => {
              const f = funcionarios.find(x => x.id === e.target.value);
              set("gestorAfineId", e.target.value);
              set("gestorAfineName", f?.nome || "");
            }}>
              <option value="">– Selecione –</option>
              {funcionarios.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Status</label>
            <select value={form.status} onChange={e => set("status", e.target.value)}>
              {STATUS_OPTS.map(s => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {/* Datas */}
        <div className="form-grid">
          <div className="form-group">
            <label>Entrada</label>
            <input type="date" value={form.entrada} onChange={e => set("entrada", e.target.value)} />
          </div>
          <div className="form-group">
            <label>Início de Obra</label>
            <input type="date" value={form.inicioObra} onChange={e => set("inicioObra", e.target.value)} />
          </div>
          <div className="form-group">
            <label>Data Conclusão Prevista</label>
            <input type="date" value={form.previsaoConclusao} onChange={e => set("previsaoConclusao", e.target.value)} />
          </div>
          <div className="form-group">
            <label>Data Conclusão Real</label>
            <input type="date" value={form.conclusaoReal} onChange={e => set("conclusaoReal", e.target.value)} />
          </div>
        </div>

        {/* Responsável / Técnico / Agenda */}
        <div className="form-grid">
          <div className="form-group">
            <label>Responsável</label>
            <input value={form.responsavel} onChange={e => set("responsavel", e.target.value)} />
          </div>
          <div className="form-group">
            <label>Técnico</label>
            <input value={form.tecnico} onChange={e => set("tecnico", e.target.value)} />
          </div>
          <div className="form-group span-2">
            <label>Agenda</label>
            <input value={form.agenda} onChange={e => set("agenda", e.target.value)} placeholder="Ex: 19/08 - Vistoria no imóvel..." />
          </div>
        </div>

        {/* Financeiro */}
        <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4A4A4A", marginBottom: 10 }}>💰 Financeiro</div>
          <div className="form-grid">
            <div className="form-group">
              <label>Gastos (R$)</label>
              <input value={form.gastos} onChange={e => set("gastos", e.target.value)} placeholder="0,00" />
            </div>
            <div className="form-group">
              <label>Valor Orçamento (R$)</label>
              <input value={form.valorOrc} onChange={e => set("valorOrc", e.target.value)} placeholder="0,00" />
            </div>
            <div className="form-group">
              <label>Status do Orçamento</label>
              <select value={form.statusOrc} onChange={e => set("statusOrc", e.target.value)}>
                {STATUS_ORC_OPTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Data Último Orçamento</label>
              <input type="date" value={form.dataUltimoOrc} onChange={e => set("dataUltimoOrc", e.target.value)} />
            </div>
            <div className="form-group">
              <label>Recebimento</label>
              <select value={form.recebimento} onChange={e => set("recebimento", e.target.value)}>
                {RECEBIMENTO_OPTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Relatório</label>
              <select value={form.relatorio||"–"} onChange={e => set("relatorio", e.target.value)}>
                {RELATORIO_OPTS.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* Observação */}
        <div className="form-group" style={{ margin: 0 }}>
          <label>Observação</label>
          <textarea value={form.observacao} onChange={e => set("observacao", e.target.value)} rows={4}
            placeholder={"18/08 - Cobrei novamente um retorno.\n27/08 - ART solicitado..."} />
        </div>

      </div>
    </Modal>
  );
}

// ── Página principal ─────────────────────────────────────────────────────────
export default function Emergencial() {
  const { currentUser, userProfile } = useAuth();
  const { toasts, addToast } = useToast();
  const isGestor = isGestorOuAdm(userProfile);

  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [funcionarios, setFuncionarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [resumo, setResumo] = useState(null);
  const [excluindo, setExcluindo] = useState(null);

  useEffect(() => onSnapshot(collection(db, "emergenciais"), snap => {
    setItems(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    setLoading(false);
  }), []);

  useEffect(() => onSnapshot(collection(db, "clientes"), snap =>
    setClientes(snap.docs.map(d => ({ id: d.id, ...d.data() })))), []);

  useEffect(() => onSnapshot(collection(db, "usuarios"), snap =>
    setFuncionarios(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(f => !f.status || f.status === "ATIVO"))), []);

  const filtered = useMemo(() => {
    return items.filter(it => {
      const q = search.toLowerCase();
      const matchSearch = !q ||
        it.processo?.toLowerCase().includes(q) ||
        it.sintoma?.toLowerCase().includes(q) ||
        it.gestorAfineName?.toLowerCase().includes(q) ||
        (it.agencias || []).some(a => a.agenciaNome?.toLowerCase().includes(q) || a.agenciaFilial?.toLowerCase().includes(q));
      const matchStatus = !filtroStatus || it.status === filtroStatus;
      return matchSearch && matchStatus;
    }).sort((a, b) => (b.entrada || b.updatedAt || "").localeCompare(a.entrada || a.updatedAt || ""));
  }, [items, search, filtroStatus]);

  async function excluir(id, processo) {
    try {
      await deleteComAuditoria("emergenciais", id, currentUser?.uid, userProfile?.nome, { processo });
      addToast("Emergencial excluído.");
    } catch (err) { addToast("Erro: " + err.message, "error"); }
    setExcluindo(null);
  }

  const contadores = useMemo(() => {
    const c = {};
    STATUS_OPTS.forEach(s => { c[s] = items.filter(i => i.status === s).length; });
    return c;
  }, [items]);

  return (
    <div>
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>

      <div className="panel-header">
        <div>
          <div className="panel-title">🚨 Emergencial</div>
          <div style={{ fontSize: 12, color: "#7A7A7A" }}>{items.length} demanda(s) cadastrada(s)</div>
        </div>
        {isGestor && <button className="btn btn-primary" onClick={() => setModal({ item: null })}>+ Nova demanda</button>}
      </div>

      {/* KPIs */}
      <div className="metrics-grid" style={{ marginBottom: 16 }}>
        {STATUS_OPTS.map(s => (
          <div key={s} className="metric" style={{ cursor: "pointer", border: filtroStatus === s ? "2px solid var(--afine-yellow)" : "" }}
            onClick={() => setFiltroStatus(filtroStatus === s ? "" : s)}>
            <div className="metric-label">{s}</div>
            <div className="metric-value" style={{ color: statusTextColor(s), fontSize: 22 }}>{contadores[s] || 0}</div>
          </div>
        ))}
      </div>

      {/* Busca */}
      <div className="search-bar">
        🔍<input placeholder="Buscar por processo, agência, sintoma, gestor..." value={search} onChange={e => setSearch(e.target.value)} />
        {filtroStatus && <button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => setFiltroStatus("")}>✕ {filtroStatus}</button>}
      </div>

      {loading && <div className="spinner" />}
      {!loading && filtered.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">🚨</div>
          <p>{items.length === 0 ? "Nenhuma demanda emergencial cadastrada" : "Nenhum resultado encontrado"}</p>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Agência(s)</th>
                <th>Processo</th>
                <th>Sintoma</th>
                <th>Gestor Afine</th>
                <th>Status</th>
                <th>Entrada</th>
                <th>Início Obra</th>
                <th>Prev. Conclusão</th>
                <th>Conclusão Real</th>
                <th>Status Orc.</th>
                <th>Recebimento</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(it => (
                <tr key={it.id} style={{ cursor: "pointer" }} onClick={() => setResumo(it)}>
                  <td>
                    {(it.agencias || []).length > 0
                      ? <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        {(it.agencias || []).slice(0, 3).map(a => (
                          <span key={a.agenciaId} style={{ fontSize: 11, background: "var(--afine-yellow-lt)", color: "var(--afine-yellow-dk)", padding: "1px 7px", borderRadius: 10, whiteSpace: "nowrap" }}>
                            {a.agenciaFilial ? `${a.agenciaFilial} – ` : ""}{a.agenciaNome}
                          </span>
                        ))}
                        {(it.agencias || []).length > 3 && <span style={{ fontSize: 11, color: "#888" }}>+{it.agencias.length - 3} mais</span>}
                      </div>
                      : <span style={{ color: "#aaa" }}>–</span>}
                  </td>
                  <td style={{ fontWeight: 600, fontSize: 13 }}>{it.processo || "–"}</td>
                  <td style={{ fontSize: 12 }}>{it.sintoma || "–"}</td>
                  <td style={{ fontSize: 12 }}>{it.gestorAfineName || "–"}</td>
                  <td>
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: "2px 10px", borderRadius: 10,
                      background: statusColor(it.status), color: statusTextColor(it.status)
                    }}>{it.status}</span>
                  </td>
                  <td style={{ fontSize: 12 }}>{fmtDate(it.entrada)}</td>
                  <td style={{ fontSize: 12 }}>{fmtDate(it.inicioObra)}</td>
                  <td style={{ fontSize: 12 }}>{fmtDate(it.previsaoConclusao)}</td>
                  <td style={{ fontSize: 12 }}>{fmtDate(it.conclusaoReal)}</td>
                  <td>
                    {it.statusOrc && it.statusOrc !== "Pendente" && (
                      <span style={{
                        fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 10,
                        background: it.statusOrc === "Aprovado" ? "#E8F5E9" : it.statusOrc === "Reprovado" ? "#FEEBEE" : "#FFF8E1",
                        color: it.statusOrc === "Aprovado" ? "#2E7D32" : it.statusOrc === "Reprovado" ? "#C62828" : "#F57F17"
                      }}>{it.statusOrc}</span>
                    )}
                    {(!it.statusOrc || it.statusOrc === "Pendente") && <span style={{ color: "#aaa", fontSize: 11 }}>Pendente</span>}
                  </td>
                  <td style={{ fontSize: 11 }}>{it.recebimento !== "–" ? it.recebimento : "–"}</td>
                  <td style={{ whiteSpace: "nowrap" }} onClick={e => e.stopPropagation()}>
                    {isGestor && <button className="btn btn-sm btn-icon" onClick={() => setModal({ item: it })}>✏️</button>}
                    {isGestor && (excluindo === it.id
                      ? <><button className="btn btn-sm" style={{ background: "var(--vermelho)", color: "#fff", fontSize: 11, marginLeft: 4 }} onClick={() => excluir(it.id, it.processo)}>Confirmar</button>
                        <button className="btn btn-sm" style={{ fontSize: 11, marginLeft: 4 }} onClick={() => setExcluindo(null)}>Cancelar</button></>
                      : <button className="btn btn-sm btn-icon" style={{ color: "var(--vermelho)", marginLeft: 4 }} onClick={() => setExcluindo(it.id)}>🗑️</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal de edição */}
      {modal && (
        <EmergencialModal
          item={modal.item}
          clientes={clientes}
          funcionarios={funcionarios}
          onClose={() => setModal(null)}
          addToast={addToast}
        />
      )}

      {/* Modal de resumo */}
      {resumo && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 1200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          onClick={() => setResumo(null)}>
          <div style={{ background: "#fff", borderRadius: 10, width: "100%", maxWidth: 660, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 12px 48px rgba(0,0,0,.3)", display: "flex", flexDirection: "column" }}
            onClick={e => e.stopPropagation()}>
            {/* Cabeçalho */}
            <div style={{ background: "var(--afine-yellow)", padding: "14px 20px", borderRadius: "10px 10px 0 0", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 11, color: "#7A5A00", fontWeight: 600 }}>PROCESSO {resumo.processo}</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#1a1a1a" }}>{resumo.sintoma}</div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 12px", borderRadius: 10, background: statusColor(resumo.status), color: statusTextColor(resumo.status) }}>{resumo.status}</span>
                <button onClick={() => setResumo(null)} style={{ background: "none", border: "none", fontSize: 18, cursor: "pointer" }}>✕</button>
              </div>
            </div>

            {/* Corpo */}
            <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>

              {/* Agências */}
              {(resumo.agencias || []).length > 0 && (
                <div>
                  <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 6 }}>Agências Atendidas</label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {resumo.agencias.map(a => (
                      <span key={a.agenciaId} style={{ fontSize: 12, background: "var(--afine-yellow-lt)", color: "var(--afine-yellow-dk)", padding: "3px 10px", borderRadius: 20, fontWeight: 600 }}>
                        {a.agenciaFilial ? `${a.agenciaFilial} – ` : ""}{a.agenciaNome}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Gestor / Responsável / Técnico */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                {[["Gestor Afine", resumo.gestorAfineName], ["Responsável", resumo.responsavel], ["Técnico", resumo.tecnico]].map(([lbl, val]) => (
                  <div key={lbl}>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>{lbl}</label>
                    <div style={{ fontSize: 13 }}>{val || "–"}</div>
                  </div>
                ))}
              </div>

              {/* Datas */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
                {[["Entrada", resumo.entrada], ["Início Obra", resumo.inicioObra], ["Prev. Conclusão", resumo.previsaoConclusao], ["Conclusão Real", resumo.conclusaoReal]].map(([lbl, val]) => (
                  <div key={lbl}>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>{lbl}</label>
                    <div style={{ fontSize: 13 }}>{fmtDate(val) || "–"}</div>
                  </div>
                ))}
              </div>

              {/* Financeiro */}
              <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#4A4A4A", marginBottom: 8 }}>💰 Financeiro</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                  <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Gastos</label>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{fmtMoeda(resumo.gastos)}</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Valor Orc.</label>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{fmtMoeda(resumo.valorOrc)}</div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Status Orc.</label>
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: "2px 10px", borderRadius: 10,
                      background: resumo.statusOrc === "Aprovado" ? "#E8F5E9" : resumo.statusOrc === "Reprovado" ? "#FEEBEE" : "#FFF8E1",
                      color: resumo.statusOrc === "Aprovado" ? "#2E7D32" : resumo.statusOrc === "Reprovado" ? "#C62828" : "#F57F17"
                    }}>{resumo.statusOrc || "–"}</span>
                  </div>
                  <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Recebimento</label>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{resumo.recebimento !== "–" ? resumo.recebimento : "–"}</div>
                  </div>
                  {resumo.dataUltimoOrc && <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Último Orc.</label>
                    <div style={{ fontSize: 13 }}>{fmtDate(resumo.dataUltimoOrc)}</div>
                  </div>}
                  {resumo.relatorio && resumo.relatorio !== "–" && <div>
                    <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Relatório</label>
                    <span style={{ fontSize: 12, fontWeight: 600,
                      color: resumo.relatorio === "ENVIADO" ? "#2E7D32" : resumo.relatorio === "NÃO ENVIADO" ? "#C62828" : "#F57F17"
                    }}>{resumo.relatorio}</span>
                  </div>}
                </div>
              </div>

              {/* Agenda */}
              {resumo.agenda && (
                <div>
                  <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 4 }}>Agenda</label>
                  <div style={{ fontSize: 13 }}>{resumo.agenda}</div>
                </div>
              )}

              {/* Observação */}
              {resumo.observacao && (
                <div>
                  <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 4 }}>Observação</label>
                  <div style={{ fontSize: 13, background: "#f8f8f8", border: "1px solid #eee", borderRadius: 6, padding: "8px 12px", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{resumo.observacao}</div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ padding: "12px 20px", borderTop: "1px solid #eee", display: "flex", justifyContent: "flex-end", gap: 8, background: "#fafafa", borderRadius: "0 0 10px 10px" }}>
              <button className="btn" onClick={() => setResumo(null)}>Fechar</button>
              {isGestor && <button className="btn btn-primary" onClick={() => { setResumo(null); setModal({ item: resumo }); }}>✏️ Editar</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
