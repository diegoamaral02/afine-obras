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

// Paleta de cores por tipo de demanda
const CORES_DEMANDA = [
  "#1A1A1A","#185FA5","#2D6A1F","#8A1F1F","#7B4F00",
  "#1A4A6E","#4A1A6E","#006E4A","#6E1A3A","#4A4A00",
];
function corDemanda(id) {
  id = id || ""; // BUG CORRIGIDO: id="" como valor padrão de parâmetro só cobre
                 // "undefined", não "null" — e os agendamentos migrados da
                 // planilha sem cliente vinculado têm demandaId=null, o que
                 // quebrava "for...of null" e deixava a tela em branco.
  let h=0; for(let c of id) h=(h*31+c.charCodeAt(0))%CORES_DEMANDA.length;
  return CORES_DEMANDA[h];
}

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
              <span style={{fontSize:13,fontWeight:600}}>👁️ Disponibilizar esta agenda para todos verem</span>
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
const COR_INICIO  = "#2D6A1F"; // verde
const COR_TERMINO = "#B83232"; // vermelho
const COR_UNICO   = "#7B4F00"; // marrom — quando início e término caem no mesmo dia

// Card de evento no calendário
// diaISO = dia da célula onde este card está sendo renderizado (para saber se é o
// dia de início, término, ou um dia intermediário do intervalo do evento)
function EventoCard({ ag, funcionarios, diaISO, onEditar, onExcluir, canEdit }) {
  const [open, setOpen] = useState(false);
  const { confirm, confirmModal } = useConfirm();
  const cor = corDemanda(ag.demandaId);
  const isInicio = diaISO === ag.dataInicio;
  const isFim    = diaISO === ag.dataFim;
  const diaUnico = isInicio && isFim;
  const corBorda = diaUnico ? COR_UNICO : isInicio ? COR_INICIO : isFim ? COR_TERMINO : "transparent";
  const funcs = funcionarios.filter(f=>
    (ag.funcionarios||[]).includes(f.id)||
    (ag.funcionarios||[]).includes(f.uid)
  );
  return (
    <>{confirmModal}
    <div
      onClick={e=>{e.stopPropagation();setOpen(!open);}}
      title={diaUnico?"Início e término":isInicio?"Dia de início":isFim?"Dia de término":""}
      style={{background:cor,color:"#fff",borderRadius:4,padding:"2px 6px",
        marginBottom:2,fontSize:11,cursor:"pointer",position:"relative",
        userSelect:"none",transition:".1s",opacity:.92,
        borderLeft:`3px solid ${corBorda}`}}>
      <div style={{fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",maxWidth:"100%"}}>
        {ag.origem==="obra"?"🏗️ ":ag.origem==="manutencao"?"🔧 ":""}
        {diaUnico?"●":isInicio?"▶":isFim?"■":""} {ag.demandaNome||ag.titulo}
      </div>
      {funcs.length>0&&<div style={{fontSize:9,opacity:.8,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{funcs.map(f=>f.nome.split(" ")[0]).join(", ")}</div>}
      {open&&(
        <div onClick={e=>e.stopPropagation()}
          style={{position:"absolute",top:"100%",left:0,zIndex:50,background:"#1A1A1A",color:"#fff",borderRadius:8,
            padding:10,minWidth:200,boxShadow:"0 8px 30px rgba(0,0,0,.4)",marginTop:4}}>
          <div style={{fontWeight:700,marginBottom:6}}>{ag.demandaNome}</div>
          <div style={{fontSize:11,color:"rgba(255,255,255,.6)",marginBottom:6}}>
            <span style={{color:COR_INICIO}}>▶ início {ag.dataInicio}</span> → <span style={{color:COR_TERMINO}}>■ término {ag.dataFim}</span> · {ag.turno}
          </div>
          {funcs.length>0&&(
            <div>
              <div style={{fontSize:10,color:"var(--afine-yellow)",marginBottom:4,fontWeight:600}}>EQUIPE ALOCADA</div>
              {funcs.map(f=>(
                <div key={f.id} style={{display:"flex",alignItems:"center",gap:6,marginBottom:3}}>
                  <div className="user-avatar" style={{width:20,height:20,fontSize:8,flexShrink:0,background:"var(--afine-yellow)",color:"#1A1A1A"}}>{initials(f.nome)}</div>
                  <span style={{fontSize:12}}>{f.nome}</span>
                  <span style={{fontSize:10,opacity:.5}}>· {f.funcao}</span>
                </div>
              ))}
            </div>
          )}
          {ag.obs&&<div style={{fontSize:11,color:"rgba(255,255,255,.5)",marginTop:6,borderTop:"1px solid rgba(255,255,255,.1)",paddingTop:6}}>{ag.obs}</div>}
          {canEdit && ag.origem==="manual" && (
            <div style={{display:"flex",gap:6,marginTop:8,borderTop:"1px solid rgba(255,255,255,.15)",paddingTop:8}}>
              <button onClick={e=>{e.stopPropagation();setOpen(false);onEditar(ag);}} className="btn btn-sm" style={{flex:1,fontSize:11,background:"rgba(255,255,255,.1)",color:"#fff",border:"none"}}>✏️ Editar</button>
              <button onClick={async e=>{e.stopPropagation();if(await confirm({titulo:"Excluir agendamento",mensagem:"Excluir este agendamento? Esta ação não pode ser desfeita.",confirmLabel:"Excluir"}))onExcluir(ag.id);}} className="btn btn-sm" style={{flex:1,fontSize:11,background:"rgba(184,50,50,.4)",color:"#fff",border:"none"}}>🗑️ Excluir</button>
            </div>
          )}
        </div>
      )}
    </div>
    </>
  );
}

// Modal somente leitura — usado por Campo para ver os agendamentos do dia, sem poder criar/editar
function DiaInfoModal({ diaISO, ags, funcionarios, onClose }) {
  return (
    <Modal title={`Agendamentos — ${diaISO.split("-").reverse().join("/")}`} onClose={onClose}
      footer={<button className="btn" onClick={onClose}>Fechar</button>}>
      {ags.length===0 ? (
        <div style={{textAlign:"center",padding:"24px 8px",color:"#7A7A7A"}}>
          <div style={{fontSize:28,marginBottom:8}}>📅</div>
          <p style={{fontSize:13}}>Nenhum agendamento para este dia.</p>
        </div>
      ) : (
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          {ags.map(ag=>{
            const funcs = funcionarios.filter(f=>(ag.funcionarios||[]).includes(f.id)||(ag.funcionarios||[]).includes(f.uid));
            return (
              <div key={ag.id} style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}>
                <div style={{fontWeight:700,fontSize:14}}>{ag.demandaNome||ag.titulo}</div>
                <div style={{fontSize:12,color:"#7A7A7A",marginTop:2}}>{ag.dataInicio} → {ag.dataFim} · {ag.turno}</div>
                {funcs.length>0 && (
                  <div style={{marginTop:8}}>
                    <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".05em",marginBottom:4}}>Equipe alocada</div>
                    <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                      {funcs.map(f=>(
                        <span key={f.id} style={{fontSize:12,background:"var(--cinza-lt)",padding:"3px 8px",borderRadius:10}}>{f.nome}</span>
                      ))}
                    </div>
                  </div>
                )}
                {ag.obs && <div style={{fontSize:12,color:"#7A7A7A",marginTop:8,fontStyle:"italic"}}>{ag.obs}</div>}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

export default function Calendario() {
  const { agendamentos, obras, manutencoes, funcionarios, loading, deletarAgendamento } = useAgenda();
  const { userProfile, currentUser } = useAuth();
  const souCampo = isCampo(userProfile);
  const isMobile = useIsMobile();
  const { toasts, addToast } = useToast();
  const hoje = new Date();
  const [mes,  setMes]  = useState(hoje.getMonth());
  const [ano,  setAno]  = useState(hoje.getFullYear());
  const [modalVer,    setModalVer]    = useState(null); // null | { dia }
  const [modalCriar,  setModalCriar]  = useState(null); // null | { dia }
  const [modalEditar, setModalEditar] = useState(null); // null | agendamento
  const [vista,setVista]= useState("mes"); // "mes" | "semana"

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
  const HOJE = new Date().toISOString().split("T")[0];
  const FAR_FUTURE = "2099-12-31";

  const eventosDerivadosObras = obras
    .filter(o => {
      // Obras com datas: sempre incluir
      if (o.inicio && o.termino) return true;
      // Obras sem datas: incluir apenas se campo/empreiteiro/terceiro estiver alocado
      if (souCampo && (o.equipeIds||[]).includes(currentUser?.uid)) return true;
      return false;
    })
    .map(o => {
      const dataInicio = o.inicio || HOJE;
      const dataFimBruto = o.termino || FAR_FUTURE;
      const dataFim = dataFimBruto >= dataInicio ? dataFimBruto : dataInicio;
      return {
        id: `obra-${o.id}`, origem: "obra", demandaId: o.id,
        demandaNome: o.nome, dataInicio, dataFim,
        turno: "integral", funcionarios: o.equipeIds||[], obs: o.cliente||"",
      };
    });

  const eventosDerivadosManut = manutencoes
    .filter(m => m.dataAbertura || (souCampo && (m.alocadoIds||[]).includes(currentUser?.uid)))
    .map(m => {
      const dataInicio = m.dataAbertura || HOJE;
      const fimBruto = m.dataConclusao || m.dataPrevista || m.dataAbertura || FAR_FUTURE;
      const dataFim = fimBruto >= dataInicio ? fimBruto : dataInicio;
      return {
        id: `manut-${m.id}`, origem: "manutencao", demandaId: m.id,
        demandaNome: m.titulo, dataInicio, dataFim,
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

  const dias = diasDoMes(ano, mes);
  const primeiroDia = new Date(ano, mes, 1).getDay(); // 0=dom
  const MESES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  const SEMANA = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];

  function navMes(delta) {
    let m = mes+delta, a = ano;
    if(m<0){m=11;a--;}else if(m>11){m=0;a++;}
    setMes(m); setAno(a);
  }

  // Eventos (manuais + derivados de Obras/Manutenções), já filtrados por
  // privacidade e pelo modo "só minha agenda", que ocorrem em determinado dia
  function agsNoDia(diaISO) {
    return eventosExibidos.filter(a => a.dataInicio<=diaISO && a.dataFim>=diaISO);
  }

  const hojeISO = toISO(hoje);

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>

      {/* Header */}
      <div className="panel-header">
        <div>
          <div className="panel-title">Calendário</div>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{eventosExibidos.length} evento(s) · {MESES[mes]} {ano}</div>
        </div>
        <div style={{display:"flex",gap:8}}>
          {mostraToggleSoMinha && (
            <button className="btn btn-sm" onClick={()=>setSoMinha(v=>!v)}
              style={{background:soMinha?"#1A1A1A":"",color:soMinha?"var(--afine-yellow)":""}}>
              {soMinha?"✓ ":""}Só minha agenda
            </button>
          )}
          <div style={{display:"flex",border:"1px solid var(--border)",borderRadius:6,overflow:"hidden"}}>
            <button className="btn btn-sm" style={{borderRadius:0,border:"none",background:vista==="mes"?"#1A1A1A":"",color:vista==="mes"?"#F5C800":""}} onClick={()=>setVista("mes")}>Mês</button>
            <button className="btn btn-sm" style={{borderRadius:0,border:"none",background:vista==="semana"?"#1A1A1A":"",color:vista==="semana"?"#F5C800":""}} onClick={()=>setVista("semana")}>Semana</button>
          </div>
          {!souCampo && <button className="btn btn-primary" onClick={()=>setModalCriar({dia:hojeISO})}>+ Agendar</button>}
        </div>
      </div>

      {/* Navegação de mês */}
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
        <button className="btn btn-sm" onClick={()=>navMes(-1)}>◀</button>
        <div style={{fontSize:16,fontWeight:700,minWidth:180,textAlign:"center"}}>{MESES[mes]} {ano}</div>
        <button className="btn btn-sm" onClick={()=>navMes(1)}>▶</button>
        <button className="btn btn-sm" onClick={()=>{setMes(hoje.getMonth());setAno(hoje.getFullYear());}}>Hoje</button>
      </div>

      {/* Alocação atual em obras — visível só para Campo */}
      {souCampo && minhasObras.length>0 && (
        <div className="alert alert-info" style={{marginBottom:16,display:"flex",flexDirection:"column",gap:6}}>
          <div style={{fontWeight:600,fontSize:13}}>🏗️ Você está alocado em {minhasObras.length} obra(s):</div>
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

      {/* Grade do calendário (desktop) ou lista por dia (celular) */}
      {!loading && isMobile && (
        <div style={{display:"flex",flexDirection:"column",gap:6}}>
          {dias.map(dia=>{
            const dISO = toISO(dia);
            const ags  = agsNoDia(dISO);
            const isHoje = dISO===hojeISO;
            const isFDS  = dia.getDay()===0||dia.getDay()===6;
            return (
              <div key={dISO} onClick={()=>setModalVer({dia:dISO})}
                style={{
                  display:"flex", gap:10, padding:"10px 12px", borderRadius:10, cursor:"pointer",
                  border:`1px solid ${isHoje?"var(--afine-yellow-dk)":"var(--border)"}`,
                  background: isHoje?"rgba(245,200,0,.08)":ags.length>0?"var(--afine-white)":"var(--n-50)",
                }}>
                <div style={{width:40,flexShrink:0,textAlign:"center"}}>
                  <div style={{fontSize:9,fontWeight:700,color:isFDS?"var(--vermelho)":"#7A7A7A",textTransform:"uppercase"}}>{SEMANA[dia.getDay()]}</div>
                  <div style={{
                    fontSize:16,fontWeight:isHoje?700:600, lineHeight:1.4,
                    color:isHoje?"#fff":"#1A1A1A",
                    background:isHoje?"#1A1A1A":"transparent",
                    borderRadius:"50%", width:26,height:26,display:"flex",alignItems:"center",justifyContent:"center",margin:"2px auto 0",
                  }}>{dia.getDate()}</div>
                </div>
                <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column",gap:3,justifyContent:"center"}}>
                  {ags.length===0
                    ? <span style={{fontSize:12,color:"#B8B6AE"}}>Sem eventos</span>
                    : ags.slice(0,3).map(ag=>(
                        <div key={ag.id} style={{fontSize:12,fontWeight:600,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",color:"#1A1A1A"}}>
                          {ag.origem==="obra"?"🏗️ ":ag.origem==="manutencao"?"🔧 ":"📅 "}{ag.demandaNome||ag.titulo}
                        </div>
                      ))
                  }
                  {ags.length>3 && <div style={{fontSize:11,color:"#7A7A7A"}}>+{ags.length-3} mais</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && !isMobile && (
        <div style={{background:"var(--afine-white)",border:"1px solid var(--border)",borderRadius:12,overflow:"hidden"}}>
          {/* Cabeçalho dias da semana */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))",background:"#1A1A1A"}}>
            {SEMANA.map(d=>(
              <div key={d} style={{textAlign:"center",padding:"10px 4px",fontSize:11,fontWeight:700,color:"#F5C800",letterSpacing:".05em"}}>
                {d}
              </div>
            ))}
          </div>

          {/* Grade dias */}
          <div style={{display:"grid",gridTemplateColumns:"repeat(7,minmax(0,1fr))"}}>
            {/* Células vazias antes do primeiro dia */}
            {Array.from({length:primeiroDia}).map((_,i)=>(
              <div key={`vazio-${i}`} style={{minHeight:100,padding:6,background:"#FAFAF8",borderRight:"1px solid var(--border)",borderBottom:"1px solid var(--border)"}}/>
            ))}

            {/* Dias do mês */}
            {dias.map(dia=>{
              const dISO = toISO(dia);
              const ags  = agsNoDia(dISO);
              const isHoje = dISO===hojeISO;
              const isFDS  = dia.getDay()===0||dia.getDay()===6;
              return (
                <div key={dISO}
                  onClick={()=>setModalVer({dia:dISO})}
                  style={{
                    minHeight:100, minWidth:0, padding:"6px 4px",
                    borderRight:"1px solid var(--border)",
                    borderBottom:"1px solid var(--border)",
                    background: isHoje?"rgba(245,200,0,.06)":isFDS?"rgba(0,0,0,.015)":"var(--afine-white)",
                    cursor:"pointer", transition:".15s",
                    position:"relative",
                  }}
                  onMouseEnter={e=>e.currentTarget.style.background=isHoje?"rgba(245,200,0,.1)":"rgba(0,0,0,.03)"}
                  onMouseLeave={e=>e.currentTarget.style.background=isHoje?"rgba(245,200,0,.06)":isFDS?"rgba(0,0,0,.015)":"var(--afine-white)"}
                >
                  {/* Número do dia */}
                  <div style={{
                    width:24, height:24, borderRadius:"50%", display:"flex",
                    alignItems:"center", justifyContent:"center",
                    marginBottom:4, fontSize:13, fontWeight:isHoje?700:400,
                    background:isHoje?"#1A1A1A":"transparent",
                    color:isHoje?"#F5C800":isFDS?"#7A7A7A":"#1A1A1A",
                  }}>
                    {dia.getDate()}
                  </div>
                  {/* Eventos */}
                  {ags.slice(0,3).map(ag=>(
                    <EventoCard key={ag.id} ag={ag} funcionarios={funcionarios} diaISO={dISO} canEdit={!souCampo} onEditar={setModalEditar} onExcluir={handleExcluir}/>
                  ))}
                  {ags.length>3&&(
                    <div style={{fontSize:10,color:"#7A7A7A",padding:"1px 4px"}}>+{ags.length-3} mais</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Legenda */}
      {eventosExibidos.length>0&&(
        <div style={{marginTop:12,display:"flex",flexDirection:"column",gap:8}}>
          <div style={{display:"flex",gap:14,flexWrap:"wrap",fontSize:11,color:"#7A7A7A"}}>
            <span><span style={{color:"#2D6A1F",fontWeight:700}}>▶</span> dia de início</span>
            <span><span style={{color:"#B83232",fontWeight:700}}>■</span> dia de término</span>
            <span><span style={{color:"#7B4F00",fontWeight:700}}>●</span> início e término no mesmo dia</span>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {[...new Set(eventosExibidos.map(a=>a.demandaId))].slice(0,8).map(id=>{
              const ag=eventosExibidos.find(a=>a.demandaId===id);
              return ag?(
                <div key={id} style={{display:"flex",alignItems:"center",gap:5,fontSize:11}}>
                  <div style={{width:10,height:10,borderRadius:2,background:corDemanda(id),flexShrink:0}}/>
                  {ag.demandaNome}
                </div>
              ):null;
            })}
          </div>
        </div>
      )}

      {modalVer && (
        <DiaInfoModal
          diaISO={modalVer.dia}
          ags={agsNoDia(modalVer.dia)}
          funcionarios={funcionarios}
          onClose={()=>setModalVer(null)}
        />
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
