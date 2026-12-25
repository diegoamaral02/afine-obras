// src/pages/Comercial.js — CRM + Funil de vendas + Kanban
import React, { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { MODULOS_CLIENTE, usaSalesforce } from "../utils/clientesModulo";
import Modal from "../components/Modal";
import KanbanBoard from "../components/KanbanBoard";
import { useToast } from "../hooks/useToast";
import { fmtDate } from "../utils/helpers";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { buscarCEP } from "../utils/cep";

// Gera ID simples para agências (não depende do Firestore autoId pois ficam embutidas em array)
function gerarIdAgencia() { return "ag_"+Date.now().toString(36)+Math.random().toString(36).slice(2,7); }

const COLUNAS_FUNIL = [
  { id:"PROSPECTO",       titulo:"Prospecto",       cor:"#4A4A4A", icone:"👁️" },
  { id:"NEGOCIACAO",      titulo:"Negociação",      cor:"#185FA5", icone:"🤝" },
  { id:"PROPOSTA",        titulo:"Proposta enviada", cor:"#C9A200", icone:"📄" },
  { id:"CONTRATO",        titulo:"Contrato fechado", cor:"#2D6A1F", icone:"✅" },
  { id:"PERDIDO",         titulo:"Perdido",          cor:"#B83232", icone:"❌" },
];

function OportunidadeModal({ op, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const [form, setForm] = useState({
    titulo: op?.titulo||"",
    cliente: op?.cliente||"",
    contato: op?.contato||"",
    valor: op?.valor||"",
    prazo: op?.prazo||"",
    coluna: op?.coluna||"PROSPECTO",
    responsavel: op?.responsavel||userProfile?.nome||"",
    tags: op?.tags||[],
    obs: op?.obs||"",
  });
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);
  function set(f,v) { setForm(p=>({...p,[f]:v})); }

  function addTag() {
    if(!tagInput.trim()) return;
    set("tags",[...form.tags,tagInput.trim()]);
    setTagInput("");
  }

  async function save() {
    if(!form.titulo||!form.cliente) { alert("Título e cliente são obrigatórios."); return; }
    setSaving(true);
    const agora = new Date().toISOString();
    const payload = { ...form, valor: Number(form.valor)||0, updatedAt: agora };
    try {
      if(op?.id) { await updateComAuditoria("oportunidades",op.id,payload,currentUser?.uid,userProfile?.nome); addToast("Atualizado!"); }
      else { await addComAuditoria("oportunidades",payload,currentUser?.uid,userProfile?.nome); addToast("Oportunidade criada!"); }
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title={op?.id?"Editar oportunidade":"Nova oportunidade"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":"Salvar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div className="form-grid">
          <div className="form-group span-2"><label className="required">Título / Projeto</label>
            <input value={form.titulo} onChange={e=>set("titulo",e.target.value)} placeholder="Ex: Reforma AG Cravinhos — Bradesco"/>
          </div>
          <div className="form-group"><label className="required">Cliente</label>
            <input value={form.cliente} onChange={e=>set("cliente",e.target.value)}/>
          </div>
          <div className="form-group"><label>Contato</label>
            <input value={form.contato} onChange={e=>set("contato",e.target.value)}/>
          </div>
          <div className="form-group"><label>Valor estimado (R$)</label>
            <input type="number" value={form.valor} onChange={e=>set("valor",e.target.value)}/>
          </div>
          <div className="form-group"><label>Prazo esperado</label>
            <input type="date" value={form.prazo} onChange={e=>set("prazo",e.target.value)}/>
          </div>
          <div className="form-group"><label>Estágio</label>
            <select value={form.coluna} onChange={e=>set("coluna",e.target.value)}>
              {COLUNAS_FUNIL.map(c=><option key={c.id} value={c.id}>{c.titulo}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Responsável</label>
            <input value={form.responsavel} onChange={e=>set("responsavel",e.target.value)}/>
          </div>
        </div>
        <div className="form-group">
          <label>Etiquetas</label>
          <div style={{display:"flex",gap:6,marginBottom:6,flexWrap:"wrap"}}>
            {form.tags.map((t,i)=>(
              <span key={i} style={{background:"var(--afine-yellow-lt)",color:"var(--afine-yellow-dk)",fontSize:11,padding:"2px 8px",borderRadius:10,display:"flex",alignItems:"center",gap:4}}>
                {t}
                <button onClick={()=>set("tags",form.tags.filter((_,j)=>j!==i))} style={{background:"none",border:"none",cursor:"pointer",fontSize:11,padding:0}}>×</button>
              </span>
            ))}
          </div>
          <div style={{display:"flex",gap:6}}>
            <input value={tagInput} onChange={e=>setTagInput(e.target.value)} onKeyDown={e=>e.key==="Enter"&&addTag()} placeholder="Adicionar etiqueta..." style={{flex:1}}/>
            <button className="btn btn-sm" onClick={addTag}>+ Add</button>
          </div>
        </div>
        <div className="form-group"><label>Observações</label>
          <textarea value={form.obs} onChange={e=>set("obs",e.target.value)} rows={2}/>
        </div>
      </div>
    </Modal>
  );
}

export default function Comercial({ subpagina = "funil" }) {
  const { currentUser, userProfile } = useAuth();
  const { toasts, addToast } = useToast();
  const [ops,     setOps]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal,   setModal]   = useState(null);

  useEffect(()=>{
    return onSnapshot(collection(db,"oportunidades"),snap=>{
      setOps(snap.docs.map(d=>({id:d.id,...d.data()})));
      setLoading(false);
    });
  },[]);

  async function handleMover(cardId, novaColuna) {
    await updateComAuditoria("oportunidades",cardId,{ coluna: novaColuna },currentUser?.uid,userProfile?.nome);
  }

  // KPIs do funil
  const totalPipeline = ops.filter(o=>o.coluna!=="PERDIDO").reduce((s,o)=>s+(o.valor||0),0);
  const contratos     = ops.filter(o=>o.coluna==="CONTRATO").reduce((s,o)=>s+(o.valor||0),0);
  const txConversao   = ops.length>0 ? Math.round(ops.filter(o=>o.coluna==="CONTRATO").length/ops.length*100) : 0;

  if(subpagina === "clientes") return <ClientesPage addToast={addToast} toasts={toasts}/>;

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header">
        <div>
          <div className="panel-title">Comercial — Funil de Vendas</div>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{ops.length} oportunidades no pipeline</div>
        </div>
        <button className="btn btn-primary" onClick={()=>setModal({op:null})}>+ Nova oportunidade</button>
      </div>

      <div className="metrics-grid" style={{marginBottom:16}}>
        <div className="metric"><div className="metric-label">Pipeline total</div><div className="metric-value green" style={{fontSize:18}}>R$ {totalPipeline.toLocaleString("pt-BR",{minimumFractionDigits:0})}</div></div>
        <div className="metric"><div className="metric-label">Contratos fechados</div><div className="metric-value yellow" style={{fontSize:18}}>R$ {contratos.toLocaleString("pt-BR",{minimumFractionDigits:0})}</div></div>
        <div className="metric"><div className="metric-label">Taxa de conversão</div><div className="metric-value">{txConversao}%</div></div>
        <div className="metric"><div className="metric-label">Total de oport.</div><div className="metric-value">{ops.length}</div></div>
      </div>

      {loading ? <div className="spinner"/> : (
        <KanbanBoard
          colunas={COLUNAS_FUNIL}
          cards={ops}
          onMover={handleMover}
          onNovoCard={(colId)=>setModal({op:{coluna:colId}})}
          onEditCard={(card)=>setModal({op:card})}
        />
      )}

      {modal && <OportunidadeModal op={modal.op} onClose={()=>setModal(null)} addToast={addToast}/>}
    </div>
  );
}

// ── Modal de cliente ───────────────────────────────────────────────────────────
function ClienteModal({ cliente, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const [form, setForm] = useState({
    razaoSocial:  cliente?.razaoSocial  || "",
    nomeFantasia: cliente?.nomeFantasia || "",
    cnpj:         cliente?.cnpj         || "",
    contato:      cliente?.contato      || "",
    telefone:     cliente?.telefone     || "",
    email:        cliente?.email        || "",
    endereco:     cliente?.endereco     || "",
    segmento:     cliente?.segmento     || "",
    status:       cliente?.status       || "ATIVO",
    obs:          cliente?.obs          || "",
    agencias:     cliente?.agencias     || [],
    modulos:      cliente?.modulos      || MODULOS_CLIENTE.map(m=>m[0]),
    usaSalesforce: cliente ? usaSalesforce(cliente) : false,
  });
  const [saving, setSaving] = useState(false);
  const [novaAgencia, setNovaAgencia] = useState({ nome:"", agenciaFilial:"", cep:"", endereco:"", numero:"", bairro:"", cidade:"", uf:"" });
  const [editandoAgenciaId, setEditandoAgenciaId] = useState(null);
  const [buscandoCEPAg, setBuscandoCEPAg] = useState(false);
  const [agenciaModalAberta, setAgenciaModalAberta] = useState(false);
  function set(f,v) { setForm(p=>({...p,[f]:v})); }

  async function handleCEPAgencia(cep) {
    setNovaAgencia(p=>({...p,cep}));
    if (cep.replace(/\D/g,"").length===8) {
      setBuscandoCEPAg(true);
      const d = await buscarCEP(cep);
      if (d) setNovaAgencia(p=>({...p,endereco:d.logradouro||p.endereco,bairro:d.bairro||p.bairro,cidade:d.cidade||p.cidade,uf:d.uf||p.uf}));
      setBuscandoCEPAg(false);
    }
  }

  async function iniciarEdicaoAgencia(a) {
    const ag = { nome:a.nome||"", agenciaFilial:a.agenciaFilial||"", cep:a.cep||"", endereco:a.endereco||"", numero:a.numero||"", bairro:a.bairro||"", cidade:a.cidade||"", uf:a.uf||"" };
    setNovaAgencia(ag);
    setEditandoAgenciaId(a.id);
    setAgenciaModalAberta(true);
    // Auto-busca CEP via ViaCEP se endereço e cidade preenchidos mas CEP vazio
    if (!ag.cep && ag.endereco && ag.cidade && ag.uf) {
      setBuscandoCEPAg(true);
      try {
        const uf = encodeURIComponent(ag.uf.toUpperCase());
        // ViaCEP aceita cidade em qualquer case
        const cidade = encodeURIComponent(ag.cidade);
        // Remover número do logradouro para busca
        const logradouroBase = ag.endereco.replace(/,?\s*\d+.*$/, "").trim();
        const logradouro = encodeURIComponent(logradouroBase);
        const res = await fetch(`https://viacep.com.br/ws/${uf}/${cidade}/${logradouro}/json/`);
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const found = data[0];
          setNovaAgencia(p => ({
            ...p,
            cep: found.cep || p.cep,
            bairro: found.bairro || p.bairro,
          }));
        }
      } catch(_) {}
      setBuscandoCEPAg(false);
    }
  }
  function abrirNovaAgencia() {
    setNovaAgencia({ nome:"", agenciaFilial:"", cep:"", endereco:"", numero:"", bairro:"", cidade:"", uf:"" });
    setEditandoAgenciaId(null);
    setAgenciaModalAberta(true);
  }
  function cancelarEdicaoAgencia() {
    setNovaAgencia({ nome:"", agenciaFilial:"", cep:"", endereco:"", numero:"", bairro:"", cidade:"", uf:"" });
    setEditandoAgenciaId(null);
    setAgenciaModalAberta(false);
  }
  function salvarAgencia() {
    if(!novaAgencia.nome.trim()){ alert("Informe o nome/número da agência, loja ou filial."); return; }
    if (editandoAgenciaId) {
      set("agencias", form.agencias.map(a=>a.id===editandoAgenciaId ? { ...a, ...novaAgencia, nome:novaAgencia.nome.trim() } : a));
    } else {
      set("agencias",[...form.agencias,{ id:gerarIdAgencia(), ...novaAgencia, nome:novaAgencia.nome.trim() }]);
    }
    cancelarEdicaoAgencia();
  }
  function removerAgencia(id) {
    set("agencias", form.agencias.filter(a=>a.id!==id));
    if (editandoAgenciaId===id) cancelarEdicaoAgencia();
  }

  async function save() {
    if(!form.razaoSocial){ alert("Informe a razão social / nome do cliente."); return; }
    setSaving(true);
    const agora = new Date().toISOString();
    const payload = { ...form, updatedAt: agora };
    try {
      if(cliente?.id){ await updateComAuditoria("clientes",cliente.id,payload,currentUser?.uid,userProfile?.nome); addToast("✓ Cliente atualizado!"); }
      else { await addComAuditoria("clientes",payload,currentUser?.uid,userProfile?.nome); addToast("✓ Cliente cadastrado!"); }
      onClose();
    } catch(err){ addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title={cliente?.id?"Editar cliente":"Novo cliente"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":"Salvar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div className="form-grid">
          <div className="form-group span-2"><label className="required">Razão social / Nome</label>
            <input value={form.razaoSocial} onChange={e=>set("razaoSocial",e.target.value)} placeholder="Ex: Bradesco S.A."/>
          </div>
          <div className="form-group"><label>Nome fantasia</label>
            <input value={form.nomeFantasia} onChange={e=>set("nomeFantasia",e.target.value)}/>
          </div>
          <div className="form-group"><label>CNPJ</label>
            <input value={form.cnpj} onChange={e=>set("cnpj",e.target.value)} placeholder="00.000.000/0001-00"/>
          </div>
          <div className="form-group"><label>Contato (nome)</label>
            <input value={form.contato} onChange={e=>set("contato",e.target.value)}/>
          </div>
          <div className="form-group"><label>Telefone</label>
            <input value={form.telefone} onChange={e=>set("telefone",e.target.value)} placeholder="(11) 9xxxx-xxxx"/>
          </div>
          <div className="form-group"><label>E-mail</label>
            <input type="email" value={form.email} onChange={e=>set("email",e.target.value)}/>
          </div>
          <div className="form-group"><label>Segmento</label>
            <input value={form.segmento} onChange={e=>set("segmento",e.target.value)} placeholder="Ex: Bancário, Varejo..."/>
          </div>
          <div className="form-group span-2"><label>Aparece em</label>
            <div style={{display:"flex",flexWrap:"wrap",gap:16}}>
              {MODULOS_CLIENTE.map(([id,nome])=>(
                <label key={id} style={{display:"inline-flex",alignItems:"center",gap:6,cursor:"pointer",fontSize:13}}>
                  <input type="checkbox" style={{width:17,height:17}} checked={form.modulos.includes(id)}
                    onChange={()=>set("modulos",form.modulos.includes(id)?form.modulos.filter(x=>x!==id):[...form.modulos,id])}/>{nome}
                </label>
              ))}
            </div>
          </div>
          <div className="form-group span-2">
            <label style={{display:"inline-flex",alignItems:"center",gap:6,cursor:"pointer",fontSize:13}}>
              <input type="checkbox" style={{width:17,height:17}} checked={form.usaSalesforce} onChange={e=>set("usaSalesforce",e.target.checked)}/>
              Usa Salesforce
            </label>
          </div>
          <div className="form-group"><label>Status</label>
            <select value={form.status} onChange={e=>set("status",e.target.value)}>
              <option value="ATIVO">ATIVO</option>
              <option value="INATIVO">INATIVO</option>
            </select>
          </div>
          <div className="form-group span-2"><label>Endereço (sede)</label>
            <input value={form.endereco} onChange={e=>set("endereco",e.target.value)}/>
          </div>
        </div>

        {/* ── Agências / Lojas / Filiais ──────────────────────────────────── */}
        <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:12,border:"1px solid var(--border)"}}>
          <div style={{fontSize:12,fontWeight:700,color:"#4A4A4A",marginBottom:4}}><span className="emo">🏢</span> Agências / Lojas / Filiais</div>
          <div style={{fontSize:11,color:"#7A7A7A",marginBottom:10}}>
            Cadastre quantas forem necessárias. Elas ficam disponíveis para seleção ao criar Obras ou Manutenções deste cliente.
          </div>

          {form.agencias.length>0 && (
            <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:10}}>
              {form.agencias.map(a=>{
                const endCompleto = a.endereco ? `${a.endereco}${a.numero?`, ${a.numero}`:""}${a.bairro?` — ${a.bairro}`:""}${a.cidade?`, ${a.cidade}`:""}${a.uf?`/${a.uf}`:""}` : "";
                const sendoEditada = editandoAgenciaId===a.id;
                return (
                  <div key={a.id} style={{display:"flex",alignItems:"center",gap:8,background:sendoEditada?"var(--afine-yellow-lt)":"#fff",borderRadius:6,padding:"6px 10px",border:"1px solid var(--border)"}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                        <span style={{fontWeight:600,fontSize:13}}>{a.nome}</span>
                        {a.agenciaFilial&&<span style={{fontSize:10,background:"var(--afine-yellow-lt)",color:"var(--afine-yellow-dk)",padding:"1px 7px",borderRadius:10,fontWeight:600}}>Ag/Fil {a.agenciaFilial}</span>}
                      </div>
                      {endCompleto&&<div style={{fontSize:11,color:"#7A7A7A",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{a.cep?`${a.cep} — `:""}{endCompleto}</div>}
                    </div>
                    {a.endereco&&(
                      <button onClick={()=>{
                        const enc=encodeURIComponent(`${a.endereco}, ${a.numero||""} ${a.cidade||""} ${a.uf||""}`);
                        window.open(`https://www.google.com/maps/search/?api=1&query=${enc}`,"_blank");
                      }} title="Abrir navegação" style={{background:"none",border:"none",cursor:"pointer",color:"#185FA5",fontSize:14,padding:"0 4px"}}>🗺️</button>
                    )}
                    <button onClick={()=>iniciarEdicaoAgencia(a)} title="Editar" style={{background:"none",border:"none",cursor:"pointer",color:"#4A4A4A",fontSize:14,padding:"0 4px"}}>✏️</button>
                    <button onClick={()=>removerAgencia(a.id)} title="Excluir" style={{background:"none",border:"none",cursor:"pointer",color:"var(--vermelho)",fontSize:14,padding:"0 4px"}}>✕</button>
                  </div>
                );
              })}
            </div>
          )}

          <button className="btn btn-sm" style={{marginTop:4}} onClick={abrirNovaAgencia}>+ Nova agência</button>

          {agenciaModalAberta && (
            <Modal title={editandoAgenciaId ? "✏️ Editar agência" : "➕ Nova agência"} onClose={cancelarEdicaoAgencia}
              footer={<><button className="btn" onClick={cancelarEdicaoAgencia}>Cancelar</button><button className="btn btn-primary" onClick={salvarAgencia}>{editandoAgenciaId?"✓ Salvar edição":"+ Adicionar"}</button></>}>
              <div style={{display:"flex",flexDirection:"column",gap:10}}>
                <div style={{display:"flex",gap:8}}>
                  <div style={{flex:2}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Nome / Nº da agência *</label>
                    <input value={novaAgencia.nome} onChange={e=>setNovaAgencia(p=>({...p,nome:e.target.value}))} placeholder="Ex: 8846 - SP NOVA MORUMBI"/>
                  </div>
                  <div style={{flex:1}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Código (Ag/Filial)</label>
                    <input value={novaAgencia.agenciaFilial} onChange={e=>setNovaAgencia(p=>({...p,agenciaFilial:e.target.value}))} placeholder="Ex: 8846"/>
                  </div>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <div style={{flex:1}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>
                      CEP {buscandoCEPAg && <span style={{fontWeight:400,color:"#7A7A7A",fontSize:11}}>buscando...</span>}
                    </label>
                    <input value={novaAgencia.cep} onChange={e=>handleCEPAgencia(e.target.value)} placeholder="Digite o CEP para preencher bairro" maxLength={9}/>
                  </div>
                  <div style={{flex:"0 0 80px"}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Número</label>
                    <input value={novaAgencia.numero} onChange={e=>setNovaAgencia(p=>({...p,numero:e.target.value}))} placeholder="Nº"/>
                  </div>
                  <div style={{flex:1}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Bairro</label>
                    <input value={novaAgencia.bairro} onChange={e=>setNovaAgencia(p=>({...p,bairro:e.target.value}))} placeholder="Bairro"/>
                  </div>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <div style={{flex:2}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Endereço (logradouro)</label>
                    <input value={novaAgencia.endereco} onChange={e=>setNovaAgencia(p=>({...p,endereco:e.target.value}))} placeholder="Rua / Av. ..."/>
                  </div>
                  <div style={{flex:1}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>Cidade</label>
                    <input value={novaAgencia.cidade} onChange={e=>setNovaAgencia(p=>({...p,cidade:e.target.value}))} placeholder="Cidade"/>
                  </div>
                  <div style={{flex:"0 0 60px"}}>
                    <label style={{fontSize:12,fontWeight:600,display:"block",marginBottom:4}}>UF</label>
                    <input value={novaAgencia.uf} onChange={e=>setNovaAgencia(p=>({...p,uf:e.target.value.toUpperCase()}))} placeholder="SP" maxLength={2}/>
                  </div>
                </div>
              </div>
            </Modal>
          )}
        </div>
        <div className="form-group"><label>Observações</label>
          <textarea value={form.obs} onChange={e=>set("obs",e.target.value)} rows={2}/>
        </div>
      </div>
    </Modal>
  );
}

// Sub-página clientes — CRUD completo
function ClientesPage({ addToast, toasts }) {
  const { currentUser, userProfile } = useAuth();
  const [clientes,    setClientes]    = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [search,      setSearch]      = useState("");
  const [modal,       setModal]       = useState(null);
  const [excluindo,   setExcluindo]   = useState(null); // id do cliente pendente de confirmação

  async function excluirCliente(id, nome) {
    try {
      await deleteComAuditoria("clientes", id, currentUser?.uid, userProfile?.nome, { nome });
      addToast(`Cliente "${nome}" excluído.`);
    } catch(err) { addToast("Erro ao excluir: "+err.message,"error"); }
    setExcluindo(null);
  }

  useEffect(()=>{
    return onSnapshot(collection(db,"clientes"),snap=>{
      setClientes(snap.docs.map(d=>({id:d.id,...d.data()})));
      setLoading(false);
    });
  },[]);

  const filtered = clientes.filter(c=>{
    const q=search.toLowerCase();
    return !q||c.razaoSocial?.toLowerCase().includes(q)||c.nomeFantasia?.toLowerCase().includes(q)||c.cnpj?.includes(q)||c.contato?.toLowerCase().includes(q);
  });

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header">
        <div>
          <div className="panel-title">Clientes</div>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{clientes.length} cliente(s) cadastrado(s)</div>
        </div>
        <button className="btn btn-primary" onClick={()=>setModal({cliente:null})}>+ Novo cliente</button>
      </div>

      <div className="search-bar">🔍<input placeholder="Buscar por nome, CNPJ ou contato..." value={search} onChange={e=>setSearch(e.target.value)}/></div>

      {loading && <div className="spinner"/>}
      {!loading && filtered.length===0 && (
        <div className="empty-state">
          <div className="empty-icon">🏢</div>
          <p>{clientes.length===0?"Nenhum cliente cadastrado ainda":"Nenhum cliente encontrado"}</p>
        </div>
      )}
      {!loading && filtered.length>0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Cliente</th><th>CNPJ</th><th>Contato</th><th>Telefone</th><th>Segmento</th><th>Agências</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {filtered.map(c=>(
                <tr key={c.id}>
                  <td><div style={{fontWeight:600}}>{c.razaoSocial}</div>{c.nomeFantasia&&<div style={{fontSize:11,color:"#7A7A7A"}}>{c.nomeFantasia}</div>}</td>
                  <td style={{fontSize:12}}>{c.cnpj||"–"}</td>
                  <td style={{fontSize:12}}>{c.contato||"–"}</td>
                  <td style={{fontSize:12}}>{c.telefone||"–"}</td>
                  <td style={{fontSize:12}}>{c.segmento||"–"}</td>
                  <td>
                    {(c.agencias||[]).length>0 ? (
                      <span style={{fontSize:11,background:"var(--afine-yellow-lt)",color:"var(--afine-yellow-dk)",padding:"2px 8px",borderRadius:10,fontWeight:600}}>
                        <span className="emo">🏢</span> {c.agencias.length}
                      </span>
                    ) : <span style={{color:"#aaa",fontSize:11}}>–</span>}
                  </td>
                  <td><span className={`badge ${c.status==="ATIVO"?"badge-green":"badge-gray"}`}>{c.status}</span></td>
                  <td style={{display:"flex",gap:4}}>
                    <button className="btn btn-sm btn-icon" onClick={()=>setModal({cliente:c})}>✏️</button>
                    {excluindo===c.id
                      ? <><button className="btn btn-sm" style={{background:"var(--vermelho)",color:"#fff",fontSize:11}} onClick={()=>excluirCliente(c.id,c.razaoSocial)}>Confirmar</button><button className="btn btn-sm" style={{fontSize:11}} onClick={()=>setExcluindo(null)}>Cancelar</button></>
                      : <button className="btn btn-sm btn-icon" style={{color:"var(--vermelho)"}} onClick={()=>setExcluindo(c.id)} title="Excluir cliente">🗑️</button>
                    }
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modal && <ClienteModal cliente={modal.cliente} onClose={()=>setModal(null)} addToast={addToast}/>}
    </div>
  );
}
