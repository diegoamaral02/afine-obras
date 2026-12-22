// src/pages/Calendario.js — Hub de agendamento visual
import React, { useState, useMemo, useEffect } from "react";
import { useConfirm } from "../hooks/useConfirm";
import { useAgenda } from "../contexts/AgendaContext";
import { useAuth } from "../contexts/AuthContext";
import { isCampo, agendaPrivadaPorPadrao, temFiltroSoMinhaAgenda } from "../constants/departamentos";
import Modal from "../components/Modal";
import { useToast } from "../hooks/useToast";
import { initials } from "../utils/helpers";
import { useIsMobile } from "../hooks/useIsMobile";

// Gera todos os dias de um mês
function diasDoMes(ano, mes) {
  const dias = [];
  const total = new Date(ano, mes+1, 0).getDate();
  for (let d=1; d<=total; d++) dias.push(new Date(ano,mes,d));
  return dias;
}

function toISO(date) {
  return date.toISOString().split("T")[0];
}

// Campo de busca de demanda com digitação
function DemandaBusca({ demandas, value, onChange }) {
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);

  const label = (d) => {
    const ot = d.salesforceId||d.otNumero||"";
    const ag = d.cliente||d.nome||d.titulo||"";
    return ot ? `${ot} — ${ag}` : ag;
  };

  const selecionado = demandas.find(d=>d.id===value);
  const textoCampo = aberto ? busca : (selecionado ? label(selecionado) : "");

  const filtradas = useMemo(()=>{
    if(!busca.trim()) return demandas.slice(0,100);
    const q = busca.toLowerCase();
    return demandas.filter(d=>label(d).toLowerCase().includes(q)).slice(0,100);
  },[busca,demandas]); // eslint-disable-line

  function selecionar(d) {
    onChange(d.id);
    setBusca("");
    setAberto(false);
  }

  return (
    <div style={{position:"relative"}}>
      <input
        type="text"
        value={textoCampo}
        placeholder="Digite OT ou nome da agência..."
        onFocus={()=>{setBusca("");setAberto(true);}}
        onBlur={()=>setTimeout(()=>setAberto(false),150)}
        onChange={e=>{setBusca(e.target.value);setAberto(true);}}
        style={{width:"100%"}}
      />
      {aberto && filtradas.length>0 && (
        <div style={{position:"absolute",top:"100%",left:0,right:0,zIndex:999,
          background:"#fff",border:"1px solid #ddd",borderRadius:6,boxShadow:"0 4px 16px rgba(0,0,0,.12)",
          maxHeight:220,overflowY:"auto"}}>
          {filtradas.map(d=>(
            <div key={d.id}
              onMouseDown={()=>selecionar(d)}
              style={{padding:"8px 12px",cursor:"pointer",fontSize:13,
                background:d.id===value?"var(--afine-yellow-lt)":"transparent",
                borderBottom:"1px solid #f0f0f0"}}
              onMouseEnter={e=>e.currentTarget.style.background="#f8f8f8"}
              onMouseLeave={e=>e.currentTarget.style.background=d.id===value?"var(--afine-yellow-lt)":"transparent"}>
              {label(d)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Modal de criar/editar agendamento
function AgendaModal({ diaInicial, agendamento, onClose, addToast }) {
  const { obras, manutencoes, funcionarios, criarAgendamento, atualizarAgendamento, funcOcupado } = useAgenda();
  const { userProfile, currentUser } = useAuth();
  const isEdicao = !!agendamento?.id;
  const temPrivacidade = agendaPrivadaPorPadrao(userProfile);
  const [form, setForm] = useState({
    titulo:       agendamento?.titulo       || "",
    demandaTipo:  agendamento?.demandaTipo  || "obra",
    demandaId:    agendamento?.demandaId    || "",
    demandaLivre: agendamento?.demandaLivre || "",
    dataInicio:   agendamento?.dataInicio   || diaInicial || new Date().toISOString().split("T")[0],
    dataFim:      agendamento?.dataFim      || diaInicial || new Date().toISOString().split("T")[0],
    turno:        agendamento?.turno        || "integral",
    obs:          agendamento?.obs          || "",
    funcionarios: agendamento?.funcionarios || [],
    publico:      agendamento ? !agendamento.privado : !temPrivacidade,
  });
  const [saving, setSaving] = useState(false);
  function set(f,v) { setForm(p=>({...p,[f]:v})); }

  const isLivre = form.demandaTipo === "outro";
  const demandas = form.demandaTipo==="obra" ? obras : manutencoes;

  function handleDemanda(id) {
    const d = demandas.find(x=>x.id===id);
    set("demandaId",id);
    if (d) set("titulo", d.nome||d.titulo||"");
  }

  function toggleFunc(id) {
    setForm(p=>({...p,
      funcionarios: p.funcionarios.includes(id)
        ? p.funcionarios.filter(x=>x!==id)
        : [...p.funcionarios,id]
    }));
  }

  async function save() {
    if (!isLivre && !form.demandaId) { addToast("Selecione a demanda.","error"); return; }
    if (isLivre && !form.demandaLivre.trim()) { addToast("Informe a descrição da demanda.","error"); return; }
    if (!form.dataInicio||!form.dataFim) { addToast("Informe as datas.","error"); return; }
    if (form.dataFim < form.dataInicio) { addToast("Data fim anterior à data início.","error"); return; }
    setSaving(true);
    const demanda = isLivre ? null : demandas.find(d=>d.id===form.demandaId);
    const payload = {
      ...form,
      demandaNome: isLivre ? form.demandaLivre.trim() : (demanda?.nome||demanda?.titulo||form.titulo||""),
      privado: !form.publico,
    };
    try {
      if (isEdicao) {
        await atualizarAgendamento(agendamento.id, payload);
        addToast("Agendamento atualizado!");
      } else {
        payload.autor = userProfile?.nome||"–";
        payload.criadorId = currentUser?.uid||"";
        payload.criadorNome = userProfile?.nome||"–";
        await criarAgendamento(payload);
        addToast("Agendamento criado!");
      }
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  // Verifica conflitos
  const conflitos = form.funcionarios.filter(id =>
    funcOcupado(id, form.dataInicio, form.dataFim)
  );

  return (
    <Modal title={isEdicao?"Editar agendamento":"Novo agendamento"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":isEdicao?"Salvar alterações":"Salvar agendamento"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:14}}>

        <div className="form-grid">
          <div className="form-group"><label className="required">Tipo de demanda</label>
            <select value={form.demandaTipo} onChange={e=>{set("demandaTipo",e.target.value);set("demandaId","");set("demandaLivre","");}}>
              <option value="obra">Obra</option>
              <option value="manutencao">Manutenção</option>
              <option value="outro">Outro / Livre</option>
            </select>
          </div>
          {isLivre ? (
            <div className="form-group"><label className="required">Descrição da demanda</label>
              <input type="text" value={form.demandaLivre}
                onChange={e=>{set("demandaLivre",e.target.value);set("titulo",e.target.value);}}
                placeholder="Ex.: Reunião, Vistoria, Administrativo..."/>
            </div>
          ) : (
            <div className="form-group"><label className="required">Demanda</label>
              <DemandaBusca
                demandas={demandas}
                value={form.demandaId}
                onChange={handleDemanda}/>
            </div>
          )}
          <div className="form-group"><label className="required">Data início</label>
            <input type="date" value={form.dataInicio} onChange={e=>set("dataInicio",e.target.value)}/>
          </div>
          <div className="form-group"><label className="required">Data fim</label>
            <input type="date" value={form.dataFim} onChange={e=>set("dataFim",e.target.value)}/>
          </div>
          <div className="form-group"><label>Turno</label>
            <select value={form.turno} onChange={e=>set("turno",e.target.value)}>
              {["integral","manhã","tarde","noturno","fim de semana"].map(t=><option key={t}>{t}</option>)}
            </select>
          </div>
        </div>

        {/* Seleção de funcionários */}
        <div>
          <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em",marginBottom:8}}>
            Funcionários alocados
          </div>
          {conflitos.length>0 && (
            <div className="alert alert-warning" style={{marginBottom:8,fontSize:12}}>
              ⚠️ <strong>{conflitos.length} funcionário(s)</strong> já têm agendamento neste período — verifique antes de salvar.
            </div>
          )}
          <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:200,overflowY:"auto"}}>
            {funcionarios.map(f => {
              const ocupado = funcOcupado(f.id||f.uid, form.dataInicio, form.dataFim);
              const sel = form.funcionarios.includes(f.id||f.uid);
              return (
                <label key={f.id} style={{display:"flex",alignItems:"center",gap:10,padding:"7px 10px",borderRadius:6,cursor:"pointer",
                  background:sel?"var(--afine-yellow-lt)":ocupado?"rgba(184,50,50,.06)":"var(--cinza-lt)",
                  border:`1px solid ${sel?"var(--afine-yellow-dk)":ocupado?"rgba(184,50,50,.2)":"var(--border)"}`,
                  transition:".15s"}}>
                  <input type="checkbox" checked={sel} onChange={()=>toggleFunc(f.id||f.uid)} style={{width:15,height:15}}/>
                  <div className="user-avatar" style={{width:28,height:28,fontSize:10,flexShrink:0}}>{initials(f.nome)}</div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:13,fontWeight:500}}>{f.nome}</div>
                    <div style={{fontSize:11,color:"#7A7A7A"}}>{f.funcao}</div>
                  </div>
                  {ocupado && <span className="badge badge-amber" style={{fontSize:9}}>⚠ Ocupado</span>}
                  {sel && !ocupado && <span className="badge badge-green" style={{fontSize:9}}>✓ Alocado</span>}
                </label>
              );
            })}
          </div>
          {form.funcionarios.length>0 && (
            <div style={{fontSize:12,color:"var(--verde)",marginTop:6}}>
              ✓ {form.funcionarios.length} funcionário(s) selecionado(s)
            </div>
          )}
        </div>

        {temPrivacidade && (
          <div className="alert alert-info" style={{display:"flex",flexDirection:"column",gap:6}}>
            <label style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer",margin:0}}>
              <input type="checkbox" checked={form.publico} onChange={e=>set("publico",e.target.checked)} style={{width:"auto"}}/>
              <span style={{fontSize:13,fontWeight:600}}><span className="emo">👁️</span> Disponibilizar esta agenda para todos verem</span>
            </label>
            <span style={{fontSize:11,color:"#7A7A7A"}}>
              {form.publico
                ? "Visível para todos os usuários no calendário."
                : "Por padrão, sua agenda fica visível só para você — ninguém mais vê este agendamento até que você marque a opção acima."}
            </span>
          </div>
        )}

        <div className="form-group"><label>Observações</label>
          <textarea value={form.obs} onChange={e=>set("obs",e.target.value)} rows={2}/>
        </div>
      </div>
    </Modal>
  );
}

// Cores fixas para indicar início e término no calendário (independente da cor da demanda)
const TIPOS = [
  { id:"obra",       nome:"Obras" },
  { id:"manutencao", nome:"Manutenções" },
  { id:"manual",     nome:"Agendamentos" },
];
const NOME_TIPO = { obra:"Obra", manutencao:"Manutenção", manual:"Agendamento" };
const MESES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const SEMANA = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];

const deISO = iso => new Date(iso + "T00:00:00");
const br = iso => iso.split("-").reverse().slice(0, 2).join("/");
const nomeEvento = ag => ag.demandaNome || ag.titulo || "Sem título";

// Detalhes do dia selecionado (lateral no computador, abaixo do mês no celular)
function PainelDia({ diaISO, ags, funcionarios, canEdit, onEditar, onExcluir, onAgendar, ocultos, onOcultar }) {
  const { confirm, confirmModal } = useConfirm();
  const titulo = deISO(diaISO).toLocaleDateString("pt-BR", { weekday:"long", day:"numeric", month:"long" });
  return (
    <aside className="cal-painel">
      {confirmModal}
      <div className="cal-painel-titulo">{titulo}</div>
      {ags.length===0 && <div className="cal-vazio">Nenhum evento neste dia.</div>}
      {ags.map(ag=>{
        const funcs = funcionarios.filter(f=>(ag.funcionarios||[]).includes(f.id)||(ag.funcionarios||[]).includes(f.uid));
        return (
          <div key={ag.id} className={`cal-card cal-${ag.origem}`}>
            <div className="cal-card-nome">{nomeEvento(ag)}</div>
            <div>{NOME_TIPO[ag.origem]} · {ag.dataInicio===ag.dataFim ? `só ${br(ag.dataInicio)}` : `${br(ag.dataInicio)} a ${br(ag.dataFim)}`}{ag.turno && ag.turno!=="integral" ? ` · ${ag.turno}` : ""}</div>
            {funcs.length>0 && <div>Equipe: {funcs.map(f=>f.nome).join(", ")}</div>}
            {ag.obs && <div className="cal-card-obs">{ag.obs}</div>}
            {canEdit && ag.origem!=="manual" && (
              <button className="btn btn-sm" style={{marginTop:6}} onClick={async()=>{
                if(ocultos.includes(ag.id)) return onOcultar(ag.id,false);
                if(await confirm({titulo:"Remover do calendário",mensagem:"Sai do calendário de todos. O cadastro não é alterado e dá para restaurar depois.",confirmLabel:"Remover"})) onOcultar(ag.id,true);
              }}>{ocultos.includes(ag.id)?"Restaurar no calendário":"Remover do calendário"}</button>
            )}
            {canEdit && ag.origem==="manual" && (
              <div style={{display:"flex",gap:6,marginTop:6}}>
                <button className="btn btn-sm" onClick={()=>onEditar(ag)}>Editar</button>
                <button className="btn btn-sm" style={{color:"var(--vermelho)"}} onClick={async()=>{
                  if(await confirm({titulo:"Excluir agendamento",mensagem:"Excluir este agendamento? Esta ação não pode ser desfeita.",confirmLabel:"Excluir"})) onExcluir(ag.id);
                }}>Excluir</button>
              </div>
            )}
          </div>
        );
      })}
      {canEdit && <button className="btn btn-primary" style={{width:"100%",marginTop:4}} onClick={()=>onAgendar(diaISO)}>+ Agendar neste dia</button>}
    </aside>
  );
}

export default function Calendario() {
  const { agendamentos, obras, manutencoes, funcionarios, loading, deletarAgendamento, ocultos, ocultarDoCalendario } = useAgenda();
  const [verRemovidos,setVerRemovidos] = useState(false);
  const { userProfile, currentUser } = useAuth();
  const souCampo = isCampo(userProfile);
  const isMobile = useIsMobile();
  const { toasts, addToast } = useToast();
  const hoje = new Date();
  const [mes,  setMes]  = useState(hoje.getMonth());
  const [ano,  setAno]  = useState(hoje.getFullYear());
  const [modalCriar,  setModalCriar]  = useState(null); // null | { dia }
  const [modalEditar, setModalEditar] = useState(null); // null | agendamento
  const [vista,setVista]= useState("mes"); // "mes" | "semana"
  const [sel,setSel] = useState(()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().split("T")[0]);
  const [tipos,setTipos] = useState({ obra:true, manutencao:true, manual:true });

  async function handleExcluir(id) {
    try {
      await deletarAgendamento(id);
      addToast("Agendamento excluído.");
    } catch(err) { addToast("Erro: "+err.message,"error"); }
  }

  // Obras em que o usuário de campo está alocado (via equipeIds[]) — mostrado
  // como informação fixa na agenda, independente de haver agendamento datado
  const minhasObras = souCampo ? obras.filter(o => (o.equipeIds||[]).includes(currentUser?.uid)) : [];

  // CORREÇÃO: o calendário só mostrava agendamentos criados manualmente pelo
  // botão "+ Agendar" (coleção "agendamentos"). Datas e equipes já definidas
  // diretamente em Obras (início/término + equipeIds) e Manutenções
  // (data de abertura/prevista + alocadoIds) não apareciam para ninguém.
  // Agora esses eventos são derivados automaticamente e somados aos manuais.
  const eventosDerivadosObras = obras
    .filter(o => o.inicio && o.termino)
    .map(o => {
      const dataFim = o.termino >= o.inicio ? o.termino : o.inicio;
      return {
        id: `obra-${o.id}`, origem: "obra", demandaId: o.id,
        demandaNome: o.nome, dataInicio: o.inicio, dataFim,
        turno: "integral", funcionarios: o.equipeIds||[], obs: o.cliente||"",
      };
    });

  const eventosDerivadosManut = manutencoes
    .filter(m => m.dataAbertura)
    .map(m => {
      const fimBruto = m.dataConclusao || m.dataPrevista || m.dataAbertura;
      const dataFim = fimBruto >= m.dataAbertura ? fimBruto : m.dataAbertura;
      return {
        id: `manut-${m.id}`, origem: "manutencao", demandaId: m.id,
        demandaNome: [m.numeroOT ? `OT ${m.numeroOT}` : "S/OT", m.titulo].filter(Boolean).join(" — "), dataInicio: m.dataAbertura, dataFim,
        turno: "integral", funcionarios: m.alocadoIds||[], obs: m.cliente||"",
      };
    });

  const todosEventosBruto = useMemo(
    () => [...agendamentos.map(a=>({...a, origem:"manual"})), ...eventosDerivadosObras, ...eventosDerivadosManut],
    [agendamentos, eventosDerivadosObras, eventosDerivadosManut]
  );

  // ── Visibilidade por departamento ────────────────────────────────────
  // Gestão/Financeiro/ADM: agenda criada por eles fica PRIVADA por padrão —
  // só quem criou vê, a não ser que tenha marcado "disponibilizar para todos"
  // ao criar. Eventos derivados de Obras/Manutenções não têm esse conceito
  // (são sempre visíveis a quem já tem acesso à obra/manutenção).
  const todosEventos = useMemo(
    () => todosEventosBruto.filter(ev =>
      !ev.privado || ev.criadorId === currentUser?.uid
    ),
    [todosEventosBruto, currentUser]
  );

  // "Mostrar apenas minha agenda" — obrigatório para Campo (sem opção),
  // opcional para Fiscal/Gestão/ADM (toggle), inexistente para Financeiro/Compras
  const mostraToggleSoMinha = temFiltroSoMinhaAgenda(userProfile);
  const [soMinha, setSoMinha] = useState(false);
  const filtroSoMinhaAtivo = souCampo || soMinha;

  function souParticipante(ev) {
    return (ev.funcionarios||[]).includes(currentUser?.uid) || ev.criadorId === currentUser?.uid;
  }

  const eventosExibidos = useMemo(
    () => filtroSoMinhaAtivo ? todosEventos.filter(souParticipante) : todosEventos,
    [todosEventos, filtroSoMinhaAtivo, currentUser]
  );

  const primeiroDia = new Date(ano, mes, 1).getDay(); // 0=dom
  const domingo = deISO(sel); domingo.setDate(domingo.getDate()-domingo.getDay());
  const dias = vista==="mes" ? diasDoMes(ano, mes)
    : Array.from({length:7},(_,i)=>new Date(domingo.getFullYear(), domingo.getMonth(), domingo.getDate()+i));

  // Seleciona um dia e mostra o mês dele
  function irPara(iso) {
    const d = deISO(iso);
    setSel(iso); setMes(d.getMonth()); setAno(d.getFullYear());
  }
  function navegar(delta) {
    if (vista==="semana") { const d = deISO(sel); d.setDate(d.getDate()+7*delta); irPara(toISO(d)); }
    else irPara(toISO(new Date(ano, mes+delta, 1)));
  }

  // Eventos (manuais + derivados de Obras/Manutenções), já filtrados por
  // privacidade e pelo modo "só minha agenda", que ocorrem em determinado dia
  async function handleOcultar(id, ocultar) {
    try {
      await ocultarDoCalendario(id, ocultar);
      addToast(ocultar ? "Removido do calendário." : "Restaurado no calendário.");
    } catch(err) { addToast("Erro: "+err.message,"error"); }
  }

  function agsNoDia(diaISO) {
    return eventosExibidos.filter(a => tipos[a.origem] && (verRemovidos ? ocultos.includes(a.id) : !ocultos.includes(a.id)) && a.dataInicio<=diaISO && a.dataFim>=diaISO);
  }

  const hojeISO = new Date(hoje.getTime()-hoje.getTimezoneOffset()*60000).toISOString().split("T")[0];

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>

      {/* Header */}
      <div className="panel-header">
        <div>
          <div className="panel-title">Calendário</div>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{eventosExibidos.filter(a=>tipos[a.origem]).length} evento(s)</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {mostraToggleSoMinha && (
            <button className={"btn btn-sm"+(soMinha?" sel-on":"")} onClick={()=>setSoMinha(v=>!v)}
              style={{background:soMinha?"#1A1A1A":"",color:soMinha?"var(--afine-yellow)":""}}>
              {soMinha?"✓ ":""}Só minha agenda
            </button>
          )}
          <div style={{display:"flex",border:"1px solid var(--border)",borderRadius:6,overflow:"hidden"}}>
            <button className={"btn btn-sm"+(vista==="mes"?" sel-on":"")} style={{borderRadius:0,border:"none",background:vista==="mes"?"#1A1A1A":"",color:vista==="mes"?"#F5C800":""}} onClick={()=>setVista("mes")}>Mês</button>
            <button className={"btn btn-sm"+(vista==="semana"?" sel-on":"")} style={{borderRadius:0,border:"none",background:vista==="semana"?"#1A1A1A":"",color:vista==="semana"?"#F5C800":""}} onClick={()=>setVista("semana")}>Semana</button>
          </div>
          {!souCampo && <button className="btn btn-primary" onClick={()=>setModalCriar({dia:hojeISO})}>+ Agendar</button>}
        </div>
      </div>

      <div className="cal-barra">
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <button className="btn btn-sm" aria-label="Anterior" onClick={()=>navegar(-1)}>◀</button>
          <div style={{fontSize:16,fontWeight:700,minWidth:150,textAlign:"center"}}>{MESES[mes]} {ano}</div>
          <button className="btn btn-sm" aria-label="Próximo" onClick={()=>navegar(1)}>▶</button>
          <button className="btn btn-sm" onClick={()=>irPara(hojeISO)}>Hoje</button>
        </div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {TIPOS.map(t=>(
            <button key={t.id} className={`cal-filtro cal-${t.id}${tipos[t.id]?" ativo":""}`} aria-pressed={tipos[t.id]}
              onClick={()=>setTipos(v=>({...v,[t.id]:!v[t.id]}))}>{t.nome}</button>
          ))}
          {!souCampo && (ocultos.length>0 || verRemovidos) && (
            <button className="btn btn-sm" aria-pressed={verRemovidos} onClick={()=>setVerRemovidos(v=>!v)}>
              {verRemovidos ? "Voltar ao calendário" : `Ver removidos (${ocultos.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Alocação atual em obras — visível só para Campo */}
      {souCampo && minhasObras.length>0 && (
        <div className="alert alert-info" style={{marginBottom:16,display:"flex",flexDirection:"column",gap:6}}>
          <div style={{fontWeight:600,fontSize:13}}><span className="emo">🏗️</span> Você está alocado em {minhasObras.length} obra(s):</div>
          {minhasObras.map(o=>(
            <div key={o.id} style={{fontSize:12,display:"flex",alignItems:"center",gap:6}}>
              <span style={{fontWeight:600}}>{o.nome}</span>
              {o.cliente && <span style={{color:"#7A7A7A"}}>· {o.cliente}</span>}
              {o.logradouro && <span style={{color:"#7A7A7A"}}>· {o.logradouro}, {o.numero}</span>}
            </div>
          ))}
        </div>
      )}

      {loading && <div className="spinner"/>}

      {!loading && (
        <div className="cal-layout">
          <div className="cal-grade">
            {SEMANA.map(d=><div key={d} className="cal-semana">{d}</div>)}
            {vista==="mes" && Array.from({length:primeiroDia}).map((_,i)=><div key={`vazio-${i}`} className="cal-dia vazio"/>)}
            {dias.map(dia=>{
              const dISO = toISO(dia);
              const ags  = agsNoDia(dISO);
              const limite = vista==="semana" ? 12 : 3;
              const classes = ["cal-dia", dISO===hojeISO?"hoje":"", dISO===sel?"sel":"", dia.getDay()===0||dia.getDay()===6?"fds":""].join(" ");
              return (
                <button type="button" key={dISO} className={classes} onClick={()=>{ setSel(dISO); if(window.innerWidth<=900) setTimeout(()=>document.querySelector(".cal-painel")?.scrollIntoView({behavior:"smooth",block:"nearest"}),0); }} aria-pressed={dISO===sel}
                  aria-label={`${br(dISO)}, ${ags.length} evento(s)`}>
                  <span className="cal-num">{dia.getDate()}</span>
                  {isMobile
                    ? <span className="cal-pontos">{ags.slice(0,4).map(ag=><i key={ag.id} className={`cal-ponto cal-${ag.origem}`}/>)}{ags.length>4&&<small>+{ags.length-4}</small>}</span>
                    : <>
                        {ags.slice(0,limite).map(ag=><span key={ag.id} className={`cal-ev cal-${ag.origem}`} title={nomeEvento(ag)}>{nomeEvento(ag)}</span>)}
                        {ags.length>limite && <span className="cal-mais">+{ags.length-limite} mais</span>}
                      </>}
                </button>
              );
            })}
          </div>
          <PainelDia diaISO={sel} ags={agsNoDia(sel)} funcionarios={funcionarios} canEdit={!souCampo}
            onEditar={setModalEditar} onExcluir={handleExcluir} onAgendar={dia=>setModalCriar({dia})} ocultos={ocultos} onOcultar={handleOcultar}/>
        </div>
      )}

      {modalCriar && (
        <AgendaModal
          diaInicial={modalCriar.dia}
          onClose={()=>setModalCriar(null)}
          addToast={addToast}
        />
      )}

      {modalEditar && (
        <AgendaModal
          agendamento={modalEditar}
          onClose={()=>setModalEditar(null)}
          addToast={addToast}
        />
      )}
    </div>
  );
}
