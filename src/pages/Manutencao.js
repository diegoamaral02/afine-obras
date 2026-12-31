// src/pages/Manutencao.js — v2: sub-abas, alocação de campo, rastreio de criador, demandas filtradas
import JuntarDemandas from "../components/JuntarDemandas";
import SemOrcamento from "../components/SemOrcamento";
import { veioDoSales, podeDestravar, campoTravado, semCamposDoSales, aprovacaoOk } from "../utils/travaSalesforce";
import Observacoes, { ListaObservacoes } from "../components/Observacoes";
import { osAssinada } from "../utils/osAssinada";
import TemposDoProcesso, { AbasTempos } from "../components/TemposDoProcesso";
import Preventivas from "../components/Preventivas";
import { semEmoji } from "../utils/semEmoji";
import { STATUS_MANUTENCAO, STATUS_ABERTOS, rotuloStatus } from "../constants/manutencao";
import { buscarCEP, geocodificar } from "../utils/cep";
import React, { useEffect, useState, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import { collection, onSnapshot, query, where, doc, getDoc, getDocs, limit, updateDoc } from "firebase/firestore";
import { lancarReceber } from "../utils/receber";
import { db } from "../firebase";
import { statusBadge, fmtDate, initials } from "../utils/helpers";
import { useAuth } from "../contexts/AuthContext";
import { clientesDoModulo, apareceEm, ehDoCliente, usaSalesforce } from "../utils/clientesModulo";
import AvisoProgramacao from "../components/AvisoProgramacao";
import Modal from "../components/Modal";
import DevolucaoMaterial from "../components/DevolucaoMaterial";
import AvisoRobo from "../components/AvisoRobo";
import MenuPassos from "../components/MenuPassos";
import FotoDocumento from "../components/FotoDocumento";
import IconeCampo from "../components/IconeCampo";
import DemandasProximas from "../components/DemandasProximas";
import PhotoUploader from "../components/PhotoUploader";
import { ambientesOk, textoPendencias, resumoAmbientes } from "../components/PlantaAmbientes";
import OSDigital from "../components/OSDigital";
import CustosDemanda from "../components/CustosDemanda";
import CustosMaoDeObra from "../components/CustosMaoDeObra";
import { exportarOSParaPDF, exportarTermoChavesParaPDF } from "../utils/exportPDF";
import TermoChaves from "../components/TermoChaves";
import { enviarNotificacao, NOTIF } from "../hooks/useNotificacoes";
import HistoricoAlteracoes from "../components/HistoricoAlteracoes";
import { useToast } from "../hooks/useToast";
import { exportarExcel, BtnExcel } from "../utils/exportExcel";
import FiltroAvancado, { dentroPeriodo } from "../components/FiltroAvancado";
import { isGestorOuAdm, isCampo as isCampoHelper } from "../constants/departamentos";
import { valorServicoSugerido } from "../utils/compararImportacao";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { SITUACOES, passaSituacao, passaAlerta, passaAprovacao, temAlerta, alternar } from "../utils/filtroStatus";
import { ETAPAS, prazoPrioridade, diasAte, textoPrazo, noFunil } from "../utils/prioridades";
import { marcado } from "../utils/cpaCpc";
import { SEM_FISCAL, ACOES, chaveFiscal, acaoDoFiscal } from "../components/ResumoFiscal";
import { getDepartamentoEfetivo } from "../constants/departamentos";
import { addComAuditoria, updateComAuditoria } from "../services/auditoria";
import { salvarComFallbackOffline } from "../utils/offlineQueue";
import { registrarExecutorOffline } from "../hooks/useFilaOffline";


registrarExecutorOffline("manutencao:update", async ({ id, payload, uid, nome }) => {
  await updateComAuditoria("manutencoes", id, payload, uid, nome);
});
registrarExecutorOffline("manutencao:create", async ({ payload, uid, nome }) => {
  await addComAuditoria("manutencoes", payload, uid, nome);
});

const CHECKLIST_ITENS = [
  "Elétrica — tomadas e interruptores","Elétrica — quadro de distribuição","Elétrica — iluminação",
  "Hidráulica — torneiras e metais","Hidráulica — vasos e louças","Hidráulica — tubulação visível",
  "Ar-condicionado — filtros limpos","Ar-condicionado — funcionamento","Cabeamento — pontos de rede",
  "Cabeamento — rack e patch panel","Pintura — paredes e teto","Piso — estado geral",
  "Forro — estado geral","Portas e fechaduras","Controle de acesso","CFTV — câmeras",
  "Sinalização de emergência","Extintores — validade","Limpeza geral",
];
const DESCRITIVOS_PRONTOS = [
  "Substituição de lâmpadas queimadas","Troca de tomadas/interruptores defeituosos",
  "Reparo no quadro elétrico","Manutenção de ar-condicionado — filtros",
  "Reparo de vazamento hidráulico","Substituição de torneiras/metais",
  "Reparo em forro/gesso danificado","Fixação de revestimentos soltos",
  "Reparo em porta/fechadura/dobradiça","Manutenção de cabeamento estruturado",
  "Reparo em câmera CFTV","Substituição de equipamento de acesso",
  "Pintura corretiva","Rejunte e silicone em banheiros","Revisão geral preventiva",
];

// Campo inline para adicionar descritivo personalizado
function NovoDescritivo({ onAdicionar }) {
  const [texto, setTexto] = React.useState("");
  function adicionar() {
    if (!texto.trim()) return;
    onAdicionar(texto.trim());
    setTexto("");
  }
  return (
    <div style={{display:"flex",gap:6,alignItems:"center",marginTop:4}}>
      <input
        type="text"
        value={texto}
        onChange={e=>setTexto(e.target.value)}
        onKeyDown={e=>e.key==="Enter"&&(e.preventDefault(),adicionar())}
        placeholder="+ Adicionar descritivo personalizado..."
        style={{flex:1,padding:"6px 10px",border:"1px dashed #F5C400",borderRadius:7,fontSize:12,background:"#fffbea",outline:"none"}}
      />
      <button
        type="button"
        onClick={adicionar}
        disabled={!texto.trim()}
        style={{
          padding:"6px 14px",border:"none",borderRadius:7,
          background:texto.trim()?"#1A1A1A":"#e0e0e0",
          color:texto.trim()?"#F5C400":"#aaa",
          cursor:texto.trim()?"pointer":"not-allowed",
          fontSize:12,fontWeight:700,whiteSpace:"nowrap",
          transition:"all .15s",
        }}
      >+ Adicionar</button>
    </div>
  );
}

// ── Modal da manutenção ───────────────────────────────────────────────────────
export function ManutencaoModal({ manut, obraId, funcionarios, clientes, criadoPor, onClose, addToast, todasManuts }) {
  const { userProfile, currentUser } = useAuth();
  const isCampo = isCampoHelper(userProfile);
  const isExternoUser = (userProfile?.departamento==="empreiteiro"||userProfile?.departamento==="terceiro"||userProfile?.departamento==="campo"||userProfile?.perfil==="campo");
  const uid     = currentUser?.uid;
  const nomeUser= userProfile?.nome || currentUser?.email || "–";
  const travaSales = veioDoSales(manut) && !podeDestravar(userProfile);
  const travado = campo => travaSales && campoTravado(manut, campo);

  const [passo, setPasso] = useState(isCampo ? 3 : 1); // campo começa em Materiais (Custos ocultado)
  const [noMenu, setNoMenu] = useState(isCampo);        // campo entra pelos botões grandes

  const [form, setForm] = useState({
    titulo:       manut?.titulo       || "",
    cliente:      manut?.cliente      || "",
    clienteNome:  manut?.clienteNome  || "",
    clienteId:    manut?.clienteId    || "",
    agencia:      manut?.agencia      || "",
    agenciaId:    manut?.agenciaId    || "",
    tipo:         manut?.tipo         || "corretiva",
    prioridade:   manut?.prioridade   || "normal",
    numeroOT:     manut?.numeroOT     || manut?.numeroCaso || "",
    semOT:        manut?.semOT        || false,
    // Responsável / Fiscal da demanda (acompanhamento)
    responsavelId:   manut?.responsavelId   || "",
    responsavelNome: manut?.responsavelNome || "",
    dataVistoria:    manut?.dataVistoria    || "",
    // Alocação de campo (quem executa)
    alocadoIds:   manut?.alocadoIds   || (manut?.alocadoId ? [manut.alocadoId] : []),
    alocadoNomes: manut?.alocadoNomes || (manut?.alocadoNome ? [manut.alocadoNome] : []),
    // Endereço (logradouro aceita tanto 'logradouro' quanto 'endereco' do import)
    cep:          manut?.cep          || "",
    logradouro:   manut?.logradouro   || manut?.endereco || "",
    numero:       manut?.numero       || "",
    bairro:       manut?.bairro       || "",
    cidade:       manut?.cidade       || "",
    uf:           manut?.uf           || "",
    // Datas
    dataAbertura: manut?.dataAbertura || hojeBrasilia(),
    dataPrevista: manut?.dataPrevista || "",
    dataConclusao:manut?.dataConclusao|| "",
    status:       manut?.status       || "ABERTA",
    garantia:     manut?.garantia     || "NÃO",
    vencGarantia: manut?.vencGarantia || "",
    descProntas:  manut?.descProntas  || [],
    descExtras:   manut?.descExtras   || [],
    descExtra:    manut?.descExtra    || manut?.descricao || "",
    obs:          manut?.obs          || "",
    camposCustom: manut?.camposCustom || {},
    // Termo de Entrega de Chaves — disponível para qualquer tipo de manutenção
    termoChaves: manut?.termoChaves || {
      temChaveDevolver: "", quantidadeChaves: "", nomeRecebeu: "", cpf: "", rg: "", assinatura: "", dataDocumento: "",
    },
    materiais:    manut?.materiais    || [],
    termoFotos:      manut?.termoFotos      || [],
    assinaturaFotos: manut?.assinaturaFotos || [],
    semMaterial:       manut?.semMaterial       || false,
    motivoSemMaterial: manut?.motivoSemMaterial || "",
    valorServico:     valorServicoSugerido(manut?.statusAprovacao, manut?.valorOrcamento, manut?.valorServico, manut?.valorOrcamento),
    inicioExecucao:   manut?.inicioExecucao   || "",
    fimExecucao:      manut?.fimExecucao      || "",
    // Financeiro
    orcamentoEnviado: manut?.orcamentoEnviado || "NÃO",
    valorOrcamento:   manut?.valorOrcamento   || "",
    dataOrcamento:    manut?.dataOrcamento    || "",
    relatorioEnviado: manut?.relatorioEnviado || "NÃO",
  });
  const [impostoPercent, setImpostoPercent] = useState(manut?.impostoPercent || "");
  const [custoMaoDeObra, setCustoMaoDeObra] = useState(0);
  const [checklist,   setChecklist]   = useState(manut?.checklist || {});
  const [fotos,       setFotos]       = useState(manut?.fotos || []);
  const [osDigital,   setOsDigital]   = useState(manut?.osDigital || null);
  const [showOS,      setShowOS]      = useState(false);
  const [buscandoCEP, setBuscandoCEP] = useState(false);
  const [saving,      setSaving]      = useState(false);
  const [matNome,     setMatNome]     = useState("");
  const [matQtd,      setMatQtd]      = useState("");
  const [matUn,       setMatUn]       = useState("un");
  const [templateInfo, setTemplateInfo] = useState(null); // { tipoServico, itens }
  const [termoChavesModelo, setTermoChavesModelo] = useState("afine"); // "afine" | "bradesco"
  const [despesasManut, setDespesasManut] = useState([]);

  // Auto-preenche endereço da agência cadastrada quando form carrega sem endereço
  useEffect(()=>{
    if (!form.agenciaId || form.logradouro) return; // já tem endereço, não sobrescreve
    const cli = clientes.find(c => c.id === form.clienteId);
    const ag  = (cli?.agencias || []).find(a => a.id === form.agenciaId);
    if (ag && ag.endereco) {
      setForm(p => ({
        ...p,
        logradouro: ag.endereco || p.logradouro,
        numero:     ag.numero   || p.numero,
        cep:        ag.cep      || p.cep,
        bairro:     ag.bairro   || p.bairro,
        cidade:     ag.cidade   || p.cidade,
        uf:         ag.uf       || p.uf,
      }));
    }
  // eslint-disable-next-line
  }, [clientes, form.agenciaId]);

  // Busca despesas vinculadas a esta manutenção
  useEffect(()=>{
    if(!manut?.id) return;
    const q = query(collection(db,"despesas"), where("obraId","==",manut.id));
    const unsub = onSnapshot(q, snap=>{
      setDespesasManut(snap.docs.map(d=>({id:d.id,...d.data()})));
    },()=>{});
    return ()=>unsub();
  },[manut?.id]); // eslint-disable-line

  // Busca template de checklist quando form.tipo muda
  useEffect(()=>{
    if(!form.tipo) { setTemplateInfo(null); return; }
    const tmplId = form.tipo.toLowerCase().replace(/\s+/g,"-");
    getDoc(doc(db,"checklist_templates",tmplId)).then(snap=>{
      if(snap.exists()) setTemplateInfo({ tipoServico: snap.data().tipoServico, itens: snap.data().itens||[] });
      else setTemplateInfo(null);
    }).catch(()=>setTemplateInfo(null));
  },[form.tipo]); // eslint-disable-line

  function set(f,v) { setForm(p=>({...p,[f]:v})); }
  function setCustom(f,v) { setForm(p=>({...p,camposCustom:{...p.camposCustom,[f]:v}})); }
  function setTermoChaves(campo,v) { setForm(p=>({...p, termoChaves:{...p.termoChaves,[campo]:v}})); }
  function toggleDesc(s) { setForm(p=>({...p,descProntas:p.descProntas.includes(s)?p.descProntas.filter(x=>x!==s):[...p.descProntas,s]})); }
  function toggleCheck(item) { setChecklist(p=>({...p,[item]:!p[item]})); }

  function handleFunc(field, idField, e) {
    const id=e.target.value;
    const f=funcionarios.find(x=>x.id===id||x.uid===id);
    set(field,f?.nome||""); set(idField,id);
  }

  async function handleCEP(cep) {
    set("cep",cep);
    if (cep.replace(/\D/g,"").length===8) {
      setBuscandoCEP(true);
      const d=await buscarCEP(cep);
      if(d){set("logradouro",d.logradouro||"");set("bairro",d.bairro||"");set("cidade",d.cidade||"");set("uf",d.uf||"");}
      setBuscandoCEP(false);
    }
  }

  function enderecoCompleto() {
    if(!form.logradouro) return "";
    return `${form.logradouro}, ${form.numero}${form.bairro?` — ${form.bairro}`:""}${form.cidade?`, ${form.cidade}`:""}${form.uf?`/${form.uf}`:""}`;
  }

  function abrirNavegacao() {
    const enc=encodeURIComponent(enderecoCompleto());
    if(!enc){alert("Preencha o endereço.");return;}
    const isMobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if(isMobile&&/iPhone|iPad|iPod/i.test(navigator.userAgent)) window.open(`maps://maps.apple.com/?q=${enc}`);
    else window.open(`https://www.google.com/maps/search/?api=1&query=${enc}`,"_blank");
  }

  async function adicionarMaterial() {
    if(!matNome.trim()||!matQtd){alert("Informe nome e quantidade.");return;}
    const qtd = Number(matQtd);
    setForm(p=>({...p,materiais:[...p.materiais,{nome:matNome,qtd,un:matUn}]}));
    // Cria cotação automática em Compras
    try {
      await addComAuditoria("compras", {
        titulo:       `${matNome} — ${form.titulo || "Manutenção"}`,
        demandaTipo:  "manutencao",
        demandaId:    manut?.id || null,
        demandaNome:  form.titulo || manut?.titulo || "",
        urgencia:     "normal",
        obs:          "Gerado automaticamente a partir de material utilizado na manutenção.",
        itens:        [{ nome: matNome, qtd, un: matUn }],
        status:       "COTAÇÃO",
        autorNome:    nomeUser,
        autorId:      uid || null,
        atorSolicitacao: nomeUser,
        solicitadoEm: new Date().toISOString(),
        updatedAt:    new Date().toISOString(),
      }, uid, nomeUser);
    } catch(e) { /* silencioso — não bloqueia */ }
    setMatNome("");setMatQtd("");
  }

  const isItau = form.cliente?.toLowerCase().includes("itaú")||form.cliente?.toLowerCase().includes("itau")
    || form.clienteNome?.toLowerCase().includes("itaú")||form.clienteNome?.toLowerCase().includes("itau");
  const otOk   = !isItau||form.semOT||form.numeroOT.trim();
  const fotosOk = ambientesOk(fotos);
  const osOk    = osAssinada(osDigital, form.assinaturaFotos);
  const endOk   = form.logradouro&&form.numero&&form.cep;
  const matOk   = isCampo || form.materiais.length>0 || (form.semMaterial && form.motivoSemMaterial?.trim());
  const aprovOk = !manut?.id || aprovacaoOk(manut);
  const podeConcluir = fotosOk&&osOk&&otOk&&matOk&&aprovOk;

  // Itens obrigatórios do template não marcados
  const itensObrigatoriosPendentes = templateInfo
    ? (templateInfo.itens||[]).filter(it=>it.obrigatorio&&!checklist[it.texto])
    : [];
  const checklistObrigatoriosOk = itensObrigatoriosPendentes.length===0;

  function proximoPasso() {
    if(passo===P_FOTOS && !checklistObrigatoriosOk) {
      alert(`Marque todos os itens obrigatórios do checklist antes de avançar:\n${itensObrigatoriosPendentes.map(it=>`• ${it.texto}`).join("\n")}`);
      return;
    }
    setPasso(p=>p+1);
  }

  // opts.status força o status (Terminar); opts.fechar=false guarda sem sair
  async function save(opts={}) {
    const statusFinal = opts.entrega ? "AGUARDANDO VALIDAÇÃO" : opts.status || form.status;
    if(opts.entrega&&!(fotosOk&&osOk&&matOk&&checklistObrigatoriosOk)){alert("Ainda faltam itens do serviço.");return;}
    const fechar = opts.fechar !== false;
    if(!(isCampo&&manut?.id)&&(!form.titulo||!form.cliente)){alert("Título e cliente são obrigatórios.");return;}
    if(statusFinal==="CONCLUÍDA"&&manut?.status!=="CONCLUÍDA"&&!podeConcluir){ // já concluídas continuam editáveis
      const msgs=[];
      if(!fotosOk) msgs.push(`• Fotos: ${textoPendencias(fotos)}`);
      if(!osOk)    msgs.push("• Foto da OS assinada");
      if(!otOk)    msgs.push("• Número da OT ou S/OT");
      if(!aprovOk) msgs.push("• Orçamento aprovado");
      if(!matOk)   msgs.push("• Materiais utilizados (ou justificar ausência)");
      alert("Para concluir:\n"+msgs.join("\n"));return;
    }
    setSaving(true);
    const agora=new Date().toISOString();
    const dataConclusao=statusFinal==="CONCLUÍDA"&&!form.dataConclusao?hojeBrasilia():form.dataConclusao;
    const geo = await geocodificar(form.logradouro, form.numero, form.bairro, form.cidade, form.uf);
    const payload={
      ...form, status:statusFinal, dataConclusao, ...(opts.entrega?{concluidoCampoEm:new Date().toISOString(), concluidoCampoPor:userProfile?.nome||currentUser?.email||""}:{}), checklist, fotos, osDigital:osDigital||null,
      obraId:obraId||null, updatedAt:agora,
      impostoPercent: impostoPercent||"",
      ultimoAtor: nomeUser, ultimoAtorId: uid,
      ...(geo ? { lat: geo.lat, lng: geo.lng } : {}),
    };
    // Se for nova manutenção, grava quem criou
    if(!manut?.id){
      payload.createdAt=agora;
      payload.criadoPorNome=criadoPor?.nome||nomeUser;
      payload.criadoPorId=criadoPor?.uid||uid;
    }
    // Ao concluir, remove da visão do campo automaticamente
    if(statusFinal==="CONCLUÍDA") payload.concluidaEm=agora;
    const gravar = travaSales ? semCamposDoSales(payload, manut, !!(opts.entrega || opts.status)) : payload;
    try {
      const resultado = await salvarComFallbackOffline(
        manut?.id ? "manutencao:update" : "manutencao:create",
        { id: manut?.id, payload: gravar, uid, nome: nomeUser },
        async ({ id, payload, uid, nome }) => {
          if (id) await updateComAuditoria("manutencoes", id, payload, uid, nome);
          else    await addComAuditoria("manutencoes", payload, uid, nome);
        }
      );
      if (resultado.ok) {
        addToast(opts.entrega ? "✓ Enviado para o escritório!" : isCampo ? "✓ Guardado!" : manut?.id ? "✓ Manutenção atualizada!" : "✓ Manutenção criada!");
        // Notifica alocados quando é uma nova manutenção
        if (!manut?.id) {
          (form.alocadoIds||[]).forEach(alocId => {
            if (alocId !== uid) enviarNotificacao(alocId, NOTIF.MANUT_URGENTE(form.titulo||"Nova manutenção"));
          });
        }
        // Notifica responsável quando status muda para CONCLUÍDA
        if (manut?.id && statusFinal==="CONCLUÍDA" && form.responsavelId && form.responsavelId !== uid) {
          enviarNotificacao(form.responsavelId, { titulo:"✅ Manutenção concluída", corpo:`${form.titulo||"Atendimento"} foi finalizado`, tipo:"success", link:"/manutencao" });
        }
        // Notifica fiscal quando manutenção Itaú salva como S/OT
        if (form.semOT) {
          getDocs(query(collection(db,"usuarios"),where("departamento","==","fiscal")))
            .then(snap => snap.docs.forEach(d => enviarNotificacao(d.id, NOTIF.SEM_OT(form.titulo||"Manutenção")).catch(()=>{})))
            .catch(()=>{});
        }
        // Concluída com orçamento aprovado: cria a conta a receber (ou atualiza o valor em aberto)
        if (statusFinal === "CONCLUÍDA" && manut?.id) {
          try {
            const r = await lancarReceber(manut.status !== "CONCLUÍDA" || manut.statusAprovacao !== form.statusAprovacao ? [manut.id] : [], [manut.id]);
            if (r.criadas) addToast("✓ Conta a receber criada no Financeiro.");
            else if (r.atualizadas) addToast("✓ Conta a receber atualizada no Financeiro.");
          } catch(e) {
            addToast("Aviso: erro ao sincronizar Financeiro: " + e.message, "warning");
          }
        }
        if (fechar) onClose(); else setSaving(false);
      } else if (resultado.enfileirado) {
        addToast("📡 Sem conexão — salvo no dispositivo. Será enviado automaticamente quando a internet voltar.", "warning");
        if (fechar) onClose(); else setSaving(false);
      } else if (resultado.erroOriginal) {
        const code = resultado.erroOriginal?.code || "";
        if (code === "permission-denied" || code === "unauthenticated") {
          addToast("Sem permissão para salvar. Faça login novamente.", "error");
        } else {
          addToast("Erro ao salvar: " + (resultado.erroOriginal?.message || "tente novamente."), "error");
        }
      }
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  const PASSOS = isCampo
    ? ["Materiais","Fotos & Checklist","Termo de Chaves","OS Digital"]
    : ["Dados","Financeiro",...(!isExternoUser?["Custos"]:[]),"Materiais","Fotos & Checklist","Termo de Chaves","OS Digital"];
  const PASSO_BASE = isCampo ? 3 : 1;
  const passoVisual = passo - PASSO_BASE + 1;
  const totalPassos = PASSOS.length;
  const P_FIN    = !isCampo ? (PASSO_BASE + PASSOS.indexOf("Financeiro")) : -1;
  const P_CUSTOS = (!isCampo && !isExternoUser) ? (PASSO_BASE + PASSOS.indexOf("Custos")) : -1;
  const P_MAT    = PASSO_BASE + PASSOS.indexOf("Materiais");
  const P_FOTOS  = PASSO_BASE + PASSOS.indexOf("Fotos & Checklist");
  const P_TERMO  = PASSO_BASE + PASSOS.indexOf("Termo de Chaves");
  const P_OS     = PASSO_BASE + PASSOS.indexOf("OS Digital");

  const chavesOk = form.termoFotos.length>0 || form.termoChaves.temChaveDevolver==="nao" || !!form.termoChaves.assinatura;
  const abrirPasso = p => { setPasso(p); setNoMenu(false); };
  const passosCampo = [
    {id:"fotos", nome:"Fotos",      icone:"camera",   ok:fotosOk&&checklistObrigatoriosOk, info:resumoAmbientes(fotos), abrir:()=>abrirPasso(P_FOTOS)},
    {id:"chaves",nome:"Termo de entrega", icone:"nota",   ok:chavesOk, abrir:()=>abrirPasso(P_TERMO)},
    {id:"os",    nome:"Assinatura", icone:"caneta",   ok:osOk,     abrir:()=>abrirPasso(P_OS)},
  ];

  return (
    <Modal title={isCampo?(form.agencia||form.cliente||"Serviço"):manut?.id?"Editar manutenção":"Nova manutenção"} onClose={isCampo?()=>save():onClose}
      footer={isCampo ? (
        noMenu
          ? <button type="button" className="campo-btn" onClick={()=>save()} disabled={saving}><IconeCampo nome="volta"/> {saving?"Guardando...":"Guardar e sair"}</button>
          : <button type="button" className="campo-btn azul" onClick={()=>{setNoMenu(true);save({fechar:false});}} disabled={saving}><IconeCampo nome="certo"/> Pronto</button>
      ) : (
        <>
          <button className="btn" onClick={onClose}>Fechar</button>
          {passo>PASSO_BASE&&<button className="btn" onClick={()=>setPasso(p=>p-1)}>← Anterior</button>}
          {passo<(PASSO_BASE+totalPassos-1)&&
            <button className="btn" onClick={proximoPasso}>Próximo →</button>
          }
          <button className="btn btn-primary" onClick={save} disabled={saving}>{saving?"Salvando...":"💾 Salvar"}</button>
        </>
      )}>
      <AvisoProgramacao d={manut} />

      {isCampo && noMenu && (
        <MenuPassos local={form.titulo} endereco={enderecoCompleto()} onIr={abrirNavegacao}
          passos={passosCampo} podeTerminar={fotosOk&&osOk&&matOk&&checklistObrigatoriosOk&&!saving}
          onTerminar={()=>save({entrega:true})}/>
      )}

      {/* Stepper */}
      {!isCampo && <div className="etapas" style={{display:"flex",gap:3,marginBottom:16}}>
        {PASSOS.map((label,i)=>(
          <div key={i} onClick={()=>setPasso(PASSO_BASE+i)} className={passoVisual===i+1?"atual":passoVisual>i+1?"feita":""} style={{flex:1,padding:"5px 4px",textAlign:"center",fontSize:10,fontWeight:500,borderRadius:6,cursor:"pointer",
              background:passoVisual===i+1?"#1A1A1A":passoVisual>i+1?"var(--verde-lt)":"var(--cinza-lt)",
              color:passoVisual===i+1?"#F5C800":passoVisual>i+1?"var(--verde)":"#7A7A7A"}}>
            {passoVisual>i+1?"✓ ":""}{label}
          </div>
        ))}
      </div>}

      {/* ── PASSO 1 — DADOS ─────────────────────────────── */}
      {passo===1 && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {travaSales && <div className="alert alert-warning" style={{fontSize:12}}>Demanda do Salesforce: os dados que vêm de lá (inclusive o status) só mudam no Salesforce. A conclusão é feita pelo botão "Concluir manutenção".</div>}
          <div className="form-grid">
            <div className="form-group span-2"><label className="required">Título</label>
              <input value={form.titulo} disabled={travado("titulo")} onChange={e=>set("titulo",e.target.value)}/></div>
            <div className="form-group"><label className="required">Cliente</label>
              <select value={form.clienteId} disabled={travado("clienteId")} onChange={e=>{
                const id=e.target.value;
                const c=(clientes||[]).find(x=>x.id===id);
                set("clienteId",id);
                set("cliente",c?.razaoSocial||"");
                set("agenciaId",""); set("agencia","");
              }}>
                <option value="">Selecione o cliente...</option>
                {clientesDoModulo((clientes||[]),"manutencao").concat((clientes||[]).filter(c=>c.id===form.clienteId&&!apareceEm(c,"manutencao"))).map(c=><option key={c.id} value={c.id}>{c.razaoSocial}</option>)}
              </select>
              {!form.clienteId && (
                <input value={form.cliente} disabled={travado("cliente")} onChange={e=>set("cliente",e.target.value)} placeholder="Ou digite (cliente não cadastrado)" style={{marginTop:6}}/>
              )}
            </div>
            <div className="form-group"><label><span className="emo">🏢</span> Agência / Loja / Filial</label>
              {(() => {
                const clienteSel = (clientes||[]).find(c=>c.id===form.clienteId);
                const agencias = clienteSel?.agencias||[];
                if (agencias.length>0) {
                  const aSel = agencias.find(x=>x.id===form.agenciaId);
                  return (
                    <>
                      <select value={form.agenciaId} disabled={travado("agencia")} onChange={e=>{
                        const id=e.target.value;
                        const a=agencias.find(x=>x.id===id);
                        set("agenciaId",id);
                        set("agencia",a?.nome||"");
                        // Auto-preenche o título: "AG-{numero} · {Cidade}"
                        if (a) {
                          const num = a.agenciaFilial ? `AG-${a.agenciaFilial}` : a.nome;
                          const sufixo = a.cidade ? ` · ${a.cidade}` : "";
                          set("titulo", `${num}${sufixo}`);
                          // Auto-preenche o endereço a partir da agência (ANEXO3)
                          set("cep", a.cep||""); set("logradouro", a.endereco||""); set("numero", a.numero||"");
                          set("bairro", a.bairro||""); set("cidade", a.cidade||""); set("uf", a.uf||"");
                        }
                      }}>
                        <option value="">Selecione...</option>
                        {agencias.map(a=><option key={a.id} value={a.id}>{a.nome}{a.cidade?` — ${a.cidade}`:""}</option>)}
                      </select>
                      {aSel?.endereco && (
                        <button type="button" onClick={()=>{
                          const enc=encodeURIComponent(`${aSel.endereco}, ${aSel.numero||""} ${aSel.cidade||""} ${aSel.uf||""}`);
                          window.open(`https://www.google.com/maps/search/?api=1&query=${enc}`,"_blank");
                        }} style={{fontSize:11,color:"#185FA5",background:"none",border:"none",cursor:"pointer",padding:0,marginTop:4}}>
                          <span className="emo">🗺️</span> {aSel.endereco}{aSel.numero?`, ${aSel.numero}`:""} — abrir navegação
                        </button>
                      )}
                    </>
                  );
                }
                return <input value={form.agencia} disabled={travado("agencia")} onChange={e=>set("agencia",e.target.value)} placeholder={form.clienteId?"Cliente sem agências cadastradas — digite aqui":"Selecione um cliente primeiro"}/>;
              })()}
            </div>
            <div className="form-group"><label>Tipo</label>
              <select value={form.tipo} onChange={e=>set("tipo",e.target.value)}>
                {["corretiva","preventiva","emergencial"].map(t=><option key={t}>{t}</option>)}
              </select></div>
            <div className="form-group"><label>Prioridade</label>
              <select value={form.prioridade} disabled={travado("prioridade")} onChange={e=>set("prioridade",e.target.value)}>
                {["baixa","normal","alta","urgente"].map(t=><option key={t}>{t}</option>)}
              </select></div>
            <div className="form-group"><label>Status</label>
              <select value={form.status} disabled={travaSales} onChange={e=>set("status",e.target.value)}
                style={{background:form.status==="CONCLUÍDA"?"var(--verde-lt)":form.status==="ABERTA"?"var(--afine-yellow-lt)":""}}>
                {STATUS_MANUTENCAO.map(s=><option key={s} value={s}>{rotuloStatus(s)}</option>)}
              </select></div>
          </div>

          {/* Responsável / Fiscal — acompanha a demanda */}
          <div style={{background:"rgba(24,95,165,.06)",borderRadius:8,padding:12,border:"1px solid rgba(24,95,165,.2)"}}>
            <div style={{fontSize:12,fontWeight:700,color:"#185FA5",marginBottom:8}}><span className="emo">👤</span> Responsável (fiscal) pela demanda</div>
            <div style={{fontSize:11,color:"#185FA5",marginBottom:10}}>
              Quem acompanha e responde por esta manutenção perante o cliente. Diferente de quem executa em campo.
            </div>
            <select value={form.responsavelId} onChange={e=>handleFunc("responsavelNome","responsavelId",e)}
              style={{width:"100%",padding:"8px 12px",borderRadius:6,border:"1px solid var(--border)",fontSize:13}}>
              <option value="">Sem responsável definido</option>
              {funcionarios.filter(f=>{
                if(f.status&&f.status!=="ATIVO") return false;
                const dep = f.departamento||f.perfil||"";
                return ["fiscal","gestao","gestor","adm"].includes(dep)||f.adm===true;
              }).map(f=>(
                <option key={f.id} value={f.id}>{f.nome} — {f.funcao||f.departamento||"campo"}</option>
              ))}
            </select>
            {form.responsavelNome&&(
              <div style={{marginTop:6,fontSize:12,color:"#185FA5",fontWeight:600}}>
                ✓ Responsável: {form.responsavelNome}
              </div>
            )}
            <div className="form-group" style={{marginTop:10,marginBottom:0}}>
              <label>Data da vistoria</label>
              <input type="date" value={form.dataVistoria} onChange={e=>set("dataVistoria",e.target.value)}/>
            </div>
          </div>

          {/* Alocação de funcionário de campo */}
          <div style={{background:"var(--afine-yellow-lt)",borderRadius:8,padding:12,border:"1px solid rgba(245,200,0,.3)"}}>
            <div style={{fontSize:12,fontWeight:700,color:"var(--afine-yellow-dk)",marginBottom:8}}><span className="emo">👷</span> Alocar equipe de campo (quem executa)</div>
            <div style={{fontSize:11,color:"#8A6000",marginBottom:10}}>
              Os funcionários selecionados verão esta demanda na aba "Minhas demandas". Ao finalizar, sai automaticamente da visão deles.
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:180,overflowY:"auto",background:"#fff",borderRadius:6,padding:8}}>
              {funcionarios.filter(f=>(f.status==="ATIVO"||!f.status)&&["campo","empreiteiro","terceiro"].includes(f.departamento||f.perfil)).length===0&&<span style={{fontSize:12,color:"#7A7A7A"}}>Nenhum colaborador de campo cadastrado</span>}
              {funcionarios.filter(f=>(f.status==="ATIVO"||!f.status)&&["campo","empreiteiro","terceiro"].includes(f.departamento||f.perfil)).map(f=>{
                const fid = f.id||f.uid;
                const checked = form.alocadoIds.includes(fid);
                return (
                  <label key={fid} style={{display:"flex",alignItems:"center",gap:8,fontSize:13,cursor:"pointer",padding:"4px 8px",borderRadius:6,background:checked?"var(--afine-yellow-lt)":"transparent"}}>
                    <input type="checkbox" checked={checked} onChange={()=>{
                      setForm(p=>{
                        const jaTem = p.alocadoIds.includes(fid);
                        return {
                          ...p,
                          alocadoIds:   jaTem ? p.alocadoIds.filter(id=>id!==fid)       : [...p.alocadoIds, fid],
                          alocadoNomes: jaTem ? p.alocadoNomes.filter(n=>n!==f.nome)    : [...p.alocadoNomes, f.nome],
                        };
                      });
                    }} style={{width:15,height:15}}/>
                    <span style={{flex:1}}>{f.nome}</span>
                    <span style={{fontSize:11,color:"#7A7A7A"}}>{f.funcao||f.departamento||"campo"}</span>
                  </label>
                );
              })}
            </div>
            {form.alocadoNomes.length>0&&(
              <div style={{marginTop:6,fontSize:12,color:"var(--afine-yellow-dk)",fontWeight:600}}>
                ✓ Executa em campo: {(form.alocadoNomes||[]).join(", ")}
              </div>
            )}
          </div>

          {/* OT Itaú */}
          {isItau && (
            <div style={{background:"#FFF2CC",border:"1px solid #F0C040",borderRadius:8,padding:12}}>
              <div style={{fontSize:12,fontWeight:600,color:"#854F0B",marginBottom:8}}>⚠️ ITAÚ — Número da OT obrigatório</div>
              <div className="form-grid">
                <div className="form-group"><label className="required">Número da OT</label>
                  <input value={form.numeroOT} onChange={e=>set("numeroOT",e.target.value)} placeholder="OT-2025-00123" disabled={form.semOT||travado("numeroOT")} style={{opacity:form.semOT?.4:1}}/></div>
                <label style={{display:"flex",alignItems:"center",gap:8,cursor:"pointer",marginTop:20,fontSize:13}}>
                  <input type="checkbox" disabled={travado("semOT")} checked={form.semOT} onChange={e=>{set("semOT",e.target.checked);if(e.target.checked)set("numeroOT","S/OT");}} style={{width:16,height:16}}/>
                  S/OT (sem número ainda)
                </label>
              </div>
            </div>
          )}

          {/* Campos custom */}
          {!isItau&&form.cliente&&(
            <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:12}}>
              <div style={{fontSize:12,fontWeight:600,marginBottom:8}}>Campos específicos — {form.cliente}</div>
              <div className="form-grid">
                <div className="form-group"><label>Protocolo / Nº documento</label><input value={form.camposCustom?.protocolo||""} onChange={e=>setCustom("protocolo",e.target.value)} placeholder="Ex: PROT-2024-00123"/></div>
                <div className="form-group"><label>Centro de custo</label><input value={form.camposCustom?.centroCusto||""} onChange={e=>setCustom("centroCusto",e.target.value)} placeholder="Ex: CC-TI-001 / Facilities"/></div>
              </div>
            </div>
          )}

          {/* Descritivos */}
          <div style={{fontSize:11,fontWeight:700,color:"#185FA5",textTransform:"uppercase",letterSpacing:".06em",marginBottom:4}}>Descritivos do serviço</div>
          <div style={{display:"flex",flexDirection:"column",gap:3,maxHeight:200,overflowY:"auto",border:"1px solid var(--border)",borderRadius:7,padding:"6px 8px",background:"#fafafa"}}>
            {/* Itens prontos */}
            {DESCRITIVOS_PRONTOS.map(d=>(
              <label key={d} style={{display:"flex",alignItems:"center",gap:8,fontSize:12,cursor:"pointer",padding:"4px 8px",borderRadius:5,background:form.descProntas.includes(d)?"rgba(24,95,165,.08)":"transparent"}}>
                <input type="checkbox" checked={form.descProntas.includes(d)} onChange={()=>toggleDesc(d)} style={{width:14,height:14,accentColor:"#185FA5"}}/>
                {d}
              </label>
            ))}
            {/* Itens adicionados pelo usuário */}
            {(form.descExtras||[]).map((d,i)=>(
              <label key={"ex_"+i} style={{display:"flex",alignItems:"center",gap:8,fontSize:12,cursor:"pointer",padding:"4px 8px",borderRadius:5,background:"rgba(245,196,0,.1)"}}>
                <input type="checkbox" checked={form.descProntas.includes(d)} onChange={()=>toggleDesc(d)} style={{width:14,height:14,accentColor:"#185FA5"}}/>
                <span style={{flex:1}}>{d}</span>
                <button type="button" onClick={()=>{
                  const novas = (form.descExtras||[]).filter((_,j)=>j!==i);
                  const prontas = form.descProntas.filter(p=>p!==d);
                  set("descExtras", novas);
                  set("descProntas", prontas);
                }} style={{background:"none",border:"none",cursor:"pointer",color:"#aaa",fontSize:13,padding:0,lineHeight:1}}>✕</button>
              </label>
            ))}
          </div>

          {/* Campo para adicionar descritivo personalizado */}
          <NovoDescritivo onAdicionar={(texto)=>{
            if(!texto.trim()) return;
            const novas = [...(form.descExtras||[]), texto.trim()];
            const prontas = [...form.descProntas, texto.trim()];
            set("descExtras", novas);
            set("descProntas", prontas);
          }}/>

          <div className="form-group"><label>Descrição adicional</label>
            <textarea value={form.descExtra} disabled={travado("descExtra")} onChange={e=>set("descExtra",e.target.value)} rows={2} placeholder="Detalhe o serviço..."/></div>

          {/* Datas */}
          <div className="form-grid">
            <div className="form-group"><label>Abertura</label><input type="date" value={form.dataAbertura} disabled={travado("dataAbertura")} onChange={e=>set("dataAbertura",e.target.value)}/></div>
            <div className="form-group"><label>Previsão</label><input type="date" value={form.dataPrevista} disabled={travado("dataPrevista")} onChange={e=>set("dataPrevista",e.target.value)}/></div>
            <div className="form-group"><label>Conclusão real</label><input type="date" value={form.dataConclusao} onChange={e=>set("dataConclusao",e.target.value)}/></div>
            <div className="form-group"><label>Garantia?</label>
              <select value={form.garantia} onChange={e=>set("garantia",e.target.value)}><option>NÃO</option><option>SIM</option></select>
            </div>
            {form.garantia==="SIM"&&<div className="form-group"><label>Vencimento garantia</label><input type="date" value={form.vencGarantia} onChange={e=>set("vencGarantia",e.target.value)}/></div>}
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Início da execução</label>
              <input type="datetime-local" value={form.inicioExecucao} onChange={e=>set("inicioExecucao",e.target.value)}/>
            </div>
            <div className="form-group">
              <label>Fim da execução</label>
              <input type="datetime-local" value={form.fimExecucao} onChange={e=>set("fimExecucao",e.target.value)}/>
            </div>
          </div>
          <Observacoes colecao="manutencoes" id={manut?.id} locais={form.observacoesLog} onLocais={v=>set("observacoesLog",v)} antiga={form.obs}/>
        </div>
      )}


      {/* ── PASSO FINANCEIRO ──────────────────────────────────── */}
      {passo===P_FIN && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div className="form-grid">
            <div className="form-group"><label>Valor do serviço (R$)</label>
              <input type="number" min="0" step="0.01" value={form.valorServico} onChange={e=>set("valorServico",e.target.value)} placeholder="0,00"/>
            </div>
            <div className="form-group"><label>Orçamento enviado?</label>
              <select value={form.orcamentoEnviado} onChange={e=>set("orcamentoEnviado",e.target.value)}>
                {["NÃO","SIM","PENDENTE"].map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group"><label>Data do orçamento</label>
              <input type="date" value={form.dataOrcamento} onChange={e=>set("dataOrcamento",e.target.value)}/>
            </div>
            <div className="form-group"><label>Relatório enviado?</label>
              <select value={form.relatorioEnviado} onChange={e=>set("relatorioEnviado",e.target.value)}>
                {["NÃO","SIM","PENDENTE"].map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
          </div>
          {form.valorServico && (
            <div style={{background:"var(--afine-yellow-lt)",borderRadius:8,padding:12,fontSize:13}}>
              <span className="emo">🔧</span> Valor do serviço: <strong>R$ {Number(form.valorServico).toLocaleString("pt-BR",{minimumFractionDigits:2})}</strong>
            </div>
          )}
          <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em"}}>Despesas vinculadas a esta manutenção</div>
          {despesasManut.length===0 ? (
            <div style={{fontSize:12,color:"#7A7A7A"}}>Nenhuma despesa lançada com esta manutenção como centro de custo ainda.</div>
          ) : (
            <>
              <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:12,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span style={{fontSize:13,color:"#4A4A4A"}}>Total de {despesasManut.length} despesa(s)</span>
                <strong style={{fontSize:18,color:"var(--vermelho)"}}>
                  R$ {despesasManut.reduce((s,d)=>s+(d.valor||0),0).toLocaleString("pt-BR",{minimumFractionDigits:2})}
                </strong>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Data</th><th>Descrição</th><th>Funcionário</th><th style={{textAlign:"right"}}>Valor</th></tr></thead>
                  <tbody>
                    {despesasManut.sort((a,b)=>(b.data||"").localeCompare(a.data||"")).slice(0,10).map(d=>(
                      <tr key={d.id}>
                        <td style={{fontSize:12}}>{d.data?.split("-").reverse().join("/")}</td>
                        <td style={{fontSize:12}}>{d.descricao}</td>
                        <td style={{fontSize:12}}>{d.funcionarioNome||"–"}</td>
                        <td style={{textAlign:"right",fontWeight:600,fontSize:12}}>R$ {Number(d.valor||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {despesasManut.length>10 && <div style={{fontSize:11,color:"#7A7A7A"}}>+{despesasManut.length-10} despesa(s) — veja todas em Financeiro → Despesas.</div>}
            </>
          )}
        </div>
      )}

      {/* ── PASSO CUSTOS — CUSTOS DA DEMANDA ──────────────────── */}
      {passo===P_CUSTOS && !manut?.id && (
        <div className="alert alert-info" style={{fontSize:13}}>
          <span className="emo">💡</span> Salve a manutenção primeiro para poder registrar custos.
        </div>
      )}
      {passo===P_CUSTOS && manut?.id && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <CustosMaoDeObra
            demandaId={manut.id}
            demandaTipo="manutencao"
            equipeIds={form.alocadoIds||[]}
            funcionarios={funcionarios}
            orcamento={form.valorServico||0}
            impostoPercent={impostoPercent}
            onImpostoChange={v=>setImpostoPercent(v)}
            onCustoMaoDeObraChange={setCustoMaoDeObra}
            execucao={form.inicioExecucao&&form.fimExecucao?{inicio:form.inicioExecucao,fim:form.fimExecucao}:undefined}
          />
          <CustosDemanda
            demandaTipo="manutencao"
            demandaId={manut.id}
            demandaNome={manut.titulo||form.titulo}
            orcamento={form.valorServico||0}
            impostoPercent={impostoPercent}
            custoMaoDeObra={custoMaoDeObra}
          />
        </div>
      )}

      {/* ── PASSO MATERIAIS ─────────────────────────── */}
      {!noMenu && passo===P_MAT && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {isCampo&&(
            <div style={{background:"#1A1A1A",borderRadius:8,padding:12,color:"#fff"}}>
              <div style={{fontWeight:600,fontSize:14,color:"#F5C800"}}>{manut?.titulo}</div>
              <div style={{fontSize:12,color:"rgba(255,255,255,.5)",marginTop:2}}>{manut?.cliente}{manut?.agencia&&` · ${manut.agencia}`}</div>
              {manut?.logradouro&&<button onClick={abrirNavegacao} style={{background:"none",border:"none",color:"#F5C800",cursor:"pointer",fontSize:12,padding:0,marginTop:4}}><span className="emo">🗺️</span> {manut.logradouro}, {manut.numero}</button>}
            </div>
          )}
          <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em"}}>Materiais utilizados <span style={{color:"var(--vermelho)"}}>*</span></div>
          <div style={{display:"flex",gap:6,alignItems:"flex-end"}}>
            <div className="form-group" style={{flex:2}}><label>Material</label><input value={matNome} onChange={e=>setMatNome(e.target.value)} placeholder="Ex: Cabo UTP Cat.6"/></div>
            <div className="form-group" style={{width:80}}><label>Qtd.</label><input type="number" min="0" value={matQtd} onChange={e=>setMatQtd(e.target.value)}/></div>
            <div className="form-group" style={{width:80}}><label>Un.</label>
              <select value={matUn} onChange={e=>setMatUn(e.target.value)}>
                {["un","m","m²","kg","saco","cx","rolo","litro"].map(u=><option key={u}>{u}</option>)}
              </select>
            </div>
            <button className="btn btn-primary btn-sm" onClick={adicionarMaterial} style={{marginBottom:1}}>+ Add</button>
          </div>
          {/* Opção sem materiais */}
          <label style={{display:"flex",alignItems:"flex-start",gap:10,padding:"10px 12px",borderRadius:8,cursor:"pointer",
            background:form.semMaterial?"rgba(245,200,0,.08)":"var(--cinza-lt)",
            border:`1px solid ${form.semMaterial?"var(--afine-yellow-dk)":"var(--border)"}`,transition:".15s"}}>
            <input type="checkbox" checked={!!form.semMaterial} onChange={e=>set("semMaterial",e.target.checked)}
              style={{width:17,height:17,marginTop:1,flexShrink:0}}/>
            <div>
              <div style={{fontSize:13,fontWeight:600,color:form.semMaterial?"var(--afine-yellow-dk)":"#4A4A4A"}}>
                Não foi necessário utilizar materiais
              </div>
              <div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}>
                Marque esta opção e justifique o motivo para liberar a conclusão sem materiais
              </div>
            </div>
          </label>

          {form.semMaterial && (
            <div className="form-group">
              <label className="required" style={{color:"var(--afine-yellow-dk)"}}>
                Justificativa obrigatória — por que não houve uso de materiais?
              </label>
              <textarea
                value={form.motivoSemMaterial}
                onChange={e=>set("motivoSemMaterial",e.target.value)}
                rows={3}
                placeholder="Ex: Serviço de limpeza sem substituição de peças / Regulagem de equipamento existente / Sem necessidade de reposição..."
                style={{borderColor:!form.motivoSemMaterial?.trim()?"var(--afine-yellow-dk)":"var(--verde)"}}
              />
              {form.motivoSemMaterial?.trim() && (
                <span style={{fontSize:11,color:"var(--verde)",fontWeight:600}}>✓ Justificativa registrada</span>
              )}
            </div>
          )}

          {!form.semMaterial && form.materiais.length===0&&<div className="alert alert-warning" style={{fontSize:12}}>Adicione pelo menos 1 material ou marque "Não foi necessário utilizar materiais".</div>}
          {form.materiais.length>0&&(
            <div className="table-wrap"><table><thead><tr><th>Material</th><th>Qtd.</th><th>Un.</th><th></th></tr></thead>
              <tbody>{form.materiais.map((m,i)=>(
                <tr key={i}><td style={{fontWeight:500}}>{m.nome}</td><td>{m.qtd}</td><td>{m.un}</td>
                  <td><button className="btn btn-sm" style={{color:"var(--vermelho)"}} onClick={()=>setForm(p=>({...p,materiais:p.materiais.filter((_,j)=>j!==i)}))}>✕</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}

      {/* ── PASSO FOTOS — FOTOS & CHECKLIST ─────────────────── */}
      {!noMenu && passo===P_FOTOS && (
        <div style={{display:"flex",flexDirection:"column",gap:16}}>
          <PhotoUploader fotos={fotos} registro={manut?.id && `manutencoes/${manut.id}`} onChange={setFotos} storagePath="fotos/manutencoes" planta
            relatorio={isCampo?null:{ colecao:"manutencoes", id:manut?.id, agencia:form.agencia, ot:form.numeroOT, data:form.dataConclusao, responsavel:form.responsavelNome }}/>

          {/* Badge de template carregado */}
          {templateInfo && (
            <div style={{display:"inline-flex",alignItems:"center",gap:6,background:"#E6F1FB",border:"1px solid rgba(12,68,124,.18)",borderRadius:6,padding:"5px 10px",fontSize:11,color:"#0C447C",fontWeight:600,alignSelf:"flex-start"}}>
              <span className="emo">📋</span> Template: {templateInfo.tipoServico}
            </div>
          )}

          {/* Itens obrigatórios pendentes */}
          {!checklistObrigatoriosOk && (
            <div className="alert alert-danger" style={{fontSize:12}}>
              <strong>Itens obrigatórios pendentes:</strong> marque todos antes de avançar.
            </div>
          )}

          {templateInfo ? (
            // Checklist de template
            <>
              <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em"}}>
                Checklist — {templateInfo.tipoServico} ({Object.values(checklist).filter(Boolean).length}/{templateInfo.itens.length})
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:3,maxHeight:240,overflowY:"auto"}}>
                {templateInfo.itens.map(item=>(
                  <label key={item.id||item.texto} style={{display:"flex",alignItems:"center",gap:8,fontSize:12,cursor:"pointer",padding:"5px 8px",borderRadius:5,
                    background:checklist[item.texto]?"var(--verde-lt)":item.obrigatorio?"rgba(189,56,56,.04)":"var(--cinza-lt)",
                    border:`1px solid ${checklist[item.texto]?"rgba(45,106,31,.2)":item.obrigatorio&&!checklist[item.texto]?"rgba(189,56,56,.25)":"var(--border)"}`,transition:".15s"}}>
                    <input type="checkbox" checked={!!checklist[item.texto]} onChange={()=>toggleCheck(item.texto)} style={{width:15,height:15}}/>
                    <span style={{color:checklist[item.texto]?"var(--verde)":"#4A4A4A",flex:1}}>
                      {item.texto}
                      {item.obrigatorio&&<span style={{color:"var(--vermelho)",fontWeight:700,marginLeft:3}}>*</span>}
                    </span>
                    {checklist[item.texto]&&<span style={{marginLeft:"auto",fontSize:14}}>✓</span>}
                  </label>
                ))}
              </div>
              {templateInfo.itens.some(it=>it.obrigatorio) && (
                <div style={{fontSize:11,color:"var(--vermelho)"}}>* Itens obrigatórios devem ser marcados para avançar.</div>
              )}
            </>
          ) : (
            // Checklist genérico (sem template)
            <>
              <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em"}}>
                Checklist de vistoria ({Object.values(checklist).filter(Boolean).length}/{CHECKLIST_ITENS.length})
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:3,maxHeight:240,overflowY:"auto"}}>
                {CHECKLIST_ITENS.map(item=>(
                  <label key={item} style={{display:"flex",alignItems:"center",gap:8,fontSize:12,cursor:"pointer",padding:"5px 8px",borderRadius:5,
                    background:checklist[item]?"var(--verde-lt)":"var(--cinza-lt)",
                    border:`1px solid ${checklist[item]?"rgba(45,106,31,.2)":"var(--border)"}`,transition:".15s"}}>
                    <input type="checkbox" checked={!!checklist[item]} onChange={()=>toggleCheck(item)} style={{width:15,height:15}}/>
                    <span style={{color:checklist[item]?"var(--verde)":"#4A4A4A"}}>{item}</span>
                    {checklist[item]&&<span style={{marginLeft:"auto",fontSize:14}}>✓</span>}
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── PASSO OS DIGITAL ────────────────────────── */}
      {!noMenu && passo===P_OS && (
        <div style={{marginBottom:14}}>
          <FotoDocumento registro={manut?.id && `manutencoes/${manut.id}`} titulo="Foto da OS assinada" pasta={manut?.id||uid} fotos={form.assinaturaFotos||[]} onChange={v=>set("assinaturaFotos",v)}/>
        </div>
      )}
      {!isCampo && passo===P_OS && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {/* Resumo para o técnico */}
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,fontSize:11}}>
            <div style={{textAlign:"center",background:fotosOk?"var(--verde-lt)":"var(--vermelho-lt)",borderRadius:8,padding:8}}>
              <div style={{fontSize:18,marginBottom:2}}>{fotosOk?"✅":"📷"}</div>
              <div style={{fontWeight:600,color:fotosOk?"var(--verde)":"var(--vermelho)"}}>{resumoAmbientes(fotos)}</div>
            </div>
            <div style={{textAlign:"center",background:matOk?"var(--verde-lt)":"var(--vermelho-lt)",borderRadius:8,padding:8}}>
              <div style={{fontSize:18,marginBottom:2}}>{matOk?"✅":"📦"}</div>
              <div style={{fontWeight:600,color:matOk?"var(--verde)":"var(--vermelho)"}}>{form.materiais.length} mater.</div>
            </div>
            <div style={{textAlign:"center",background:osOk?"var(--verde-lt)":"var(--cinza-lt)",borderRadius:8,padding:8}}>
              <div style={{fontSize:18,marginBottom:2}}>{osOk?"✅":"✍️"}</div>
              <div style={{fontWeight:600,color:osOk?"var(--verde)":"#7A7A7A"}}>OS {osOk?"assinada":"pendente"}</div>
            </div>
          </div>

          {!osDigital?(
            <button className="btn btn-primary" onClick={()=>setShowOS(true)} style={{padding:"14px",fontSize:14}}>📄 Gerar OS para imprimir</button>
          ):(
            <div style={{background:"var(--verde-lt)",border:"1px solid rgba(45,106,31,.3)",borderRadius:8,padding:12,textAlign:"center"}}>
              <div style={{fontSize:32,marginBottom:4}}>✅</div>
              <div style={{fontWeight:600,color:"var(--verde)"}}>OS pronta para imprimir</div>
              <div style={{fontSize:12,color:"#555",margin:"4px 0 8px"}}>Depois de assinada, anexe a foto em "Foto da OS assinada".</div>
              <button className="btn btn-sm btn-primary" onClick={()=>exportarOSParaPDF(osDigital, {...manut, ...form})} style={{marginRight:8,fontSize:11}}>Baixar PDF</button>
              <button className="btn btn-sm" onClick={()=>setOsDigital(null)} style={{marginTop:8,fontSize:11}}>Refazer OS</button>
            </div>
          )}

          {showOS&&(
            <Modal title="Ordem de Serviço Digital" onClose={()=>setShowOS(false)}>
              <OSDigital
                manutencao={true}
                descritivos={form.descProntas}
                descExtra={form.descExtra}
                funcionario={{ nome: nomeUser, funcao: userProfile?.departamento||userProfile?.perfil||"" }}
                loja={form.agencia||""}
                otTicket={form.semOT?"S/OT":(form.numeroOT||"")}
                onSalvar={(os)=>{setOsDigital(os);setShowOS(false);}}
                onFechar={()=>setShowOS(false)}
              />
            </Modal>
          )}

          {/* Botão concluir manutenção */}
          {podeConcluir&&(
            <button className="btn btn-primary" style={{background:"var(--verde)",borderColor:"var(--verde)",padding:14,fontSize:14,marginTop:4}}
              onClick={()=>save({status:"CONCLUÍDA"})}>
              <span className="emo">🏁</span> Concluir manutenção
            </button>
          )}
          {!podeConcluir&&(
            <div className="alert alert-warning" style={{fontSize:12}}>
              <strong>Para concluir falta:</strong>
              <ul style={{margin:"6px 0 0 16px",lineHeight:2}}>
                {!fotosOk&&<li>Fotos: {textoPendencias(fotos)}</li>}
                {!matOk&&<li>Materiais utilizados</li>}
                {!osOk&&<li>Foto da OS assinada</li>}
                {!otOk&&<li>Número da OT ou S/OT</li>}
                {!aprovOk&&<li>Orçamento aprovado (situação atual: {manut?.statusAprovacao||"sem aprovação"}){travaSales||veioDoSales(manut)?". Se não precisar de orçamento, ADM ou Gestão libera no resumo da demanda":""}</li>}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* ── PASSO TERMO — TERMO DE ENTREGA DE CHAVES ──────────── */}
      {!noMenu && passo===P_TERMO && (
        <div style={{marginBottom:14}}>
          <FotoDocumento registro={manut?.id && `manutencoes/${manut.id}`} titulo="Foto do termo de entrega" pasta={manut?.id||uid} fotos={form.termoFotos||[]} onChange={v=>set("termoFotos",v)}/>
          {isCampo && !(form.termoFotos||[]).length && (
            <button type="button" className={`campo-btn${form.termoChaves?.temChaveDevolver==="nao"?" azul":""}`} style={{marginTop:12}}
              onClick={()=>setTermoChaves("temChaveDevolver",form.termoChaves?.temChaveDevolver==="nao"?"":"nao")}>
              <IconeCampo nome="chaves"/> Não tem chave
            </button>
          )}
        </div>
      )}
      {!isCampo && passo===P_TERMO && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div className="form-group">
            <label className="required">Tem chave a ser devolvida?</label>
            <div style={{display:"flex",gap:6}}>
              {[["sim","Sim, tem chave a devolver"],["nao","Não tem chave a devolver"]].map(([v,l])=>(
                <button key={v} type="button" onClick={()=>setTermoChaves("temChaveDevolver",v)}
                  style={{
                    flex:1, padding:"10px 6px", fontSize:12, borderRadius:8, cursor:"pointer",
                    border:`1px solid ${form.termoChaves.temChaveDevolver===v?"var(--afine-yellow-dk)":"var(--border)"}`,
                    background:form.termoChaves.temChaveDevolver===v?"var(--afine-yellow-lt)":"#fff",
                    fontWeight:form.termoChaves.temChaveDevolver===v?700:400,
                  }}>{l}</button>
              ))}
            </div>
            {!form.termoChaves.temChaveDevolver && <div style={{fontSize:11,color:"var(--vermelho)",marginTop:4}}>Escolha uma opção — campo obrigatório.</div>}
          </div>

          {form.termoChaves.temChaveDevolver==="nao" && (
            <div className="alert alert-info" style={{fontSize:12}}>
              ✓ Sem chave a devolver — não há necessidade de preencher o termo. Pode seguir para a próxima aba.
            </div>
          )}

          {form.termoChaves.temChaveDevolver==="sim" && (
            <>
              <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:12,fontSize:12}}>
                <div style={{fontWeight:700,marginBottom:4}}>Imóvel (extraído automaticamente)</div>
                <div>{form.logradouro?`${form.logradouro}, ${form.numero}`:"Endereço não cadastrado"}{form.bairro&&` — ${form.bairro}`}</div>
                <div>{form.agencia&&`${form.agencia} · `}{form.cidade||"–"} - {form.uf||"–"}</div>
              </div>

              <div className="form-grid">
                <div className="form-group"><label className="required">Quantidade de chaves</label>
                  <input type="number" min="1" value={form.termoChaves.quantidadeChaves} onChange={e=>setTermoChaves("quantidadeChaves",e.target.value)}/>
                </div>
                <div className="form-group"><label>Data do documento</label>
                  <input type="date" value={form.termoChaves.dataDocumento||hojeBrasilia()} onChange={e=>setTermoChaves("dataDocumento",e.target.value)}/>
                </div>
                <div className="form-group span-2"><label className="required">Nome de quem recebeu a(s) chave(s)</label>
                  <input value={form.termoChaves.nomeRecebeu} onChange={e=>setTermoChaves("nomeRecebeu",e.target.value)}/>
                </div>
                <div className="form-group"><label className="required">CPF</label>
                  <input value={form.termoChaves.cpf} onChange={e=>setTermoChaves("cpf",e.target.value)} placeholder="000.000.000-00"/>
                </div>
                <div className="form-group"><label className="required">RG</label>
                  <input value={form.termoChaves.rg} onChange={e=>setTermoChaves("rg",e.target.value)} placeholder="00.000.000-0"/>
                </div>
              </div>

              <div style={{fontSize:12,color:"#555",marginBottom:8}}>A assinatura é colhida no papel: gere o PDF, imprima e peça para assinar no local.</div>

              {/* Seletor de formato */}
              <div style={{display:"flex",gap:8,marginBottom:8}}>
                <button type="button"
                  onClick={()=>setTermoChavesModelo("afine")}
                  style={{flex:1,padding:"8px 4px",fontSize:12,borderRadius:7,cursor:"pointer",fontWeight:600,
                    background:termoChavesModelo==="afine"?"var(--afine-yellow-dk)":"var(--cinza-lt)",
                    color:termoChavesModelo==="afine"?"#fff":"#333",
                    border:`1px solid ${termoChavesModelo==="afine"?"var(--afine-yellow-dk)":"var(--border)"}`}}>
                  <span className="emo">📄</span> Formato AFINE
                </button>
                <button type="button"
                  onClick={()=>setTermoChavesModelo("bradesco")}
                  style={{flex:1,padding:"8px 4px",fontSize:12,borderRadius:7,cursor:"pointer",fontWeight:600,
                    background:termoChavesModelo==="bradesco"?"#cc0000":"var(--cinza-lt)",
                    color:termoChavesModelo==="bradesco"?"#fff":"#333",
                    border:`1px solid ${termoChavesModelo==="bradesco"?"#cc0000":"var(--border)"}`}}>
                  <span className="emo">🏦</span> Formato BRADESCO
                </button>
              </div>

              {termoChavesModelo==="bradesco" ? (
                <TermoChaves
                  obra={{
                    nome: form.agencia||"",
                    contrato: "",
                    agenciaNome: form.agencia||"",
                    cidade: form.cidade||"",
                  }}
                  onSalvar={()=>{}}
                  onCancelar={()=>setTermoChavesModelo("afine")}
                />
              ) : (
                (() => {
                  const faltam = !form.termoChaves.nomeRecebeu||!form.termoChaves.quantidadeChaves||!form.termoChaves.cpf||!form.termoChaves.rg;
                  return (
                    <>
                      <button className="btn btn-primary" style={{padding:14,fontSize:14}}
                        disabled={faltam}
                        onClick={()=>exportarTermoChavesParaPDF({
                          enderecoCompleto: form.logradouro?`${form.logradouro}, ${form.numero}${form.bairro?` — ${form.bairro}`:""}`:"",
                          agenciaNome: form.agencia||"",
                          cidade: form.cidade, estado: form.uf,
                          quantidadeChaves: form.termoChaves.quantidadeChaves,
                          nomeRecebeu: form.termoChaves.nomeRecebeu,
                          cpf: form.termoChaves.cpf, rg: form.termoChaves.rg,
                          dataDocumento: form.termoChaves.dataDocumento,
                        })}>
                        <span className="emo">📄</span> Gerar PDF do Termo de Entrega de Chaves
                      </button>
                      {faltam && (
                        <div style={{fontSize:11,color:"var(--vermelho)"}}>Preencha quantidade, nome, CPF e RG para gerar o PDF.</div>
                      )}
                    </>
                  );
                })()
              )}
            </>
          )}
        </div>
      )}

      {!isCampo && manut?.id && (
        <div style={{padding:"12px 0 4px"}}>
          <div className="divider" style={{marginBottom:12}} />
          <HistoricoAlteracoes colecao="manutencoes" docId={manut.id} />
        </div>
      )}
    </Modal>
  );
}

// ── Situação de orçamento / aprovação ─────────────────────────────────────────
const foiOrcado = m => !!m.statusAprovacao || m.orcamentoEnviado === "SIM" || Number(m.valorOrcamento) > 0;

function SeloAcao({ m, hoje }) {
  const a = acaoDoFiscal(m, hoje, foiOrcado(m));
  if(!a) return <span style={{fontSize:12,color:"#7A7A7A"}}>–</span>;
  return (
    <div>
      <span style={{fontSize:11,fontWeight:700,padding:"3px 8px",borderRadius:10,whiteSpace:"nowrap",color:a.cor,background:a.fundo}}>{a.texto}</span>
      {!m.responsavelId&&!m.responsavelNome&&<div style={{fontSize:10,color:"#B83232",marginTop:2}}>sem fiscal</div>}
    </div>
  );
}

function SeloOrcamento({ m }) {
  const [texto, cor, fundo] =
      m.statusAprovacao === "Aprovado"             ? ["✓ Aprovado",        "#2D6A1F", "#E8F5E3"]
    : m.statusAprovacao === "Aguardando Aprovação" ? ["⏳ Aguard. aprovação", "#8A5A00", "#FFF3CD"]
    : m.statusAprovacao === "Rejeitado"            ? ["✕ Rejeitado",       "#B83232", "#FCEAEA"]
    : m.statusAprovacao                            ? [m.statusAprovacao,   "#185FA5", "#E8F1FB"]
    : foiOrcado(m)                                 ? ["Orçado",            "#185FA5", "#E8F1FB"]
    :                                                ["Não orçado",        "#666",    "#EEEDEA"];
  return (
    <div>
      <span className="selo-orc" style={{fontSize:10,fontWeight:700,padding:"3px 8px",borderRadius:10,whiteSpace:"nowrap",color:cor,background:fundo}}>{texto}</span>
      {Number(m.valorOrcamento) > 0 && <div style={{fontSize:11,color:"#555",marginTop:3}}>R$ {Number(m.valorOrcamento).toLocaleString("pt-BR",{minimumFractionDigits:2})}</div>}
    </div>
  );
}

// ── Subcomponente card de histórico ───────────────────────────────────────────
function HistoricoCard({ manut, onEdit, onResumo }) {
  return (
    <div className="rdo-card" onClick={onResumo?(e)=>onResumo({...manut,_px:e.clientX,_py:e.clientY}):undefined}
      style={{marginBottom:8,cursor:onResumo?"pointer":"default",
        borderLeft:`3px solid ${manut.status==="CONCLUÍDA"?"var(--verde)":manut.status==="ABERTA"?"var(--afine-yellow-dk)":"var(--cinza-med)"}`}}>
      <div className="rdo-header">
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontWeight:600,fontSize:13}}>{manut.titulo}</div>
          <div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}>
            {manut.numeroCaso&&<><strong style={{color:"#185FA5"}}>OT {manut.numeroCaso}</strong> · </>}
            {manut.agencia||manut.agenciaNome||manut.cliente||""}
          </div>
          <div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}>
            Entrada: {fmtDate(manut.dataCriacao||manut.dataAbertura)||"–"} → Conclusão: {fmtDate(manut.dataConclusao)||"Em aberto"}
          </div>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:4,alignItems:"flex-end",flexShrink:0}} onClick={e=>e.stopPropagation()}>
          <span className={`badge ${statusBadge(manut.status)}`}>{rotuloStatus(manut.status)}</span>
          {onEdit&&<button className="btn btn-sm btn-icon" onClick={()=>onEdit(manut)}>✏️</button>}
        </div>
      </div>
    </div>
  );
}


