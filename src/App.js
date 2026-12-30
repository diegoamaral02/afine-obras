// src/App.js — v8: sidebar persist + notificações + loading granular
import { hojeBrasilia } from "./utils/hojeBrasilia";
import IconeMenu from "./components/IconeMenu";
import CampoShell from "./components/CampoShell";
import { STATUS_ABERTOS } from "./constants/manutencao";
import React, { useEffect, useState, useCallback, memo } from "react";
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, useLocation } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { useAuth } from "./contexts/AuthContext";
import { AgendaProvider, useAgenda } from "./contexts/AgendaContext";
import { useNotificacoes } from "./hooks/useNotificacoes";
import { usePushNotificacoes } from "./hooks/usePushNotificacoes";
import { useFilaOffline } from "./hooks/useFilaOffline";
import { initials } from "./utils/helpers";
import { LOGO_BASE64 } from "./utils/assets";
import { getAcesso, podeVer, isCampo, isExterno, resolverPerfilMenu } from "./constants/departamentos";
import { ThemeProvider, useTheme } from "./contexts/ThemeContext";

import Login           from "./pages/Login";
import Obras           from "./pages/Obras";
import Emergencial     from "./pages/Emergencial";
import Diario          from "./pages/Diario";
import Manutencao      from "./pages/Manutencao";
import Compras         from "./pages/Compras";
import Medicao         from "./pages/Medicao";
import MateriaisGlobal from "./pages/Materiais";
import PontoEletronico from "./pages/PontoEletronico";
import { Equipe, Ocorrencias } from "./pages/Equipe";
import OcorrenciasCanteiro from "./pages/OcorrenciasCanteiro";
import NotFound from "./pages/NotFound";

import "./index.css";
import telaSobDemanda from "./utils/telaSobDemanda";
import AvisoFotos from "./components/AvisoFotos";
import PonteRobo from "./components/PonteRobo";

const PainelGerencial = telaSobDemanda(() => import("./pages/PainelGerencial"));
const PainelManutencao = telaSobDemanda(() => import("./pages/PainelManutencao"));
const ImportacaoSalesforce = telaSobDemanda(() => import("./pages/ImportacaoSalesforce"));
const ProgramarDia = telaSobDemanda(() => import("./pages/ProgramarDia"));
const Calendario = telaSobDemanda(() => import("./pages/Calendario"));
const Comercial = telaSobDemanda(() => import("./pages/Comercial"));
const Gerenciamento = telaSobDemanda(() => import("./pages/Gerenciamento"));
const Funcionarios = telaSobDemanda(() => import("./pages/Funcionarios"));
const Fornecedores = telaSobDemanda(() => import("./pages/Fornecedores"));
const FinanceiroUnificado = telaSobDemanda(() => import("./pages/FinanceiroUnificado"));
const Despesas = telaSobDemanda(() => import("./pages/Despesas"));
const Ferramentas = telaSobDemanda(() => import("./pages/Ferramentas"));
const ChecklistTemplates = telaSobDemanda(() => import("./pages/ChecklistTemplates"));
const Acompanhar = telaSobDemanda(() => import("./pages/Acompanhar"));
const Rastreamento = telaSobDemanda(() => import("./pages/Rastreamento"));
const Garantias = telaSobDemanda(() => import("./pages/Garantias"));
const BITendencias = telaSobDemanda(() => import("./pages/BITendencias"));
const AnalistasContatos = telaSobDemanda(() => import("./pages/AnalistasContatos"));
const PainelRobo = telaSobDemanda(() => import("./pages/PainelRobo"));
const AuditLog = telaSobDemanda(() => import("./pages/AuditLog"));
const SeedPage = telaSobDemanda(() => import("./pages/SeedPage"));

function Protected({ children }) {
  const { currentUser } = useAuth();
  return currentUser ? children : <Navigate to="/login" replace />;
}

