// src/pages/Ferramentas.js
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { useState, useEffect, useMemo } from "react";
import {
  collection, onSnapshot, query, orderBy, addDoc, updateDoc, deleteDoc, doc,
  serverTimestamp, getDocs,
} from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { getDepartamentoEfetivo } from "../constants/departamentos";
import Modal from "../components/Modal";
import AssinaturaDigital from "../components/AssinaturaDigital";

// ─── helpers ────────────────────────────────────────────────────────────────
const hoje = () => hojeBrasilia();

function diasRestantes(dataDevolucao) {
  if (!dataDevolucao) return null;
  const diff = new Date(dataDevolucao) - new Date(hoje());
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function farol(ferramenta) {
  if (ferramenta.status === "manutencao") return "manutencao";
  if (ferramenta.status !== "alocada") return "disponivel";
  const dias = diasRestantes(ferramenta.alocacaoAtual?.dataDevolucao);
  if (dias === null) return "alocada";
  if (dias < 0) return "vencida";
  if (dias <= 3) return "proxima";
  return "alocada";
}

const FAROL_COR = {
  disponivel: "#22c55e",
  alocada:    "#3b82f6",
  proxima:    "#f59e0b",
  vencida:    "#ef4444",
  manutencao: "#a855f7",
};

const FAROL_LABEL = {
  disponivel: "Disponível",
  alocada:    "Alocada",
  proxima:    "Devolução próxima",
  vencida:    "Devolução vencida",
  manutencao: "Em manutenção",
};

const CATEGORIAS = ["Elétrica","Hidráulica","Medição","Corte","Perfuração","Fixação","Acabamento","Levantamento","Segurança","Outras"];

function fmt(d) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

// ─── Cadastro / Edição de ferramenta ────────────────────────────────────────
function FerramModal({ ferramenta, obras, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const editando = !!ferramenta;
  const [form, setForm] = useState({
    nome:       ferramenta?.nome       || "",
    categoria:  ferramenta?.categoria  || "",
    codigo:     ferramenta?.codigo     || "",
    marca:      ferramenta?.marca      || "",
    modelo:     ferramenta?.modelo     || "",
    numeroserie:ferramenta?.numeroserie|| "",
    observacao: ferramenta?.observacao || "",
  });
  const [saving, setSaving] = useState(false);
  const set = (f,v) => setForm(p=>({...p,[f]:v}));

  async function save() {
    if (!form.nome.trim()) { addToast("Informe o nome da ferramenta.","error"); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        updatedAt: serverTimestamp(),
      };
      if (editando) {
        await updateDoc(doc(db,"ferramentas",ferramenta.id), payload);
        addToast("Ferramenta atualizada!");
      } else {
        await addDoc(collection(db,"ferramentas"), {
          ...payload,
          status: "disponivel",
          alocacaoAtual: null,
          createdAt: serverTimestamp(),
          criadoPor: userProfile?.nome || currentUser?.email || "—",
        });
        addToast("Ferramenta cadastrada!");
      }
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title={editando?"✏️ Editar ferramenta":"🔨 Cadastrar ferramenta"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":"Salvar"}</button></>}>
      <div className="form-group">
        <label className="required">Nome da ferramenta</label>
        <input value={form.nome} onChange={e=>set("nome",e.target.value)} placeholder="Ex: Furadeira de impacto"/>
      </div>
      <div className="form-grid">
        <div className="form-group"><label>Categoria</label>
          <select value={form.categoria} onChange={e=>set("categoria",e.target.value)}>
            <option value="">Selecionar...</option>
            {CATEGORIAS.map(c=><option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="form-group"><label>Código interno</label>
          <input value={form.codigo} onChange={e=>set("codigo",e.target.value)} placeholder="Ex: FERR-001"/>
        </div>
      </div>
      <div className="form-grid">
        <div className="form-group"><label>Marca</label>
          <input value={form.marca} onChange={e=>set("marca",e.target.value)} placeholder="Ex: Bosch"/>
        </div>
        <div className="form-group"><label>Modelo</label>
          <input value={form.modelo} onChange={e=>set("modelo",e.target.value)} placeholder="Ex: GSB 20-2"/>
        </div>
      </div>
      <div className="form-group"><label>Número de série</label>
        <input value={form.numeroserie} onChange={e=>set("numeroserie",e.target.value)} placeholder="Ex: SN123456"/>
      </div>
      <div className="form-group"><label>Observação</label>
        <textarea value={form.observacao} onChange={e=>set("observacao",e.target.value)} rows={3}
          placeholder="Estado de conservação, acessórios incluídos..."/>
      </div>
    </Modal>
  );
}

// ─── Modal de alocação ───────────────────────────────────────────────────────
function AlocarModal({ ferramenta, obras, manutencoes, emergenciais, equipe, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const nomeLogado = userProfile?.nome || currentUser?.email || "—";
  const [form, setForm] = useState({
    tipoDestino:   "obra",
    destinoId:     "",
    responsavelId: "",
    dataRetirada:  hoje(),
    dataDevolucao: "",
    observacao:    "",
  });
  const [enderecoDestino, setEnderecoDestino] = useState(null);
  const [assinaturaRetirada,  setAssinaturaRetirada]  = useState(null);
  const [assinaturaLiberacao, setAssinaturaLiberacao] = useState(null);
  const [saving, setSaving] = useState(false);
  const [buscaDestino, setBuscaDestino] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const set = (f,v) => setForm(p=>({...p,[f]:v}));

  const CONCLUIDOS = ["CONCLUÍDA","CANCELADA"];
  const listaDestino = (
    form.tipoDestino === "obra" ? obras
    : form.tipoDestino === "manutencao" ? manutencoes
    : emergenciais || []
  ).filter(o => !CONCLUIDOS.includes(o.status));

  function labelDestino(item) {
    if (form.tipoDestino === "manutencao") {
      const ot = item.numeroOT || (item.semOT ? "S/OT" : "");
      const ag = item.agenciaNome || item.agencia || "";
      return [ot, ag].filter(Boolean).join(" — ") || item.titulo || "";
    }
    if (form.tipoDestino === "emergencial") {
      const ag = item.agencias?.[0]?.agenciaNome || "";
      return [item.processo, ag].filter(Boolean).join(" — ") || item.sintoma || "";
    }
    return item.nome || item.titulo || "";
  }

  const listaFiltrada = useMemo(() => {
    const q = buscaDestino.toLowerCase().trim();
    if (!q) return listaDestino.slice(0, 60);
    return listaDestino.filter(o => labelDestino(o).toLowerCase().includes(q)).slice(0, 60);
  }, [listaDestino, buscaDestino, form.tipoDestino]);

  function onDestinoChange(id) {
    set("destinoId", id);
    if (!id) { setEnderecoDestino(null); return; }
    const item = listaDestino.find(o=>o.id===id);
    if (!item) { setEnderecoDestino(null); return; }
    let end;
    if (form.tipoDestino === "emergencial") {
      end = [item.endereco, item.endNumero, item.endCidade, item.endUf].filter(Boolean).join(", ");
    } else {
      end = [item.logradouro, item.numero, item.bairro, item.cidade, item.uf].filter(Boolean).join(", ");
    }
    setEnderecoDestino(end || null);
  }

  const responsavelSelecionado = equipe.find(e=>e.id===form.responsavelId);

  async function save() {
    if (!form.destinoId)       { addToast("Selecione o destino.","error"); return; }
    if (!form.responsavelId)   { addToast("Selecione o responsável.","error"); return; }
    if (!form.dataDevolucao)   { addToast("Informe a data de devolução prevista.","error"); return; }
    setSaving(true);
    try {
      const destino     = listaDestino.find(o=>o.id===form.destinoId);
      const destinoNome = destino ? labelDestino(destino) : "—";
      const alocacao = {
        tipoDestino:         form.tipoDestino,
        destinoId:           form.destinoId,
        destinoNome,
        obraNome:            destinoNome,
        enderecoDestino:     enderecoDestino || null,
        responsavelId:       form.responsavelId,
        responsavel:         responsavelSelecionado?.nome || "—",
        assinaturaRetirada:  assinaturaRetirada  || null,
        liberadoPor:         nomeLogado,
        assinaturaLiberacao: assinaturaLiberacao || null,
        dataRetirada:        form.dataRetirada,
        dataDevolucao:       form.dataDevolucao,
        observacao:          form.observacao,
        renovacoes:          0,
        alocadoPor:          nomeLogado,
        alocadoEm:           new Date().toISOString(),
      };
      await addDoc(collection(db,"ferramentas",ferramenta.id,"historico"), alocacao);
      await updateDoc(doc(db,"ferramentas",ferramenta.id), {
        status: "alocada",
        alocacaoAtual: alocacao,
        updatedAt: serverTimestamp(),
      });
      addToast("Ferramenta alocada com sucesso!");
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title="📤 Alocar ferramenta" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Alocando...":"Alocar"}</button></>}>
      {/* Ferramenta */}
      <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:"10px 14px",marginBottom:16}}>
        <div style={{fontWeight:700,fontSize:14}}>{ferramenta.nome}</div>
        {ferramenta.codigo && <div style={{fontSize:12,color:"var(--cinza-med)"}}>{ferramenta.codigo}</div>}
      </div>

      {/* Tipo de destino */}
      <div className="form-group"><label className="required">Tipo de destino</label>
        <div style={{display:"flex",gap:8}}>
          {[["obra","🏗️ Obra"],["manutencao","🔧 Manutenção"],["emergencial","⚡ Emergencial"]].map(([val,lbl])=>(
            <button key={val} type="button"
              onClick={()=>{ set("tipoDestino",val); set("destinoId",""); setBuscaDestino(""); setEnderecoDestino(null); setShowDropdown(false); }}
              style={{flex:1,padding:"8px 0",borderRadius:8,border:`2px solid ${form.tipoDestino===val?"var(--amarelo)":"var(--border)"}`,
                background:form.tipoDestino===val?"rgba(245,196,0,.12)":"var(--input)",
                fontWeight:form.tipoDestino===val?700:400,cursor:"pointer",fontSize:13,color:"var(--text)"}}>
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="form-group" style={{position:"relative"}}>
        <label className="required">
          {form.tipoDestino==="obra"?"Obra de destino":form.tipoDestino==="manutencao"?"Manutenção de destino":"Emergencial de destino"}
        </label>
        <input
          value={buscaDestino}
          onChange={e=>{ setBuscaDestino(e.target.value); set("destinoId",""); setShowDropdown(true); }}
          onFocus={()=>setShowDropdown(true)}
          onBlur={()=>setTimeout(()=>setShowDropdown(false),200)}
          placeholder="Digitar para buscar..."
          style={{width:"100%"}}
        />
        {showDropdown && listaFiltrada.length > 0 && (
          <div style={{position:"absolute",zIndex:999,top:"100%",left:0,right:0,background:"var(--input,#fff)",border:"1px solid var(--border)",borderRadius:6,boxShadow:"0 4px 16px rgba(0,0,0,.12)",maxHeight:220,overflowY:"auto",marginTop:2}}>
            {listaFiltrada.map(o=>(
              <div key={o.id}
                onMouseDown={()=>{ onDestinoChange(o.id); setBuscaDestino(labelDestino(o)); setShowDropdown(false); }}
                style={{padding:"8px 12px",cursor:"pointer",fontSize:13,borderBottom:"1px solid var(--border)",background:form.destinoId===o.id?"rgba(245,196,0,.15)":"transparent"}}>
                {labelDestino(o)}
              </div>
            ))}
          </div>
        )}
        {form.destinoId && <div style={{fontSize:11,color:"var(--verde,green)",marginTop:3}}>✓ Selecionado</div>}
      </div>

      {/* Endereço auto-preenchido */}
      {enderecoDestino && (
        <div style={{background:"rgba(24,95,165,.07)",border:"1px solid rgba(24,95,165,.2)",borderRadius:8,padding:"8px 12px",fontSize:12,color:"#185FA5",marginBottom:12,display:"flex",alignItems:"center",gap:6}}>
          <span className="emo">📍</span> {enderecoDestino}
        </div>
      )}

      {/* Responsável — vinculado a Equipe */}
      <div className="form-group"><label className="required">Responsável pela retirada</label>
        <select value={form.responsavelId} onChange={e=>set("responsavelId",e.target.value)}>
          <option value="">Selecionar funcionário/equipe...</option>
          {equipe.map(f=><option key={f.id} value={f.id}>{f.nome}{f.cargo?` — ${f.cargo}`:""}</option>)}
        </select>
      </div>

      <AssinaturaDigital
        label="Assinatura — responsável pela retirada"
        assinatura={assinaturaRetirada}
        onChange={setAssinaturaRetirada}
        opcional
      />

      {/* Liberação — usuário logado */}
      <div className="form-group" style={{marginTop:12}}>
        <label>Responsável pela liberação</label>
        <input value={nomeLogado} disabled style={{background:"var(--cinza-lt)",color:"var(--cinza-med)",cursor:"not-allowed"}}/>
      </div>

      <AssinaturaDigital
        label="Assinatura — responsável pela liberação"
        assinatura={assinaturaLiberacao}
        onChange={setAssinaturaLiberacao}
        opcional
      />

      <div className="form-grid" style={{marginTop:12}}>
        <div className="form-group"><label>Data de retirada</label>
          <input type="date" value={form.dataRetirada} onChange={e=>set("dataRetirada",e.target.value)}/>
        </div>
        <div className="form-group"><label className="required">Devolução prevista</label>
          <input type="date" value={form.dataDevolucao} onChange={e=>set("dataDevolucao",e.target.value)} min={form.dataRetirada}/>
        </div>
      </div>
      <div className="form-group"><label>Observação</label>
        <textarea value={form.observacao} onChange={e=>set("observacao",e.target.value)} rows={2} placeholder="Acessórios entregues, condições especiais..."/>
      </div>
    </Modal>
  );
}

// ─── Modal de devolução ──────────────────────────────────────────────────────
function DevolverModal({ ferramenta, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const [form, setForm] = useState({ dataDevolvida: hoje(), observacao: "" });
  const [saving, setSaving] = useState(false);
  const set = (f,v) => setForm(p=>({...p,[f]:v}));
  const aloc = ferramenta.alocacaoAtual;

  async function save() {
    setSaving(true);
    try {
      // atualiza o registro histórico mais recente com data de devolução real
      const histSnap = await getDocs(query(collection(db,"ferramentas",ferramenta.id,"historico"), orderBy("alocadoEm","desc")));
      if (!histSnap.empty) {
        await updateDoc(doc(db,"ferramentas",ferramenta.id,"historico",histSnap.docs[0].id), {
          dataDevolvida: form.dataDevolvida,
          observacaoDevolucao: form.observacao,
          devolvidaPor: userProfile?.nome || currentUser?.email || "—",
        });
      }
      await updateDoc(doc(db,"ferramentas",ferramenta.id), {
        status: "disponivel",
        alocacaoAtual: null,
        updatedAt: serverTimestamp(),
      });
      addToast("Ferramenta devolvida!");
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title="📥 Registrar devolução" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":"Confirmar devolução"}</button></>}>
      <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:"12px 14px",marginBottom:16,display:"flex",flexDirection:"column",gap:3,fontSize:13}}>
        <div style={{fontWeight:700,fontSize:14}}>{ferramenta.nome}</div>
        <div style={{color:"var(--cinza-med)"}}>Obra: <strong>{aloc?.obraNome}</strong></div>
        <div style={{color:"var(--cinza-med)"}}>Responsável: <strong>{aloc?.responsavel}</strong></div>
        <div style={{color:"var(--cinza-med)"}}>Retirada: <strong>{fmt(aloc?.dataRetirada)}</strong> · Devolução prevista: <strong>{fmt(aloc?.dataDevolucao)}</strong></div>
      </div>
      <div className="form-group"><label>Data de devolução efetiva</label>
        <input type="date" value={form.dataDevolvida} onChange={e=>set("dataDevolvida",e.target.value)}/>
      </div>
      <div className="form-group"><label>Observação</label>
        <textarea value={form.observacao} onChange={e=>set("observacao",e.target.value)} rows={2} placeholder="Estado na devolução, itens devolvidos..."/>
      </div>
    </Modal>
  );
}

// ─── Modal de renovação ──────────────────────────────────────────────────────
function RenovarModal({ ferramenta, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const aloc = ferramenta.alocacaoAtual;
  const [novaData, setNovaData] = useState(aloc?.dataDevolucao || "");
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!novaData) { addToast("Informe a nova data de devolução.","error"); return; }
    setSaving(true);
    try {
      const novaAloc = {
        ...aloc,
        dataDevolucao: novaData,
        renovacoes: (aloc?.renovacoes || 0) + 1,
        ultimaRenovacao: new Date().toISOString(),
        renovadoPor: userProfile?.nome || currentUser?.email || "—",
        motivoRenovacao: motivo,
      };
      await updateDoc(doc(db,"ferramentas",ferramenta.id), {
        alocacaoAtual: novaAloc,
        updatedAt: serverTimestamp(),
      });
      addToast("Devolução renovada!");
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title="🔄 Renovar prazo de devolução" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Renovando...":"Renovar"}</button></>}>
      <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:"12px 14px",marginBottom:16,fontSize:13}}>
        <div style={{fontWeight:700,fontSize:14,marginBottom:4}}>{ferramenta.nome}</div>
        <div>Prazo atual: <strong style={{color:"var(--vermelho)"}}>{fmt(aloc?.dataDevolucao)}</strong></div>
        <div>Renovações anteriores: <strong>{aloc?.renovacoes || 0}</strong></div>
      </div>
      <div className="form-group"><label className="required">Nova data de devolução</label>
        <input type="date" value={novaData} onChange={e=>setNovaData(e.target.value)} min={hoje()}/>
      </div>
      <div className="form-group"><label>Motivo da renovação</label>
        <textarea value={motivo} onChange={e=>setMotivo(e.target.value)} rows={2} placeholder="Ex: Obra prorrogada, serviço ainda em andamento..."/>
      </div>
    </Modal>
  );
}

// ─── Modal histórico ─────────────────────────────────────────────────────────
function HistoricoModal({ ferramenta, onClose }) {
  const [historico, setHistorico] = useState([]);
  useEffect(() => {
    getDocs(query(collection(db,"ferramentas",ferramenta.id,"historico"), orderBy("alocadoEm","desc")))
      .then(snap => setHistorico(snap.docs.map(d=>({id:d.id,...d.data()}))));
  }, [ferramenta.id]);

  return (
    <Modal title={`📋 Histórico — ${ferramenta.nome}`} onClose={onClose}>
      {historico.length === 0
        ? <p style={{color:"var(--cinza-med)",textAlign:"center",padding:24}}>Nenhuma alocação registrada.</p>
        : <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {historico.map(h => (
              <div key={h.id} style={{border:"1px solid var(--border)",borderRadius:10,padding:"12px 14px",fontSize:13}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                  <strong>{h.obraNome}</strong>
                  <span style={{fontSize:11,color:h.dataDevolvida?"var(--verde)":"var(--cinza-med)",background:h.dataDevolvida?"rgba(34,197,94,.12)":"var(--cinza-lt)",padding:"2px 8px",borderRadius:20}}>
                    {h.dataDevolvida?"Devolvida":"Em uso"}
                  </span>
                </div>
                <div style={{display:"flex",gap:16,flexWrap:"wrap",color:"var(--cinza-med)"}}>
                  <span>Responsável: <strong>{h.responsavel}</strong></span>
                  <span>Retirada: <strong>{fmt(h.dataRetirada)}</strong></span>
                  <span>Prev.: <strong>{fmt(h.dataDevolucao)}</strong></span>
                  {h.dataDevolvida && <span>Devolvida: <strong style={{color:"var(--verde)"}}>{fmt(h.dataDevolvida)}</strong></span>}
                  {h.renovacoes > 0 && <span>Renovações: <strong>{h.renovacoes}</strong></span>}
                </div>
                {h.observacao && <div style={{marginTop:6,fontSize:12,color:"var(--cinza-med)"}}>Obs.: {h.observacao}</div>}
              </div>
            ))}
          </div>
      }
    </Modal>
  );
}

// ─── Componente principal ────────────────────────────────────────────────────
export default function Ferramentas() {
  const { userProfile, currentUser } = useAuth();
  const isFiscal = getDepartamentoEfetivo(userProfile) === "fiscal";
  const dep = userProfile?.departamento || userProfile?.perfil || "";
  const souCampo = ["campo","empreiteiro","terceiro"].includes(dep);

  const [ferramentas, setFerramentas] = useState([]);
  const [obras, setObras]             = useState([]);
  const [manutencoes, setManutencoes] = useState([]);
  const [emergenciais, setEmergenciais] = useState([]);
  const [equipe, setEquipe]           = useState([]);
  const [loading, setLoading]         = useState(true);
  const [toasts, setToasts]           = useState([]);
  const [busca, setBusca]             = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroCategoria, setFiltroCategoria] = useState("");

  // modais
  const [modalNovo,     setModalNovo]     = useState(false);
  const [modalEdit,     setModalEdit]     = useState(null);
  const [modalAlocar,   setModalAlocar]   = useState(null);
  const [modalDevolver, setModalDevolver] = useState(null);
  const [modalRenovar,  setModalRenovar]  = useState(null);
  const [modalHistorico,setModalHistorico]= useState(null);
  const [confirmExcluir,setConfirmExcluir]= useState(null);

  function addToast(msg, tipo="success") {
    const id = Date.now();
    setToasts(t=>[...t,{id,msg,tipo}]);
    setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)), 4000);
  }

  async function excluirFerramenta(f) {
    try {
      await deleteDoc(doc(db,"ferramentas",f.id));
      addToast("Ferramenta excluída.");
    } catch(err) { addToast("Erro ao excluir: "+err.message,"error"); }
    setConfirmExcluir(null);
  }

  useEffect(()=>{
    const unsub = onSnapshot(
      query(collection(db,"ferramentas"), orderBy("nome")),
      snap=>{
        setFerramentas(snap.docs.map(d=>({id:d.id,...d.data()})));
        setLoading(false);
      },
      ()=>setLoading(false) // erro (ex: índice ausente) — apenas libera o loading
    );
    return unsub;
  },[]);

  useEffect(()=>{
    getDocs(query(collection(db,"obras"), orderBy("nome"))).then(snap=>setObras(snap.docs.map(d=>({id:d.id,...d.data()}))));
    getDocs(query(collection(db,"manutencoes"), orderBy("titulo"))).then(snap=>setManutencoes(snap.docs.map(d=>({id:d.id,...d.data()}))));
    getDocs(query(collection(db,"emergenciais"), orderBy("processo"))).then(snap=>setEmergenciais(snap.docs.map(d=>({id:d.id,...d.data()}))));
    getDocs(query(collection(db,"equipe"), orderBy("nome"))).then(snap=>setEquipe(snap.docs.map(d=>({id:d.id,...d.data()}))));
  },[]);

  const lista = useMemo(()=>{
    return ferramentas.filter(f=>{
      if (souCampo && f.alocacaoAtual?.responsavelId !== currentUser?.uid) return false;
      if (busca && !f.nome.toLowerCase().includes(busca.toLowerCase()) && !f.codigo?.toLowerCase().includes(busca.toLowerCase())) return false;
      const status = farol(f);
      if (filtroStatus !== "todos" && status !== filtroStatus) return false;
      if (filtroCategoria && f.categoria !== filtroCategoria) return false;
      return true;
    });
  },[ferramentas, busca, filtroStatus, filtroCategoria, souCampo, currentUser]);

  // contadores para o painel de faróis
  const contadores = useMemo(()=>{
    const c = {disponivel:0,alocada:0,proxima:0,vencida:0,manutencao:0};
    const base = souCampo ? ferramentas.filter(f=>f.alocacaoAtual?.responsavelId===currentUser?.uid) : ferramentas;
    base.forEach(f=>{ const s=farol(f); if(c[s]!==undefined) c[s]++; });
    return c;
  },[ferramentas]);

  if (loading) return <div style={{padding:32,textAlign:"center",color:"var(--cinza-med)"}}>Carregando ferramentas...</div>;

  return (
    <div style={{padding:"24px 20px",maxWidth:1100,margin:"0 auto"}}>
      {/* Toasts */}
      <div style={{position:"fixed",bottom:24,right:24,zIndex:9999,display:"flex",flexDirection:"column",gap:8}}>
        {toasts.map(t=>(
          <div key={t.id} style={{background:t.tipo==="error"?"var(--vermelho)":"var(--verde)",color:"#fff",padding:"10px 18px",borderRadius:10,fontWeight:600,fontSize:14,boxShadow:"0 4px 16px rgba(0,0,0,.2)"}}>
            {t.msg}
          </div>
        ))}
      </div>

      {/* Header */}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:20,flexWrap:"wrap",gap:12}}>
        <div>
          <h1 style={{fontSize:22,fontWeight:800,margin:0}}><span className="emo">🔨</span> Ferramentas</h1>
          <div style={{fontSize:13,color:"var(--cinza-med)",marginTop:2}}>{ferramentas.length} ferramenta{ferramentas.length!==1?"s":""} cadastrada{ferramentas.length!==1?"s":""}</div>
        </div>
        {!isFiscal && <button className="btn btn-primary" onClick={()=>setModalNovo(true)}>+ Nova ferramenta</button>}
      </div>

      {/* Painel de faróis */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:10,marginBottom:20}}>
        {Object.entries(contadores).map(([k,v])=>(
          <div key={k}
            onClick={()=>setFiltroStatus(filtroStatus===k?"todos":k)}
            style={{
              background:"var(--card)",border:`2px solid ${filtroStatus===k?FAROL_COR[k]:"var(--border)"}`,
              borderRadius:12,padding:"14px 16px",cursor:"pointer",transition:"all .15s",
              boxShadow:filtroStatus===k?`0 0 0 2px ${FAROL_COR[k]}33`:undefined,
            }}>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <div style={{width:12,height:12,borderRadius:"50%",background:FAROL_COR[k],flexShrink:0}}/>
              <div style={{fontSize:11,color:"var(--cinza-med)",fontWeight:600,textTransform:"uppercase",letterSpacing:.4}}>{FAROL_LABEL[k]}</div>
            </div>
            <div style={{fontSize:28,fontWeight:800,marginTop:6,color:FAROL_COR[k]}}>{v}</div>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div style={{display:"flex",gap:10,marginBottom:16,flexWrap:"wrap"}}>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Buscar por nome ou código..."
          style={{flex:1,minWidth:200,padding:"8px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--input)",color:"var(--text)",fontSize:13}}/>
        <select value={filtroCategoria} onChange={e=>setFiltroCategoria(e.target.value)}
          style={{padding:"8px 12px",borderRadius:8,border:"1px solid var(--border)",background:"var(--input)",color:"var(--text)",fontSize:13}}>
          <option value="">Todas as categorias</option>
          {CATEGORIAS.map(c=><option key={c}>{c}</option>)}
        </select>
      </div>

      {/* Lista */}
      {lista.length === 0
        ? <div style={{textAlign:"center",padding:48,color:"var(--cinza-med)"}}>
            {ferramentas.length===0 ? "Nenhuma ferramenta cadastrada. Clique em \"+ Nova ferramenta\" para começar." : "Nenhuma ferramenta encontrada com os filtros selecionados."}
          </div>
        : <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {lista.map(f=>{
              const status = farol(f);
              const cor = FAROL_COR[status];
              const aloc = f.alocacaoAtual;
              const dias = aloc ? diasRestantes(aloc.dataDevolucao) : null;
              return (
                <div key={f.id} style={{background:"var(--card)",borderRadius:14,border:`1px solid var(--border)`,borderLeft:`4px solid ${cor}`,padding:"14px 16px",display:"flex",alignItems:"flex-start",gap:14,flexWrap:"wrap"}}>
                  {/* Farol */}
                  <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4,minWidth:70}}>
                    <div style={{width:16,height:16,borderRadius:"50%",background:cor,boxShadow:`0 0 6px ${cor}`}}/>
                    <span style={{fontSize:10,color:cor,fontWeight:700,textTransform:"uppercase",textAlign:"center",letterSpacing:.3}}>{FAROL_LABEL[status]}</span>
                  </div>

                  {/* Info principal */}
                  <div style={{flex:1,minWidth:200}}>
                    <div style={{fontWeight:700,fontSize:15}}>{f.nome}</div>
                    <div style={{fontSize:12,color:"var(--cinza-med)",display:"flex",gap:12,flexWrap:"wrap",marginTop:2}}>
                      {f.codigo   && <span>Cód.: <strong>{f.codigo}</strong></span>}
                      {f.categoria && <span>Cat.: <strong>{f.categoria}</strong></span>}
                      {f.marca    && <span>{f.marca}{f.modelo ? ` · ${f.modelo}` : ""}</span>}
                    </div>
                    {/* Info de alocação */}
                    {aloc && (
                      <div style={{marginTop:8,background:"var(--cinza-lt)",borderRadius:8,padding:"8px 10px",fontSize:12}}>
                        <div style={{display:"flex",gap:16,flexWrap:"wrap"}}>
                          <span>Obra: <strong>{aloc.obraNome}</strong></span>
                          <span>Resp.: <strong>{aloc.responsavel}</strong></span>
                          <span>Retirada: <strong>{fmt(aloc.dataRetirada)}</strong></span>
                          <span>Dev. prevista: <strong style={{color: dias!==null&&dias<0?"var(--vermelho)":dias!==null&&dias<=3?"#f59e0b":"inherit"}}>{fmt(aloc.dataDevolucao)}</strong></span>
                          {dias !== null && (
                            <span style={{color:dias<0?"var(--vermelho)":dias<=3?"#f59e0b":"var(--cinza-med)",fontWeight:600}}>
                              {dias<0 ? `${Math.abs(dias)} dia(s) em atraso` : dias===0 ? "Vence hoje!" : `${dias} dia(s) restantes`}
                            </span>
                          )}
                          {aloc.renovacoes>0 && <span style={{color:"#a855f7"}}><span className="emo">🔄</span> {aloc.renovacoes} renovação(ões)</span>}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Ações */}
                  <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"flex-start"}}>
                    {!isFiscal && f.status==="disponivel" && (
                      <button className="btn btn-primary" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalAlocar(f)}><span className="emo">📤</span> Alocar</button>
                    )}
                    {!isFiscal && f.status==="alocada" && (<>
                      <button className="btn" style={{fontSize:12,padding:"5px 12px",color:"var(--verde)"}} onClick={()=>setModalDevolver(f)}><span className="emo">📥</span> Devolver</button>
                      <button className="btn" style={{fontSize:12,padding:"5px 12px",color:"#a855f7"}} onClick={()=>setModalRenovar(f)}><span className="emo">🔄</span> Renovar</button>
                    </>)}
                    <button className="btn" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalHistorico(f)}><span className="emo">📋</span> Histórico</button>
                    {!isFiscal && <button className="btn" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalEdit(f)}>✏️</button>}
                    {!isFiscal && <button className="btn" style={{fontSize:12,padding:"5px 12px",color:"var(--vermelho)"}} onClick={()=>setConfirmExcluir(f)} title="Excluir ferramenta">🗑</button>}
                  </div>
                </div>
              );
            })}
          </div>
      }

      {/* Modais */}
      {modalNovo     && <FerramModal obras={obras} onClose={()=>setModalNovo(false)} addToast={addToast}/>}
      {modalEdit     && <FerramModal ferramenta={modalEdit} obras={obras} onClose={()=>setModalEdit(null)} addToast={addToast}/>}
      {modalAlocar   && <AlocarModal ferramenta={modalAlocar} obras={obras} manutencoes={manutencoes} emergenciais={emergenciais} equipe={equipe} onClose={()=>setModalAlocar(null)} addToast={addToast}/>}
      {modalDevolver && <DevolverModal ferramenta={modalDevolver} onClose={()=>setModalDevolver(null)} addToast={addToast}/>}
      {modalRenovar  && <RenovarModal ferramenta={modalRenovar} onClose={()=>setModalRenovar(null)} addToast={addToast}/>}
      {modalHistorico && <HistoricoModal ferramenta={modalHistorico} onClose={()=>setModalHistorico(null)}/>}

      {confirmExcluir && (
        <Modal title="🗑 Excluir ferramenta" onClose={()=>setConfirmExcluir(null)}
          footer={<>
            <button className="btn" onClick={()=>setConfirmExcluir(null)}>Cancelar</button>
            <button className="btn" style={{background:"var(--vermelho)",color:"#fff",border:"none"}} onClick={()=>excluirFerramenta(confirmExcluir)}>Excluir permanentemente</button>
          </>}>
          <div style={{background:"#fff0f0",border:"1px solid rgba(189,56,56,.25)",borderRadius:8,padding:"12px 14px",marginBottom:12,fontSize:13,color:"var(--vermelho)",fontWeight:600}}>
            ⚠️ Esta ação é irreversível. O histórico de alocações também será perdido.
          </div>
          <p style={{fontSize:14,margin:0}}>Confirma a exclusão de <strong>{confirmExcluir.nome}</strong>{confirmExcluir.codigo ? ` (${confirmExcluir.codigo})` : ""}?</p>
          {confirmExcluir.status === "alocada" && (
            <div style={{marginTop:10,background:"rgba(245,196,0,.15)",border:"1px solid rgba(245,196,0,.4)",borderRadius:8,padding:"8px 12px",fontSize:12,color:"#7a5c00"}}>
              ⚠️ Esta ferramenta está atualmente <strong>alocada</strong>. Certifique-se de registrar a devolução antes de excluir.
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
