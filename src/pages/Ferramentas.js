// src/pages/Ferramentas.js
import React, { useState, useEffect, useMemo } from "react";
import {
  collection, onSnapshot, query, orderBy, addDoc, updateDoc, doc,
  serverTimestamp, getDocs,
} from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";

// ─── helpers ────────────────────────────────────────────────────────────────
const hoje = () => new Date().toISOString().split("T")[0];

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

// ─── Modal genérico ──────────────────────────────────────────────────────────
function Modal({ title, onClose, children, footer, wide }) {
  useEffect(()=>{
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return ()=>{ document.body.style.overflow = prev; };
  },[]);
  return (
    <div style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.65)",display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(2px)"}}
      onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
      <div style={{background:"var(--card)",borderRadius:20,width:"100%",maxWidth:wide?720:500,maxHeight:"92vh",overflow:"hidden",display:"flex",flexDirection:"column",boxShadow:"0 20px 60px rgba(0,0,0,.5)"}}>
        <div style={{padding:"20px 24px 14px",borderBottom:"1px solid var(--border)",display:"flex",alignItems:"center",justifyContent:"space-between",background:"var(--card)"}}>
          <span style={{fontWeight:800,fontSize:17}}>{title}</span>
          <button onClick={onClose} style={{background:"var(--cinza-lt)",border:"none",width:32,height:32,borderRadius:"50%",fontSize:16,cursor:"pointer",color:"var(--text)",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
        </div>
        <div style={{padding:"20px 24px",flex:1,overflowY:"auto"}}>{children}</div>
        {footer && <div style={{padding:"14px 24px",borderTop:"1px solid var(--border)",display:"flex",justifyContent:"flex-end",gap:10,background:"var(--card)"}}>{footer}</div>}
      </div>
    </div>
  );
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

  const secStyle = {fontSize:11,fontWeight:700,color:"var(--cinza-med)",textTransform:"uppercase",letterSpacing:.6,marginBottom:8,marginTop:4};
  return (
    <Modal title={editando?"✏️ Editar ferramenta":"🔨 Cadastrar ferramenta"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose} style={{minWidth:90}}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={saving} style={{minWidth:90}}>{saving?"Salvando...":"Salvar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:0}}>

        {/* Identificação */}
        <div style={secStyle}>Identificação</div>
        <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:18}}>
          <div className="form-group" style={{margin:0}}>
            <label className="required" style={{fontWeight:600}}>Nome da ferramenta</label>
            <input value={form.nome} onChange={e=>set("nome",e.target.value)} placeholder="Ex: Furadeira de impacto" style={{fontSize:14}}/>
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <div className="form-group" style={{margin:0}}>
              <label style={{fontWeight:600}}>Categoria</label>
              <select value={form.categoria} onChange={e=>set("categoria",e.target.value)}>
                <option value="">Selecionar...</option>
                {CATEGORIAS.map(c=><option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-group" style={{margin:0}}>
              <label style={{fontWeight:600}}>Código interno</label>
              <input value={form.codigo} onChange={e=>set("codigo",e.target.value)} placeholder="Ex: FERR-001"/>
            </div>
          </div>
        </div>

        {/* Especificações */}
        <div style={secStyle}>Especificações</div>
        <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:18}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <div className="form-group" style={{margin:0}}>
              <label style={{fontWeight:600}}>Marca</label>
              <input value={form.marca} onChange={e=>set("marca",e.target.value)} placeholder="Ex: Bosch"/>
            </div>
            <div className="form-group" style={{margin:0}}>
              <label style={{fontWeight:600}}>Modelo</label>
              <input value={form.modelo} onChange={e=>set("modelo",e.target.value)} placeholder="Ex: GSB 20-2"/>
            </div>
          </div>
          <div className="form-group" style={{margin:0}}>
            <label style={{fontWeight:600}}>Número de série</label>
            <input value={form.numeroserie} onChange={e=>set("numeroserie",e.target.value)} placeholder="Ex: SN123456"/>
          </div>
        </div>

        {/* Observação */}
        <div style={secStyle}>Observação</div>
        <div className="form-group" style={{margin:0}}>
          <textarea value={form.observacao} onChange={e=>set("observacao",e.target.value)} rows={3}
            placeholder="Estado de conservação, acessórios incluídos, etc."
            style={{resize:"vertical",fontSize:13}}/>
        </div>
      </div>
    </Modal>
  );
}