const MENU = [
  { id:"principal", label:"Principal", roles:["gestor","encarregado","campo"], items:[
    { to:"/",                    icon:"🏠", label:"Painel",               roles:["gestor","encarregado"], hideDepts:["estoquista"] },
    { to:"/painel-manutencao",   icon:"🔧", label:"Painel Manutenção",    roles:["gestor","encarregado"], hideDepts:["estoquista"] },
    { to:"/importacao-salesforce", icon:"🔄", label:"Importar Salesforce", roles:["gestor","encarregado"], hideDepts:["financeiro","comercial","estoquista","encarregado"] },
    { to:"/robo",                 icon:"🤖", label:"Robô AFINE",          roles:["gestor","encarregado"], onlyDepts:["adm","gestao","gestor"] },
    { to:"/rastreamento",        icon:"📍", label:"Rastreamento",         roles:["gestor","encarregado"], onlyDepts:["adm","gestao","gestor","financeiro","comercial","fiscal","compras"] },
    { to:"/programar",           icon:"📅", label:"Programar o dia",      roles:["gestor","encarregado"], hideDepts:["estoquista"] },
    { to:"/calendario",          icon:"📅", label:"Calendário",           roles:["gestor","encarregado","campo"], hideDepts:["estoquista"] },
  ]},
  { id:"operacao", label:"Operação", roles:["gestor","encarregado","campo"], items:[
    { to:"/obras",         icon:"🏗️", label:"Obras",         roles:["gestor","encarregado","campo"], hideDepts:["estoquista","fiscal"] },
    { to:"/emergencial",   icon:"🚨", label:"Emergencial",   roles:["gestor","encarregado","campo"], hideDepts:["estoquista"] },
    { to:"/manutencao",    icon:"🔧", label:"Manutenção",     roles:["gestor","encarregado","campo"], hideDepts:["estoquista"] },
    { to:"/gerenciamento", icon:"📋", label:"Gerenciamento",  roles:["gestor","encarregado"], hideDepts:["estoquista","fiscal"] },
  ]},
  { id:"suprimentos", label:"Suprimentos", roles:["gestor","encarregado","campo"], items:[
    { to:"/compras",      icon:"🛒", label:"Compras",      roles:["gestor","encarregado","campo"], hideDepts:["empreiteiro","terceiro"] },
    { to:"/materiais",    icon:"📦", label:"Materiais",    roles:["gestor","encarregado"] },
    { to:"/ferramentas",  icon:"🔨", label:"Ferramentas",  roles:["gestor","encarregado","campo"] },
    { to:"/fornecedores", icon:"🤝", label:"Fornecedores", roles:["gestor","encarregado"] },
  ]},
  { id:"pessoas", label:"Pessoas & Clientes", roles:["gestor","encarregado","campo"], items:[
    { to:"/comercial/clientes", icon:"🏢", label:"Clientes",         roles:["gestor","encarregado"], hideDepts:["financeiro","estoquista"] },
    { to:"/equipe",             icon:"👷", label:"Equipe",            roles:["gestor","encarregado"], hideDepts:["financeiro","estoquista"] },
    { to:"/funcionarios",       icon:"👤", label:"Funcionários",      roles:["gestor"], requiresAprovaCompras: true },
    { to:"/ponto",              icon:"⏱️", label:"Ponto Eletrônico",  roles:["gestor","encarregado","campo"], hideDepts:["empreiteiro","terceiro"] },
  ]},
  { id:"financeiro", label:"Financeiro & Gestão", roles:["gestor","encarregado","campo"], items:[
    { to:"/financeiro",           icon:"💰", label:"Financeiro",       roles:["gestor","encarregado"], onlyDepts:["adm","gestao","gestor","financeiro"] },
    { to:"/despesas",             icon:"🧾", label:"Despesas",         roles:["gestor","encarregado","campo"], hideDepts:["empreiteiro","terceiro"] },
    { to:"/bi",                   icon:"📊", label:"BI & Tendências",  roles:["gestor","encarregado"], hideDepts:["compras","estoquista","fiscal"], requiresAprovaCompras: true },
    { to:"/checklist-templates",  icon:"📋", label:"Checklists",       roles:["gestor","encarregado"], hideDepts:["compras","financeiro","estoquista"] },
    { to:"/analistas",            icon:"📇", label:"Analistas & Contatos - Gerenciamento", roles:["gestor","encarregado"], hideDepts:["compras","fiscal","estoquista","financeiro"] },
    { to:"/garantias",            icon:"🛡️", label:"Garantias",        roles:["gestor","encarregado"], hideDepts:["compras","financeiro","estoquista","fiscal"] },
    { to:"/audit-log",            icon:"🔍", label:"Audit Log",        roles:["gestor","encarregado"], hideDepts:["compras","financeiro","fiscal","estoquista"], requiresAprovaCompras: true },
  ]},
];

