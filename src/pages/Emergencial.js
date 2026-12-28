// src/pages/Emergencial.js — Demandas Emergenciais (múltiplos clientes)
import { faturavel } from "../utils/emergencial";
import { lancarReceber } from "../utils/receber";
import { osAssinada } from "../utils/osAssinada";
import TemposDoProcesso, { AbasTempos } from "../components/TemposDoProcesso";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { useEffect, useState, useMemo } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { clientesDoModulo } from "../utils/clientesModulo";
import AvisoProgramacao from "../components/AvisoProgramacao";
import { isGestorOuAdm, isNivelIntermediario, isCampo as isCampoHelper } from "../constants/departamentos";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { fmtDate } from "../utils/helpers";
import { geocodificar } from "../utils/cep";
import Modal from "../components/Modal";
import DevolucaoMaterial from "../components/DevolucaoMaterial";
import MenuPassos from "../components/MenuPassos";
import FotoDocumento from "../components/FotoDocumento";
import IconeCampo from "../components/IconeCampo";
import DemandasProximas from "../components/DemandasProximas";
import { useToast } from "../hooks/useToast";
import PhotoUploader from "../components/PhotoUploader";
import { ambientesOk, textoPendencias, resumoAmbientes } from "../components/PlantaAmbientes";
import CustosDemanda from "../components/CustosDemanda";
import CustosMaoDeObra from "../components/CustosMaoDeObra";
import OSDigital from "../components/OSDigital";
import TermoChaves from "../components/TermoChaves";
import { exportarTermoChavesParaPDF, exportarOSParaPDF } from "../utils/exportPDF";