// ─── Modal de alocação ───────────────────────────────────────────────────────
function AlocarModal({ ferramenta, obras, onClose, addToast }) {
  const { currentUser, userProfile } = useAuth();
  const [form, setForm] = useState({
    obraId:        "",
    responsavel:   "",
    dataRetirada:  hoje(),
    dataDevolucao: "",
    observacao:    "",
  });
  const [saving, setSaving] = useState(false);
  const set = (f,v) => setForm(p=>({...p,[f]:v}));

  async function save() {
    if (!form.obraId)        { addToast("Selecione a obra.","error"); return; }
    if (!form.responsavel.trim()) { addToast("Informe o responsável.","error"); return; }
    if (!form.dataDevolucao) { addToast("Informe a data de devolução prevista.","error"); return; }
    setSaving(true);
    try {
      const obra = obras.find(o=>o.id===form.obraId);
      const alocacao = {
        obraId:        form.obraId,
        obraNome:      obra?.nome || "—",
        responsavel:   form.responsavel,
        dataRetirada:  form.dataRetirada,
        dataDevolucao: form.dataDevolucao,
        observacao:    form.observacao,
        renovacoes:    0,
        alocadoPor:    userProfile?.nome || currentUser?.email || "—",
        alocadoEm:     new Date().toISOString(),
      };
      // salva alocação no histórico
      await addDoc(collection(db,"ferramentas",ferramenta.id,"historico"), alocacao);
      // atualiza documento principal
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
      <div style={{background:"var(--cinza-lt)",borderRadius:10,padding:"10px 14px",marginBottom:12}}>
        <div style={{fontWeight:700,fontSize:14}}>{ferramenta.nome}</div>
        {ferramenta.codigo && <div style={{fontSize:12,color:"var(--cinza-med)"}}>{ferramenta.codigo}</div>}
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <div className="form-group"><label className="required">Obra de destino</label>
          <select value={form.obraId} onChange={e=>set("obraId",e.target.value)}>
            <option value="">Selecionar obra...</option>
            {obras.map(o=><option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        </div>
        <div className="form-group"><label className="required">Responsável pela retirada</label>
          <input value={form.responsavel} onChange={e=>set("responsavel",e.target.value)} placeholder="Nome completo"/>
        </div>
        <div className="form-grid">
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
      <div style={{background:"var(--cinza-lt)",borderRadius:10,padding:"12px 14px",marginBottom:12,display:"flex",flexDirection:"column",gap:4}}>
        <div style={{fontWeight:700}}>{ferramenta.nome}</div>
        <div style={{fontSize:12,color:"var(--cinza-med)"}}>Alocada para: <strong>{aloc?.obraNome}</strong></div>
        <div style={{fontSize:12,color:"var(--cinza-med)"}}>Responsável: <strong>{aloc?.responsavel}</strong></div>
        <div style={{fontSize:12,color:"var(--cinza-med)"}}>Retirada em: <strong>{fmt(aloc?.dataRetirada)}</strong> · Prev. devolução: <strong>{fmt(aloc?.dataDevolucao)}</strong></div>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <div className="form-group"><label>Data de devolução efetiva</label>
          <input type="date" value={form.dataDevolvida} onChange={e=>set("dataDevolvida",e.target.value)}/>
        </div>
        <div className="form-group"><label>Observação</label>
          <textarea value={form.observacao} onChange={e=>set("observacao",e.target.value)} rows={2} placeholder="Estado na devolução, itens devolvidos..."/>
        </div>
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
      <div style={{background:"var(--cinza-lt)",borderRadius:10,padding:"12px 14px",marginBottom:12,fontSize:13}}>
        <div style={{fontWeight:700,marginBottom:4}}>{ferramenta.nome}</div>
        <div>Prazo atual: <strong style={{color:"var(--vermelho)"}}>{fmt(aloc?.dataDevolucao)}</strong></div>
        <div>Renovações anteriores: <strong>{aloc?.renovacoes || 0}</strong></div>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <div className="form-group"><label className="required">Nova data de devolução</label>
          <input type="date" value={novaData} onChange={e=>setNovaData(e.target.value)} min={hoje()}/>
        </div>
        <div className="form-group"><label>Motivo da renovação</label>
          <textarea value={motivo} onChange={e=>setMotivo(e.target.value)} rows={2} placeholder="Ex: Obra prorrogada, serviço ainda em andamento..."/>
        </div>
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
    <Modal title={`📋 Histórico — ${ferramenta.nome}`} onClose={onClose} wide>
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
  const [ferramentas, setFerramentas] = useState([]);
  const [obras, setObras]             = useState([]);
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

  function addToast(msg, tipo="success") {
    const id = Date.now();
    setToasts(t=>[...t,{id,msg,tipo}]);
    setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)), 4000);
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
  },[]);

  const lista = useMemo(()=>{
    return ferramentas.filter(f=>{
      if (busca && !f.nome.toLowerCase().includes(busca.toLowerCase()) && !f.codigo?.toLowerCase().includes(busca.toLowerCase())) return false;
      const status = farol(f);
      if (filtroStatus !== "todos" && status !== filtroStatus) return false;
      if (filtroCategoria && f.categoria !== filtroCategoria) return false;
      return true;
    });
  },[ferramentas, busca, filtroStatus, filtroCategoria]);

  // contadores para o painel de faróis
  const contadores = useMemo(()=>{
    const c = {disponivel:0,alocada:0,proxima:0,vencida:0,manutencao:0};
    ferramentas.forEach(f=>{ const s=farol(f); if(c[s]!==undefined) c[s]++; });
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
          <h1 style={{fontSize:22,fontWeight:800,margin:0}}>🔨 Ferramentas</h1>
          <div style={{fontSize:13,color:"var(--cinza-med)",marginTop:2}}>{ferramentas.length} ferramenta{ferramentas.length!==1?"s":""} cadastrada{ferramentas.length!==1?"s":""}</div>
        </div>
        <button className="btn btn-primary" onClick={()=>setModalNovo(true)}>+ Nova ferramenta</button>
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
                          {aloc.renovacoes>0 && <span style={{color:"#a855f7"}}>🔄 {aloc.renovacoes} renovação(ões)</span>}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Ações */}
                  <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"flex-start"}}>
                    {f.status==="disponivel" && (
                      <button className="btn btn-primary" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalAlocar(f)}>📤 Alocar</button>
                    )}
                    {f.status==="alocada" && (<>
                      <button className="btn" style={{fontSize:12,padding:"5px 12px",color:"var(--verde)"}} onClick={()=>setModalDevolver(f)}>📥 Devolver</button>
                      <button className="btn" style={{fontSize:12,padding:"5px 12px",color:"#a855f7"}} onClick={()=>setModalRenovar(f)}>🔄 Renovar</button>
                    </>)}
                    <button className="btn" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalHistorico(f)}>📋 Histórico</button>
                    <button className="btn" style={{fontSize:12,padding:"5px 12px"}} onClick={()=>setModalEdit(f)}>✏️</button>
                  </div>
                </div>
              );
            })}
          </div>
      }

      {/* Modais */}
      {modalNovo     && <FerramModal obras={obras} onClose={()=>setModalNovo(false)} addToast={addToast}/>}
      {modalEdit     && <FerramModal ferramenta={modalEdit} obras={obras} onClose={()=>setModalEdit(null)} addToast={addToast}/>}
      {modalAlocar   && <AlocarModal ferramenta={modalAlocar} obras={obras} onClose={()=>setModalAlocar(null)} addToast={addToast}/>}
      {modalDevolver && <DevolverModal ferramenta={modalDevolver} onClose={()=>setModalDevolver(null)} addToast={addToast}/>}
      {modalRenovar  && <RenovarModal ferramenta={modalRenovar} onClose={()=>setModalRenovar(null)} addToast={addToast}/>}
      {modalHistorico && <HistoricoModal ferramenta={modalHistorico} onClose={()=>setModalHistorico(null)}/>}
    </div>
  );
}