export default function Manutencao({ obraAtual }) {
  const { userProfile, currentUser } = useAuth();
  const { toasts, addToast } = useToast();
  const location = useLocation();
  const abrirIdHandled = useRef(false);
  const [manutsBrutas, setManuts]       = useState([]);
  const [funcionarios, setFuncionarios] = useState([]);
  // Importações antigas apagavam o nome do gestor e mantinham o responsavelId
  const todasDemandas = useMemo(()=>manutsBrutas.map(m=>{
    if(m.responsavelNome||!m.responsavelId) return m;
    const f = funcionarios.find(x=>x.id===m.responsavelId||x.uid===m.responsavelId);
    return f ? {...m, responsavelNome:f.nome} : m;
  }),[manutsBrutas,funcionarios]);
  const [clientes,     setClientes]     = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [aba,          setAba]          = useState("minhas");
  const [clienteExpandido, setClienteExpandido] = useState(null);
  const [resumo, setResumo] = useState(null); // modal de resumo rápido
  const [filtros,      setFiltros]      = useState({ periodo:{de:"",ate:""}, clienteNome:"", responsavelId:"", status:[], processoAprovacao:[] });
  const [priFiltro,    setPriFiltro]    = useState(""); // "etapa:faixa" da tabela de prioridades
  const [situacoes,    setSituacoes]    = useState([]); // chips de status
  const [alertas,      setAlertas]      = useState([]); // garantia, atrasadas, urgentes, semOT
  const [search,       setSearch]       = useState("");
  const [modal,        setModal]        = useState(null);


  const uid     = currentUser?.uid;
  const isCampo  = isCampoHelper(userProfile);
  const isGestor = isGestorOuAdm(userProfile);
  const hoje    = hojeBrasilia();

  useEffect(()=>{
    const col = obraAtual
      ? query(collection(db,"manutencoes"),where("obraId","==",obraAtual))
      : collection(db,"manutencoes");
    return onSnapshot(col,snap=>{
      const data=snap.docs.map(d=>({id:d.id,...d.data()})).filter(d=>!d.juntadaEm); // cópias juntadas não aparecem
      const ts=v=>v?.toMillis?.()??(v?new Date(v).getTime():0);
      data.sort((a,b)=>ts(b.createdAt)-ts(a.createdAt));
      setManuts(data);setLoading(false);
    });
  },[obraAtual]);

  useEffect(()=>{
    return onSnapshot(query(collection(db,"usuarios"),limit(200)),snap=>{
      setFuncionarios(snap.docs.map(d=>({id:d.id,...d.data()})).filter(f=>f.status==="ATIVO"||!f.status));
    });
  },[]);

  // Abre modal diretamente se navegou do Painel com state.abrirId
  useEffect(()=>{
    const id = location?.state?.abrirId;
    if (!id || abrirIdHandled.current || loading || todasDemandas.length === 0) return;
    const encontrado = todasDemandas.find(m => m.id === id);
    if (encontrado) {
      abrirIdHandled.current = true;
      setAba("todas");
      setModal({ manut: encontrado });
    }
  },[location?.state?.abrirId, todasDemandas, loading]);

  useEffect(()=>{
    return onSnapshot(collection(db,"clientes"),snap=>{
      setClientes(snap.docs.map(d=>({id:d.id,...d.data()})));
    });
  },[]);

  // Seletor de cliente: abre sempre no primeiro (Itaú). O campo vê todas as suas demandas.
  const [clienteSel, setClienteSel] = useState("");
  const [verTempos, setVerTempos] = useState(false);
  const [verPreventivas, setVerPreventivas] = useState(false);
  const clientesDaTela = useMemo(()=>clientesDoModulo(clientes,"manutencao"),[clientes]);
  const clienteAtual = clienteSel==="todos" ? null : clientesDaTela.find(c=>c.id===clienteSel) || clientesDaTela[0] || null;
  const manutsDoCliente = useMemo(()=>isCampo||!clienteAtual ? todasDemandas : todasDemandas.filter(m=>ehDoCliente(m,clienteAtual)),
    [todasDemandas,clienteAtual,isCampo]);
  // Fiscal escolhido vale para a tela toda; quem é fiscal já entra com o próprio nome
  const [fiscalEscolhido, setFiscalSel] = useState(null);
  const [acaoFiscal, setAcaoFiscal] = useState("");
  const meuFiscal = useMemo(()=>{
    if(getDepartamentoEfetivo(userProfile)!=="fiscal") return "";
    const nome=(userProfile?.nome||"").trim().toLowerCase();
    const minha = todasDemandas.find(m=>m.responsavelId===uid||(nome&&chaveFiscal(m)===nome));
    return minha ? chaveFiscal(minha) : "";
  },[todasDemandas,userProfile,uid]);
  const fiscalSel = isCampo ? "" : (fiscalEscolhido ?? meuFiscal);
  const manuts = useMemo(()=>fiscalSel ? manutsDoCliente.filter(m=>chaveFiscal(m)===fiscalSel) : manutsDoCliente,
    [manutsDoCliente,fiscalSel]);
  const abertasDe = c => todasDemandas.filter(m=>STATUS_ABERTOS.includes(m.status)&&(!c||ehDoCliente(m,c))).length;

  // Demandas alocadas para mim (campo) — excluindo concluídas
  const minhasDemandas = useMemo(()=>{
    if(!uid) return [];
    return manuts.filter(m=>
      ((m.alocadoIds||[]).includes(uid)||m.criadoPorId===uid) &&
      !["CONCLUÍDA","CANCELADA"].includes(m.status)
    );
  },[manuts,uid]);

  // Lista filtrada para gestores
  // Separa ativas x concluídas
  const manutsAtivas     = useMemo(()=>manuts.filter(m=>m.status!=="CONCLUÍDA"&&m.status!=="CANCELADA"),[manuts]);
  const manutsConcluidas = useMemo(()=>manuts.filter(m=>m.status==="CONCLUÍDA"), [manuts]);
  const manutsCanceladas = useMemo(()=>manuts.filter(m=>m.status==="CANCELADA"), [manuts]);

  function buildPorCliente(lista) {
    const map = {};
    lista.forEach(m=>{
      const cli = m.cliente||"Sem cliente";
      if(!map[cli]) map[cli] = { nome:cli, agencias:{} };
      const ag = m.agencia||"Sem agência";
      if(!map[cli].agencias[ag]) map[cli].agencias[ag] = [];
      map[cli].agencias[ag].push(m);
    });
    return Object.values(map).sort((a,b)=>a.nome.localeCompare(b.nome));
  }

  const porCliente           = useMemo(()=>buildPorCliente(manutsAtivas),    [manutsAtivas]);
  const porClienteConcluidas = useMemo(()=>buildPorCliente(manutsConcluidas),[manutsConcluidas]);

  // Cada contagem considera os outros grupos marcados, menos o próprio
  const [semFiltroAprov, baseFunil] = useMemo(()=>{
    const q=search.toLowerCase();
    // concluídas e canceladas só entram quando o botão delas está marcado
    const soEncerradas = situacoes.length && situacoes.every(x=>x==="concluidas"||x==="canceladas");
    const base = [
      ...(soEncerradas ? [] : manutsAtivas),
      ...(situacoes.includes("concluidas") ? manutsConcluidas : []),
      ...(situacoes.includes("canceladas") ? manutsCanceladas : []),
    ];
    const passa = m => {
      const mQ=!q||m.titulo?.toLowerCase().includes(q)||m.cliente?.toLowerCase().includes(q)||m.agencia?.toLowerCase().includes(q)||(m.numeroOT||"").toLowerCase().includes(q)||[m.responsavelNome,m.fiscalNome].some(v=>(v||"").toLowerCase().includes(q));
      const mPeriodo = dentroPeriodo(m.dataAbertura, filtros.periodo);
      const mCliente = !filtros.clienteNome || m.cliente===filtros.clienteNome;
      const mResp = !filtros.responsavelId || m.responsavelId===filtros.responsavelId;
      const mStatus = filtros.status.length===0 || filtros.status.includes(m.status);
      return mQ && mPeriodo && mCliente && mResp && mStatus && passaSituacao(m,situacoes) && passaAlerta(m,alertas,hoje)
        && (!acaoFiscal || ACOES.find(a=>a.id===acaoFiscal).passa(m,hoje,foiOrcado(m)));
    };
    const [etapa,faixa] = priFiltro.split(":");
    return [
      base.filter(m=>passa(m) && (!priFiltro || noFunil(m,etapa,faixa,hoje,foiOrcado(m)))),
      base.filter(m=>passa(m) && STATUS_ABERTOS.includes(m.status) && passaAprovacao(m,filtros.processoAprovacao,foiOrcado(m))),
    ];
  },[manutsAtivas,manutsConcluidas,manutsCanceladas,filtros,search,situacoes,alertas,priFiltro,hoje,acaoFiscal]);

  const [verPrioridades, setVerPrioridades] = useState(()=>localStorage.getItem("manutPrioridades")==="1");
  const emFunil = !!priFiltro;
  const [etapaSel, tipoSel] = priFiltro.split(":");
  const filtered = useMemo(()=>{
    const lista = semFiltroAprov.filter(m=>passaAprovacao(m,filtros.processoAprovacao,foiOrcado(m)));
    // sem funil, o mais urgente vem primeiro; encerradas ficam no fim
    const limite = m => (["CONCLUÍDA","CANCELADA"].includes(m.status) ? "z" : "") + (m.dataPrevista || "9999");
    if(!priFiltro) return [...lista].sort((a,b)=>limite(a).localeCompare(limite(b)));
    // no funil, o prazo mais antigo vem primeiro
    const etapa = priFiltro.split(":")[0];
    const chave = m => prazoPrioridade(m, etapa) || "9999";
    return [...lista].sort((a,b)=>chave(a).localeCompare(chave(b)));
  },[semFiltroAprov,filtros.processoAprovacao,priFiltro]);
  const contar = (etapa,tipo) => baseFunil.filter(m=>noFunil(m,etapa,tipo,hoje,foiOrcado(m))).length;
  const escolherFunil = (etapa,tipo) => {
    const id = `${etapa}:${tipo}`;
    setPriFiltro(p=>p===id?"":id); setAba("lista");
  };
  const chip = (id, rotulo, valor, cor, ativo, aoClicar) => (
    <button key={id} type="button" onClick={aoClicar} aria-pressed={ativo}
      style={{border:`1px solid ${ativo?cor:"var(--border)"}`,boxShadow:ativo?`0 0 0 1px ${cor}`:"none",
        background:ativo?"var(--cinza-lt)":"#fff",borderRadius:20,padding:"5px 11px",fontSize:12,
        cursor:"pointer",whiteSpace:"nowrap",color:"#333",display:"inline-flex",alignItems:"center",gap:6}}>
      <span style={{width:7,height:7,borderRadius:4,background:cor}}/>
      {rotulo} <strong>{valor}</strong>{ativo?" ✕":""}
    </button>
  );
  const limparRapidos = () => { setAcaoFiscal(""); setPriFiltro(""); setSituacoes([]); setAlertas([]); setFiltros(f=>({...f,processoAprovacao:[]})); };
  const marcarSituacao = id => { setSituacoes(p=>alternar(p,id)); setAba("lista"); };
  const marcarAlerta = id => { setAlertas(p=>alternar(p,id)); setAba("lista"); };
  const celula = (etapa,tipo,cor,fundo) => {
    const ativo = priFiltro===`${etapa}:${tipo}`;
    return (
      <button type="button" onClick={()=>escolherFunil(etapa,tipo)} aria-pressed={ativo}
        style={{border:"none",borderRadius:6,padding:"7px 0",fontSize:16,fontWeight:700,cursor:"pointer",
          color:cor,background:fundo,boxShadow:ativo?`0 0 0 2px ${cor}`:"none"}}>
        {contar(etapa,tipo)}
      </button>
    );
  };
  const grade = {display:"grid",gridTemplateColumns:"minmax(0,1fr) repeat(3,minmax(54px,110px)) 40px",gap:8,alignItems:"center"};

  // KPIs
  const abertas    = manuts.filter(m=>m.status==="ABERTA").length;
  const emAndamento = manuts.filter(m=>m.status==="EM ANDAMENTO").length;
  const concl      = manuts.filter(m=>m.status==="CONCLUÍDA").length;
  const emAberto   = manuts.filter(m=>STATUS_ABERTOS.includes(m.status)).length;
  const pausados   = manuts.filter(m=>m.status==="PAUSADO").length;
  const pendencias = manuts.filter(m=>m.status==="PENDÊNCIAS").length;
  const pecas      = manuts.filter(m=>m.status==="AGUARDANDO PEÇAS").length;
  const validacao  = manuts.filter(m=>passaSituacao(m,["validacao"])).length;
  const faltaOrc   = manuts.filter(m=>passaSituacao(m,["faltaorc"])).length;
  const garantia   = manuts.filter(m=>m.garantia==="SIM").length;
  const semOT      = manuts.filter(m=>m.semOT).length;
  const urgentes   = manuts.filter(m=>m.prioridade==="urgente"&&!["CONCLUÍDA","CANCELADA"].includes(m.status)).length;
  const atrasadas  = manuts.filter(m=>temAlerta(m,"atrasadas",hoje)).length;

  // KPIs de Aprovação: acompanham os filtros ativos
  const aprovados        = semFiltroAprov.filter(m=>m.statusAprovacao==="Aprovado").length;
  const aguardandoAprov  = semFiltroAprov.filter(m=>m.statusAprovacao==="Aguardando Aprovação").length;
  const rejeitados       = semFiltroAprov.filter(m=>m.statusAprovacao==="Rejeitado").length;
  const semOrcamento     = semFiltroAprov.filter(m=>!foiOrcado(m)).length;

  const porAgencia = useMemo(()=>{
    return manuts.reduce((acc,m)=>{
      const ag=m.agencia||"Sem agência"; if(!acc[ag])acc[ag]=[]; acc[ag].push(m); return acc;
    },{});
  },[manuts]);



  const excelCols=[
    {key:"titulo",header:"Título"},{key:"cliente",header:"Cliente"},{key:"agencia",header:"Agência"},
    {key:"tipo",header:"Tipo"},{key:"prioridade",header:"Prioridade"},{key:"status",header:"Status",format:rotuloStatus},
    {key:"numeroOT",header:"OT"},{key:"responsavelNome",header:"Responsável"},{key:"acaoFiscalTexto",header:"Ação do fiscal"},{key:"alocadoNomes",header:"Alocado para",format:v=>(v||[]).join(", ")},
    {key:"criadoPorNome",header:"Criado por"},{key:"dataAbertura",header:"Abertura"},{key:"dataConclusao",header:"Conclusão"},{key:"dataVistoria",header:"Vistoria"},
  ];

  // Sub-abas disponíveis
  const ABAS = [
    ...(isCampo?[{id:"minhas",label:`📋 Minhas demandas (${minhasDemandas.length})`}]:[]),
    ...(!isCampo?[{id:"lista",label:"📋 Lista completa"}]:[]),
    ...(!isCampo?[{id:"por_agencia",label:"🏢 Por agência"}]:[]),
    {id:"garantias",label:"🛡️ Garantias"},
    ...(!isCampo?[{id:"sem_ot",label:`⚠️ S/OT${semOT>0?` (${semOT})`:""}`}]:[]),
    ...(!isCampo?[{id:"concluidas",label:`✅ Concluídas (${concl})`}]:[]),
  ];

  const STATUS_MANUT = STATUS_MANUTENCAO;
  const clientesNomes = [...new Set(manuts.map(m=>m.cliente).filter(Boolean))].sort();
  // mesma regra do campo "Responsável" da demanda, que inclui os fiscais
  const responsaveisList = funcionarios.filter(f=>["fiscal","gestao","gestor","adm"].includes(f.departamento||f.perfil||"")||f.adm===true);
  const camposFiltroManut = [
    { tipo:"periodo", key:"periodo", label:"Período de abertura" },
    { tipo:"select", key:"clienteNome", label:"Cliente", opcoes: clientesNomes.map(c=>({value:c,label:c})) },
    { tipo:"select", key:"responsavelId", label:"Responsável", opcoes: responsaveisList.map(f=>({value:f.id,label:f.nome})) },
    { tipo:"multi", key:"status", label:"Status", largo:true, opcoes: STATUS_MANUT.map(s=>({value:s,label:rotuloStatus(s)})) },
    { tipo:"multi", key:"processoAprovacao", label:"Processo de Aprovação", opcoes: [
      { value:"Aprovado",              label:"Aprovado" },
      { value:"Aguardando Aprovação",  label:"Aguardando Aprovação" },
      { value:"Rejeitado",             label:"Rejeitado" },
      { value:"__sem_orcamento__",     label:"Sem orçamento" },
    ]},
  ];

  // Auto-selecionar primeira aba correta
  useEffect(()=>{
    if(isCampo) setAba("minhas");
    else setAba("lista");
  },[isCampo]);

  if (verPreventivas && !isCampo) return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header"><div className="panel-title">Preventivas recorrentes</div></div>
      <button type="button" className="btn btn-sm" style={{marginBottom:14}} onClick={()=>setVerPreventivas(false)}>← Voltar às demandas</button>
      <Preventivas clientes={clientes} funcionarios={funcionarios} addToast={addToast}/>
    </div>
  );

  if (verTempos && !isCampo) return (
    <div>
      <div className="panel-header"><div className="panel-title">Manutenções</div></div>
      <AbasTempos tempos onMudar={setVerTempos}/>
      <TemposDoProcesso colecao="manutencoes" demandas={todasDemandas} clientes={clientes} clienteInicial={clienteSel}/>
    </div>
  );

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>

      {!isCampo && <DevolucaoMaterial tipo="manutencao" colecao="manutencoes" demandas={todasDemandas}
        nomeDe={m=>[`OT ${m.numeroCaso||m.numeroOT||"–"}`, m.agencia||m.agenciaNome||m.cliente, m.titulo].filter(Boolean).join(" · ")}/>}

      <div className="panel-header">
        <div>
          <div className="panel-title">Manutenções</div>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{emAberto} em aberto · {manuts.length} registros</div>
          {!isCampo && (clienteAtual ? usaSalesforce(clienteAtual) : !clientesDaTela.length || clientesDaTela.some(usaSalesforce)) && <AvisoRobo />}
        </div>
        {!isCampo && <button className="btn btn-primary" onClick={()=>setModal({manut:null})}>+ Nova manutenção</button>}
      </div>
      {!isCampo && <AbasTempos tempos={false} onMudar={setVerTempos} extra={<button type="button" className="btn btn-sm" onClick={()=>setVerPreventivas(true)}>🔁 Preventivas</button>}/>}

      {!isCampo && (()=>{
        const fiscais = {};
        manutsDoCliente.filter(x=>STATUS_ABERTOS.includes(x.status)).forEach(x=>{
          const k = chaveFiscal(x);
          fiscais[k] = fiscais[k] || { nome:x.responsavelNome||"Sem nome", total:0 };
          fiscais[k].total++;
        });
        const semFiscal = fiscais[SEM_FISCAL]?.total || 0;
        const lista = Object.entries(fiscais).filter(([k])=>k!==SEM_FISCAL).sort((a,b)=>a[1].nome.localeCompare(b[1].nome));
        const escolher = id => { limparRapidos(); setFiltros(x=>({...x,responsavelId:""})); setFiscalSel(id); };
        const seletor = {width:"auto",maxWidth:240,fontSize:13,padding:"7px 10px"};
        const nomeAcao = ACOES.find(a=>a.id===acaoFiscal)?.rotulo;
        const etiquetas = [
          ...(nomeAcao ? [{ texto:nomeAcao, tirar:()=>setAcaoFiscal("") }] : []),
          ...(priFiltro ? [{ texto:`${ETAPAS.find(e=>e.id===etapaSel)?.rotulo.replace(/^\d+\. /,"")} (${{v:"vencidas",a3:"até 3 dias",a7:"4 a 7 dias",t:"todas"}[tipoSel]})`, tirar:()=>setPriFiltro("") }] : []),
          ...alertas.map(a=>({ texto:{garantia:"Em garantia",atrasadas:"Atrasadas",urgentes:"Urgentes",semOT:"S/OT pendente"}[a], tirar:()=>marcarAlerta(a) })),
          ...filtros.processoAprovacao.map(v=>({ texto:v==="__sem_orcamento__"?"Sem orçamento":v, tirar:()=>setFiltros(x=>({...x,processoAprovacao:alternar(x.processoAprovacao,v)})) })),
          ...filtros.status.map(v=>({ texto:rotuloStatus(v), tirar:()=>setFiltros(x=>({...x,status:alternar(x.status,v)})) })),
          ...(filtros.clienteNome ? [{ texto:filtros.clienteNome, tirar:()=>setFiltros(x=>({...x,clienteNome:""})) }] : []),
          ...(filtros.responsavelId ? [{ texto:responsaveisList.find(x=>x.id===filtros.responsavelId)?.nome||"Responsável", tirar:()=>setFiltros(x=>({...x,responsavelId:""})) }] : []),
          ...(filtros.periodo.de||filtros.periodo.ate ? [{ texto:`Abertura ${fmtDate(filtros.periodo.de)||"…"} a ${fmtDate(filtros.periodo.ate)||"…"}`, tirar:()=>setFiltros(x=>({...x,periodo:{de:"",ate:""}})) }] : []),
        ];
        const abas = [
          { rotulo:"Abertas", sit:[], total:emAberto },
          { rotulo:"Novo", sit:["abertas"], total:abertas },
          { rotulo:"Em andamento", sit:["andamento"], total:emAndamento },
          { rotulo:"Paradas", sit:["pausado","pendencias","pecas"], total:pausados+pendencias+pecas },
          { rotulo:"Validação", sit:["validacao"], total:validacao },
          { rotulo:"Falta orçamento", sit:["faltaorc"], total:faltaOrc },
          { rotulo:"Concluídas", sit:["concluidas"], total:concl },
          { rotulo:"Canceladas", sit:["canceladas"], total:manutsCanceladas.length },
        ];
        return (
          <>
            <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center",marginBottom:10}}>
              {clientesDaTela.length>0 && (
                <select aria-label="Cliente" style={seletor} value={clienteAtual?.id||"todos"}
                  onChange={e=>{ setClienteSel(e.target.value); limparRapidos(); setFiscalSel(null); setFiltros(x=>({...x,clienteNome:""})); }}>
                  {clientesDaTela.map(c=><option key={c.id} value={c.id}>{c.razaoSocial||c.nome} ({abertasDe(c)})</option>)}
                  <option value="todos">Todos os clientes ({abertasDe(null)})</option>
                </select>
              )}
              <select aria-label="Fiscal responsável" style={seletor} value={fiscalSel} onChange={e=>escolher(e.target.value)}>
                <option value="">Todos os fiscais</option>
                {lista.map(([k,g])=><option key={k} value={k}>{g.nome} ({g.total})</option>)}
                {(semFiscal>0||fiscalSel===SEM_FISCAL) && <option value={SEM_FISCAL}>Sem fiscal ({semFiscal})</option>}
              </select>
              {semFiscal>0 && fiscalSel!==SEM_FISCAL && (
                <button type="button" className="btn btn-sm" style={{color:"#B83232",borderColor:"#B83232"}} onClick={()=>escolher(SEM_FISCAL)}>⚠ {semFiscal} sem fiscal</button>
              )}
              <div className="search-bar" style={{flex:"1 1 220px",margin:0}}>🔍<input placeholder="OT, agência, título ou fiscal" value={search} onChange={e=>{setSearch(e.target.value);setAba("lista");}}/>{search&&<button type="button" aria-label="Limpar busca" onClick={()=>setSearch("")} style={{background:"none",border:"none",cursor:"pointer"}}>✕</button>}</div>
              <FiltroAvancado campos={camposFiltroManut} valores={filtros} onChange={x=>{setFiltros(x);setAba("lista");}}
                onLimpar={()=>{ limparRapidos(); setSituacoes(situacoes); setFiltros({ periodo:{de:"",ate:""}, clienteNome:"", responsavelId:"", status:[], processoAprovacao:[] }); }}
                ativosExtra={alertas.length+(priFiltro?1:0)}
                extra={<div style={{display:"flex",flexDirection:"column",gap:10}}>
                  <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
                    <strong style={{fontSize:11,color:"#7A7A7A",width:"100%"}}>ALERTAS</strong>
                    {[{id:"garantia",label:"Em garantia",val:garantia,color:"var(--azul)"},{id:"atrasadas",label:"Atrasadas",val:atrasadas,color:"var(--laranja)"},
                      {id:"urgentes",label:"Urgentes",val:urgentes,color:"var(--vermelho)"},{id:"semOT",label:"S/OT pendente",val:semOT,color:"var(--afine-yellow-dk)"}]
                      .map(k=>chip(k.id,k.label,k.val,k.color,alertas.includes(k.id),()=>marcarAlerta(k.id)))}
                  </div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
                    <strong style={{fontSize:11,color:"#7A7A7A",width:"100%"}}>APROVAÇÃO (quantidades)</strong>
                    {[{val:"Aprovado",label:"Aprovado",count:aprovados,color:"var(--verde)"},{val:"Aguardando Aprovação",label:"Aguard. aprovação",count:aguardandoAprov,color:"var(--afine-yellow-dk)"},
                      {val:"Rejeitado",label:"Rejeitado",count:rejeitados,color:"var(--vermelho)"},{val:"__sem_orcamento__",label:"Sem orçamento",count:semOrcamento,color:"#9E9E9E"}]
                      .map(k=>chip(k.val,k.label,k.count,k.color,filtros.processoAprovacao.includes(k.val),()=>{setFiltros(x=>({...x,processoAprovacao:alternar(x.processoAprovacao,k.val)}));setAba("lista");}))}
                  </div>
                </div>}/>
              <BtnExcel onClick={()=>exportarExcel(filtered.map(x=>({...x,acaoFiscalTexto:acaoDoFiscal(x,hoje,foiOrcado(x))?.texto||""})),"Manutencoes",excelCols)}/>
            </div>

            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:8,marginBottom:10}}>
              {["atrasadas","vence3","validar","programar"].map(id=>{
                const a = ACOES.find(x=>x.id===id);
                const ativo = acaoFiscal===id;
                return (
                  <button key={id} type="button" aria-pressed={ativo} onClick={()=>{ setAcaoFiscal(ativo?"":id); setSituacoes([]); setPriFiltro(""); setAba("lista"); }}
                    style={{textAlign:"left",border:`2px solid ${ativo?a.cor:"transparent"}`,borderRadius:8,padding:"8px 12px",background:a.fundo,color:a.cor,cursor:"pointer"}}>
                    <div style={{fontSize:24,fontWeight:700}}>{manuts.filter(x=>a.passa(x,hoje,foiOrcado(x))).length}</div>
                    <div style={{fontSize:12}}>{a.rotulo}</div>
                  </button>
                );
              })}
            </div>

            <button type="button" className="btn btn-sm" aria-expanded={verPrioridades} style={{marginBottom:8}}
              onClick={()=>setVerPrioridades(v=>{ localStorage.setItem("manutPrioridades",v?"0":"1"); return !v; })}>
              Prioridades por etapa {verPrioridades?"▲":"▼"}
            </button>
            {verPrioridades && (
              <div className="card" style={{padding:"8px 14px",marginBottom:12,border:"1px solid var(--border)",borderRadius:10}}>
                <div style={{...grade,fontSize:11,color:"#7A7A7A",paddingBottom:4}}>
                  <span/>
                  <span style={{textAlign:"center"}}>Vencidas</span>
                  <span style={{textAlign:"center"}}>Até 3 dias</span>
                  <span style={{textAlign:"center"}}>4 a 7 dias</span>
                  <span style={{textAlign:"right"}}>Total</span>
                </div>
                {ETAPAS.map(e=>(
                  <div key={e.id} style={{...grade,padding:"5px 0",borderTop:"1px solid var(--border)"}}>
                    <span style={{fontSize:13}}>{e.rotulo}</span>
                    {celula(e.id,"v","#B83232","#FCEAEA")}
                    {celula(e.id,"a3","#8A5A00","#FFF3CD")}
                    {celula(e.id,"a7","#2D6A1F","#E8F5E3")}
                    <button type="button" onClick={()=>escolherFunil(e.id,"t")}
                      style={{border:"none",background:"none",textAlign:"right",fontSize:13,cursor:"pointer",padding:0,
                        fontWeight:priFiltro===`${e.id}:t`?700:400,textDecoration:"underline"}}>
                      {contar(e.id,"t")}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="sub-abas" style={{display:"flex",flexWrap:"wrap",gap:4,marginBottom:8}}>
              {abas.map(a=>{
                const ativa = aba==="lista" && !acaoFiscal && situacoes.join()===a.sit.join();
                return (
                  <button key={a.rotulo} type="button" aria-pressed={ativa} className={ativa?"ativa":""}
                    onClick={()=>{ setSituacoes(a.sit); setAcaoFiscal(""); setAba("lista"); }}
                    style={{border:"none",cursor:"pointer",padding:"8px 10px",fontSize:13,fontWeight:ativa?700:400,background:ativa?"var(--cinza-lt)":"none"}}>
                    {a.rotulo} {a.total}
                  </button>
                );
              })}
            </div>

            <div style={{display:"flex",flexWrap:"wrap",gap:10,alignItems:"center",marginBottom:12,fontSize:12,color:"#7A7A7A"}}>
              <span>Visão:</span>
              {[["lista","Lista"],["por_agencia","Por agência"],["garantias","Garantias"],["sem_ot",`S/OT (${semOT})`],["concluidas","Histórico"]].map(([id,nome])=>(
                <button key={id} type="button" aria-pressed={aba===id} onClick={()=>setAba(id)}
                  style={{border:"none",background:"none",padding:0,cursor:"pointer",fontSize:12,color:aba===id?"#185FA5":"#555",fontWeight:aba===id?700:400,textDecoration:aba===id?"underline":"none"}}>
                  {nome}
                </button>
              ))}
              {etiquetas.length>0 && <span style={{marginLeft:8}}>Mostrando <strong>{filtered.length}</strong>:</span>}
              {etiquetas.map(e=>(
                <button key={e.texto} type="button" onClick={e.tirar} title="Remover filtro"
                  style={{border:"1px solid var(--border)",background:"var(--cinza-lt)",borderRadius:14,padding:"3px 10px",fontSize:12,cursor:"pointer",color:"#333"}}>
                  {e.texto} ✕
                </button>
              ))}
            </div>
          </>
        );
      })()}

      {/* Sub-abas do campo */}
      {isCampo && (
        <div className="sub-abas" style={{display:"flex",gap:0,marginBottom:16,flexWrap:"wrap"}}>
          {ABAS.map(a=>(
            <button key={a.id} onClick={()=>setAba(a.id)} className={aba===a.id?"ativa":""}
              style={{padding:"9px 10px",border:"none",cursor:"pointer",background:"none",fontSize:13,fontWeight:aba===a.id?700:400,whiteSpace:"nowrap"}}>
              {semEmoji(a.label)}
            </button>
          ))}
        </div>
      )}

      {/* ── ABA: MINHAS DEMANDAS (campo) ─────────────────── */}
      {aba==="minhas" && (
        <div>
          {minhasDemandas.length===0?(
            <div className="empty-state"><div className="empty-icon">✅</div><p>Nenhuma demanda pendente alocada para você</p></div>
          ):(
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              {minhasDemandas.map(m=>{
                const urgente=m.prioridade==="urgente";
                const atrasada=m.dataPrevista&&m.dataPrevista<hoje;
                return (
                  <div key={m.id} className="rdo-card"
                    style={{borderLeft:`4px solid ${urgente?"var(--vermelho)":atrasada?"var(--laranja)":"var(--afine-yellow-dk)"}`,
                      background:urgente?"rgba(184,50,50,.03)":""}}>
                    <div className="rdo-header">
                      <div style={{flex:1}}>
                        <div style={{display:"flex",gap:6,alignItems:"center",marginBottom:4}}>
                          <span className={`badge ${m.prioridade==="urgente"?"badge-red":m.prioridade==="alta"?"badge-amber":"badge-gray"}`} style={{fontSize:10}}>{m.prioridade}</span>
                          <span className={`badge ${statusBadge(m.status)}`} style={{fontSize:10}}>{rotuloStatus(m.status)}</span>
                          {atrasada&&<span className="badge badge-amber" style={{fontSize:10}}><span className="emo">⏱</span> atrasada</span>}
                        </div>
                        <div style={{fontWeight:700,fontSize:15}}>{m.titulo}</div>
                        <div style={{fontSize:12,color:"#7A7A7A",marginTop:2}}>{m.cliente}{m.agencia&&` · ${m.agencia}`}</div>
                        {m.logradouro&&(
                          <button onClick={()=>{const enc=encodeURIComponent(`${m.logradouro}, ${m.numero}, ${m.cidade}`);window.open(`https://www.google.com/maps/search/?api=1&query=${enc}`,"_blank");}}
                            style={{background:"none",border:"none",color:"var(--afine-yellow-dk)",cursor:"pointer",fontSize:12,padding:0,marginTop:4}}>
                            <span className="emo">🗺️</span> {m.logradouro}, {m.numero}
                          </button>
                        )}
                        {m.dataPrevista&&<div style={{fontSize:11,color:"#7A7A7A",marginTop:4}}>Previsão: {fmtDate(m.dataPrevista)}</div>}
                        {m.descProntas?.length>0&&(
                          <div style={{marginTop:6,fontSize:11,color:"#4A4A4A"}}>
                            {m.descProntas.slice(0,2).join(" · ")}{m.descProntas.length>2&&`... +${m.descProntas.length-2}`}
                          </div>
                        )}
                      </div>
                      <div style={{display:"flex",flexDirection:"column",gap:6,alignItems:"flex-end"}}>
                        <button className="btn btn-primary" onClick={()=>setModal({manut:m})}>▶ Executar</button>
                        {m.osDigital&&<button className="btn btn-sm" onClick={()=>exportarOSParaPDF(m.osDigital,m)} style={{fontSize:11}}><span className="emo">📄</span> OS</button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── ABA: LISTA COMPLETA (gestor) ─────────────────── */}
      {aba==="lista" && (
        <>
          {loading&&<div className="spinner"/>}
          {!loading&&filtered.length===0&&<div className="empty-state"><div className="empty-icon">🔧</div><p>Nenhuma manutenção encontrada</p></div>}
          {!loading&&filtered.length>0&&(
            <>
            <div className="table-wrap desktop-only" style={{overflowX:"auto"}}>
              <table style={{minWidth:720}}>
                <thead><tr>
                  <th style={{minWidth:220}}>OT e agência</th>
                  <th style={{minWidth:150}}>Status</th>
                  <th style={{minWidth:150}}>Ação do fiscal</th>
                  <th style={{minWidth:120}}>Prazo</th>
                  <th style={{minWidth:110}}>Fiscal</th>
                </tr></thead>
                <tbody>
                  {filtered.map(m=>{
                    const aberta = !["CONCLUÍDA","CANCELADA"].includes(m.status);
                    const atrasada = m.dataPrevista && m.dataPrevista < hoje && aberta;
                    const prazo = emFunil ? prazoPrioridade(m, etapaSel) : m.dataPrevista;
                    const vencido = aberta && prazo && diasAte(prazo, hoje) < 0;
                    return (
                    <tr key={m.id} onClick={(e)=>setResumo({...m,_px:e.clientX,_py:e.clientY})} style={{background:atrasada?"rgba(198,40,40,.04)":"",cursor:"pointer"}} title="Clique para ver resumo">
                      <td style={{fontSize:12}}>
                        <div><span style={{fontWeight:700,color:"#185FA5"}}>{m.numeroCaso||m.numeroOT||"S/OT"}</span> · <strong>{m.agencia||m.agenciaNome||m.cliente||"–"}</strong></div>
                        <div style={{color:"#7A7A7A"}}>{m.sintoma||m.tipoServico||m.titulo||"–"}</div>
                      </td>
                      <td>
                        <span className={`badge ${statusBadge(m.status)}`} style={{fontSize:10}}>{rotuloStatus(m.status)}</span>
                        <div style={{marginTop:4}}><SeloOrcamento m={m}/></div>
                      </td>
                      <td><SeloAcao m={m} hoje={hoje}/></td>
                      <td style={{fontSize:12,whiteSpace:"nowrap",color:atrasada?"var(--vermelho)":"inherit",fontWeight:atrasada?700:400}}>
                        {fmtDate(m.dataPrevista)||"–"}
                        {aberta&&prazo&&(vencido||diasAte(prazo,hoje)<=7)&&(
                          <span style={{fontSize:10,display:"block",color:vencido?"var(--vermelho)":diasAte(prazo,hoje)<=3?"#8A5A00":"#2D6A1F"}}>
                            {prazo!==m.dataPrevista?"1º atend. ":""}{textoPrazo(prazo,hoje)}
                          </span>
                        )}
                        {aberta&&m.dataLimiteAtendimento&&<span style={{fontSize:10,display:"block",color:"#7A7A7A",fontWeight:400}}>1º atend. {fmtDate(m.dataLimiteAtendimento)}</span>}
                      </td>
                      <td style={{fontSize:12}}>{m.responsavelNome||"–"}</td>
                    </tr>
                  )})}
                </tbody>
              </table>
            </div>

            {/* ── Cards responsivos (visíveis em telas < 960px) ── */}
            <div className="rdo-cards-grid">
              {filtered.map(m => (
                <div key={m.id} className="rdo-card-item" onClick={()=>setResumo(m)} style={{borderLeft:`4px solid ${m.prioridade==="urgente"?"var(--vermelho)":m.prioridade==="alta"?"#F5A623":statusBadge(m.status)==="badge-green"?"var(--verde)":"#ccc"}`,cursor:"pointer"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div className="card-title">{m.titulo}</div>
                      <div style={{margin:"4px 0",display:"flex",gap:6,flexWrap:"wrap",alignItems:"flex-start"}}><SeloAcao m={m} hoje={hoje}/><SeloOrcamento m={m}/></div>
                      {m.agencia&&<div className="card-sub"><span className="emo">📍</span> {m.agencia}</div>}
                      {m.dataPrevista&&!["CONCLUÍDA","CANCELADA"].includes(m.status)&&(
                        <div className="card-sub" style={{color:diasAte(m.dataPrevista,hoje)<0?"var(--vermelho)":diasAte(m.dataPrevista,hoje)<=3?"#8A5A00":diasAte(m.dataPrevista,hoje)<=7?"#2D6A1F":"inherit"}}>
                          Limite {fmtDate(m.dataPrevista)} · {textoPrazo(m.dataPrevista,hoje)}
                        </div>
                      )}
                    </div>
                    <span className={`badge ${statusBadge(m.status)}`} style={{flexShrink:0}}>{rotuloStatus(m.status)}</span>
                  </div>
                  <div className="card-meta">
                    {m.cliente&&<span className="card-meta-item"><span className="emo">🏢</span> {m.cliente}</span>}
                    {m.responsavelNome&&<span className="card-meta-item"><span className="emo">👤</span> {m.responsavelNome}</span>}
                    {m.alocadoNomes?.length>0&&(
                      <span style={{fontSize:11,background:"var(--afine-yellow-lt)",color:"var(--afine-yellow-dk)",padding:"2px 8px",borderRadius:10,fontWeight:600}}>
                        <span className="emo">👷</span> {(m.alocadoNomes||[]).join(", ")}
                      </span>
                    )}
                  </div>
                  <div className="card-meta">
                    {m.prioridade&&<span className={`badge ${m.prioridade==="urgente"?"badge-red":m.prioridade==="alta"?"badge-amber":"badge-gray"}`} style={{fontSize:10}}>{m.prioridade}</span>}
                    {m.semOT?<span className="badge badge-amber" style={{fontSize:10}}>S/OT</span>:m.numeroOT?<span className="card-meta-item" style={{fontSize:11}}>OT: {m.numeroOT}</span>:null}
                    {m.osDigital?<span className="badge badge-green" style={{fontSize:10}}>✓ OS</span>:<span className="badge badge-gray" style={{fontSize:10}}>OS Pendente</span>}
                  </div>
                  {m.criadoPorNome&&<div style={{fontSize:11,color:"#aaa"}}>Criado por: {m.criadoPorNome}</div>}
                </div>
              ))}
            </div>
            </>
          )}
        </>
      )}

      {/* ── ABA: POR AGÊNCIA ────────────────────────────── */}
      {aba==="por_agencia" && (
        <div>
          {porCliente.length===0&&<div className="empty-state"><div className="empty-icon">🏢</div><p>Nenhum registro</p></div>}
          {porCliente.map(cli=>(
            <div key={cli.nome} style={{marginBottom:12}}>
              {/* Header do cliente — accordion */}
              <button
                onClick={()=>setClienteExpandido(clienteExpandido===cli.nome?null:cli.nome)}
                style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",
                  padding:"10px 14px",border:"none",borderRadius:8,cursor:"pointer",
                  background:"#1A1A1A",color:"#fff",textAlign:"left",marginBottom:4}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:16}}>🏢</span>
                  <div>
                    <div style={{fontWeight:700,fontSize:14,color:"#F5C400"}}>{cli.nome}</div>
                    <div style={{fontSize:11,color:"rgba(255,255,255,.5)",marginTop:1}}>
                      {Object.values(cli.agencias).flat().length} chamado(s) · {Object.keys(cli.agencias).length} agência(s)/loja(s)
                    </div>
                  </div>
                </div>
                <span style={{color:"#F5C400",fontSize:12,transform:clienteExpandido===cli.nome?"rotate(180deg)":"",transition:"transform .2s"}}>▼</span>
              </button>

              {/* Agências do cliente */}
              {clienteExpandido===cli.nome && Object.entries(cli.agencias).sort((a,b)=>a[0].localeCompare(b[0])).map(([ag,items])=>(
                <div key={ag} style={{marginLeft:16,marginBottom:8}}>
                  <div style={{fontWeight:600,fontSize:12,padding:"6px 10px",
                    background:"var(--cinza-lt)",borderRadius:6,marginBottom:4,
                    display:"flex",alignItems:"center",gap:6,
                    borderLeft:"3px solid var(--afine-yellow)"}}>
                    <span className="emo">🏪</span> {ag}
                    <span style={{fontSize:11,fontWeight:400,color:"#7A7A7A"}}>({items.length} chamado{items.length>1?"s":""})</span>
                    <span style={{marginLeft:"auto",fontSize:11,color:"var(--verde)"}}>
                      {items.filter(m=>m.status==="CONCLUÍDA").length} concluída{items.filter(m=>m.status==="CONCLUÍDA").length!==1?"s":""}
                    </span>
                  </div>
                  <div style={{marginLeft:8}}>
                    {items.map(m=><HistoricoCard key={m.id} manut={m} onEdit={()=>setModal({manut:m})} onResumo={setResumo}/>)}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* ── ABA: GARANTIAS ──────────────────────────────── */}
      {aba==="garantias" && (
        <div>
          {manuts.filter(m=>m.garantia==="SIM").length===0&&<div className="empty-state"><div className="empty-icon">🛡️</div><p>Nenhum item em garantia</p></div>}
          {manuts.filter(m=>m.garantia==="SIM").map(m=>{
            const venceu=m.vencGarantia&&m.vencGarantia<hoje;
            return (
              <div key={m.id} className="rdo-card" style={{borderLeft:`3px solid ${venceu?"var(--vermelho)":"var(--verde)"}`}}>
                <div className="rdo-header">
                  <div>
                    <div style={{fontWeight:600}}>{m.titulo}</div>
                    <div style={{fontSize:11,color:"#7A7A7A"}}>{m.agencia} · {m.cliente}</div>
                    <div style={{fontSize:12,color:venceu?"var(--vermelho)":"var(--verde)",fontWeight:600,marginTop:4}}>
                      {venceu?"⚠️ Garantia vencida em":"✓ Garantia até"} {fmtDate(m.vencGarantia)}
                    </div>
                  </div>
                  <div style={{display:"flex",gap:6,alignItems:"center"}}>
                    <span className={`badge ${statusBadge(m.status)}`}>{rotuloStatus(m.status)}</span>
                    <button className="btn btn-sm btn-icon" onClick={()=>setModal({manut:m})}>✏️</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── ABA: S/OT PENDENTE ──────────────────────────── */}
      {aba==="sem_ot" && (
        <div>
          <div className="alert alert-warning" style={{marginBottom:12,fontSize:12}}>⚠️ Atualize o número da OT assim que receber do cliente.</div>
          {manuts.filter(m=>m.semOT).length===0&&<div className="empty-state"><div className="empty-icon">✅</div><p>Nenhuma S/OT pendente</p></div>}
          {manuts.filter(m=>m.semOT).map(m=>(
            <div key={m.id} className="rdo-card" style={{borderLeft:"3px solid var(--afine-yellow-dk)"}}>
              <div className="rdo-header">
                <div>
                  <div style={{fontWeight:600}}>{m.titulo}</div>
                  <div style={{fontSize:11,color:"#7A7A7A"}}>{m.cliente} · {m.agencia} · {fmtDate(m.dataAbertura)}</div>
                </div>
                <button className="btn btn-sm btn-primary" onClick={()=>setModal({manut:m})}>Informar OT</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── ABA: CONCLUÍDAS (por cliente / agência) ── */}
      {aba==="concluidas" && (
        <div>
          <div className="search-bar">🔍<input placeholder="Buscar manutenção concluída..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
          {porClienteConcluidas.length===0&&<div className="empty-state"><div className="empty-icon">✅</div><p>Nenhuma manutenção concluída</p></div>}
          {porClienteConcluidas
            .map(cli=>({
              ...cli,
              agencias: Object.fromEntries(
                Object.entries(cli.agencias).map(([ag,items])=>[
                  ag,
                  items.filter(m=>!search||m.titulo?.toLowerCase().includes(search.toLowerCase())||m.agencia?.toLowerCase().includes(search.toLowerCase())||m.responsavelNome?.toLowerCase().includes(search.toLowerCase()))
                ]).filter(([,items])=>items.length>0)
              )
            }))
            .filter(cli=>Object.keys(cli.agencias).length>0)
            .map(cli=>(
            <div key={cli.nome} style={{marginBottom:12}}>
              <button
                onClick={()=>setClienteExpandido(clienteExpandido===("c_"+cli.nome)?null:("c_"+cli.nome))}
                style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",
                  padding:"10px 14px",border:"none",borderRadius:8,cursor:"pointer",
                  background:"#1A1A1A",color:"#fff",textAlign:"left",marginBottom:4}}>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:16}}>🏢</span>
                  <div>
                    <div style={{fontWeight:700,fontSize:14,color:"#F5C400"}}>{cli.nome}</div>
                    <div style={{fontSize:11,color:"rgba(255,255,255,.5)",marginTop:1}}>
                      {Object.values(cli.agencias).flat().length} concluída(s) · {Object.keys(cli.agencias).length} agência(s)/loja(s)
                    </div>
                  </div>
                </div>
                <span style={{color:"#F5C400",fontSize:12,transform:clienteExpandido===("c_"+cli.nome)?"rotate(180deg)":"",transition:"transform .2s"}}>▼</span>
              </button>
              {clienteExpandido===("c_"+cli.nome) && Object.entries(cli.agencias).sort((a,b)=>a[0].localeCompare(b[0])).map(([ag,items])=>(
                <div key={ag} style={{marginLeft:16,marginBottom:8}}>
                  <div style={{fontWeight:600,fontSize:12,padding:"6px 10px",
                    background:"var(--cinza-lt)",borderRadius:6,marginBottom:4,
                    display:"flex",alignItems:"center",gap:6,
                    borderLeft:"3px solid var(--verde)"}}>
                    <span className="emo">🏪</span> {ag}
                    <span style={{fontSize:11,fontWeight:400,color:"#7A7A7A"}}>({items.length} chamado{items.length>1?"s":""})</span>
                  </div>
                  <div style={{marginLeft:8}}>
                    {items.map(m=><HistoricoCard key={m.id} manut={m} onEdit={()=>setModal({manut:m})} onResumo={setResumo}/>)}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* ── Modal de Resumo Rápido ──────────────────────────── */}
      {resumo && (
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.55)",zIndex:1200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}
          onClick={()=>setResumo(null)}>
          <div style={{background:"#fff",borderRadius:10,width:"100%",maxWidth:640,maxHeight:"90vh",overflowY:"auto",boxShadow:"0 12px 48px rgba(0,0,0,.3)",display:"flex",flexDirection:"column"}}
            onClick={e=>e.stopPropagation()}>

            {/* Barra laranja topo */}
            <div style={{height:4,background:"var(--afine-gold,#F5A623)",borderRadius:"10px 10px 0 0",flexShrink:0}}/>

            {/* Header */}
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",padding:"16px 20px 14px",borderBottom:"1px solid #eee",flexShrink:0}}>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:11,color:"#999",fontWeight:600,letterSpacing:.5,textTransform:"uppercase",marginBottom:4}}>
                  OT {resumo.numeroCaso||resumo.numeroOT||"–"}
                </div>
                <div style={{fontWeight:700,fontSize:17,lineHeight:1.3,color:"#1a1a1a"}}>{resumo.titulo||resumo.sintoma||"(sem título)"}</div>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:10,marginLeft:14,flexShrink:0}}>
                <span className={`badge ${statusBadge(resumo.status)}`} style={{fontSize:11}}>{rotuloStatus(resumo.status)}</span>
                <button onClick={()=>setResumo(null)} style={{background:"none",border:"none",fontSize:20,cursor:"pointer",color:"#aaa",lineHeight:1,padding:2}}>×</button>
              </div>
            </div>

            {/* Botões no topo; continuam visíveis ao rolar */}
            <div className="barra-acoes" style={{padding:"12px 20px",borderBottom:"1px solid #eee",position:"sticky",top:0,zIndex:2,display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexShrink:0,background:"#fafafa"}}>
              <div style={{display:"flex",gap:6}}>
                {resumo.osDigital&&<button className="btn btn-sm" onClick={()=>{exportarOSParaPDF(resumo.osDigital,resumo);}} style={{fontSize:11}}><span className="emo">📄</span> OS</button>}
              </div>
              <div style={{display:"flex",gap:8}}>
                <button className="btn" onClick={()=>setResumo(null)}>Fechar</button>
                <button className="btn btn-primary" onClick={()=>{setResumo(null);setModal({manut:resumo});}}>✏️ Editar</button>
              </div>
            </div>

            {/* Body */}
            <div style={{padding:"18px 20px",display:"flex",flexDirection:"column",gap:16,flex:1}}>

              <SemOrcamento demanda={resumo} addToast={addToast} onLiberou={()=>setResumo(null)}/>
              <JuntarDemandas demanda={resumo} todas={manutsBrutas} addToast={addToast} onJuntou={()=>setResumo(null)}/>

              {/* Agência / Gestor */}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
                <div className="form-group" style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Agência</label>
                  <div style={{fontSize:13,fontWeight:600,color:"#1a1a1a"}}>{resumo.agencia||resumo.agenciaNome||"–"}</div>
                  {resumo.clienteNome&&<div style={{fontSize:11,color:"#888",marginTop:1}}>{resumo.clienteNome}</div>}
                </div>
                <div className="form-group" style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Gestor Afine</label>
                  <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.responsavelNome||"–"}</div>
                </div>
              </div>

              {/* Status + Aprovação + Criado por — oculto para campo */}
              {!isCampo&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:14}}>
                <div style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Status</label>
                  <span className={`badge ${statusBadge(resumo.status)}`} style={{fontSize:11}}>{rotuloStatus(resumo.status)}</span>
                </div>
                {resumo.statusAprovacao&&<div style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Processo de Aprovação</label>
                  <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.statusAprovacao}</div>
                </div>}
                {resumo.criadoPorSalesforce&&<div style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Criado por</label>
                  <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.criadoPorSalesforce}</div>
                </div>}
              </div>}

              {/* CPC / CPA — oculto para campo */}
              {!isCampo&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
                {["cpcAtendido","cpaAtendido"].map(key=>{
                  const val = resumo[key];
                  const label = key==="cpcAtendido"?"CPC Atendido":"CPA Atendido";
                  const marca = marcado(val);
                  const prazo = String((key==="cpaAtendido"&&resumo.dataLimiteAtendimento)||resumo.dataPrevista||"").slice(0,10);
                  const aberta = !["CONCLUÍDA","CANCELADA"].includes(resumo.status);
                  const atendido = marca===true;
                  // enquanto o limite não vence, fica "no prazo"; depois de vencido, "não atendido"
                  const noPrazo = !atendido && aberta && !!prazo && prazo>=hoje;
                  const naoAtendido = !atendido && !noPrazo && (marca===false || (aberta && !!prazo));
                  return (
                    <div key={key} style={{margin:0}}>
                      <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>{label}</label>
                      {atendido
                        ? <span style={{fontSize:12,background:"#E8F5E9",color:"#2E7D32",padding:"2px 10px",borderRadius:10,fontWeight:700}}>✓ ATENDIDO</span>
                        : noPrazo
                          ? <span style={{fontSize:12,background:"#E8F1FB",color:"#185FA5",padding:"2px 10px",borderRadius:10,fontWeight:700}}>NO PRAZO</span>
                        : naoAtendido
                          ? <span style={{fontSize:12,background:"#FEEBEE",color:"#C62828",padding:"2px 10px",borderRadius:10,fontWeight:700}}>✗ NÃO ATENDIDO</span>
                          : <span style={{fontSize:12,color:"#aaa"}}>–</span>}
                    </div>
                  );
                })}
              </div>}

              {/* Sintoma */}
              {resumo.sintoma&&(
                <div className="form-group" style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Sintoma</label>
                  <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.sintoma}</div>
                </div>
              )}

              {/* Descrição */}
              {(resumo.descExtra||resumo.descricao)&&(
                <div className="form-group" style={{margin:0}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Descrição</label>
                  <div style={{fontSize:13,color:"#333",lineHeight:1.6,whiteSpace:"pre-wrap",maxHeight:110,overflowY:"auto",background:"#f7f7f7",border:"1px solid #eee",borderRadius:6,padding:"8px 10px"}}>
                    {resumo.descExtra||resumo.descricao}
                  </div>
                </div>
              )}

              {/* Datas — oculto para campo */}
              {!isCampo&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:14}}>
                {[
                  {label:"Entrada",          val:fmtDate(resumo.dataCriacao||resumo.dataAbertura)},
                  {label:"Limite 1º Atend.", val:fmtDate(resumo.dataLimiteAtendimento)},
                  {label:"Limite Conclusão", val:fmtDate(resumo.dataPrevista),
                   alert:resumo.dataPrevista&&resumo.dataPrevista<hoje&&!["CONCLUÍDA","CANCELADA"].includes(resumo.status)},
                ].map(({label,val,alert})=>(
                  <div key={label} className="form-group" style={{margin:0}}>
                    <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>{label}</label>
                    <div style={{fontSize:13,fontWeight:alert?700:400,color:alert?"var(--vermelho)":"#1a1a1a"}}>{val||"–"}</div>
                  </div>
                ))}
              </div>}

              {/* Endereço */}
              {(resumo.logradouro||resumo.enderecoCompleto)&&(()=>{
                const endTexto = resumo.logradouro
                  ? `${resumo.logradouro}${resumo.numero?`, ${resumo.numero}`:""}${resumo.cidade?` — ${resumo.cidade}`:""} ${resumo.uf||""}`
                  : resumo.enderecoCompleto;
                const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endTexto)}`;
                return (
                  <div className="form-group" style={{margin:0}}>
                    <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Endereço</label>
                    <div style={{fontSize:13,color:"#1a1a1a"}}>{endTexto}</div>
                    <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                      style={{fontSize:12,color:"#185FA5",textDecoration:"none",display:"inline-flex",alignItems:"center",gap:4,marginTop:4}}>
                      <span className="emo">🗺️</span> Abrir navegação
                    </a>
                  </div>
                );
              })()}

              {/* SLA — oculto para campo */}
              {!isCampo&&(resumo.slaAtendimento||resumo.slaConclusao)&&(
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
                  {resumo.slaAtendimento&&(
                    <div className="form-group" style={{margin:0}}>
                      <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>SLA Atendimento</label>
                      <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.slaAtendimento}</div>
                    </div>
                  )}
                  {resumo.slaConclusao&&(
                    <div className="form-group" style={{margin:0}}>
                      <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>SLA Conclusão</label>
                      <div style={{fontSize:13,color:"#1a1a1a"}}>{resumo.slaConclusao}</div>
                    </div>
                  )}
                </div>
              )}

              {/* Observações */}
              {(resumo.obs||resumo.observacoesLog?.length>0)&&(
                <div style={{marginBottom:12}}>
                  <label style={{fontSize:11,color:"#888",fontWeight:600,display:"block",marginBottom:4}}>Observações</label>
                  <ListaObservacoes itens={resumo.observacoesLog} antiga={resumo.obs}/>
                </div>
              )}
            </div>

            {/* Demandas próximas */}
            {isGestor && (
              <div style={{padding:"0 20px 12px"}}>
                <DemandasProximas demanda={resumo}/>
              </div>
            )}
          </div>
        </div>
      )}

      {modal&&(
        <ManutencaoModal
          manut={modal.manut}
          obraId={obraAtual}
          funcionarios={funcionarios}
          clientes={clientes}
          criadoPor={{ nome:userProfile?.nome||currentUser?.email, uid:currentUser?.uid }}
          onClose={()=>setModal(null)}
          addToast={addToast}
          todasManuts={todasDemandas}
        />
      )}
    </div>
  );
}