// FIX: Accordion com persistência localStorage
const AccordionGroup = memo(({ group, perfil, departamento, podeAprovar, badges, onNavigate }) => {
  const location = useLocation();
  const hasActive = group.items.some(i => location.pathname === i.to || location.pathname.startsWith(i.to+"/"));

  // FIX: persiste estado no localStorage
  const [open, setOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(`afine-sidebar-${group.id}`);
      return saved !== null ? JSON.parse(saved) : hasActive;
    } catch { return hasActive; }
  });

  const toggle = useCallback(() => {
    setOpen(v => {
      const next = !v;
      try { localStorage.setItem(`afine-sidebar-${group.id}`, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [group.id]);

  const visibleItems = group.items.filter(i =>
    i.roles.includes(perfil) &&
    !(i.hideDepts?.includes(departamento)) &&
    (!i.onlyDepts || i.onlyDepts.includes(departamento)) &&
    (!i.requiresAprovaCompras || podeAprovar)
  );
  if (!visibleItems.length) return null;

  return (
    <div>
      <button onClick={toggle} className={`nav-group${hasActive?" active":""}`} style={{
        width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between",
        padding:"7px 16px", background: hasActive?"rgba(245,200,0,.08)":"none",
        border:"none", cursor:"pointer",
        color: hasActive?"var(--afine-yellow)":"rgba(255,255,255,.4)",
        fontSize:10, fontWeight:700, textTransform:"uppercase", letterSpacing:".1em",
        transition:"background .15s",
      }}>
        {group.label}
        <span style={{fontSize:9,opacity:.6,transform:open?"rotate(180deg)":"",transition:"transform .2s"}}>▼</span>
      </button>
      {open && visibleItems.map(item => {
        const badge = badges[item.to];
        return (
          <NavLink key={item.to} to={item.to} end={item.to==="/"||item.to==="/painel"} onClick={onNavigate}
            className={({isActive})=>`nav-item${isActive?" active":""}`}
            style={{paddingLeft:24}}>
            <span className="nav-icon">{item.icon}</span>
            <IconeMenu rota={item.to}/>
            {item.label}
            {badge>0 && <span className={`nav-badge ${badge.type||"red"}`}>{badge.count}</span>}
          </NavLink>
        );
      })}
    </div>
  );
});

// FIX: Painel de notificações
function NotificacoesPanel({ notifs, naoLidas, marcarLida, marcarTodasLidas, onClose }) {
  return (
    <div style={{
      position:"fixed", top:56, right:16, zIndex:300, width:320, maxHeight:480,
      background:"#fff", borderRadius:12, boxShadow:"0 8px 40px rgba(0,0,0,.2)",
      border:"1px solid var(--border)", overflow:"hidden", display:"flex", flexDirection:"column",
    }}>
      <div style={{padding:"12px 16px",borderBottom:"1px solid var(--border)",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <span style={{fontWeight:600,fontSize:14}}>Notificações</span>
        <div style={{display:"flex",gap:8}}>
          {naoLidas>0&&<button className="btn btn-sm" style={{fontSize:11}} onClick={marcarTodasLidas}>Marcar todas como lidas</button>}
          <button onClick={onClose} style={{background:"none",border:"none",cursor:"pointer",fontSize:18,color:"#7A7A7A"}}>×</button>
        </div>
      </div>
      <div style={{overflowY:"auto",flex:1}}>
        {notifs.length===0&&(
          <div style={{textAlign:"center",padding:"32px 16px",color:"#7A7A7A"}}>
            <div style={{fontSize:28,marginBottom:8}}>🔔</div>
            <p style={{fontSize:13}}>Nenhuma notificação</p>
          </div>
        )}
        {notifs.map(n=>(
          <div key={n.id} onClick={()=>marcarLida(n.id)}
            style={{padding:"12px 16px",borderBottom:"1px solid var(--border)",cursor:"pointer",
              background:n.lida?"transparent":"rgba(245,200,0,.04)",
              transition:"background .15s"}}
            onMouseEnter={e=>e.currentTarget.style.background="var(--cinza-lt)"}
            onMouseLeave={e=>e.currentTarget.style.background=n.lida?"transparent":"rgba(245,200,0,.04)"}>
            <div style={{display:"flex",alignItems:"flex-start",gap:10}}>
              <div style={{width:8,height:8,borderRadius:"50%",background:n.lida?"transparent":"var(--afine-yellow)",flexShrink:0,marginTop:4}}/>
              <div style={{flex:1}}>
                <div style={{fontWeight:n.lida?400:600,fontSize:13}}>{n.titulo}</div>
                <div style={{fontSize:12,color:"#7A7A7A",marginTop:2}}>{n.corpo}</div>
                <div style={{fontSize:10,color:"#aaa",marginTop:4}}>{n.criadaEm?new Date(n.criadaEm).toLocaleString("pt-BR"):""}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Mapa de label e ícone por departamento (para exibir na sidebar)
const DEP_LABEL = {
  adm:        { label:"ADM Master",  icone:"🔐", cor:"#B83232" },
  gestao:     { label:"Gestão",      icone:"👑", cor:"#1A1A1A" },
  financeiro: { label:"Financeiro",  icone:"💰", cor:"#2D6A1F" },
  comercial:  { label:"Comercial",   icone:"📈", cor:"#185FA5" },
  compras:    { label:"Compras",     icone:"🛒", cor:"#7B4F00" },
  fiscal:     { label:"Fiscal",      icone:"🔍", cor:"#C9A200" },
  estoquista: { label:"Estoquista",  icone:"📦", cor:"#1A6B8A" },
  campo:      { label:"Campo",       icone:"🏗️", cor:"#4A4A4A" },
  empreiteiro:{ label:"Empreiteiro", icone:"🔨", cor:"#7A3B99" },
  terceiro:   { label:"Terceiro",    icone:"🤝", cor:"#1A7A72" },
  // fallbacks para perfis antigos sem departamento
  gestor:     { label:"Gestor",      icone:"👑", cor:"#1A1A1A" },
  encarregado:{ label:"Encarregado", icone:"🔍", cor:"#C9A200" },
};

// Resolve o perfil efetivo para controle de menu — agora centralizado em
// departamentos.js (resolverPerfilMenu), única fonte de verdade compartilhada
// com as páginas, em vez de App.js ter sua própria lógica duplicada.

function Sidebar({ obraAtual, badges, sideOpen, setSideOpen }) {
  const { currentUser, userProfile, logout } = useAuth();
  const navigate = useNavigate();
  const onNavigate = useCallback(()=>setSideOpen(false),[setSideOpen]);
  async function handleLogout() { if (await logout()) navigate("/login"); }

  // Perfil efetivo para exibição e controle de menu
  const perfilMenu = resolverPerfilMenu(userProfile);

  // Informações de exibição: prioriza departamento, depois perfil, depois fallback
  const depKey = userProfile?.adm ? "adm" : (userProfile?.departamento || userProfile?.perfil || "campo");
  const depInfo = DEP_LABEL[depKey] || DEP_LABEL.campo;

  return (
    <div className={`sidebar ${sideOpen?"open":""}`}>
      <div className="sidebar-logo">
        <img src={LOGO_BASE64} alt="AFINE"/>
        <div className="sidebar-logo-text"><h1>AFINE</h1><p>ERP · Gestão</p></div>
      </div>
      {obraAtual&&(
        <div className="obra-active-banner">
          <div className="label">Obra ativa</div>
          <div className="nome">{obraAtual.nome}</div>
          <div className="sub">{obraAtual.cliente}</div>
        </div>
      )}
      <nav style={{flex:1,overflowY:"auto",paddingTop:4}}>
        {MENU.map(group=>(
          <AccordionGroup key={group.id} group={group} perfil={perfilMenu} departamento={depKey} podeAprovar={!!userProfile?.podeAprovar || !!userProfile?.adm} badges={badges} onNavigate={onNavigate}/>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div className="user-chip">
          {/* Avatar com cor do departamento */}
          <div className="user-avatar" style={{background: depInfo.cor, flexShrink:0}}>
            {initials(userProfile?.nome||currentUser?.email||"?")}
          </div>
          <div style={{flex:1,minWidth:0}}>
            <div className="user-name" style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
              {userProfile?.nome||currentUser?.email}
            </div>
            {/* Exibe departamento real, não o perfil técnico */}
            <div className="user-role" style={{display:"flex",alignItems:"center",gap:4}}>
              {(() => {
                const dep = userProfile?.departamento;
                const adm = userProfile?.adm;
                const ICONS = {adm:"🔐",gestao:"👑",financeiro:"💰",comercial:"📈",compras:"🛒",fiscal:"🔍",estoquista:"📦",campo:"🏗️",empreiteiro:"🔨",terceiro:"🤝"};
                const LABELS = {adm:"ADM (Master)",gestao:"Gestão",financeiro:"Financeiro",comercial:"Comercial",compras:"Compras",fiscal:"Fiscal",estoquista:"Estoquista",campo:"Campo",empreiteiro:"Empreiteiro",terceiro:"Terceiro"};
                const key = adm ? "adm" : dep || (userProfile?.perfil==="gestor"?"gestao":"campo");
                return <><span>{ICONS[key]||"👤"}</span><span>{LABELS[key]||userProfile?.perfil||"Campo"}</span></>;
              })()}
            </div>
          </div>
          <button className="btn-logout" onClick={handleLogout} title="Sair">↩</button>
        </div>
      </div>
    </div>
  );
}

function AppShell() {
  const { currentUser, userProfile } = useAuth();
  const isCampoUser = isCampo(userProfile);
  const [obraAtual,    setObraAtual]    = useState(null);
  const [manutAbertas, setManutAbertas] = useState(0);
  const [comprasPend,  setComprasPend]  = useState(0);
  const [sideOpen,     setSideOpen]     = useState(false);
  const [showNotifs,   setShowNotifs]   = useState(false);
  const [busca,        setBusca]        = useState("");
  const [showBusca,    setShowBusca]    = useState(false);
  const navigate = useNavigate();
  const { agendamentosDodia, obras: todasObras } = useAgenda();
  const { notifs, naoLidas, marcarLida, marcarTodasLidas } = useNotificacoes(currentUser?.uid);
  usePushNotificacoes(currentUser?.uid);
  const filaOffline = useFilaOffline();
  const { darkMode, toggleTheme } = useTheme();
  const [isOnline, setIsOnline] = React.useState(navigator.onLine);
  const isAdmUser = userProfile?.adm === true;
  const [mobileView, setMobileView] = React.useState(false);

  // Pull-to-refresh universal (mobile)
  React.useEffect(() => {
    let startY = 0;
    let pulling = false;
    let indicator = null;

    function hasOverlay() {
      // Bloqueia PTR quando qualquer overlay/modal está aberto
      return !!(
        document.querySelector(".modal-bg") ||
        document.querySelector('[style*="position:fixed"][style*="inset:0"]') ||
        document.querySelector('[style*="position: fixed"][style*="inset: 0"]') ||
        document.body.style.position === "fixed"
      );
    }

    function onTouchStart(e) {
      if (window.scrollY === 0 && !hasOverlay()) {
        startY = e.touches[0].clientY;
        pulling = true;
      }
    }

    function onTouchMove(e) {
      if (!pulling) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0 && window.scrollY === 0 && !hasOverlay()) {
        if (!indicator) {
          indicator = document.createElement("div");
          indicator.id = "ptr-indicator";
          indicator.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:10px;background:var(--afine-yellow,#F5C800);color:#1a1a1a;font-size:13px;font-weight:700;transition:transform .15s;transform:translateY(-100%);pointer-events:none;";
          indicator.textContent = "↓  Solte para atualizar";
          document.body.appendChild(indicator);
        }
        const progress = Math.min(dy / 80, 1);
        indicator.style.transform = `translateY(${(progress - 1) * 100}%)`;
        indicator.textContent = progress >= 1 ? "↺  Solte para atualizar" : "↓  Puxe para atualizar";
        if (dy > 10) e.preventDefault();
      }
    }

    function onTouchEnd() {
      if (!pulling) return;
      pulling = false;
      if (indicator) {
        const wasReady = indicator.textContent.startsWith("↺");
        indicator.style.transform = "translateY(-100%)";
        setTimeout(() => { indicator?.remove(); indicator = null; }, 200);
        if (wasReady) window.location.reload();
      }
    }

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove",  onTouchMove,  { passive: false });
    document.addEventListener("touchend",   onTouchEnd,   { passive: true });
    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove",  onTouchMove);
      document.removeEventListener("touchend",   onTouchEnd);
      document.getElementById("ptr-indicator")?.remove();
    };
  }, []);

  // Injeta meta viewport e CSS mobile quando mobileView está ativo
  React.useEffect(() => {
    if (!mobileView) {
      document.documentElement.removeAttribute("data-mobile-sim");
      return;
    }
    document.documentElement.setAttribute("data-mobile-sim", "1");
    return () => document.documentElement.removeAttribute("data-mobile-sim");
  }, [mobileView]);
  React.useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  // cria as demandas das preventivas que venceram (só escritório tem permissão)
  useEffect(()=>{
    if (!userProfile || isCampo(userProfile) || isExterno(userProfile)) return;
    import("./services/gerarPreventivas").then(m=>m.default()).catch(e=>console.warn("Preventivas:", e.code||e.message));
  },[userProfile]);

  const hoje = hojeBrasilia();
  const agsHoje = agendamentosDodia(hoje).length;

  useEffect(()=>{
    const u1=onSnapshot(query(collection(db,"manutencoes"),where("status","in",STATUS_ABERTOS)),snap=>setManutAbertas(snap.size));
    const u2=onSnapshot(query(collection(db,"compras"),where("status","in",["SOLICITAÇÃO","COTAÇÃO"])),snap=>setComprasPend(snap.size));
    return()=>{u1();u2();};
  },[]);

  const resultadosBusca = busca.trim().length >= 2
    ? todasObras.filter(o => {
        const q = busca.toLowerCase();
        return (o.nome||"").toLowerCase().includes(q) || (o.cliente||"").toLowerCase().includes(q);
      }).slice(0, 6)
    : [];

  const badges = {
    "/manutencao":  manutAbertas>0  ? {count:manutAbertas,  type:"red"}    : 0,
    "/compras":     comprasPend>0   ? {count:comprasPend,   type:"amber"}  : 0,
    "/calendario":  agsHoje>0       ? {count:agsHoje,       type:"yellow"} : 0,
  };

  // Campo, terceiros e empreiteiros têm uma tela própria e simples
  if (userProfile && isCampoUser) {
    return <CampoShell filaOffline={filaOffline} online={isOnline} onObraSelect={setObraAtual}/>;
  }

  return (
    <div className="app-shell" style={mobileView ? {background:"#1a1a2e",display:"flex",alignItems:"flex-start",justifyContent:"center",minHeight:"100vh",padding:"20px 0"} : {}}>
      {!mobileView && <Sidebar obraAtual={obraAtual} badges={badges} sideOpen={sideOpen} setSideOpen={setSideOpen}/>}

      <div className="main-content" style={mobileView ? {
        width:390, minWidth:390, maxWidth:390, minHeight:"844px",
        borderRadius:40, overflow:"hidden", boxShadow:"0 0 0 12px #111, 0 0 0 14px #333, 0 30px 80px rgba(0,0,0,.8)",
        border:"none", flex:"none", position:"relative",
        touchAction:"manipulation", userSelect:"none"
      } : {}}>
        <div className="topbar">
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <button className="btn btn-sm" onClick={()=>setSideOpen(s=>!s)}>☰</button>
            <div>
              <div className="topbar-title">{obraAtual?obraAtual.nome:"AFINE · ERP"}</div>
              {obraAtual&&(
                <div className="topbar-obra">
                  <span className="obra-tag">{obraAtual.cliente}</span>
                  <button onClick={()=>setObraAtual(null)} style={{background:"none",border:"none",fontSize:11,color:"var(--vermelho)",cursor:"pointer",padding:0}}>✕</button>
                </div>
              )}
            </div>
          </div>

          {/* Busca global */}
          {!isCampoUser && (
            <div className="topbar-search" style={{position:"relative",flex:"0 1 280px",margin:"0 16px"}}>
              <input
                value={busca}
                onChange={e=>{setBusca(e.target.value);setShowBusca(true);}}
                onFocus={()=>setShowBusca(true)}
                onBlur={()=>setTimeout(()=>setShowBusca(false),150)}
                placeholder="Buscar obra ou cliente..."
                style={{width:"100%",padding:"6px 12px",border:"1px solid var(--border)",borderRadius:20,
                  background:"var(--cinza-lt)",fontSize:13,outline:"none",boxSizing:"border-box",
                  color:"var(--text)"}}
              />
              {showBusca && resultadosBusca.length > 0 && (
                <div style={{position:"absolute",top:"calc(100% + 4px)",left:0,right:0,zIndex:400,
                  background:"var(--bg-card)",border:"1px solid var(--border)",borderRadius:10,
                  boxShadow:"0 8px 24px rgba(0,0,0,.12)",overflow:"hidden"}}>
                  {resultadosBusca.map(o=>(
                    <div key={o.id} onMouseDown={()=>{setObraAtual(o);setBusca("");navigate("/obras");}}
                      style={{padding:"10px 14px",cursor:"pointer",borderBottom:"1px solid var(--border)",
                        transition:"background .1s"}}
                      onMouseEnter={e=>e.currentTarget.style.background="var(--cinza-lt)"}
                      onMouseLeave={e=>e.currentTarget.style.background=""}>
                      <div style={{fontWeight:600,fontSize:13}}>{o.nome}</div>
                      <div style={{fontSize:11,color:"var(--cinza-med)"}}>{o.cliente} · {o.status}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{display:"flex",alignItems:"center",gap:8,marginLeft:"auto"}}>
            {/* Indicador de conexão */}
            {!isOnline && (
              <div style={{display:"flex",alignItems:"center",gap:5,background:"var(--vermelho-lt)",border:"1px solid var(--vermelho)",borderRadius:8,padding:"4px 10px",fontSize:11,fontWeight:700,color:"var(--vermelho)"}}>
                <span className="emo">📵</span> Sem conexão
              </div>
            )}
            {filaOffline.pendentes>0 && (
              <div style={{display:"flex",alignItems:"center",gap:4}}>
                <button onClick={filaOffline.tentarSincronizar} disabled={filaOffline.sincronizando || !isOnline}
                  title="Há dados salvos no dispositivo aguardando conexão para sincronizar. Clique para tentar agora."
                  style={{display:"flex",alignItems:"center",gap:6,background:"#FDF2D9",border:"1px solid rgba(184,145,10,.3)",
                    borderRadius:8,padding:"5px 10px",fontSize:11,fontWeight:700,color:"#7A5400",cursor:"pointer"}}>
                  {filaOffline.sincronizando ? "🔄 Sincronizando..." : `📡 ${filaOffline.pendentes} pendente(s) — sincronizar`}
                </button>
                <button
                  onClick={()=>{ if(window.confirm("Descartar os itens pendentes da fila offline? Eles não serão enviados.")) filaOffline.descartar(); }}
                  title="Descartar itens pendentes"
                  style={{background:"none",border:"1px solid rgba(184,145,10,.3)",borderRadius:8,padding:"5px 8px",fontSize:11,fontWeight:700,color:"#7A5400",cursor:"pointer"}}>
                  ✕
                </button>
              </div>
            )}
            {isAdmUser && (
              <button onClick={()=>setMobileView(v=>!v)} title={mobileView?"Sair da visão mobile":"Visão mobile (simula celular)"}
                style={{background: mobileView?"var(--afine-blue,#185FA5)":"none", color: mobileView?"#fff":"inherit",
                  border: mobileView?"none":"none", cursor:"pointer", fontSize:18, padding:"5px 7px", lineHeight:1,
                  borderRadius:8, transition:"background .15s", fontWeight:mobileView?700:"normal"}}>
                📱
              </button>
            )}
            <button onClick={toggleTheme} title={darkMode?"Modo claro":"Modo escuro"}
              style={{background:"none",border:"none",cursor:"pointer",fontSize:18,padding:"5px",lineHeight:1,borderRadius:8,transition:"background .15s"}}
              onMouseEnter={e=>e.currentTarget.style.background="var(--n-200)"}
              onMouseLeave={e=>e.currentTarget.style.background="none"}>
              <span className="emoji-topo">{darkMode?"☀️":"🌙"}</span>
              <svg className="icone-topo" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z"/></svg>
            </button>
            <button onClick={()=>setShowNotifs(!showNotifs)}
              style={{position:"relative",background:"none",border:"none",cursor:"pointer",fontSize:20,padding:"4px",lineHeight:1}}>
              <span className="emoji-topo">🔔</span>
              <svg className="icone-topo" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/></svg>
              {naoLidas>0&&(
                <span style={{position:"absolute",top:-2,right:-2,background:"var(--vermelho)",color:"#fff",fontSize:9,fontWeight:700,
                  width:16,height:16,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center"}}>
                  {naoLidas>9?"9+":naoLidas}
                </span>
              )}
            </button>
          </div>
        </div>

        {showNotifs&&(
          <>
            <NotificacoesPanel notifs={notifs} naoLidas={naoLidas} marcarLida={marcarLida}
              marcarTodasLidas={marcarTodasLidas} onClose={()=>setShowNotifs(false)}/>
            <div onClick={()=>setShowNotifs(false)} style={{position:"fixed",inset:0,zIndex:299}}/>
          </>
        )}

        <div className="page">
          <React.Suspense fallback={<div className="spinner"/>}>
          <Routes>
            <Route path="/"                   element={isCampoUser ? <Navigate to="/manutencao" replace/> : <PainelGerencial/>}/>
            <Route path="/painel"             element={<Navigate to="/" replace/>}/>
            <Route path="/painel-manutencao"     element={<PainelManutencao/>}/>
            <Route path="/importacao-salesforce" element={<ImportacaoSalesforce/>}/>
            <Route path="/robo"               element={<PainelRobo/>}/>
            <Route path="/programar"          element={<ProgramarDia/>}/>
            <Route path="/calendario"         element={<Calendario/>}/>
            <Route path="/comercial"          element={<Comercial subpagina="funil"/>}/>
            <Route path="/comercial/clientes" element={<Comercial subpagina="clientes"/>}/>
            <Route path="/obras"              element={<Obras           onObraSelect={setObraAtual}/>}/>
            <Route path="/emergencial"        element={<Emergencial/>}/>
            <Route path="/manutencao"         element={<Manutencao      obraAtual={obraAtual?.id}/>}/>
            <Route path="/ocorrencias"        element={<Navigate to="/obras" replace/>}/>
            <Route path="/gerenciamento"      element={<Gerenciamento/>}/>
            <Route path="/equipe"             element={isCampoUser ? <Navigate to="/manutencao" replace/> : <Equipe obraAtual={obraAtual?.id}/>}/>
            <Route path="/funcionarios"       element={<Funcionarios/>}/>
            <Route path="/fornecedores"       element={<Fornecedores/>}/>
            <Route path="/compras"            element={<Compras/>}/>
            <Route path="/financeiro"         element={<FinanceiroUnificado/>}/>
            <Route path="/despesas"           element={<Despesas/>}/>
            <Route path="/dre"                element={<Navigate to="/financeiro?tab=dre" replace/>}/>
            <Route path="/materiais"          element={<MateriaisGlobal/>}/>
            <Route path="/ferramentas"        element={<Ferramentas/>}/>
            <Route path="/checklist-templates"    element={<ChecklistTemplates/>}/>
            <Route path="/ponto"             element={<PontoEletronico/>}/>
            <Route path="/rastreamento"       element={<Rastreamento/>}/>
            <Route path="/garantias"         element={<Garantias/>}/>
            <Route path="/bi"               element={<BITendencias/>}/>
            <Route path="/analistas"         element={<AnalistasContatos/>}/>
            <Route path="/audit-log"        element={<AuditLog/>}/>
            <Route path="/seed"               element={<SeedPage/>}/>
            <Route path="*"                   element={<NotFound/>}/>
          </Routes>
          </React.Suspense>
        </div>
      </div>

      {sideOpen&&<div onClick={()=>setSideOpen(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:99}}/>}
    </div>
  );
}

function AppRoot() {
  const { currentUser } = useAuth();
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/acompanhar/:codigo" element={<React.Suspense fallback={<div className="spinner"/>}><Acompanhar/></React.Suspense>}/>
          <Route path="/login" element={currentUser?<Navigate to="/" replace/>:<Login/>}/>
          <Route path="/*" element={
            <Protected>
              <AgendaProvider>
                <AppShell/>
                <AvisoFotos/>
                <PonteRobo/>
              </AgendaProvider>
            </Protected>
          }/>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}
export default AppRoot;