const STATUS_OPTS = ["ABERTA","EM ANDAMENTO","AGUARDANDO VALIDAÇÃO","CONCLUÍDA","CANCELADA"];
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
export function EmergencialModal({ item, clientes, funcionarios, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const isEdicao = !!item?.id;

  const FORM_VAZIO = {
    agencias: [],           // [{clienteId, clienteNome, agenciaNome, agenciaId, endereco, numero, cidade, uf}]
    processo: "",
    sintoma: "",
    gestorAfineId: "",
    gestorAfineName: "",
    status: "ABERTA",
    entrada: "",
    inicioObra: "",
    dataVistoria: "",
    previsaoConclusao: "",
    conclusaoReal: "",
    agenda: "",
    responsavel: "",
    alocadoIds: [],
    observacao: "",
    endereco: "", endNumero: "", endCidade: "", endUf: "",
    tecnico: "",
    gastos: "",
    valorOrc: "",
    statusOrc: "Pendente",
    dataUltimoOrc: "",
    recebimento: "–",
    relatorio: "–",
  };

  const [form, setForm] = useState(isEdicao ? { ...FORM_VAZIO, ...item,
    materiais: item?.materiais || [],
    semMaterial: item?.semMaterial || false,
    alocadoIds: item?.alocadoIds || [],
    termoChaves: item?.termoChaves || { temChaveDevolver:"",quantidadeChaves:"",nomeRecebeu:"",cpf:"",rg:"",assinatura:"",dataDocumento:"" },
  } : { ...FORM_VAZIO, materiais:[], semMaterial:false, alocadoIds:[], termoChaves:{ temChaveDevolver:"",quantidadeChaves:"",nomeRecebeu:"",cpf:"",rg:"",assinatura:"",dataDocumento:"" } });
  const [saving, setSaving] = useState(false);
  const [buscaAg, setBuscaAg] = useState("");
  const [clienteFiltro, setClienteFiltro] = useState("");
  const [passo, setPasso] = useState(1);
  const [fotos, setFotos] = useState(item?.fotos || []);
  const [osDigital, setOsDigital] = useState(item?.osDigital || null);
  const [showOS, setShowOS] = useState(false);
  const [matNome, setMatNome] = useState(""); const [matQtd, setMatQtd] = useState(1); const [matUn, setMatUn] = useState("un");
  const [custoMaoDeObra, setCustoMaoDeObra] = useState(0);
  const [impostoPercent, setImpostoPercent] = useState(item?.impostoPercent || "");
  const nomeUser = userProfile?.nome || currentUser?.email || "–";
  const souCampoModal = isCampoHelper(userProfile);
  const [noMenu, setNoMenu] = useState(souCampoModal);
  const [termoChavesModelo, setTermoChavesModelo] = useState("afine");
  function setTermoChaves(campo, v) { setForm(p => ({ ...p, termoChaves: { ...p.termoChaves, [campo]: v } })); }

  // Campo/empreiteiro/terceiro não vê Dados nem Custos
  const PASSOS = souCampoModal
    ? ["Materiais","Fotos","Termo de Chaves","OS Digital"]
    : ["Dados","Custos","Materiais","Fotos","Termo de Chaves","OS Digital"];

  function adicionarMaterial() {
    if (!matNome.trim()) return;
    setForm(p => ({ ...p, materiais: [...(p.materiais||[]), { nome: matNome.trim(), qtd: matQtd, un: matUn }] }));
    setMatNome(""); setMatQtd(1);
  }

  function set(f, v) { setForm(p => ({ ...p, [f]: v })); }

  // Agências disponíveis para seleção (todas as agências de todos os clientes)
  const todasAgencias = useMemo(() => {
    const lista = [];
    clientesDoModulo(clientes, "emergencial").forEach(c => {
      (c.agencias || []).forEach(a => {
        lista.push({
          clienteId: c.id,
          clienteNome: c.razaoSocial || c.nomeFantasia || "",
          agenciaId: a.id,
          agenciaNome: a.nome || "",
          agenciaFilial: a.agenciaFilial || "",
          endereco: a.endereco || "",
          endNumero: a.numero || "",
          endCidade: a.cidade || "",
          endUf: a.uf || "",
        });
      });
    });
    return lista;
  }, [clientes]);

  // Auto-preenche endereço na edição quando o registro antigo não tinha os campos
  useEffect(() => {
    if (!isEdicao || todasAgencias.length === 0) return;
    if (form.endCidade || form.endereco) return; // já preenchido
    const primeiraId = (form.agencias||[])[0]?.agenciaId;
    if (!primeiraId) return;
    const ag = todasAgencias.find(a => a.agenciaId === primeiraId);
    if (!ag) return;
    setForm(p => ({
      ...p,
      endereco:  p.endereco  || ag.endereco  || "",
      endNumero: p.endNumero || ag.endNumero || "",
      endCidade: p.endCidade || ag.endCidade || "",
      endUf:     p.endUf     || ag.endUf     || "",
    }));
  }, [todasAgencias]); // eslint-disable-line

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
      const novasAgs = jaTem
        ? p.agencias.filter(a => a.agenciaId !== ag.agenciaId)
        : [...p.agencias, ag];
      const primeiraAg = novasAgs[0];
      return {
        ...p,
        agencias: novasAgs,
        endereco: p.endereco || primeiraAg?.endereco || "",
        endNumero: p.endNumero || primeiraAg?.endNumero || "",
        endCidade: p.endCidade || primeiraAg?.endCidade || "",
        endUf: p.endUf || primeiraAg?.endUf || "",
      };
    });
  }

  async function save(opts = {}) {
    const fechar = opts.fechar !== false;
    if (!(souCampoModal && isEdicao)) {
      if (!form.processo.trim()) { alert("Informe o número do processo."); return; }
      if (!form.sintoma) { alert("Informe o sintoma."); return; }
    }
    // número já gravado fica como está; texto digitado é convertido
    const numero = v => !v ? null : typeof v === "number" ? v : Number(String(v).replace(/[^0-9,]/g,"").replace(",","."));
    setSaving(true);
    const geo = await geocodificar(form.endereco, form.endNumero, null, form.endCidade, form.endUf);
    const payload = {
      ...form,
      fotos,
      osDigital,
      impostoPercent,
      gastos: numero(form.gastos),
      valorOrc: numero(form.valorOrc),
      ...(opts.entrega ? { status: "AGUARDANDO VALIDAÇÃO" } : {}),
      ...(opts.entrega?{concluidoCampoEm:new Date().toISOString(), concluidoCampoPor:userProfile?.nome||currentUser?.email||""}:{}),
      updatedAt: new Date().toISOString(),
      ...(geo ? { lat: geo.lat, lng: geo.lng } : {}),
    };
    try {
      if (isEdicao) {
        await updateComAuditoria("emergenciais", item.id, payload, currentUser?.uid, userProfile?.nome);
        await contaAReceber(item.id, payload, item);
        addToast(opts.entrega ? "✓ Enviado para o escritório!" : souCampoModal ? "✓ Guardado!" : "✓ Emergencial atualizado!");
      } else {
        const novo = await addComAuditoria("emergenciais", payload, currentUser?.uid, userProfile?.nome);
        await contaAReceber(novo.id, payload);
        addToast("✓ Emergencial cadastrado!");
      }
      if (fechar) onClose(); else setSaving(false);
    } catch (err) { addToast("Erro: " + err.message, "error"); setSaving(false); }
    setSaving(false);
  }

  // Concluído com orçamento aprovado: cria a conta a receber (ou atualiza o valor em aberto)
  async function contaAReceber(id, depois, antes) {
    if (!faturavel(depois)) return;
    try {
      const r = await lancarReceber(faturavel(antes) ? [] : [id], [id], "emergenciais");
      if (r.criadas) addToast("✓ Conta a receber criada no Financeiro.");
      else if (r.atualizadas) addToast("✓ Conta a receber atualizada no Financeiro.");
    } catch (e) { addToast("Demanda salva, mas a conta a receber não foi criada: " + e.message, "warning"); }
  }

  // Para campo/empreiteiro/terceiro, o passo visual 1 = conteúdo do passo 3 (Materiais)
  const passoReal = souCampoModal ? passo + 2 : passo;

  const fotosOk = ambientesOk(fotos);
  const chavesOk = (form.termoFotos||[]).length > 0 || form.termoChaves?.temChaveDevolver === "nao" || !!form.termoChaves?.assinatura;
  const assinaturaOk = osAssinada(osDigital, form.assinaturaFotos);
  const abrirPasso = p => { setPasso(p); setNoMenu(false); };
  const enderecoIr = [form.endereco, form.endNumero, form.endCidade].filter(Boolean).join(", ");
  const passosCampo = [
    { id: "fotos",  nome: "Fotos",      icone: "camera",   ok: fotosOk, info: resumoAmbientes(fotos), abrir: () => abrirPasso(2) },
    { id: "chaves", nome: "Termo de entrega", icone: "nota",   ok: chavesOk, abrir: () => abrirPasso(3) },
    { id: "os",     nome: "Assinatura", icone: "caneta",   ok: assinaturaOk, abrir: () => abrirPasso(4) },
  ];

  return (
    <Modal title={souCampoModal ? (form.agencias?.[0]?.agenciaNome || "Emergencial") : isEdicao ? "Editar Emergencial" : "Novo Emergencial"}
      onClose={souCampoModal ? () => save() : onClose}
      footer={souCampoModal ? (
        noMenu
          ? <button type="button" className="campo-btn" onClick={() => save()} disabled={saving}><IconeCampo nome="volta"/> {saving ? "Guardando..." : "Guardar e sair"}</button>
          : <button type="button" className="campo-btn azul" onClick={() => { setNoMenu(true); save({ fechar: false }); }} disabled={saving}><IconeCampo nome="certo"/> Pronto</button>
      ) : (<>
        <button className="btn" onClick={onClose}>Fechar</button>
        {passo > 1 && <button className="btn" onClick={() => setPasso(p => p - 1)}>← Anterior</button>}
        {passo < PASSOS.length && <button className="btn" onClick={() => setPasso(p => p + 1)}>Próximo →</button>}
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? "Salvando..." : "💾 Salvar"}</button>
      </>)}>
      <AvisoProgramacao d={item} />

      {souCampoModal && noMenu && (
        <MenuPassos local={form.sintoma} endereco={enderecoIr}
          onIr={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(enderecoIr)}`, "_blank")}
          passos={passosCampo} podeTerminar={fotosOk && assinaturaOk && !saving}
          onTerminar={() => save({ entrega: true })} />
      )}

      {/* Stepper */}
      {!souCampoModal && <div className="etapas" style={{ display: "flex", gap: 3, marginBottom: 16 }}>
        {PASSOS.map((label, i) => (
          <div key={i} onClick={() => setPasso(i + 1)} className={passo===i+1?"atual":passo>i+1?"feita":""} style={{
            flex: 1, padding: "5px 4px", textAlign: "center", fontSize: 10, fontWeight: 500, borderRadius: 6, cursor: "pointer",
            background: passo === i+1 ? "#1A1A1A" : passo > i+1 ? "var(--verde-lt)" : "var(--cinza-lt)",
            color: passo === i+1 ? "#F5C800" : passo > i+1 ? "var(--verde)" : "#7A7A7A"
          }}>
            {passo > i+1 ? "✓ " : ""}{label}
          </div>
        ))}
      </div>}

      {/* PASSO 1 — DADOS */}
      {passoReal === 1 && (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* Agências — topo */}
        <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4A4A4A", marginBottom: 8 }}><span className="emo">🏢</span> Cliente / Agências Atendidas</div>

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
              {clientesDoModulo(clientes, "emergencial").map(c => <option key={c.id} value={c.id}>{c.razaoSocial || c.nomeFantasia}</option>)}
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
            <label>Data da Vistoria</label>
            <input type="date" value={form.dataVistoria} onChange={e => set("dataVistoria", e.target.value)} />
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

        {/* Equipe Alocada */}
        <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4A4A4A", marginBottom: 10 }}><span className="emo">👷</span> Equipe Alocada</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 180, overflowY: "auto" }}>
            {funcionarios.filter(f => ["campo","empreiteiro","terceiro"].includes(f.departamento || f.perfil || "")).map(f => {
              const fid = f.id || f.uid;
              const sel = (form.alocadoIds || []).includes(fid);
              return (
                <label key={fid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", borderRadius: 6, cursor: "pointer",
                  background: sel ? "rgba(245,196,0,.12)" : "var(--input)", border: `1px solid ${sel ? "var(--afine-yellow-dk)" : "var(--border)"}` }}>
                  <input type="checkbox" checked={sel} onChange={() => {
                    setForm(p => ({ ...p, alocadoIds: sel ? (p.alocadoIds||[]).filter(x=>x!==fid) : [...(p.alocadoIds||[]),fid] }));
                  }} style={{ width: 15, height: 15 }} />
                  <span style={{ fontSize: 13 }}>{f.nome}</span>
                  {f.cargo && <span style={{ fontSize: 11, color: "#7A7A7A" }}>· {f.cargo}</span>}
                </label>
              );
            })}
          </div>
          {(form.alocadoIds||[]).length > 0 && (
            <div style={{ fontSize: 12, color: "var(--verde)", marginTop: 6 }}>✓ {form.alocadoIds.length} colaborador(es) alocado(s)</div>
          )}
        </div>

        {/* Financeiro */}
        <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12, border: "1px solid var(--border)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4A4A4A", marginBottom: 10 }}><span className="emo">💰</span> Financeiro</div>
          <div className="form-grid">
            <div className="form-group">
              <label>Gastos (R$) <span style={{fontSize:10,color:"#7A7A7A",fontWeight:400}}>— calculado pela aba Custos</span></label>
              <input value={typeof form.gastos === "number" ? `R$ ${Number(form.gastos).toLocaleString("pt-BR",{minimumFractionDigits:2})}` : (form.gastos || "R$ 0,00")} readOnly style={{background:"var(--cinza-lt)",color:"#555",cursor:"default"}} />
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
      )}

      {/* PASSO 2 — CUSTOS */}
      {passoReal === 2 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {!isEdicao && <div className="alert alert-info" style={{ fontSize: 13 }}><span className="emo">💡</span> Salve o emergencial primeiro para registrar custos.</div>}
          {isEdicao && <>
            <CustosMaoDeObra
              demandaId={item.id} demandaTipo="emergencial"
              equipeIds={form.alocadoIds||[]} funcionarios={funcionarios}
              orcamento={form.valorOrc || 0} impostoPercent={impostoPercent}
              onImpostoChange={v => setImpostoPercent(v)}
              onCustoMaoDeObraChange={setCustoMaoDeObra}
            />
            <CustosDemanda
              demandaTipo="emergencial" demandaId={item.id}
              demandaNome={form.processo || "Emergencial"}
              orcamento={form.valorOrc || 0}
              impostoPercent={impostoPercent}
              custoMaoDeObra={custoMaoDeObra}
              onCustoTotalChange={v => set("gastos", v)}
            />
          </>}
        </div>
      )}

      {/* PASSO 3 — MATERIAIS */}
      {!noMenu && passoReal === 3 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
            <div className="form-group" style={{ flex: 2 }}><label>Material</label><input value={matNome} onChange={e => setMatNome(e.target.value)} placeholder="Ex: Cabo UTP Cat.6" /></div>
            <div className="form-group" style={{ width: 80 }}><label>Qtd.</label><input type="number" min="0" value={matQtd} onChange={e => setMatQtd(e.target.value)} /></div>
            <div className="form-group" style={{ width: 80 }}><label>Un.</label>
              <select value={matUn} onChange={e => setMatUn(e.target.value)}>
                {["un","m","m²","kg","saco","cx","rolo","litro"].map(u => <option key={u}>{u}</option>)}
              </select>
            </div>
            <button className="btn btn-primary btn-sm" onClick={adicionarMaterial} style={{ marginBottom: 1 }}>+ Add</button>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 8, cursor: "pointer",
            background: form.semMaterial ? "rgba(245,200,0,.08)" : "var(--cinza-lt)",
            border: `1px solid ${form.semMaterial ? "var(--afine-yellow-dk)" : "var(--border)"}` }}>
            <input type="checkbox" checked={!!form.semMaterial} onChange={e => set("semMaterial", e.target.checked)} style={{ width: 17, height: 17 }} />
            <div style={{ fontSize: 13, fontWeight: 600 }}>Não foi necessário utilizar materiais</div>
          </label>
          {form.materiais?.length > 0 && (
            <div className="table-wrap"><table><thead><tr><th>Material</th><th>Qtd.</th><th>Un.</th><th></th></tr></thead>
              <tbody>{form.materiais.map((m, i) => (
                <tr key={i}><td>{m.nome}</td><td>{m.qtd}</td><td>{m.un}</td>
                  <td><button className="btn btn-sm" style={{ color: "var(--vermelho)" }} onClick={() => setForm(p => ({ ...p, materiais: p.materiais.filter((_, j) => j !== i) }))}>✕</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}

      {/* PASSO 4 — FOTOS */}
      {!noMenu && passoReal === 4 && (
        <PhotoUploader fotos={fotos} registro={item?.id && `emergenciais/${item.id}`} onChange={setFotos} storagePath="fotos/emergenciais" planta
          relatorio={souCampoModal ? null : { colecao: "emergenciais", id: item?.id, agencia: (form.agencias || []).map(a => a.agenciaNome).filter(Boolean).join(", "), ot: form.processo, data: form.conclusaoReal, responsavel: form.responsavelNome || userProfile?.nome }} />
      )}

      {/* PASSO 5 — TERMO DE CHAVES */}
      {!noMenu && passoReal === 5 && (
        <div style={{marginBottom:14}}>
          <FotoDocumento registro={item?.id && `emergenciais/${item.id}`} titulo="Foto do termo de entrega" pasta={item?.id||currentUser?.uid} fotos={form.termoFotos||[]} onChange={v=>set("termoFotos",v)}/>
          {souCampoModal && !(form.termoFotos||[]).length && (
            <button type="button" className={`campo-btn${form.termoChaves?.temChaveDevolver==="nao"?" azul":""}`} style={{marginTop:12}}
              onClick={()=>setTermoChaves("temChaveDevolver",form.termoChaves?.temChaveDevolver==="nao"?"":"nao")}>
              <IconeCampo nome="chaves"/> Não tem chave
            </button>
          )}
        </div>
      )}
      {!souCampoModal && passoReal === 5 && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div className="form-group">
            <label className="required">Tem chave a ser devolvida?</label>
            <div style={{display:"flex",gap:6}}>
              {[["sim","Sim, tem chave a devolver"],["nao","Não tem chave a devolver"]].map(([v,l])=>(
                <button key={v} type="button" onClick={()=>setTermoChaves("temChaveDevolver",v)}
                  style={{
                    flex:1, padding:"10px 6px", fontSize:12, borderRadius:8, cursor:"pointer",
                    border:`1px solid ${form.termoChaves?.temChaveDevolver===v?"var(--afine-yellow-dk)":"var(--border)"}`,
                    background:form.termoChaves?.temChaveDevolver===v?"var(--afine-yellow-lt)":"#fff",
                    fontWeight:form.termoChaves?.temChaveDevolver===v?700:400,
                  }}>{l}</button>
              ))}
            </div>
            {!form.termoChaves?.temChaveDevolver && <div style={{fontSize:11,color:"var(--vermelho)",marginTop:4}}>Escolha uma opção — campo obrigatório.</div>}
          </div>

          {form.termoChaves?.temChaveDevolver==="nao" && (
            <div className="alert alert-info" style={{fontSize:12}}>
              ✓ Sem chave a devolver — não há necessidade de preencher o termo. Pode seguir para a próxima aba.
            </div>
          )}

          {form.termoChaves?.temChaveDevolver==="sim" && (
            <>
              <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:12,fontSize:12}}>
                <div style={{fontWeight:700,marginBottom:4}}>Imóvel (extraído automaticamente)</div>
                <div>{form.endereco?`${form.endereco}, ${form.endNumero}`:"Endereço não cadastrado"}</div>
                <div>{(form.agencias||[])[0]?.agenciaNome&&`${(form.agencias||[])[0].agenciaNome} · `}{form.endCidade||"–"} - {form.endUf||"–"}</div>
              </div>

              <div className="form-grid">
                <div className="form-group"><label className="required">Quantidade de chaves</label>
                  <input type="number" min="1" value={form.termoChaves?.quantidadeChaves||""} onChange={e=>setTermoChaves("quantidadeChaves",e.target.value)}/>
                </div>
                <div className="form-group"><label>Data do documento</label>
                  <input type="date" value={form.termoChaves?.dataDocumento||hojeBrasilia()} onChange={e=>setTermoChaves("dataDocumento",e.target.value)}/>
                </div>
                <div className="form-group span-2"><label className="required">Nome de quem recebeu a(s) chave(s)</label>
                  <input value={form.termoChaves?.nomeRecebeu||""} onChange={e=>setTermoChaves("nomeRecebeu",e.target.value)}/>
                </div>
                <div className="form-group"><label className="required">CPF</label>
                  <input value={form.termoChaves?.cpf||""} onChange={e=>setTermoChaves("cpf",e.target.value)} placeholder="000.000.000-00"/>
                </div>
                <div className="form-group"><label className="required">RG</label>
                  <input value={form.termoChaves?.rg||""} onChange={e=>setTermoChaves("rg",e.target.value)} placeholder="00.000.000-0"/>
                </div>
              </div>

              <div style={{fontSize:12,color:"#555",marginBottom:8}}>A assinatura é colhida no papel: gere o PDF, imprima e peça para assinar no local.</div>

              <div style={{display:"flex",gap:8,marginBottom:8}}>
                <button type="button" onClick={()=>setTermoChavesModelo("afine")}
                  style={{flex:1,padding:"8px 4px",fontSize:12,borderRadius:7,cursor:"pointer",fontWeight:600,
                    background:termoChavesModelo==="afine"?"var(--afine-yellow-dk)":"var(--cinza-lt)",
                    color:termoChavesModelo==="afine"?"#fff":"#333",
                    border:`1px solid ${termoChavesModelo==="afine"?"var(--afine-yellow-dk)":"var(--border)"}`}}>
                  <span className="emo">📄</span> Formato AFINE
                </button>
                <button type="button" onClick={()=>setTermoChavesModelo("bradesco")}
                  style={{flex:1,padding:"8px 4px",fontSize:12,borderRadius:7,cursor:"pointer",fontWeight:600,
                    background:termoChavesModelo==="bradesco"?"#cc0000":"var(--cinza-lt)",
                    color:termoChavesModelo==="bradesco"?"#fff":"#333",
                    border:`1px solid ${termoChavesModelo==="bradesco"?"#cc0000":"var(--border)"}`}}>
                  <span className="emo">🏦</span> Formato BRADESCO
                </button>
              </div>

              {isEdicao && (
                <button className="btn" style={{fontSize:12}} onClick={()=>{
                  const ag0 = (form.agencias||[])[0]||{};
                  exportarTermoChavesParaPDF({
                    ...form.termoChaves,
                    modelo: termoChavesModelo,
                    agenciaNome: ag0.agenciaNome||"",
                    processo: form.processo||"",
                    endereco: form.endereco||"",
                    endNumero: form.endNumero||"",
                    endCidade: form.endCidade||"",
                    endUf: form.endUf||"",
                  });
                }}><span className="emo">📥</span> Baixar Termo de Chaves (PDF)</button>
              )}
            </>
          )}
        </div>
      )}

      {/* PASSO 6 — OS DIGITAL */}
      {!noMenu && passoReal === 6 && (
        <div style={{marginBottom:14}}>
          <FotoDocumento registro={item?.id && `emergenciais/${item.id}`} titulo="Foto da OS assinada" pasta={item?.id||currentUser?.uid} fotos={form.assinaturaFotos||[]} onChange={v=>set("assinaturaFotos",v)}/>
        </div>
      )}
      {!souCampoModal && passoReal === 6 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {!osDigital
            ? <button className="btn btn-primary" onClick={() => setShowOS(true)} style={{ padding: 14, fontSize: 14 }}>📄 Gerar OS para imprimir</button>
            : <div style={{ background: "var(--verde-lt)", border: "1px solid rgba(45,106,31,.3)", borderRadius: 8, padding: 12, textAlign: "center" }}>
                <div style={{ fontSize: 32, marginBottom: 4 }}>✅</div>
                <div style={{ fontWeight: 600, color: "var(--verde)" }}>OS pronta para imprimir</div>
                <div style={{ fontSize: 12, color: "#555", margin: "4px 0 8px" }}>Depois de assinada, anexe a foto em "Foto da OS assinada".</div>
                <button className="btn btn-sm btn-primary" onClick={() => exportarOSParaPDF(osDigital, form)} style={{ marginRight: 8, fontSize: 11 }}>Baixar PDF</button>
                <button className="btn btn-sm" onClick={() => setOsDigital(null)} style={{ marginTop: 8, fontSize: 11 }}>Refazer OS</button>
              </div>
          }
          {showOS && (
            <Modal title="Ordem de Serviço Digital" onClose={() => setShowOS(false)}>
              <OSDigital
                manutencao={true}
                descritivos={[]}
                servicoInicial={form.sintoma || ""}
                descExtra={form.observacao || ""}
                funcionario={{ nome: nomeUser, funcao: userProfile?.departamento || "" }}
                loja={(form.agencias || [])[0]?.agenciaNome || ""}
                otTicket={form.processo || ""}
                onSalvar={(os) => { setOsDigital(os); setShowOS(false); }}
                onFechar={() => setShowOS(false)}
              />
            </Modal>
          )}
        </div>
      )}

    </Modal>
  );
}

// ── Página principal ─────────────────────────────────────────────────────────
export default function Emergencial() {
  const { currentUser, userProfile } = useAuth();
  const { toasts, addToast } = useToast();
  const isGestor = isGestorOuAdm(userProfile) || isNivelIntermediario(userProfile);
  const souCampo = isCampoHelper(userProfile);
  const [verTempos, setVerTempos] = useState(false);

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
  }, () => setLoading(false)), []);

  useEffect(() => onSnapshot(collection(db, "clientes"), snap =>
    setClientes(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => {}), []);

  useEffect(() => onSnapshot(collection(db, "usuarios"), snap =>
    setFuncionarios(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(f => !f.status || f.status === "ATIVO")), () => {}), []);

  // Para campo/empreiteiro/terceiro: só exibe emergenciais onde estão alocados
  const itemsVisiveis = useMemo(() => {
    if (!souCampo) return items;
    const uid = currentUser?.uid;
    return items.filter(it => (it.alocadoIds||[]).includes(uid));
  }, [items, souCampo, currentUser]);

  const filtered = useMemo(() => {
    return itemsVisiveis.filter(it => {
      const q = search.toLowerCase();
      const matchSearch = !q ||
        it.processo?.toLowerCase().includes(q) ||
        it.sintoma?.toLowerCase().includes(q) ||
        it.gestorAfineName?.toLowerCase().includes(q) ||
        (it.agencias || []).some(a => a.agenciaNome?.toLowerCase().includes(q) || a.agenciaFilial?.toLowerCase().includes(q));
      const matchStatus = !filtroStatus || it.status === filtroStatus;
      return matchSearch && matchStatus;
    }).sort((a, b) => {
      const ts = v => v?.toMillis?.() ?? (v ? new Date(v).getTime() : 0);
      const va = a.entrada ? new Date(a.entrada+"T00:00:00").getTime() : ts(a.updatedAt);
      const vb = b.entrada ? new Date(b.entrada+"T00:00:00").getTime() : ts(b.updatedAt);
      return vb - va;
    });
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
    STATUS_OPTS.forEach(s => { c[s] = itemsVisiveis.filter(i => i.status === s).length; });
    return c;
  }, [items]);

  if (verTempos && !souCampo) return (
    <div>
      <div className="panel-header"><div className="panel-title">Emergencial</div></div>
      <AbasTempos tempos onMudar={setVerTempos} />
      <TemposDoProcesso colecao="emergenciais" demandas={items} clientes={clientes} />
    </div>
  );

  return (
    <div>
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>

      {!souCampo && <DevolucaoMaterial tipo="emergencial" colecao="emergenciais" demandas={items}
        nomeDe={e=>[e.processo, (e.agencias||[]).map(a=>a.agenciaNome).filter(Boolean).join(", ")].filter(Boolean).join(" · ")||"Emergencial"}/>}

      <div className="panel-header">
        <div>
          <div className="panel-title"><span className="emo">🚨</span> Emergencial</div>
          <div style={{ fontSize: 12, color: "#7A7A7A" }}>{items.length} demanda(s) cadastrada(s)</div>
        </div>
        {isGestor && <button className="btn btn-primary" onClick={() => setModal({ item: null })}>+ Nova demanda</button>}
      </div>

      {!souCampo && <AbasTempos tempos={false} onMudar={setVerTempos} />}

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
                  <td/>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Confirmação de exclusão */}
      {excluindo && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.55)",zIndex:1300,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div style={{background:"#fff",borderRadius:10,padding:28,maxWidth:380,width:"100%",textAlign:"center",boxShadow:"0 12px 48px rgba(0,0,0,.3)"}}>
            <div style={{fontSize:36,marginBottom:10}}>🗑️</div>
            <div style={{fontWeight:700,fontSize:16,marginBottom:8}}>Excluir emergencial?</div>
            <div style={{fontSize:13,color:"#7A7A7A",marginBottom:20}}>Esta ação não pode ser desfeita.</div>
            <div style={{display:"flex",gap:10,justifyContent:"center"}}>
              <button className="btn" onClick={()=>setExcluindo(null)}>Cancelar</button>
              <button className="btn btn-danger" onClick={()=>excluir(excluindo, items.find(i=>i.id===excluindo)?.processo)}>Excluir</button>
            </div>
          </div>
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

              {/* Gestor Afine */}
              <div style={{ display: "grid", gridTemplateColumns: souCampo ? "1fr" : "1fr 1fr 1fr", gap: 12 }}>
                {souCampo
                  ? <div>
                      <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>Gestor Afine</label>
                      <div style={{ fontSize: 13 }}>{resumo.gestorAfineName || "–"}</div>
                    </div>
                  : [["Gestor Afine", resumo.gestorAfineName], ["Responsável", resumo.responsavel], ["Técnico", resumo.tecnico]].map(([lbl, val]) => (
                      <div key={lbl}>
                        <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>{lbl}</label>
                        <div style={{ fontSize: 13 }}>{val || "–"}</div>
                      </div>
                    ))
                }
              </div>

              {/* Endereço */}
              {resumo.endereco && (
                <div>
                  <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 4 }}>Endereço</label>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>
                    {resumo.endereco}{resumo.endNumero ? `, ${resumo.endNumero}` : ""}{resumo.endCidade ? ` — ${resumo.endCidade}` : ""}{resumo.endUf ? `/${resumo.endUf}` : ""}
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${resumo.endereco}, ${resumo.endNumero||""} ${resumo.endCidade||""} ${resumo.endUf||""}`)}`}
                    target="_blank" rel="noreferrer"
                    style={{ fontSize: 12, color: "var(--afine-yellow-dk)", fontWeight: 600, textDecoration: "none" }}
                  ><span className="emo">🗺️</span> Abrir navegação</a>
                </div>
              )}

              {/* Datas */}
              {!souCampo && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
                  {[["Entrada", resumo.entrada], ["Início Obra", resumo.inicioObra], ["Prev. Conclusão", resumo.previsaoConclusao], ["Conclusão Real", resumo.conclusaoReal]].map(([lbl, val]) => (
                    <div key={lbl}>
                      <label style={{ fontSize: 11, color: "#888", fontWeight: 600, display: "block", marginBottom: 2 }}>{lbl}</label>
                      <div style={{ fontSize: 13 }}>{fmtDate(val) || "–"}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Financeiro */}
              {!souCampo && (
                <div style={{ background: "var(--cinza-lt)", borderRadius: 8, padding: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#4A4A4A", marginBottom: 8 }}><span className="emo">💰</span> Financeiro</div>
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
              )}

              {/* Agenda */}
              {!souCampo && resumo.agenda && (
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

            {/* Demandas próximas */}
            {isGestor && (
              <div style={{padding:"0 20px 12px"}}>
                <DemandasProximas demanda={resumo}/>
              </div>
            )}
            {/* Footer */}
            <div style={{ padding: "12px 20px", borderTop: "1px solid #eee", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "#fafafa", borderRadius: "0 0 10px 10px" }}>
              <div style={{ display: "flex", gap: 6 }}>
                {isGestor && <button className="btn btn-sm btn-icon" title="Excluir" style={{ color: "var(--vermelho)" }} onClick={() => { setResumo(null); setExcluindo(resumo.id); }}>🗑️</button>}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn" onClick={() => setResumo(null)}>Fechar</button>
                {(isGestor || souCampo) && <button className="btn btn-primary" onClick={() => { setResumo(null); setModal({ item: resumo }); }}>✏️ Editar</button>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
