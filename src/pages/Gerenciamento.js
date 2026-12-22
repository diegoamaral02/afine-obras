// src/pages/Gerenciamento.js — v3: dashboard, filtros avançados, export lista, dias atraso, docs
import { semEmoji } from "../utils/semEmoji";
import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { collection, onSnapshot, addDoc, doc, query, orderBy, limit } from "firebase/firestore";
import { db } from "../firebase";
import { fmtDate, statusBadge } from "../utils/helpers";
import { useAuth } from "../contexts/AuthContext";
import Modal from "../components/Modal";
import { useToast } from "../hooks/useToast";
import { isGestorOuAdm, isCampo as isCampoHelper } from "../constants/departamentos";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { useAnalistasPorTipo } from "./AnalistasContatos";
import LancamentoReceberModal from "../components/LancamentoReceberModal";

// ── CONSTANTES ────────────────────────────────────────────────────────────────
const TIPOS_DEMANDA = [
  {
    grupo: "GRANDES OBRAS",
    itens: ["Espaço Itaú", "Plano Diretor", "Reforma e Remanejamento"],
  },
  {
    grupo: "PONTUAL",
    itens: [
      "Pequenas Intervenções", "IONs", "Unificadas", "Retrofit",
      "Espaço Itaú Simplificado", "Auto Atendimento", "Cobertura",
      "Infiltração", "Espaço Person", "Encerramento", "Desmobilização",
      "Demanda Pontual",
    ],
  },
];

const STATUS_LIST = [
  "AGENDAMENTO","SOLICITAÇÃO MATERIAL","EXECUÇÃO",
  "ANDAMENTO DEMANDA EXTRA","SUSPENSA",
  "FINALIZADA — EXEC. DOCUMENTAÇÃO","CONCLUÍDA","CANCELADA",
];
const STATUS_GMUD = ["PENDENTE","ENVIADA","APROVADA","EXECUTADA","CANCELADA"];
const STATUS_ENCERRADOS = new Set(["CONCLUÍDA","CANCELADA","FINALIZADA — EXEC. DOCUMENTAÇÃO"]);

function statusGerBadge(s) {
  const m = {
    "AGENDAMENTO":"badge-amber","SOLICITAÇÃO MATERIAL":"badge-amber",
    "EXECUÇÃO":"badge-blue","ANDAMENTO DEMANDA EXTRA":"badge-blue",
    "SUSPENSA":"badge-red","CANCELADA":"badge-gray",
    "FINALIZADA — EXEC. DOCUMENTAÇÃO":"badge-amber","CONCLUÍDA":"badge-green",
  };
  return m[s]||"badge-gray";
}

function isAtrasada(d) {
  if (STATUS_ENCERRADOS.has(d.status)) return false;
  if (!d.terminoPrevisto) return false;
  return new Date().toISOString().split("T")[0] > d.terminoPrevisto;
}

function diasAtraso(d) {
  if (!isAtrasada(d) || !d.terminoPrevisto) return 0;
  const diff = new Date() - new Date(d.terminoPrevisto + "T00:00:00");
  return Math.floor(diff / 86400000);
}

function exportarExcelLista(demandas) {
  const esc = v => String(v||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const rows = demandas.map(d=>`
  <Row>
    <Cell><Data ss:Type="String">${esc(d.clienteNome)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.agenciaNome)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.tipoDemanda)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.status)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.responsavel)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(fmtDate(d.inicio))}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(fmtDate(d.terminoPrevisto))}</Data></Cell>
    <Cell><Data ss:Type="String">${isAtrasada(d)?"SIM — "+diasAtraso(d)+" dias":""}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.gmudNumero)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.gmudStatus)}</Data></Cell>
    <Cell><Data ss:Type="Number">${Number(d.orcConstrutora)||0}</Data></Cell>
    <Cell><Data ss:Type="Number">${Number(d.orcInstaladora)||0}</Data></Cell>
    <Cell><Data ss:Type="String">${d.enviadoFinanceiro?"Sim":"Não"}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.projSAP)}</Data></Cell>
    <Cell><Data ss:Type="String">${esc(d.codUPE)}</Data></Cell>
    <Cell><Data ss:Type="Number">${(d.historico||[]).length}</Data></Cell>
  </Row>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Gerenciamento"><Table>
  <Row>
    <Cell ss:StyleID="h"><Data ss:Type="String">Cliente</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Agência</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Tipo</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Status</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Responsável</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Início</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Término previsto</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Atraso</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">GMUD Nº</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">GMUD Status</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Orç. Construtora</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Orç. Instaladora</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Enviado Financeiro</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Proj SAP</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">COD UPE</Data></Cell>
    <Cell ss:StyleID="h"><Data ss:Type="String">Qtd. Atualizações</Data></Cell>
  </Row>
  ${rows}
</Table></Worksheet>
</Workbook>`;
  const blob = new Blob([xml], {type:"application/vnd.ms-excel;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Gerenciamento_Lista_${new Date().toISOString().slice(0,10)}.xls`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── COMPRESSÃO DE IMAGEM (base64, igual PhotoUploader existente) ──────────────
function comprimirImagem(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const MAX = 800;
        let { width, height } = img;
        if (width > MAX || height > MAX) {
          if (width > height) { height = Math.round(height * MAX / width); width = MAX; }
          else { width = Math.round(width * MAX / height); height = MAX; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve({ base64: canvas.toDataURL("image/jpeg", 0.70), nome: file.name });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ── PDF / EXCEL ───────────────────────────────────────────────────────────────
function gerarPDFDemanda(d) {
  const rows = (d.historico||[]).map(h => `
    <tr>
      <td style="padding:6px 10px;font-size:11px;color:#555;white-space:nowrap">
        ${h.data ? new Date(h.data).toLocaleString("pt-BR") : "–"}<br/>
        <b>${h.autor||"–"}</b>
      </td>
      <td style="padding:6px 10px;font-size:11px">
        ${(h.eventos||[]).map(ev=>`<span style="background:#F3F2EF;padding:1px 6px;border-radius:8px;margin-right:4px;font-size:10px;font-weight:600">✓ ${ev}</span>`).join("")}
        ${h.nota ? `<div style="margin-top:4px">${h.nota}</div>` : ""}
        ${(h.fotos||[]).length > 0 ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px">${(h.fotos||[]).map(f=>`<img src="${f.base64}" style="width:80px;height:60px;object-fit:cover;border-radius:4px;border:1px solid #ddd"/>`).join("")}</div>` : ""}
      </td>
    </tr>`).join("");

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"/><title>Relatório — ${d.agenciaNome||""}</title>
<style>
  body{font-family:Arial,sans-serif;color:#1A1A1A;margin:0;padding:0}
  .header{background:#1A1A1A;color:#F5C400;padding:20px 30px;display:flex;justify-content:space-between;align-items:center}
  .header h1{margin:0;font-size:18px}
  .header p{margin:0;font-size:11px;color:rgba(255,255,255,.6)}
  .section{margin:20px 30px}
  .section h2{font-size:12px;font-weight:700;color:#7A7A7A;text-transform:uppercase;letter-spacing:.06em;border-bottom:2px solid #F5C400;padding-bottom:4px;margin-bottom:12px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:8px}
  .cell{background:#F3F2EF;border-radius:6px;padding:8px 10px}
  .cell .label{font-size:9px;color:#7A7A7A;text-transform:uppercase;margin-bottom:2px}
  .cell .value{font-size:11px;font-weight:600}
  table{width:100%;border-collapse:collapse}
  th{background:#1A1A1A;color:#F5C400;font-size:10px;padding:8px 10px;text-align:left;font-weight:700;text-transform:uppercase}
  tr:nth-child(even){background:#F9F8F6}
  .badge{display:inline-block;padding:2px 8px;border-radius:8px;font-size:10px;font-weight:700}
  .badge-green{background:#E4F3EC;color:#195A2C}
  .badge-blue{background:#E6F1FB;color:#0C447C}
  .badge-amber{background:#FCEDC4;color:#7A5400}
  .badge-red{background:#FDEAEA;color:#A32D2D}
  .badge-gray{background:#F0EFEC;color:#555}
  .atrasada{background:#FDEAEA;color:#A32D2D;padding:2px 8px;border-radius:8px;font-size:10px;font-weight:700}
</style>
</head>
<body>
<div class="header">
  <div>
    <h1>AFINE — Relatório de Demanda</h1>
    <p>${d.clienteNome||""} · ${d.agenciaNome||""}</p>
  </div>
  <div style="text-align:right">
    <div class="badge badge-${statusGerBadge(d.status).replace('badge-','')}">${d.status}</div>
    ${isAtrasada(d)?'<div class="atrasada" style="margin-top:4px">⚠️ ATRASADA</div>':''}
    <p style="font-size:10px;color:rgba(255,255,255,.5);margin:4px 0 0">Gerado em ${new Date().toLocaleString("pt-BR")}</p>
  </div>
</div>

<div class="section">
  <h2>Identificação</h2>
  <div class="grid">
    <div class="cell"><div class="label">Tipo de demanda</div><div class="value">${d.tipoDemanda||"–"}</div></div>
    <div class="cell"><div class="label">Responsável</div><div class="value">${d.responsavel||"–"}</div></div>
    <div class="cell"><div class="label">Gestor cliente</div><div class="value">${d.gestorCliente||"–"}</div></div>
    <div class="cell"><div class="label">Início</div><div class="value">${fmtDate(d.inicio)||"–"}</div></div>
    <div class="cell"><div class="label">Término previsto</div><div class="value">${fmtDate(d.terminoPrevisto)||"–"}</div></div>
    <div class="cell"><div class="label">Termo chaves</div><div class="value">${d.termoChaves||"–"}</div></div>
  </div>
</div>

<div class="section">
  <h2>Empresas e Códigos</h2>
  <div class="grid">
    <div class="cell"><div class="label">Construtora</div><div class="value">${d.construtora||"–"}</div></div>
    <div class="cell"><div class="label">Instaladora</div><div class="value">${d.instaladora||"–"}</div></div>
    <div class="cell"><div class="label">Proj SAP</div><div class="value">${d.projSAP||"–"}</div></div>
    <div class="cell"><div class="label">COD UPE</div><div class="value">${d.codUPE||"–"}</div></div>
    <div class="cell"><div class="label">Reserva Material</div><div class="value">${d.reservaMaterial||"–"}</div></div>
    <div class="cell"><div class="label">Autodesk</div><div class="value">${d.formAutodesk?"✓ Enviado":"Pendente"}</div></div>
  </div>
</div>

${d.gmudNumero||d.gmudData ? `
<div class="section">
  <h2>GMUD</h2>
  <div class="grid">
    <div class="cell"><div class="label">Número</div><div class="value">${d.gmudNumero||"–"}</div></div>
    <div class="cell"><div class="label">Data da janela</div><div class="value">${fmtDate(d.gmudData)||"–"}</div></div>
    <div class="cell"><div class="label">Status</div><div class="value">${d.gmudStatus||"–"}</div></div>
  </div>
  ${d.gmudObs?`<div class="cell" style="margin-top:4px"><div class="label">Observação</div><div class="value">${d.gmudObs}</div></div>`:""}
</div>` : ""}

${d.orcConstrutora||d.orcInstaladora ? `
<div class="section">
  <h2>Financeiro</h2>
  <div class="grid">
    ${d.orcConstrutora?`<div class="cell"><div class="label">Orç. Construtora</div><div class="value">R$ ${Number(d.orcConstrutora).toLocaleString("pt-BR",{minimumFractionDigits:2})}</div></div>`:""}
    ${d.orcInstaladora?`<div class="cell"><div class="label">Orç. Instaladora</div><div class="value">R$ ${Number(d.orcInstaladora).toLocaleString("pt-BR",{minimumFractionDigits:2})}</div></div>`:""}
    ${d.medicaoConstrutora?`<div class="cell"><div class="label">Medição Construtora</div><div class="value">${d.medicaoConstrutora}</div></div>`:""}
  </div>
</div>` : ""}

<div class="section">
  <h2>Histórico de Atualizações (${(d.historico||[]).length})</h2>
  ${(d.historico||[]).length === 0 ? '<p style="font-size:12px;color:#aaa">Nenhuma atualização registrada.</p>' : `
  <table>
    <thead><tr><th style="width:160px">Data / Autor</th><th>Eventos e Notas</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`}
</div>

</body></html>`;

  const blob = new Blob([html], {type:"text/html;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Relatorio_${(d.agenciaNome||"demanda").replace(/\s+/g,"_")}_${new Date().toISOString().slice(0,10)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

function gerarExcelDemanda(d) {
  const esc = v => String(v||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const hist = (d.historico||[]).map(h=>`
    <Row>
      <Cell><Data ss:Type="String">${esc(h.data?new Date(h.data).toLocaleString("pt-BR"):"")}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(h.autor)}</Data></Cell>
      <Cell><Data ss:Type="String">${esc((h.eventos||[]).join(", "))}</Data></Cell>
      <Cell><Data ss:Type="String">${esc(h.nota)}</Data></Cell>
      <Cell><Data ss:Type="Number">${(h.fotos||[]).length}</Data></Cell>
    </Row>`).join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Dados"><Table>
  <Row><Cell ss:MergeAcross="1"><Data ss:Type="String">AFINE ERP — ${esc(d.agenciaNome)} · ${esc(d.tipoDemanda)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Campo</Data></Cell><Cell><Data ss:Type="String">Valor</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Cliente</Data></Cell><Cell><Data ss:Type="String">${esc(d.clienteNome)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Agência</Data></Cell><Cell><Data ss:Type="String">${esc(d.agenciaNome)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Tipo</Data></Cell><Cell><Data ss:Type="String">${esc(d.tipoDemanda)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Status</Data></Cell><Cell><Data ss:Type="String">${esc(d.status)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Responsável</Data></Cell><Cell><Data ss:Type="String">${esc(d.responsavel)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Gestor cliente</Data></Cell><Cell><Data ss:Type="String">${esc(d.gestorCliente)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Início</Data></Cell><Cell><Data ss:Type="String">${esc(fmtDate(d.inicio))}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Término previsto</Data></Cell><Cell><Data ss:Type="String">${esc(fmtDate(d.terminoPrevisto))}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Construtora</Data></Cell><Cell><Data ss:Type="String">${esc(d.construtora)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Instaladora</Data></Cell><Cell><Data ss:Type="String">${esc(d.instaladora)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Proj SAP</Data></Cell><Cell><Data ss:Type="String">${esc(d.projSAP)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">COD UPE</Data></Cell><Cell><Data ss:Type="String">${esc(d.codUPE)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Reserva Material</Data></Cell><Cell><Data ss:Type="String">${esc(d.reservaMaterial)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">GMUD Número</Data></Cell><Cell><Data ss:Type="String">${esc(d.gmudNumero)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">GMUD Data</Data></Cell><Cell><Data ss:Type="String">${esc(fmtDate(d.gmudData))}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">GMUD Status</Data></Cell><Cell><Data ss:Type="String">${esc(d.gmudStatus)}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Orç. Construtora</Data></Cell><Cell><Data ss:Type="Number">${Number(d.orcConstrutora)||0}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Orç. Instaladora</Data></Cell><Cell><Data ss:Type="Number">${Number(d.orcInstaladora)||0}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Autodesk</Data></Cell><Cell><Data ss:Type="String">${d.formAutodesk?"Enviado":"Pendente"}</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Enviado Financeiro</Data></Cell><Cell><Data ss:Type="String">${d.enviadoFinanceiro?"Sim":"Não"}</Data></Cell></Row>
</Table></Worksheet>
<Worksheet ss:Name="Histórico"><Table>
  <Row>
    <Cell><Data ss:Type="String">Data/Hora</Data></Cell>
    <Cell><Data ss:Type="String">Autor</Data></Cell>
    <Cell><Data ss:Type="String">Eventos</Data></Cell>
    <Cell><Data ss:Type="String">Nota</Data></Cell>
    <Cell><Data ss:Type="String">Fotos</Data></Cell>
  </Row>
  ${hist}
</Table></Worksheet>
</Workbook>`;

  const blob = new Blob([xml], {type:"application/vnd.ms-excel;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Gerenciamento_${(d.agenciaNome||"demanda").replace(/\s+/g,"_")}_${new Date().toISOString().slice(0,10)}.xls`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── MODAL EXCLUSÃO ────────────────────────────────────────────────────────────
function ModalExclusao({ nome, onConfirmar, onCancelar }) {
  const [digitado, setDigitado] = useState("");
  const ok = digitado.trim().toLowerCase() === (nome||"").trim().toLowerCase();
  return (
    <div onClick={onCancelar} style={{position:"fixed",inset:0,zIndex:400,background:"rgba(10,10,10,.65)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div onClick={e=>e.stopPropagation()} style={{background:"#fff",borderRadius:12,width:"min(460px,94vw)",boxShadow:"0 24px 64px rgba(0,0,0,.28)",overflow:"hidden"}}>
        <div style={{background:"#1A1A1A",padding:"14px 20px",display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:20}}>🗑️</span>
          <div style={{fontWeight:700,fontSize:15,color:"var(--vermelho,#BD3838)"}}>Excluir demanda</div>
        </div>
        <div style={{padding:"20px",display:"flex",flexDirection:"column",gap:14}}>
          <div style={{background:"#fff0f0",border:"1px solid rgba(189,56,56,.25)",borderRadius:8,padding:"10px 14px",fontSize:13,color:"var(--vermelho,#BD3838)",fontWeight:600}}>
            ⚠️ Esta ação é <strong>irreversível</strong>.
          </div>
          <div style={{fontSize:13,color:"#555"}}>Digite o nome da demanda: <strong>"{nome}"</strong></div>
          <input type="text" value={digitado} onChange={e=>setDigitado(e.target.value)} placeholder={nome} autoFocus
            style={{padding:"9px 12px",border:`1px solid ${ok?"var(--verde,#1E7A3C)":digitado?"var(--vermelho,#BD3838)":"#ddd"}`,borderRadius:7,fontSize:13,outline:"none"}}/>
          {ok&&<span style={{fontSize:11,color:"var(--verde,#1E7A3C)",fontWeight:600}}>✓ Confirmado</span>}
          <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
            <button onClick={onCancelar} style={{padding:"9px 20px",border:"1px solid #ddd",borderRadius:8,background:"#fff",cursor:"pointer",fontSize:13}}>Cancelar</button>
            <button onClick={onConfirmar} disabled={!ok} style={{padding:"9px 22px",border:"none",borderRadius:8,background:ok?"var(--vermelho,#BD3838)":"#e0e0e0",color:ok?"#fff":"#aaa",cursor:ok?"pointer":"not-allowed",fontSize:13,fontWeight:700}}>Excluir definitivamente</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── MODAL ATUALIZAÇÃO (com fotos) ─────────────────────────────────────────────
function ModalAtualizacao({ demanda, onClose, addToast }) {
  const { userProfile, currentUser } = useAuth();
  const [nota, setNota] = useState("");
  const [eventosSel, setEventosSel] = useState([]);
  const [fotos, setFotos] = useState([]);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef();

  const eventos = demanda.eventosConfig || [];

  function toggleEvento(ev) {
    setEventosSel(prev => prev.includes(ev) ? prev.filter(e=>e!==ev) : [...prev, ev]);
  }

  async function handleFotos(e) {
    const files = Array.from(e.target.files);
    const comprimidas = await Promise.all(files.map(comprimirImagem));
    setFotos(prev=>[...prev, ...comprimidas.map(f=>({...f, addedAt:new Date().toISOString()}))]);
  }

  async function salvar() {
    if (!nota.trim() && eventosSel.length === 0 && fotos.length === 0) {
      addToast("Selecione um evento, escreva uma nota ou adicione uma foto.","error"); return;
    }
    setSaving(true);
    const entrada = {
      data: new Date().toISOString(),
      autor: userProfile?.nome || "–",
      autorId: currentUser?.uid,
      eventos: eventosSel,
      nota: nota.trim(),
      fotos: fotos,
    };
    const historico = [...(demanda.historico || []), entrada];
    try {
      await updateComAuditoria("gerenciamento", demanda.id, { historico, updatedAt: new Date().toISOString() }, currentUser?.uid, userProfile?.nome);
      addToast("Atualização registrada!");
      onClose();
    } catch(e) { addToast("Erro ao registrar: "+e.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title="📝 Registrar atualização" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={salvar} disabled={saving}>{saving?"Salvando...":"Registrar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        {eventos.length > 0 && (
          <div className="form-group">
            <label>Eventos ocorridos</label>
            <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:180,overflowY:"auto",padding:"6px 8px",border:"1px solid var(--border)",borderRadius:7,background:"#fafafa"}}>
              {eventos.map(ev=>(
                <label key={ev} style={{display:"flex",alignItems:"center",gap:8,fontSize:12.5,cursor:"pointer",padding:"3px 0"}}>
                  <input type="checkbox" checked={eventosSel.includes(ev)} onChange={()=>toggleEvento(ev)} style={{accentColor:"#1A1A1A"}}/>
                  {ev}
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="form-group">
          <label>Nota</label>
          <textarea value={nota} onChange={e=>setNota(e.target.value)} rows={3} placeholder="Descreva o que ocorreu..."/>
        </div>
        {/* Upload de fotos */}
        <div className="form-group">
          <label>Fotos</label>
          <input ref={fileRef} type="file" accept="image/*" multiple capture="environment" style={{display:"none"}} onChange={handleFotos}/>
          <button type="button" onClick={()=>fileRef.current.click()}
            style={{padding:"8px 14px",border:"1px dashed #F5C400",borderRadius:8,background:"#fffbea",cursor:"pointer",fontSize:12.5,fontWeight:600,color:"#1A1A1A"}}>
            <span className="emo">📷</span> Adicionar fotos {fotos.length>0?`(${fotos.length})`:""}
          </button>
          {fotos.length > 0 && (
            <div style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:8}}>
              {fotos.map((f,i)=>(
                <div key={i} style={{position:"relative"}}>
                  <img src={f.base64} alt="" style={{width:64,height:48,objectFit:"cover",borderRadius:5,border:"1px solid #ddd"}}/>
                  <button onClick={()=>setFotos(prev=>prev.filter((_,j)=>j!==i))}
                    style={{position:"absolute",top:-4,right:-4,background:"#BD3838",border:"none",borderRadius:"50%",width:16,height:16,cursor:"pointer",color:"#fff",fontSize:10,display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>✕</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── MODAL CONFIGURAR EVENTOS ──────────────────────────────────────────────────
function ModalConfigurarEventos({ demanda, onClose, addToast }) {
  const { userProfile, currentUser } = useAuth();
  const [eventos, setEventos] = useState(demanda.eventosConfig || []);
  const [novoEvento, setNovoEvento] = useState("");
  const [saving, setSaving] = useState(false);

  function adicionar() {
    const t = novoEvento.trim();
    if (!t || eventos.includes(t)) return;
    setEventos(prev=>[...prev, t]);
    setNovoEvento("");
  }

  async function salvar() {
    setSaving(true);
    try {
      await updateComAuditoria("gerenciamento", demanda.id, { eventosConfig: eventos, updatedAt: new Date().toISOString() }, currentUser?.uid, userProfile?.nome);
      addToast("Eventos salvos!");
      onClose();
    } catch(e) { addToast("Erro: "+e.message,"error"); }
    setSaving(false);
  }

  return (
    <Modal title="⚙️ Configurar eventos do histórico" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={salvar} disabled={saving}>{saving?"Salvando...":"Salvar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <div style={{fontSize:12,color:"#7A7A7A"}}>Eventos predefinidos para registrar no histórico desta demanda. Cada cliente pode ter eventos diferentes.</div>
        <div style={{display:"flex",gap:8}}>
          <input value={novoEvento} onChange={e=>setNovoEvento(e.target.value)}
            onKeyDown={e=>e.key==="Enter"&&adicionar()}
            placeholder="Ex: GMUD enviada" style={{flex:1,padding:"7px 10px",border:"1px dashed #F5C400",borderRadius:7,fontSize:12.5,background:"#fffbea",outline:"none"}}/>
          <button className="btn btn-sm btn-primary" onClick={adicionar}>+ Adicionar</button>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:280,overflowY:"auto"}}>
          {eventos.length === 0 && <div style={{fontSize:12,color:"#aaa",textAlign:"center",padding:16}}>Nenhum evento cadastrado.</div>}
          {eventos.map((ev,i)=>(
            <div key={i} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"7px 10px",background:"#F3F2EF",borderRadius:6,fontSize:12.5}}>
              <span>{ev}</span>
              <button onClick={()=>setEventos(prev=>prev.filter((_,j)=>j!==i))}
                style={{background:"none",border:"none",cursor:"pointer",color:"#BD3838",fontSize:14,padding:0,lineHeight:1}}>✕</button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

// ── MODAL DEMANDA ─────────────────────────────────────────────────────────────
const STATUS_FINALIZA = new Set(["CONCLUÍDA","FINALIZADA — EXEC. DOCUMENTAÇÃO"]);

function DemandaModal({ demanda, clientes, onClose, addToast }) {
  const { userProfile, currentUser } = useAuth();
  const isNova = !demanda?.id;
  const [gestores, setGestores] = useState([]);
  const [lancamentoReceber, setLancamentoReceber] = useState(null); // dados para o modal financeiro

  useEffect(() => {
    const DEPS_GESTOR = ["gestao","adm","financeiro","comercial","fiscal","compras","encarregado","gestor"];
    const unsub = onSnapshot(query(collection(db, "usuarios"), limit(200)), snap => {
      const lista = snap.docs
        .map(d => ({ ...d.data() }))
        .filter(u => u.adm === true || DEPS_GESTOR.includes(u.departamento || u.perfil || ""))
        .map(u => u.nome || u.email || "")
        .filter(Boolean)
        .sort();
      setGestores([...new Set(lista)]);
    });
    return unsub;
  }, []); // eslint-disable-line

  const [form, setForm] = useState({
    clienteId:          demanda?.clienteId         || "",
    clienteNome:        demanda?.clienteNome        || "",
    agenciaId:          demanda?.agenciaId          || "",
    agenciaNome:        demanda?.agenciaNome        || "",
    tipoDemanda:        demanda?.tipoDemanda        || "",
    status:             demanda?.status             || "AGENDAMENTO",
    responsavel:        demanda?.responsavel        || userProfile?.nome || "",
    gestorCliente:      demanda?.gestorCliente      || "",
    inicio:             demanda?.inicio             || "",
    terminoPrevisto:    demanda?.terminoPrevisto    || "",
    termoChaves:        demanda?.termoChaves        || "",
    construtora:        demanda?.construtora        || "",
    construtoraContato: demanda?.construtoraContato || "",
    instaladora:        demanda?.instaladora        || "",
    fornecedorACM:      demanda?.fornecedorACM      || "",
    projSAP:            demanda?.projSAP            || "",
    codUPE:             demanda?.codUPE             || "",
    reservaMaterial:    demanda?.reservaMaterial    || "",
    formAutodesk:       demanda?.formAutodesk       || false,
    gmudNumero:         demanda?.gmudNumero         || "",
    gmudData:           demanda?.gmudData           || "",
    gmudStatus:         demanda?.gmudStatus         || "PENDENTE",
    gmudObs:            demanda?.gmudObs            || "",
    orcConstrutora:     demanda?.orcConstrutora     || "",
    orcInstaladora:     demanda?.orcInstaladora     || "",
    medicaoConstrutora: demanda?.medicaoConstrutora || "",
    docConstrutora:     demanda?.docConstrutora     || "",
    docAfine:           demanda?.docAfine           || "",
    entradaGestor:      demanda?.entradaGestor      || "",
    enviadoFinanceiro:  demanda?.enviadoFinanceiro  || false,
    eventosConfig:      demanda?.eventosConfig      || [],
    valorOrcamento:     demanda?.valorOrcamento     || "",
  });

  const [saving, setSaving] = useState(false);
  function set(f,v) { setForm(p=>({...p,[f]:v})); }

  const analistasDoTipo = useAnalistasPorTipo(form.tipoDemanda, form.clienteId);
  const clienteSel = clientes.find(c=>c.id===form.clienteId);
  const agencias = clienteSel?.agencias || [];

  // Tipos de demanda do cliente selecionado — carregados do Firestore
  const [tiposDemandaCliente, setTiposDemandaCliente] = useState([]);
  useEffect(() => {
    if (!form.clienteId) { setTiposDemandaCliente([]); return; }
    const unsub = onSnapshot(
      doc(db, "configuracoes", `tipos_demanda_${form.clienteId}`),
      snap => setTiposDemandaCliente(snap.exists() ? (snap.data().grupos || []) : [])
    );
    return unsub;
  }, [form.clienteId]); // eslint-disable-line

  function selecionarCliente(id) {
    const c = clientes.find(x=>x.id===id);
    setForm(p => ({
      ...p,
      clienteId:   id,
      clienteNome: c?.razaoSocial||c?.nomeFantasia||c?.nome||"",
      agenciaId:   "",
      agenciaNome: "",
      tipoDemanda: "",
    }));
  }

  function selecionarAgencia(id) {
    const ag = agencias.find(a=>a.id===id);
    set("agenciaId", id);
    set("agenciaNome", ag ? `${ag.numero||""} ${ag.nome||""}`.trim() : "");
  }

  async function salvar() {
    if (!form.clienteId || !form.agenciaId || !form.tipoDemanda || !form.status) {
      addToast("Cliente, agência, tipo e status são obrigatórios.","error"); return;
    }
    setSaving(true);
    const agora = new Date().toISOString();
    const payload = {
      clienteId:form.clienteId, clienteNome:form.clienteNome,
      agenciaId:form.agenciaId, agenciaNome:form.agenciaNome,
      tipoDemanda:form.tipoDemanda,
      status:form.status, responsavel:form.responsavel,
      gestorCliente:form.gestorCliente, inicio:form.inicio,
      terminoPrevisto:form.terminoPrevisto, termoChaves:form.termoChaves,
      construtora:form.construtora, construtoraContato:form.construtoraContato,
      instaladora:form.instaladora, fornecedorACM:form.fornecedorACM,
      projSAP:form.projSAP, codUPE:form.codUPE,
      reservaMaterial:form.reservaMaterial, formAutodesk:form.formAutodesk,
      gmudNumero:form.gmudNumero, gmudData:form.gmudData,
      gmudStatus:form.gmudStatus, gmudObs:form.gmudObs,
      valorOrcamento:form.valorOrcamento ? Number(form.valorOrcamento) : 0,
      orcConstrutora:form.orcConstrutora, orcInstaladora:form.orcInstaladora,
      medicaoConstrutora:form.medicaoConstrutora,
      docConstrutora:form.docConstrutora, docAfine:form.docAfine,
      entradaGestor:form.entradaGestor, enviadoFinanceiro:form.enviadoFinanceiro,
      eventosConfig:form.eventosConfig, updatedAt:agora,
    };
    // Registra data de conclusão apenas na primeira vez que status muda para encerrado
    const eraEncerrada = demanda && STATUS_ENCERRADOS.has(demanda.status);
    if (STATUS_ENCERRADOS.has(form.status) && !eraEncerrada) payload.concluidaEm = agora;
    try {
      if (isNova) {
        await addComAuditoria("gerenciamento",{...payload,historico:[],createdAt:agora},currentUser?.uid,userProfile?.nome);
        addToast("Demanda criada!");
      } else {
        await updateComAuditoria("gerenciamento",demanda.id,payload,currentUser?.uid,userProfile?.nome);
        addToast("Demanda atualizada!");
      }
      // Ao finalizar demanda sem lançamento gerado, abre modal financeiro
      if (STATUS_FINALIZA.has(form.status) && !demanda?.lancamentoReceberGerado) {
        const agencia = form.agenciaNome ? ` — ${form.agenciaNome}` : "";
        const proxMes = new Date(); proxMes.setMonth(proxMes.getMonth() + 1);
        const venc15  = `${proxMes.getFullYear()}-${String(proxMes.getMonth()+1).padStart(2,"0")}-15`;
        setLancamentoReceber({
          descricao: `${form.tipoDemanda}${agencia}`.trim(),
          obraId:    "",
          obraNome:  `${form.clienteNome}${agencia}`.trim(),
          competencia: agora.slice(0,7),
          vencimento:  venc15,
          categoria:   "Medição / BM",
          obs:         `Proj SAP: ${form.projSAP||""} · UPE: ${form.codUPE||""}`.replace(/·\s*$/,"").trim(),
          origem:      `Gerenciamento — ${form.tipoDemanda} (${form.status})`,
          valor:       form.valorOrcamento ? String(form.valorOrcamento) : "",
        });
        return; // não fecha — espera o modal financeiro
      }
      onClose();
    } catch(e) { addToast("Erro ao salvar: "+e.message,"error"); }
    setSaving(false);
  }

  const SectionLabel = ({label}) => (
    <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em",marginTop:6,paddingTop:6,borderTop:"1px solid #f0f0f0"}}>{label}</div>
  );

  if (lancamentoReceber) {
    return (
      <LancamentoReceberModal
        dados={lancamentoReceber}
        onClose={() => { setLancamentoReceber(null); onClose(); }}
        onSalvo={async () => {
          if (demanda?.id) {
            await updateComAuditoria("gerenciamento", demanda.id, { lancamentoReceberGerado: true }, currentUser?.uid, userProfile?.nome).catch(()=>{});
          }
          setLancamentoReceber(null);
          onClose();
        }}
      />
    );
  }

  return (
    <Modal title={isNova?"➕ Nova demanda":"✏️ Editar demanda"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={salvar} disabled={saving}>{saving?"Salvando...":isNova?"Criar demanda":"Salvar"}</button></>}>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>

        <SectionLabel label="Identificação"/>
        <div className="form-grid">
          <div className="form-group">
            <label className="required">Cliente</label>
            <select value={form.clienteId} onChange={e=>selecionarCliente(e.target.value)}>
              <option value="">Selecione...</option>
              {clientes.map(c=><option key={c.id} value={c.id}>{c.razaoSocial||c.nomeFantasia||c.nome}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="required">Agência</label>
            <select value={form.agenciaId} onChange={e=>selecionarAgencia(e.target.value)} disabled={!form.clienteId}>
              <option value="">Selecione...</option>
              {agencias.map(ag=><option key={ag.id} value={ag.id}>{ag.numero?`${ag.numero} — `:""}{ag.nome}</option>)}
            </select>
          </div>
        </div>

        <div className="form-group">
          <label className="required">Tipo de demanda</label>
          <select value={form.tipoDemanda} onChange={e=>set("tipoDemanda",e.target.value)}
            disabled={!form.clienteId}>
            <option value="">
              {!form.clienteId ? "Selecione um cliente primeiro" :
               tiposDemandaCliente.length === 0 ? "Nenhum tipo configurado para este cliente" :
               "Selecione..."}
            </option>
            {tiposDemandaCliente.map(grupo=>(
              <optgroup key={grupo.grupo} label={grupo.grupo}>
                {(grupo.itens||[]).map(item=>(
                  <option key={item} value={item}>{item}</option>
                ))}
              </optgroup>
            ))}
          </select>
          {form.clienteId && tiposDemandaCliente.length === 0 && (
            <div style={{fontSize:11,color:"var(--cinza-med)",marginTop:4}}>
              Configure os tipos de demanda deste cliente em <strong>Analistas &amp; Contatos - Gerenciamento</strong>.
            </div>
          )}

          {/* Analistas responsáveis pelo tipo selecionado */}
          {analistasDoTipo.length > 0 && (
            <div style={{marginTop:10,background:"var(--cinza-lt)",border:"1px solid var(--border)",borderRadius:10,padding:"10px 14px"}}>
              <div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",
                color:"var(--cinza-med)",marginBottom:8}}>
                Analistas responsáveis
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {analistasDoTipo.map(a => (
                  <div key={a.id} style={{display:"flex",alignItems:"flex-start",gap:10,
                    background:"var(--bg-card)",borderRadius:8,padding:"8px 12px",
                    border:"1px solid var(--border)"}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontWeight:600,fontSize:12}}>{a.nome}</div>
                      <div style={{fontSize:11,color:"var(--cinza-med)",marginTop:1}}>{a.area}</div>
                      {a.tiposDemanda && (
                        <div style={{fontSize:10,color:"var(--cinza-med)",marginTop:2,fontStyle:"italic"}}>
                          {a.tiposDemanda}
                        </div>
                      )}
                    </div>
                    <div style={{display:"flex",flexDirection:"column",gap:4,flexShrink:0,alignItems:"flex-end"}}>
                      {a.email && (
                        <a href={`mailto:${a.email}`} style={{fontSize:11,color:"var(--azul,#185FA5)",textDecoration:"none",
                          display:"flex",alignItems:"center",gap:4}}>
                          ✉️ {a.email}
                        </a>
                      )}
                      {a.telefone && (
                        <span style={{fontSize:11,color:"var(--cinza-med)",display:"flex",alignItems:"center",gap:4}}>
                          <span className="emo">📞</span> {a.telefone}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="form-grid">
          <div className="form-group">
            <label className="required">Status</label>
            <select value={form.status} onChange={e=>set("status",e.target.value)}>
              {STATUS_LIST.map(s=><option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="required">Responsável interno</label>
            <select value={form.responsavel} onChange={e=>set("responsavel",e.target.value)}>
              <option value="">Selecione...</option>
              {gestores.map(g=><option key={g} value={g}>{g}</option>)}
              {/* Mantém valor salvo mesmo que não esteja mais na lista */}
              {form.responsavel && !gestores.includes(form.responsavel) && (
                <option value={form.responsavel}>{form.responsavel}</option>
              )}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label>Gestor do cliente</label>
          <input value={form.gestorCliente} onChange={e=>set("gestorCliente",e.target.value)}/>
        </div>

        <SectionLabel label="Datas"/>
        <div className="form-grid">
          <div className="form-group"><label className="required">Início</label><input type="date" value={form.inicio} onChange={e=>set("inicio",e.target.value)}/></div>
          <div className="form-group"><label className="required">Término previsto</label><input type="date" value={form.terminoPrevisto} onChange={e=>set("terminoPrevisto",e.target.value)}/></div>
        </div>
        <div className="form-group"><label>Termo de Chaves / Vigilante</label><input value={form.termoChaves} onChange={e=>set("termoChaves",e.target.value)} placeholder="Ex: 22/05 a 26/06 / vigilante 22 a 24/05"/></div>

        <SectionLabel label="Empresas envolvidas"/>
        <div className="form-grid">
          <div className="form-group"><label>Construtora</label><input value={form.construtora} onChange={e=>set("construtora",e.target.value)}/></div>
          <div className="form-group"><label>Contato construtora</label><input value={form.construtoraContato} onChange={e=>set("construtoraContato",e.target.value)}/></div>
        </div>
        <div className="form-grid">
          <div className="form-group"><label>Instaladora</label><input value={form.instaladora} onChange={e=>set("instaladora",e.target.value)}/></div>
          <div className="form-group"><label>Fornecedor ACM / Portal</label><input value={form.fornecedorACM} onChange={e=>set("fornecedorACM",e.target.value)}/></div>
        </div>

        <SectionLabel label="Códigos do cliente"/>
        <div className="form-grid">
          <div className="form-group"><label>Proj SAP</label><input value={form.projSAP} onChange={e=>set("projSAP",e.target.value)}/></div>
          <div className="form-group"><label>COD UPE</label><input value={form.codUPE} onChange={e=>set("codUPE",e.target.value)}/></div>
        </div>
        <div className="form-grid">
          <div className="form-group"><label>Reserva de Material</label><input value={form.reservaMaterial} onChange={e=>set("reservaMaterial",e.target.value)}/></div>
          <div className="form-group" style={{display:"flex",alignItems:"center",gap:8,paddingTop:20}}>
            <input type="checkbox" id="formAut" checked={form.formAutodesk} onChange={e=>set("formAutodesk",e.target.checked)} style={{width:16,height:16,accentColor:"#1A1A1A"}}/>
            <label htmlFor="formAut" style={{cursor:"pointer",fontSize:13,fontWeight:600}}>Form enviado na Autodesk</label>
          </div>
        </div>

        <SectionLabel label="GMUD — Janela de Mudança"/>
        <div className="form-grid">
          <div className="form-group"><label>Número da GMUD</label><input value={form.gmudNumero} onChange={e=>set("gmudNumero",e.target.value)} placeholder="Ex: GMUD-2026-001"/></div>
          <div className="form-group"><label>Data da janela</label><input type="date" value={form.gmudData} onChange={e=>set("gmudData",e.target.value)}/></div>
        </div>
        <div className="form-grid">
          <div className="form-group">
            <label>Status GMUD</label>
            <select value={form.gmudStatus} onChange={e=>set("gmudStatus",e.target.value)}>
              {STATUS_GMUD.map(s=><option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Observação GMUD</label><input value={form.gmudObs} onChange={e=>set("gmudObs",e.target.value)}/></div>
        </div>

        <SectionLabel label="Financeiro"/>
        <div className="form-grid">
          <div className="form-group"><label>Valor orçado (R$)</label><input type="number" value={form.valorOrcamento} onChange={e=>set("valorOrcamento",e.target.value)} placeholder="0,00"/></div>
        </div>
        <div className="form-grid">
          <div className="form-group"><label>Orç. Construtora (R$)</label><input type="number" value={form.orcConstrutora} onChange={e=>set("orcConstrutora",e.target.value)}/></div>
          <div className="form-group"><label>Orç. Instaladora (R$)</label><input type="number" value={form.orcInstaladora} onChange={e=>set("orcInstaladora",e.target.value)}/></div>
        </div>
        <div className="form-grid">
          <div className="form-group"><label>Medição construtora</label><input value={form.medicaoConstrutora} onChange={e=>set("medicaoConstrutora",e.target.value)}/></div>
          <div className="form-group" style={{display:"flex",alignItems:"center",gap:8,paddingTop:20}}>
            <input type="checkbox" id="envFin" checked={form.enviadoFinanceiro} onChange={e=>set("enviadoFinanceiro",e.target.checked)} style={{width:16,height:16,accentColor:"#1A1A1A"}}/>
            <label htmlFor="envFin" style={{cursor:"pointer",fontSize:13,fontWeight:600}}>Enviado ao financeiro</label>
          </div>
        </div>

        <SectionLabel label="Documentação"/>
        <div className="form-grid">
          <div className="form-group"><label>Doc. Construtora</label><input value={form.docConstrutora} onChange={e=>set("docConstrutora",e.target.value)}/></div>
          <div className="form-group"><label>Doc. AFINE</label><input value={form.docAfine} onChange={e=>set("docAfine",e.target.value)}/></div>
        </div>
        <div className="form-group"><label>Entrada Gestor</label><input value={form.entradaGestor} onChange={e=>set("entradaGestor",e.target.value)}/></div>
      </div>
    </Modal>
  );
}

// ── DRAWER DE DETALHES ────────────────────────────────────────────────────────
function DrawerDetalhes({ demanda, onClose, onEdit, onRegistrarAtualizacao, onConfigurarEventos, addToast, isGestor }) {
  const { userProfile, currentUser } = useAuth();
  const historico = [...(demanda.historico||[])].reverse();
  const atrasada = isAtrasada(demanda);
  const dias = diasAtraso(demanda);
  const fmtMoeda = v => v ? `R$ ${Number(v).toLocaleString("pt-BR",{minimumFractionDigits:2})}` : "–";
  const [confirmarRemocao, setConfirmarRemocao] = useState(null);

  async function excluirEntrada(idx) {
    const novoHist = [...(demanda.historico||[])];
    const idxOriginal = (demanda.historico||[]).length-1-idx;
    novoHist.splice(idxOriginal,1);
    try {
      await updateComAuditoria("gerenciamento",demanda.id,{historico:novoHist,updatedAt:new Date().toISOString()},currentUser?.uid,userProfile?.nome);
      addToast("Entrada removida.");
    } catch(e) { addToast("Erro ao remover entrada: "+e.message,"error"); }
    setConfirmarRemocao(null);
  }

  return (
    <div style={{position:"fixed",top:0,right:0,bottom:0,width:"min(520px,96vw)",background:"#fff",zIndex:200,boxShadow:"-4px 0 24px rgba(0,0,0,.18)",display:"flex",flexDirection:"column"}}>
      {/* Header */}
      <div style={{background:"#1A1A1A",padding:"14px 18px",flexShrink:0}}>
        <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:8}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{color:"#F5C400",fontWeight:700,fontSize:14,lineHeight:1.3}}>{demanda.agenciaNome}</div>
            <div style={{color:"rgba(255,255,255,.55)",fontSize:11,marginTop:2}}>{demanda.tipoDemanda} · {demanda.clienteNome}</div>
          </div>
          <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:4,flexShrink:0}}>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              <span className={`badge ${statusGerBadge(demanda.status)}`} style={{fontSize:10}}>{demanda.status}</span>
              {atrasada && <span style={{background:"#BD3838",color:"#fff",borderRadius:8,padding:"1px 7px",fontSize:10,fontWeight:700}}>⚠️ Atrasada</span>}
            </div>
            <div style={{display:"flex",gap:4}}>
              {isGestor && <button onClick={onEdit} style={{background:"rgba(255,255,255,.1)",border:"none",borderRadius:6,padding:"4px 10px",color:"#fff",cursor:"pointer",fontSize:11}}>✏️ Editar</button>}
              <button onClick={onClose} style={{background:"none",border:"none",color:"rgba(255,255,255,.5)",cursor:"pointer",fontSize:20,padding:"0 2px",lineHeight:1}}>×</button>
            </div>
          </div>
        </div>
        {/* Botões de exportação */}
        <div style={{display:"flex",gap:6,marginTop:10}}>
          <button onClick={()=>gerarPDFDemanda(demanda)} style={{flex:1,padding:"6px",background:"rgba(255,255,255,.08)",border:"1px solid rgba(255,255,255,.15)",borderRadius:6,color:"#fff",cursor:"pointer",fontSize:11,fontWeight:600}}><span className="emo">📄</span> Relatório HTML</button>
          <button onClick={()=>gerarExcelDemanda(demanda)} style={{flex:1,padding:"6px",background:"rgba(255,255,255,.08)",border:"1px solid rgba(255,255,255,.15)",borderRadius:6,color:"#fff",cursor:"pointer",fontSize:11,fontWeight:600}}><span className="emo">📊</span> Excel</button>
        </div>
      </div>

      {/* Corpo rolável */}
      <div style={{flex:1,overflowY:"auto",padding:"14px 18px"}}>

        {atrasada && (
          <div style={{background:"#FDEAEA",border:"1px solid #BD3838",borderRadius:8,padding:"8px 12px",marginBottom:12,fontSize:12,color:"#BD3838",fontWeight:600}}>
            ⚠️ Demanda atrasada há <strong>{dias} {dias===1?"dia":"dias"}</strong> — término previsto: {fmtDate(demanda.terminoPrevisto)}
          </div>
        )}

        {/* Grid resumo */}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginBottom:14}}>
          {[
            ["📅 Início",fmtDate(demanda.inicio)],
            ["📅 Término prev.",fmtDate(demanda.terminoPrevisto)],
            ["👤 Responsável",demanda.responsavel],
            ["🏢 Gestor cliente",demanda.gestorCliente||"–"],
            ["🏗️ Construtora",demanda.construtora||"–"],
            ["🔧 Instaladora",demanda.instaladora||"–"],
          ].map(([l,v])=>(
            <div key={l} style={{background:"#F3F2EF",borderRadius:7,padding:"7px 10px"}}>
              <div style={{fontSize:9,color:"#7A7A7A",marginBottom:2}}>{l}</div>
              <div style={{fontSize:11.5,fontWeight:600,color:"#1A1A1A",wordBreak:"break-word"}}>{v||"–"}</div>
            </div>
          ))}
        </div>

        {/* Códigos */}
        <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",marginBottom:6}}>Códigos</div>
        <div style={{display:"flex",gap:5,flexWrap:"wrap",marginBottom:14}}>
          {demanda.projSAP&&<span style={{background:"#EAF1FB",color:"#185FA5",padding:"2px 8px",borderRadius:8,fontSize:11,fontWeight:600}}>SAP: {demanda.projSAP}</span>}
          {demanda.codUPE&&<span style={{background:"#F3F2EF",color:"#555",padding:"2px 8px",borderRadius:8,fontSize:11,fontWeight:600}}>UPE: {demanda.codUPE}</span>}
          {demanda.reservaMaterial&&<span style={{background:"#FFFBEA",color:"#C9A200",padding:"2px 8px",borderRadius:8,fontSize:11,fontWeight:600}}>Reserva: {demanda.reservaMaterial}</span>}
          {demanda.formAutodesk&&<span style={{background:"#EAF7EE",color:"#1E7A3C",padding:"2px 8px",borderRadius:8,fontSize:11,fontWeight:600}}>✓ Autodesk</span>}
        </div>

        {/* GMUD */}
        {(demanda.gmudNumero||demanda.gmudData)&&(
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",marginBottom:6}}>GMUD</div>
            <div style={{background:"#FFFBEA",border:"1px solid #F5C400",borderRadius:8,padding:"10px 12px",marginBottom:14}}>
              <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
                {demanda.gmudNumero&&<span style={{fontSize:12}}><b>Nº:</b> {demanda.gmudNumero}</span>}
                {demanda.gmudData&&<span style={{fontSize:12}}><b>Data:</b> {fmtDate(demanda.gmudData)}</span>}
                <span style={{fontSize:12}}><b>Status:</b> {demanda.gmudStatus}</span>
              </div>
              {demanda.gmudObs&&<div style={{fontSize:11,color:"#7A7A7A",marginTop:4}}>{demanda.gmudObs}</div>}
            </div>
          </>
        )}

        {/* Financeiro */}
        {(demanda.orcConstrutora||demanda.orcInstaladora||demanda.enviadoFinanceiro)&&(
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",marginBottom:6}}>Financeiro</div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:14}}>
              {demanda.orcConstrutora&&<span style={{background:"#F3F2EF",padding:"4px 10px",borderRadius:7,fontSize:12}}><b>Orç. Const.:</b> {fmtMoeda(demanda.orcConstrutora)}</span>}
              {demanda.orcInstaladora&&<span style={{background:"#F3F2EF",padding:"4px 10px",borderRadius:7,fontSize:12}}><b>Orç. Inst.:</b> {fmtMoeda(demanda.orcInstaladora)}</span>}
              {demanda.enviadoFinanceiro&&<span style={{background:"#EAF7EE",color:"#1E7A3C",padding:"4px 10px",borderRadius:7,fontSize:12,fontWeight:600}}>✓ Enviado ao financeiro</span>}
            </div>
          </>
        )}

        {/* Termo de chaves */}
        {demanda.termoChaves&&(
          <div style={{background:"#EAF1FB",border:"1px solid #185FA5",borderRadius:8,padding:"8px 12px",marginBottom:14,fontSize:12}}>
            🔑 <b>Termo de Chaves / Vigilante:</b> {demanda.termoChaves}
          </div>
        )}

        {/* Documentação */}
        {(demanda.docConstrutora||demanda.docAfine||demanda.entradaGestor)&&(
          <>
            <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",marginBottom:6}}>Documentação</div>
            <div style={{display:"flex",flexDirection:"column",gap:5,marginBottom:14}}>
              {demanda.docConstrutora&&<div style={{background:"#F3F2EF",borderRadius:7,padding:"7px 10px",fontSize:12}}><b>Doc. Construtora:</b> {demanda.docConstrutora}</div>}
              {demanda.docAfine&&<div style={{background:"#F3F2EF",borderRadius:7,padding:"7px 10px",fontSize:12}}><b>Doc. AFINE:</b> {demanda.docAfine}</div>}
              {demanda.entradaGestor&&<div style={{background:"#F3F2EF",borderRadius:7,padding:"7px 10px",fontSize:12}}><b>Entrada Gestor:</b> {demanda.entradaGestor}</div>}
            </div>
          </>
        )}

        {/* Histórico */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}>
          <div style={{fontSize:10,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase"}}>
            Histórico ({(demanda.historico||[]).length})
          </div>
          {isGestor&&(
            <div style={{display:"flex",gap:4}}>
              <button onClick={onConfigurarEventos} style={{fontSize:11,padding:"3px 8px",background:"#F3F2EF",border:"1px solid #ddd",borderRadius:5,cursor:"pointer",color:"#555"}}>⚙️ Eventos</button>
              <button onClick={onRegistrarAtualizacao} style={{fontSize:11,padding:"3px 8px",background:"#1A1A1A",border:"none",borderRadius:5,cursor:"pointer",color:"#F5C400",fontWeight:700}}>+ Atualizar</button>
            </div>
          )}
        </div>

        {historico.length===0&&<div style={{textAlign:"center",color:"#aaa",fontSize:12,padding:"20px 0"}}>Nenhuma atualização registrada.</div>}
        {historico.map((h,idx)=>(
          <div key={idx} style={{borderLeft:"3px solid #F5C400",paddingLeft:10,marginBottom:14,position:"relative"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
              <div style={{fontSize:11,color:"#7A7A7A"}}>
                <b style={{color:"#1A1A1A"}}>{h.autor}</b> — {h.data?new Date(h.data).toLocaleString("pt-BR"):""}
              </div>
              {isGestor&&(confirmarRemocao===idx?(
                <div style={{display:"flex",gap:4,alignItems:"center"}}>
                  <span style={{fontSize:10,color:"#BD3838",fontWeight:600}}>Remover?</span>
                  <button onClick={()=>excluirEntrada(idx)} style={{background:"#BD3838",border:"none",borderRadius:4,padding:"1px 7px",color:"#fff",cursor:"pointer",fontSize:11,fontWeight:700}}>Sim</button>
                  <button onClick={()=>setConfirmarRemocao(null)} style={{background:"#eee",border:"none",borderRadius:4,padding:"1px 7px",cursor:"pointer",fontSize:11}}>Não</button>
                </div>
              ):(
                <button onClick={()=>setConfirmarRemocao(idx)} style={{background:"none",border:"none",cursor:"pointer",color:"#BD3838",fontSize:12,padding:0}}>✕</button>
              ))}
            </div>
            {(h.eventos||[]).map((ev,i)=>(
              <span key={i} style={{display:"inline-block",background:"#F3F2EF",padding:"1px 7px",borderRadius:8,fontSize:11,fontWeight:600,marginRight:4,marginBottom:3}}>✓ {ev}</span>
            ))}
            {h.nota&&<div style={{fontSize:12,color:"#333",marginTop:4,lineHeight:1.5}}>{h.nota}</div>}
            {(h.fotos||[]).length>0&&(
              <div style={{display:"flex",flexWrap:"wrap",gap:5,marginTop:6}}>
                {(h.fotos||[]).map((f,i)=>(
                  <img key={i} src={f.base64} alt={f.nome||"foto"} style={{width:72,height:54,objectFit:"cover",borderRadius:5,border:"1px solid #ddd",cursor:"pointer"}} onClick={()=>window.open(f.base64)}/>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Footer */}
      <div style={{padding:"10px 18px",borderTop:"1px solid #E2DFD8",background:"#fafafa",flexShrink:0}}>
        <button onClick={onRegistrarAtualizacao} style={{width:"100%",padding:"10px",background:"#1A1A1A",border:"none",borderRadius:8,color:"#F5C400",fontWeight:700,fontSize:13,cursor:"pointer"}}>
          + Registrar atualização
        </button>
      </div>
    </div>
  );
}

// ── CARD DA DEMANDA ───────────────────────────────────────────────────────────
function CardDemanda({ d, onAbrir, onEdit, onExcluir, isGestor }) {
  const atrasada = isAtrasada(d);
  const dias = diasAtraso(d);
  const bordaCor = d.status==="CONCLUÍDA"?"var(--verde)":atrasada?"#BD3838":d.status==="EXECUÇÃO"?"#185FA5":d.status==="SUSPENSA"||d.status==="CANCELADA"?"#888":"#C9A200";
  const ult = d.historico?.length>0 ? d.historico[d.historico.length-1] : null;

  return (
    <div className="rdo-card" style={{borderLeft:`4px solid ${bordaCor}`,cursor:"pointer",marginBottom:8}} onClick={onAbrir}>
      <div className="rdo-header">
        <div style={{flex:1,minWidth:0}}>
          <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap",marginBottom:2}}>
            <span style={{fontWeight:700,fontSize:13}}>{d.agenciaNome}</span>
            {atrasada&&<span style={{background:"#FDEAEA",color:"#BD3838",padding:"1px 6px",borderRadius:8,fontSize:10,fontWeight:700}}>⚠️ {dias}d atraso</span>}
          </div>
          <div style={{fontSize:11,color:"#7A7A7A",marginBottom:4}}>{d.tipoDemanda} · {d.clienteNome}</div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {d.responsavel&&<span style={{fontSize:11,color:"#555"}}><span className="emo">👤</span> {d.responsavel}</span>}
            {d.construtora&&<span style={{fontSize:11,color:"#555"}}><span className="emo">🏗️</span> {d.construtora}</span>}
            {d.terminoPrevisto&&<span style={{fontSize:11,color:atrasada?"#BD3838":"#555"}}><span className="emo">📅</span> {fmtDate(d.terminoPrevisto)}</span>}
            {d.gmudNumero&&<span style={{fontSize:10,background:"#FFFBEA",color:"#C9A200",padding:"1px 6px",borderRadius:8,fontWeight:600}}>GMUD: {d.gmudStatus}</span>}
          </div>
          {ult&&<div style={{fontSize:10,color:"#aaa",marginTop:4}}>Última atualização: {new Date(ult.data).toLocaleDateString("pt-BR")} por {ult.autor}</div>}
        </div>
        <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:5,flexShrink:0}} onClick={e=>e.stopPropagation()}>
          <span className={`badge ${statusGerBadge(d.status)}`} style={{fontSize:10}}>{d.status}</span>
          {isGestor&&(
            <div style={{display:"flex",gap:3}}>
              <button className="btn btn-sm btn-icon" onClick={()=>onEdit(d)} title="Editar">✏️</button>
              <button className="btn btn-sm btn-icon" onClick={()=>onExcluir(d)} title="Excluir" style={{color:"var(--vermelho)"}}>🗑️</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── PÁGINA PRINCIPAL ──────────────────────────────────────────────────────────
export default function Gerenciamento() {
  const { userProfile, currentUser } = useAuth();
  const isGestor = isGestorOuAdm(userProfile);
  const isCampoUser = isCampoHelper(userProfile);
  const { toasts, addToast } = useToast();

  const [demandas, setDemandas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erroConexao, setErroConexao] = useState(false);

  // ── Filtros persistentes (sobrevivem troca de aba) ─────────────────────────
  const [aba, setAba] = useState("lista");
  const [search, setSearch] = useState("");
  const [clienteExpandido, setClienteExpandido] = useState(null);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [filtroStatus, setFiltroStatus] = useState("");
  const [filtroResponsavel, setFiltroResponsavel] = useState("");
  const [filtroCliente, setFiltroCliente] = useState("");
  const [filtroSoAtrasadas, setFiltroSoAtrasadas] = useState(false);
  const [filtroTerminoAte, setFiltroTerminoAte] = useState("");

  // ── Modais ─────────────────────────────────────────────────────────────────
  const [modalDemanda, setModalDemanda] = useState(null);
  const [drawerAberto, setDrawerAberto] = useState(null);
  const [modalAtualizacao, setModalAtualizacao] = useState(null);
  const [modalEventos, setModalEventos] = useState(null);
  const [confirmarExclusao, setConfirmarExclusao] = useState(null);

  // ── Dados com tratamento de erro de conexão ────────────────────────────────
  useEffect(()=>{
    const u1 = onSnapshot(
      query(collection(db,"gerenciamento"), orderBy("updatedAt","desc"), limit(500)),
      snap=>{
        setDemandas(snap.docs.map(d=>({id:d.id,...d.data()})));
        setLoading(false);
        setErroConexao(false);
      },
      err=>{
        setLoading(false);
        setErroConexao(true);
        addToast(`Erro de conexão: ${err.message}`,"error");
      }
    );
    const u2 = onSnapshot(
      collection(db,"clientes"),
      snap=>setClientes(snap.docs.map(d=>({id:d.id,...d.data()}))),
      err=>addToast(`Erro ao carregar clientes: ${err.message}`,"error")
    );
    return()=>{u1();u2();};
  },[]);

  // Permissão Campo — só suas demandas
  const demandasVisiveis = useMemo(()=>{
    if(isCampoUser){
      const nome = userProfile?.nome||"";
      return demandas.filter(d=>d.responsavel?.includes(nome));
    }
    return demandas;
  },[demandas,isCampoUser,userProfile]);

  const hoje = new Date().toISOString().split("T")[0];
  const demandasAtivas    = useMemo(()=>demandasVisiveis.filter(d=>!STATUS_ENCERRADOS.has(d.status)),[demandasVisiveis]);
  const demandasConcluidas = useMemo(()=>demandasVisiveis.filter(d=>STATUS_ENCERRADOS.has(d.status)),[demandasVisiveis]);

  // KPIs
  const kpiExecucao    = demandasAtivas.filter(d=>["EXECUÇÃO","ANDAMENTO DEMANDA EXTRA"].includes(d.status)).length;
  const kpiAgendamento = demandasAtivas.filter(d=>["AGENDAMENTO","SOLICITAÇÃO MATERIAL"].includes(d.status)).length;
  const kpiSuspenso    = demandasAtivas.filter(d=>d.status==="SUSPENSA").length;
  const kpiAtrasadas   = demandasAtivas.filter(d=>isAtrasada(d)).length;
  const kpiConclMes    = demandasConcluidas.filter(d=>{ const u=d.concluidaEm||d.updatedAt||""; return u.startsWith(new Date().toISOString().slice(0,7)); }).length;

  // Listas auxiliares para selects de filtros
  const listaResponsaveis = useMemo(()=>[...new Set(demandasVisiveis.map(d=>d.responsavel).filter(Boolean))].sort(),[demandasVisiveis]);
  const listaClientes     = useMemo(()=>[...new Set(demandasVisiveis.map(d=>d.clienteNome).filter(Boolean))].sort(),[demandasVisiveis]);

  const filtrosAtivos = !!(filtroStatus||filtroResponsavel||filtroCliente||filtroSoAtrasadas||filtroTerminoAte);

  const [seeding, setSeeding] = useState(false);
  async function seedDemandas() {
    if (!clientes.length) { addToast("Cadastre pelo menos 1 cliente antes de gerar dados de teste.","error"); return; }
    setSeeding(true);
    const agora = new Date().toISOString();
    const hoje = new Date();
    const d = (offset)=>{ const x=new Date(hoje); x.setDate(x.getDate()+offset); return x.toISOString().split("T")[0]; };

    const responsaveis = ["Diego Amaral","Ana Lima","Carlos Silva"];
    const tipos = ["Reforma Geral","Manutenção Predial","Instalação Elétrica","Adequação de Layout","Cabeamento Estruturado"];
    const construtoras = ["Construtora Alpha Ltda","Beta Engenharia","Gama Obras ME","Delta Construções","Ômega Reformas"];
    const instaladoras = ["TechInstala Ltda","ElecPro ME","InstalaFácil","VoltSystem","FiberNet"];

    // Distribui clientes/agências disponíveis
    const pool = [];
    clientes.forEach(c=>(c.agencias||[]).forEach(a=>pool.push({clienteId:c.id,clienteNome:c.razaoSocial||c.nomeFantasia||c.nome||"",agenciaId:a.id,agenciaNome:`${a.numero||""} ${a.nome||""}`.trim()})));
    if (!pool.length) { addToast("Cadastre agências nos clientes antes de gerar dados de teste.","error"); setSeeding(false); return; }

    const pick = (arr,i)=>arr[i%arr.length];
    let created = 0;

    const demandas = [
      // ── AGENDAMENTO (5) ─────────────────────────────────────────────────────
      { status:"AGENDAMENTO", tipoDemanda:"Reforma Geral",           inicio:d(-5),  terminoPrevisto:d(10),  responsavel:pick(responsaveis,0), gestorCliente:"Marcelo Gomes",   projSAP:"SAP-001", codUPE:"UPE-A01", construtora:pick(construtoras,0), construtoraContato:"(11) 99001-0001" },
      { status:"AGENDAMENTO", tipoDemanda:"Manutenção Predial",      inicio:d(2),   terminoPrevisto:d(20),  responsavel:pick(responsaveis,1), gestorCliente:"Fernanda Costa",  projSAP:"SAP-002", codUPE:"UPE-A02", construtora:pick(construtoras,1), construtoraContato:"(11) 99001-0002" },
      { status:"AGENDAMENTO", tipoDemanda:"Adequação de Layout",     inicio:d(5),   terminoPrevisto:d(30),  responsavel:pick(responsaveis,2), gestorCliente:"Rafael Souza",    projSAP:"SAP-003", codUPE:"UPE-A03", construtora:pick(construtoras,2), construtoraContato:"(11) 99001-0003" },
      { status:"AGENDAMENTO", tipoDemanda:"Instalação Elétrica",     inicio:d(7),   terminoPrevisto:d(25),  responsavel:pick(responsaveis,0), gestorCliente:"Luciana Pereira", projSAP:"SAP-004", codUPE:"UPE-A04", construtora:pick(construtoras,3), construtoraContato:"(11) 99001-0004" },
      { status:"AGENDAMENTO", tipoDemanda:"Cabeamento Estruturado",  inicio:d(10),  terminoPrevisto:d(35),  responsavel:pick(responsaveis,1), gestorCliente:"Pedro Almeida",   projSAP:"SAP-005", codUPE:"UPE-A05", construtora:pick(construtoras,4), construtoraContato:"(11) 99001-0005" },

      // ── SOLICITAÇÃO MATERIAL (5) ─────────────────────────────────────────────
      { status:"SOLICITAÇÃO MATERIAL", tipoDemanda:"Reforma Geral",           inicio:d(-10), terminoPrevisto:d(15),  responsavel:pick(responsaveis,2), gestorCliente:"Mariana Torres",  projSAP:"SAP-006", codUPE:"UPE-B01", reservaMaterial:"RM-2024-001", construtora:pick(construtoras,0) },
      { status:"SOLICITAÇÃO MATERIAL", tipoDemanda:"Instalação Elétrica",     inicio:d(-3),  terminoPrevisto:d(12),  responsavel:pick(responsaveis,0), gestorCliente:"Gustavo Neves",   projSAP:"SAP-007", codUPE:"UPE-B02", reservaMaterial:"RM-2024-002", construtora:pick(construtoras,1) },
      { status:"SOLICITAÇÃO MATERIAL", tipoDemanda:"Cabeamento Estruturado",  inicio:d(-7),  terminoPrevisto:d(8),   responsavel:pick(responsaveis,1), gestorCliente:"Camila Rocha",    projSAP:"SAP-008", codUPE:"UPE-B03", reservaMaterial:"RM-2024-003", construtora:pick(construtoras,2) },
      { status:"SOLICITAÇÃO MATERIAL", tipoDemanda:"Manutenção Predial",      inicio:d(-2),  terminoPrevisto:d(18),  responsavel:pick(responsaveis,2), gestorCliente:"Bruno Martins",   projSAP:"SAP-009", codUPE:"UPE-B04", reservaMaterial:"RM-2024-004", construtora:pick(construtoras,3) },
      { status:"SOLICITAÇÃO MATERIAL", tipoDemanda:"Adequação de Layout",     inicio:d(-15), terminoPrevisto:d(5),   responsavel:pick(responsaveis,0), gestorCliente:"Juliana Freitas", projSAP:"SAP-010", codUPE:"UPE-B05", reservaMaterial:"RM-2024-005", construtora:pick(construtoras,4) },

      // ── EXECUÇÃO (5) ─────────────────────────────────────────────────────────
      { status:"EXECUÇÃO", tipoDemanda:"Reforma Geral",          inicio:d(-20), terminoPrevisto:d(3),   responsavel:pick(responsaveis,1), gestorCliente:"Renata Barbosa", projSAP:"SAP-011", codUPE:"UPE-C01", construtora:pick(construtoras,0), instaladora:pick(instaladoras,0), orcConstrutora:"R$ 45.000,00", orcInstaladora:"R$ 12.000,00" },
      { status:"EXECUÇÃO", tipoDemanda:"Instalação Elétrica",    inicio:d(-30), terminoPrevisto:d(-5),  responsavel:pick(responsaveis,2), gestorCliente:"Henrique Lima",  projSAP:"SAP-012", codUPE:"UPE-C02", construtora:pick(construtoras,1), instaladora:pick(instaladoras,1), orcConstrutora:"R$ 28.000,00", orcInstaladora:"R$ 8.500,00"  },
      { status:"EXECUÇÃO", tipoDemanda:"Adequação de Layout",    inicio:d(-15), terminoPrevisto:d(7),   responsavel:pick(responsaveis,0), gestorCliente:"Tatiana Melo",   projSAP:"SAP-013", codUPE:"UPE-C03", construtora:pick(construtoras,2), instaladora:pick(instaladoras,2), orcConstrutora:"R$ 62.000,00", orcInstaladora:"R$ 15.000,00" },
      { status:"EXECUÇÃO", tipoDemanda:"Manutenção Predial",     inicio:d(-8),  terminoPrevisto:d(14),  responsavel:pick(responsaveis,1), gestorCliente:"Alexandre Cruz", projSAP:"SAP-014", codUPE:"UPE-C04", construtora:pick(construtoras,3), instaladora:pick(instaladoras,3), orcConstrutora:"R$ 18.500,00", orcInstaladora:"R$ 4.200,00"  },
      { status:"EXECUÇÃO", tipoDemanda:"Cabeamento Estruturado", inicio:d(-25), terminoPrevisto:d(-2),  responsavel:pick(responsaveis,2), gestorCliente:"Bianca Dias",    projSAP:"SAP-015", codUPE:"UPE-C05", construtora:pick(construtoras,4), instaladora:pick(instaladoras,4), orcConstrutora:"R$ 35.000,00", orcInstaladora:"R$ 9.800,00"  },

      // ── ANDAMENTO DEMANDA EXTRA (5) ──────────────────────────────────────────
      { status:"ANDAMENTO DEMANDA EXTRA", tipoDemanda:"GMUD",               inicio:d(-5),  terminoPrevisto:d(20),  responsavel:pick(responsaveis,0), gestorCliente:"Sérgio Faria",    projSAP:"SAP-016", gmudNumero:"GMUD-2024-001", gmudStatus:"APROVADA",  gmudData:d(5),  gmudObs:"Aprovado pelo comitê de mudanças" },
      { status:"ANDAMENTO DEMANDA EXTRA", tipoDemanda:"GMUD",               inicio:d(-12), terminoPrevisto:d(10),  responsavel:pick(responsaveis,1), gestorCliente:"Priscila Vieira", projSAP:"SAP-017", gmudNumero:"GMUD-2024-002", gmudStatus:"ENVIADA",   gmudData:d(2),  gmudObs:"Aguardando aprovação" },
      { status:"ANDAMENTO DEMANDA EXTRA", tipoDemanda:"Reforma Geral",      inicio:d(-18), terminoPrevisto:d(15),  responsavel:pick(responsaveis,2), gestorCliente:"Rodrigo Paiva",   projSAP:"SAP-018", gmudNumero:"GMUD-2024-003", gmudStatus:"PENDENTE",  gmudData:d(8),  gmudObs:"Em preparação" },
      { status:"ANDAMENTO DEMANDA EXTRA", tipoDemanda:"Instalação Elétrica",inicio:d(-3),  terminoPrevisto:d(25),  responsavel:pick(responsaveis,0), gestorCliente:"Natália Cunha",   projSAP:"SAP-019", gmudNumero:"GMUD-2024-004", gmudStatus:"EXECUTADA", gmudData:d(-1), gmudObs:"Executada com sucesso no janela prevista" },
      { status:"ANDAMENTO DEMANDA EXTRA", tipoDemanda:"Adequação de Layout",inicio:d(-9),  terminoPrevisto:d(30),  responsavel:pick(responsaveis,1), gestorCliente:"Eduardo Santos",  projSAP:"SAP-020", gmudNumero:"GMUD-2024-005", gmudStatus:"APROVADA",  gmudData:d(12), gmudObs:"Aprovado — aguardando execução" },

      // ── SUSPENSA (5) ─────────────────────────────────────────────────────────
      { status:"SUSPENSA", tipoDemanda:"Reforma Geral",          inicio:d(-40), terminoPrevisto:d(-10), responsavel:pick(responsaveis,2), gestorCliente:"Vinícius Ramos",  projSAP:"SAP-021", codUPE:"UPE-E01", construtora:pick(construtoras,0) },
      { status:"SUSPENSA", tipoDemanda:"Manutenção Predial",     inicio:d(-25), terminoPrevisto:d(-8),  responsavel:pick(responsaveis,0), gestorCliente:"Larissa Campos",  projSAP:"SAP-022", codUPE:"UPE-E02", construtora:pick(construtoras,1) },
      { status:"SUSPENSA", tipoDemanda:"Cabeamento Estruturado", inicio:d(-50), terminoPrevisto:d(-20), responsavel:pick(responsaveis,1), gestorCliente:"Fábio Mendes",    projSAP:"SAP-023", codUPE:"UPE-E03", construtora:pick(construtoras,2) },
      { status:"SUSPENSA", tipoDemanda:"Instalação Elétrica",    inicio:d(-35), terminoPrevisto:d(-15), responsavel:pick(responsaveis,2), gestorCliente:"Simone Azevedo",  projSAP:"SAP-024", codUPE:"UPE-E04", construtora:pick(construtoras,3) },
      { status:"SUSPENSA", tipoDemanda:"Adequação de Layout",    inicio:d(-45), terminoPrevisto:d(-5),  responsavel:pick(responsaveis,0), gestorCliente:"Thiago Carvalho", projSAP:"SAP-025", codUPE:"UPE-E05", construtora:pick(construtoras,4) },

      // ── FINALIZADA — EXEC. DOCUMENTAÇÃO (5) ──────────────────────────────────
      { status:"FINALIZADA — EXEC. DOCUMENTAÇÃO", tipoDemanda:"Reforma Geral",          inicio:d(-60), terminoPrevisto:d(-30), responsavel:pick(responsaveis,1), gestorCliente:"Roberto Lopes",   projSAP:"SAP-026", codUPE:"UPE-F01", construtora:pick(construtoras,0), medicaoConstrutora:"R$ 44.500,00", docConstrutora:"NF-4521",  docAfine:"AF-DOC-2024-001" },
      { status:"FINALIZADA — EXEC. DOCUMENTAÇÃO", tipoDemanda:"Instalação Elétrica",    inicio:d(-55), terminoPrevisto:d(-25), responsavel:pick(responsaveis,2), gestorCliente:"Mônica Teixeira", projSAP:"SAP-027", codUPE:"UPE-F02", construtora:pick(construtoras,1), medicaoConstrutora:"R$ 27.800,00", docConstrutora:"NF-4522",  docAfine:"AF-DOC-2024-002" },
      { status:"FINALIZADA — EXEC. DOCUMENTAÇÃO", tipoDemanda:"Manutenção Predial",     inicio:d(-70), terminoPrevisto:d(-40), responsavel:pick(responsaveis,0), gestorCliente:"Cláudio Pinto",   projSAP:"SAP-028", codUPE:"UPE-F03", construtora:pick(construtoras,2), medicaoConstrutora:"R$ 18.200,00", docConstrutora:"NF-4523",  docAfine:"AF-DOC-2024-003" },
      { status:"FINALIZADA — EXEC. DOCUMENTAÇÃO", tipoDemanda:"Cabeamento Estruturado", inicio:d(-45), terminoPrevisto:d(-18), responsavel:pick(responsaveis,1), gestorCliente:"Daniela Corrêa",  projSAP:"SAP-029", codUPE:"UPE-F04", construtora:pick(construtoras,3), medicaoConstrutora:"R$ 34.600,00", docConstrutora:"NF-4524",  docAfine:"AF-DOC-2024-004" },
      { status:"FINALIZADA — EXEC. DOCUMENTAÇÃO", tipoDemanda:"Adequação de Layout",    inicio:d(-80), terminoPrevisto:d(-50), responsavel:pick(responsaveis,2), gestorCliente:"Paulo Nunes",     projSAP:"SAP-030", codUPE:"UPE-F05", construtora:pick(construtoras,4), medicaoConstrutora:"R$ 61.300,00", docConstrutora:"NF-4525",  docAfine:"AF-DOC-2024-005" },

      // ── CONCLUÍDA (5) ────────────────────────────────────────────────────────
      { status:"CONCLUÍDA", tipoDemanda:"Reforma Geral",          inicio:d(-90), terminoPrevisto:d(-60), responsavel:pick(responsaveis,0), gestorCliente:"Eliane Monteiro",  projSAP:"SAP-031", codUPE:"UPE-G01", construtora:pick(construtoras,0), medicaoConstrutora:"R$ 48.000,00", docConstrutora:"NF-4601", docAfine:"AF-DOC-2024-006", entradaGestor:"Aprovado pelo cliente — obra entregue conforme escopo.", enviadoFinanceiro:true  },
      { status:"CONCLUÍDA", tipoDemanda:"Instalação Elétrica",    inicio:d(-75), terminoPrevisto:d(-45), responsavel:pick(responsaveis,1), gestorCliente:"Adriano Moreira",  projSAP:"SAP-032", codUPE:"UPE-G02", construtora:pick(construtoras,1), medicaoConstrutora:"R$ 29.500,00", docConstrutora:"NF-4602", docAfine:"AF-DOC-2024-007", entradaGestor:"Instalação concluída sem pendências.", enviadoFinanceiro:true  },
      { status:"CONCLUÍDA", tipoDemanda:"Manutenção Predial",     inicio:d(-65), terminoPrevisto:d(-35), responsavel:pick(responsaveis,2), gestorCliente:"Regina Cardoso",   projSAP:"SAP-033", codUPE:"UPE-G03", construtora:pick(construtoras,2), medicaoConstrutora:"R$ 19.800,00", docConstrutora:"NF-4603", docAfine:"AF-DOC-2024-008", entradaGestor:"Manutenção concluída e documentação OK.", enviadoFinanceiro:false },
      { status:"CONCLUÍDA", tipoDemanda:"Cabeamento Estruturado", inicio:d(-100),terminoPrevisto:d(-70), responsavel:pick(responsaveis,0), gestorCliente:"Francisco Pires",  projSAP:"SAP-034", codUPE:"UPE-G04", construtora:pick(construtoras,3), medicaoConstrutora:"R$ 37.200,00", docConstrutora:"NF-4604", docAfine:"AF-DOC-2024-009", entradaGestor:"Rede estruturada entregue e testada.", enviadoFinanceiro:true  },
      { status:"CONCLUÍDA", tipoDemanda:"Adequação de Layout",    inicio:d(-85), terminoPrevisto:d(-55), responsavel:pick(responsaveis,1), gestorCliente:"Solange Ribeiro",  projSAP:"SAP-035", codUPE:"UPE-G05", construtora:pick(construtoras,4), medicaoConstrutora:"R$ 52.700,00", docConstrutora:"NF-4605", docAfine:"AF-DOC-2024-010", entradaGestor:"Layout adequado aprovado pelo gestor da loja.", enviadoFinanceiro:true  },

      // ── CANCELADA (5) ────────────────────────────────────────────────────────
      { status:"CANCELADA", tipoDemanda:"Reforma Geral",          inicio:d(-50), terminoPrevisto:d(-20), responsavel:pick(responsaveis,2), gestorCliente:"Marcos Oliveira",   projSAP:"SAP-036", codUPE:"UPE-H01", construtora:pick(construtoras,0) },
      { status:"CANCELADA", tipoDemanda:"Instalação Elétrica",    inicio:d(-40), terminoPrevisto:d(-10), responsavel:pick(responsaveis,0), gestorCliente:"Ivone Nascimento",  projSAP:"SAP-037", codUPE:"UPE-H02", construtora:pick(construtoras,1) },
      { status:"CANCELADA", tipoDemanda:"Manutenção Predial",     inicio:d(-30), terminoPrevisto:d(-5),  responsavel:pick(responsaveis,1), gestorCliente:"Leandro Araújo",    projSAP:"SAP-038", codUPE:"UPE-H03", construtora:pick(construtoras,2) },
      { status:"CANCELADA", tipoDemanda:"Cabeamento Estruturado", inicio:d(-60), terminoPrevisto:d(-30), responsavel:pick(responsaveis,2), gestorCliente:"Patrícia Xavier",   projSAP:"SAP-039", codUPE:"UPE-H04", construtora:pick(construtoras,3) },
      { status:"CANCELADA", tipoDemanda:"Adequação de Layout",    inicio:d(-45), terminoPrevisto:d(-15), responsavel:pick(responsaveis,0), gestorCliente:"Waldir Cavalcanti", projSAP:"SAP-040", codUPE:"UPE-H05", construtora:pick(construtoras,4) },
    ];

    const STATUS_CONCL = new Set(["CONCLUÍDA","CANCELADA","FINALIZADA — EXEC. DOCUMENTAÇÃO"]);
    try {
      for (let i = 0; i < demandas.length; i++) {
        const base = demandas[i];
        const slot = pick(pool, i);
        const eraEncerrada = STATUS_CONCL.has(base.status);
        const conclOffset = { "CONCLUÍDA": -5, "CANCELADA": -8, "FINALIZADA — EXEC. DOCUMENTAÇÃO": -3 };
        await addDoc(collection(db,"gerenciamento"), {
          ...slot,
          tipoDemanda:        base.tipoDemanda,
          tiposConfig:        [],
          status:             base.status,
          responsavel:        base.responsavel,
          gestorCliente:      base.gestorCliente     || "",
          inicio:             base.inicio            || "",
          terminoPrevisto:    base.terminoPrevisto   || "",
          termoChaves:        "",
          construtora:        base.construtora       || "",
          construtoraContato: base.construtoraContato|| "",
          instaladora:        base.instaladora       || "",
          fornecedorACM:      "",
          projSAP:            base.projSAP           || "",
          codUPE:             base.codUPE            || "",
          reservaMaterial:    base.reservaMaterial   || "",
          formAutodesk:       false,
          gmudNumero:         base.gmudNumero        || "",
          gmudData:           base.gmudData          || "",
          gmudStatus:         base.gmudStatus        || "PENDENTE",
          gmudObs:            base.gmudObs           || "",
          orcConstrutora:     base.orcConstrutora    || "",
          orcInstaladora:     base.orcInstaladora    || "",
          medicaoConstrutora: base.medicaoConstrutora|| "",
          docConstrutora:     base.docConstrutora    || "",
          docAfine:           base.docAfine          || "",
          entradaGestor:      base.entradaGestor     || "",
          enviadoFinanceiro:  base.enviadoFinanceiro || false,
          eventosConfig:      [],
          createdAt:          agora,
          updatedAt:          agora,
          ...(eraEncerrada ? { concluidaEm: new Date(new Date().setDate(hoje.getDate()+(conclOffset[base.status]||0))).toISOString() } : {}),
        });
        created++;
      }
      addToast(`✓ ${created} demandas de teste criadas com sucesso!`,"success");
    } catch(err) {
      addToast(`Erro ao criar seeds: ${err.message}`,"error");
    }
    setSeeding(false);
  }

  function limparFiltros() {
    setFiltroStatus(""); setFiltroResponsavel(""); setFiltroCliente("");
    setFiltroSoAtrasadas(false); setFiltroTerminoAte(""); setSearch("");
  }

  // Filtered (busca persistente entre abas)
  const filtered = useMemo(()=>{
    const q = search.toLowerCase();
    return demandasAtivas.filter(d=>{
      if (q && !d.agenciaNome?.toLowerCase().includes(q) && !d.clienteNome?.toLowerCase().includes(q) &&
          !d.tipoDemanda?.toLowerCase().includes(q) && !d.responsavel?.toLowerCase().includes(q) &&
          !d.projSAP?.toLowerCase().includes(q) && !d.gmudNumero?.toLowerCase().includes(q)) return false;
      if (filtroStatus && d.status !== filtroStatus) return false;
      if (filtroResponsavel && d.responsavel !== filtroResponsavel) return false;
      if (filtroCliente && d.clienteNome !== filtroCliente) return false;
      if (filtroSoAtrasadas && !isAtrasada(d)) return false;
      if (filtroTerminoAte && d.terminoPrevisto && d.terminoPrevisto > filtroTerminoAte) return false;
      return true;
    });
  },[demandasAtivas,search,filtroStatus,filtroResponsavel,filtroCliente,filtroSoAtrasadas,filtroTerminoAte]);

  function buildPorCliente(lista) {
    const map = {};
    lista.forEach(d=>{
      const cli = d.clienteNome||"Sem cliente";
      if(!map[cli]) map[cli]={nome:cli,agencias:{}};
      const ag = d.agenciaNome||"Sem agência";
      if(!map[cli].agencias[ag]) map[cli].agencias[ag]=[];
      map[cli].agencias[ag].push(d);
    });
    return Object.values(map).sort((a,b)=>a.nome.localeCompare(b.nome));
  }

  const porCliente            = useMemo(()=>buildPorCliente(demandasAtivas),    [demandasAtivas]);
  const porClienteConcluidas  = useMemo(()=>buildPorCliente(demandasConcluidas),[demandasConcluidas]);

  async function excluir(id, nome) {
    try {
      await deleteComAuditoria("gerenciamento", id, currentUser?.uid, userProfile?.nome, { nome });
      addToast(`"${nome}" excluída.`);
      if(drawerAberto?.id===id) setDrawerAberto(null);
    } catch(e){ addToast("Erro ao excluir: "+e.message,"error"); }
    setConfirmarExclusao(null);
  }

  // Sincroniza drawer com dados em tempo real
  useEffect(()=>{
    if(drawerAberto){
      const atualizado = demandas.find(d=>d.id===drawerAberto.id);
      if(atualizado) setDrawerAberto(atualizado);
    }
  },[demandas]);

  // ── Helpers de renderização ─────────────────────────────────────────────────
  function renderAcordeon(porCli, prefixKey="") {
    return porCli.map(cli=>{
      const chave = prefixKey+cli.nome;
      return (
        <div key={chave} style={{marginBottom:12}}>
          <button onClick={()=>setClienteExpandido(clienteExpandido===chave?null:chave)}
            style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 14px",border:"none",borderRadius:8,cursor:"pointer",background:"#1A1A1A",color:"#fff",textAlign:"left",marginBottom:4}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <span style={{fontSize:16}}>🏢</span>
              <div>
                <div style={{fontWeight:700,fontSize:14,color:"#F5C400"}}>{cli.nome}</div>
                <div style={{fontSize:11,color:"rgba(255,255,255,.5)",marginTop:1}}>
                  {Object.values(cli.agencias).flat().length} demanda(s) · {Object.keys(cli.agencias).length} agência(s)
                </div>
              </div>
            </div>
            <span style={{color:"#F5C400",fontSize:12,transform:clienteExpandido===chave?"rotate(180deg)":"",transition:"transform .2s"}}>▼</span>
          </button>
          {clienteExpandido===chave && Object.entries(cli.agencias).sort((a,b)=>a[0].localeCompare(b[0])).map(([ag,ds])=>(
            <div key={ag} style={{marginLeft:16,marginBottom:8}}>
              <div style={{fontWeight:600,fontSize:12,padding:"6px 10px",background:"var(--cinza-lt)",borderRadius:6,marginBottom:4,display:"flex",alignItems:"center",gap:6,borderLeft:"3px solid var(--afine-yellow)"}}>
                <span className="emo">📍</span> {ag} <span style={{fontSize:11,fontWeight:400,color:"#7A7A7A"}}>({ds.length})</span>
                {ds.some(d=>isAtrasada(d))&&<span style={{background:"#FDEAEA",color:"#BD3838",borderRadius:8,padding:"1px 6px",fontSize:10,fontWeight:700}}>⚠️</span>}
              </div>
              <div style={{marginLeft:8}}>
                {ds.map(d=>(
                  <CardDemanda key={d.id} d={d} isGestor={isGestor}
                    onAbrir={()=>setDrawerAberto(d)}
                    onEdit={()=>setModalDemanda({demanda:d})}
                    onExcluir={()=>setConfirmarExclusao({id:d.id,nome:d.agenciaNome||d.tipoDemanda})}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    });
  }

  return (
    <div className="page">
      <div className="toast-container">
        {toasts.map(t=><div key={t.id} className={`toast toast-${t.type||"success"}`}>{t.msg}</div>)}
      </div>

      {/* Banner erro de conexão */}
      {erroConexao && (
        <div style={{background:"#FDEAEA",border:"1px solid #BD3838",borderRadius:8,padding:"10px 14px",marginBottom:12,fontSize:12,color:"#BD3838",fontWeight:600,display:"flex",alignItems:"center",gap:8}}>
          ⚠️ Sem conexão com o servidor. Os dados exibidos podem estar desatualizados.
          <button onClick={()=>window.location.reload()} style={{marginLeft:"auto",background:"#BD3838",border:"none",borderRadius:5,color:"#fff",padding:"3px 10px",cursor:"pointer",fontSize:11}}>Recarregar</button>
        </div>
      )}

      {/* Header */}
      <div className="panel-header">
        <div>
          <h1>Gerenciamento</h1>
          <div style={{fontSize:12,color:"#7A7A7A"}}>{demandasVisiveis.length} demanda(s) · {demandasAtivas.length} em andamento</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {process.env.NODE_ENV==="development"&&isGestor&&(
            <button className="btn" onClick={seedDemandas} disabled={seeding}
              style={{borderColor:"#C9A200",color:"#C9A200",fontSize:11}}
              title="Cria 5 demandas de teste por status (40 no total)">
              {seeding?"⏳ Criando...":"🌱 Seed dados"}
            </button>
          )}
          {isGestor&&<button className="btn" onClick={()=>exportarExcelLista(demandasVisiveis)} title="Exportar lista completa"><span className="emo">📊</span> Excel</button>}
          {isGestor&&<button className="btn btn-primary" onClick={()=>setModalDemanda({})}>+ Nova demanda</button>}
        </div>
      </div>

      {/* KPIs */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(120px,1fr))",gap:8,marginBottom:16}}>
        <div className="metric" style={{borderLeft:"3px solid #185FA5"}}><div className="metric-label">Em execução</div><div className="metric-value blue">{kpiExecucao}</div></div>
        <div className="metric" style={{borderLeft:"3px solid #C9A200"}}><div className="metric-label">Agendamentos</div><div className="metric-value amber">{kpiAgendamento}</div></div>
        <div className="metric" style={{borderLeft:"3px solid var(--vermelho)"}}><div className="metric-label">Atrasadas</div><div className="metric-value red">{kpiAtrasadas}</div></div>
        <div className="metric" style={{borderLeft:"3px solid #888"}}><div className="metric-label">Suspensas</div><div className="metric-value">{kpiSuspenso}</div></div>
        <div className="metric" style={{borderLeft:"3px solid var(--verde)"}}><div className="metric-label">Concluídas no mês</div><div className="metric-value green">{kpiConclMes}</div></div>
      </div>

      {/* Busca persistente — aparece em todas as abas */}
      <div style={{display:"flex",gap:8,marginBottom:8,flexWrap:"wrap",alignItems:"center"}}>
        <div className="search-bar" style={{flex:1,minWidth:200,marginBottom:0}}>
          🔍<input placeholder="Buscar por agência, cliente, tipo, responsável, SAP ou GMUD..."
            value={search} onChange={e=>setSearch(e.target.value)}/>
          {search&&<button onClick={()=>setSearch("")} style={{background:"none",border:"none",cursor:"pointer",color:"#aaa",fontSize:15,padding:0}}>×</button>}
        </div>
        <button onClick={()=>setFiltrosAbertos(p=>!p)}
          style={{padding:"7px 12px",border:`1px solid ${filtrosAtivos?"var(--afine-yellow)":"var(--border)"}`,borderRadius:7,background:filtrosAtivos?"#1A1A1A":"var(--cinza-lt)",color:filtrosAtivos?"var(--afine-yellow)":"#555",cursor:"pointer",fontSize:12,fontWeight:filtrosAtivos?700:400,whiteSpace:"nowrap"}}>
          <span className="emo">🔧</span> Filtros{filtrosAtivos?" ●":""}
        </button>
        {filtrosAtivos&&<button onClick={limparFiltros} style={{padding:"7px 10px",border:"1px solid var(--border)",borderRadius:7,background:"var(--cinza-lt)",cursor:"pointer",fontSize:11,color:"#7A7A7A",whiteSpace:"nowrap"}}>Limpar</button>}
      </div>

      {/* Painel de filtros avançados */}
      {filtrosAbertos&&(
        <div style={{background:"var(--cinza-lt)",border:"1px solid var(--border)",borderRadius:8,padding:"12px 14px",marginBottom:12,display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:10}}>
          <div className="form-group" style={{marginBottom:0}}>
            <label style={{fontSize:11}}>Status</label>
            <select value={filtroStatus} onChange={e=>setFiltroStatus(e.target.value)}>
              <option value="">Todos</option>
              {STATUS_LIST.map(s=><option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <label style={{fontSize:11}}>Responsável</label>
            <select value={filtroResponsavel} onChange={e=>setFiltroResponsavel(e.target.value)}>
              <option value="">Todos</option>
              {listaResponsaveis.map(r=><option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <label style={{fontSize:11}}>Cliente</label>
            <select value={filtroCliente} onChange={e=>setFiltroCliente(e.target.value)}>
              <option value="">Todos</option>
              {listaClientes.map(c=><option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-group" style={{marginBottom:0}}>
            <label style={{fontSize:11}}>Término previsto até</label>
            <input type="date" value={filtroTerminoAte} onChange={e=>setFiltroTerminoAte(e.target.value)}/>
          </div>
          <div className="form-group" style={{marginBottom:0,display:"flex",alignItems:"center",gap:8,paddingTop:18}}>
            <input type="checkbox" id="soAtrasadas" checked={filtroSoAtrasadas} onChange={e=>setFiltroSoAtrasadas(e.target.checked)} style={{width:15,height:15,accentColor:"#BD3838"}}/>
            <label htmlFor="soAtrasadas" style={{cursor:"pointer",fontSize:12,fontWeight:600,color:"#BD3838"}}>Só atrasadas</label>
          </div>
        </div>
      )}

      {/* Abas */}
      {!isCampoUser&&(
        <div className="sub-abas" style={{display:"flex",gap:0,marginBottom:16,borderRadius:8,overflow:"hidden",border:"1px solid var(--border)",flexWrap:"wrap"}}>
          {[
            {id:"lista",      label:"📋 Lista"},
            {id:"por_cliente",label:"🏢 Por cliente"},
            {id:"concluidas", label:`✅ Concluídas (${demandasConcluidas.length})`},
            {id:"dashboard",  label:"📊 Dashboard"},
          ].map((a,i,arr)=>(
            <button key={a.id} onClick={()=>setAba(a.id)} className={aba===a.id?"ativa":""}
              style={{flex:"1 1 auto",padding:"9px 10px",border:"none",cursor:"pointer",
                background:aba===a.id?"#1A1A1A":"var(--cinza-lt)",
                color:aba===a.id?"#F5C800":"#4A4A4A",
                borderRight:i<arr.length-1?"1px solid var(--border)":"none",
                fontSize:11,fontWeight:aba===a.id?700:400,whiteSpace:"nowrap"}}>
              {semEmoji(a.label)}
            </button>
          ))}
        </div>
      )}

      {/* ── LISTA ── */}
      {(aba==="lista"||isCampoUser)&&(<>
        {loading&&<div className="spinner"/>}
        {!loading&&filtered.length===0&&<div className="empty-state"><div className="empty-icon">📋</div><p>{search?"Nenhuma demanda encontrada para \""+search+"\".":"Nenhuma demanda ativa."}</p></div>}
        {filtered.map(d=>(
          <CardDemanda key={d.id} d={d} isGestor={isGestor}
            onAbrir={()=>setDrawerAberto(d)}
            onEdit={()=>setModalDemanda({demanda:d})}
            onExcluir={()=>setConfirmarExclusao({id:d.id,nome:d.agenciaNome||d.tipoDemanda})}
          />
        ))}
      </>)}

      {/* ── POR CLIENTE ── */}
      {aba==="por_cliente"&&!isCampoUser&&(<>
        {porCliente.length===0&&<div className="empty-state"><div className="empty-icon">🏢</div><p>Nenhuma demanda ativa.</p></div>}
        {renderAcordeon(
          search ? porCliente.map(cli=>({
            ...cli,
            agencias: Object.fromEntries(
              Object.entries(cli.agencias).map(([ag,ds])=>[ag,
                ds.filter(d=>d.agenciaNome?.toLowerCase().includes(search.toLowerCase())||d.tipoDemanda?.toLowerCase().includes(search.toLowerCase()))
              ]).filter(([,ds])=>ds.length>0)
            )
          })).filter(cli=>Object.keys(cli.agencias).length>0) : porCliente
        )}
      </>)}

      {/* ── CONCLUÍDAS ── */}
      {aba==="concluidas"&&!isCampoUser&&(<>
        {porClienteConcluidas.length===0&&<div className="empty-state"><div className="empty-icon">✅</div><p>Nenhuma demanda concluída.</p></div>}
        {renderAcordeon(
          search ? porClienteConcluidas.map(cli=>({
            ...cli,
            agencias: Object.fromEntries(
              Object.entries(cli.agencias).map(([ag,ds])=>[ag,
                ds.filter(d=>d.agenciaNome?.toLowerCase().includes(search.toLowerCase())||d.tipoDemanda?.toLowerCase().includes(search.toLowerCase()))
              ]).filter(([,ds])=>ds.length>0)
            )
          })).filter(cli=>Object.keys(cli.agencias).length>0) : porClienteConcluidas,
          "c_"
        )}
      </>)}

      {/* ── DASHBOARD ── */}
      {aba==="dashboard"&&!isCampoUser&&(()=>{
        const porStatus = STATUS_LIST.map(s=>({s, n:demandasVisiveis.filter(d=>d.status===s).length})).filter(x=>x.n>0);
        const total = demandasVisiveis.length || 1;
        const cores = {"AGENDAMENTO":"#C9A200","SOLICITAÇÃO MATERIAL":"#E8A800","EXECUÇÃO":"#185FA5","ANDAMENTO DEMANDA EXTRA":"#1E7A9A","SUSPENSA":"#BD3838","FINALIZADA — EXEC. DOCUMENTAÇÃO":"#7A5400","CONCLUÍDA":"#1E7A3C","CANCELADA":"#888"};
        const porCli = [...new Set(demandasVisiveis.map(d=>d.clienteNome).filter(Boolean))].map(cli=>({cli,n:demandasVisiveis.filter(d=>d.clienteNome===cli).length})).sort((a,b)=>b.n-a.n).slice(0,8);
        const maxCli = Math.max(...porCli.map(x=>x.n),1);
        const hoje2 = new Date();
        function vencendoEm(dias2){ return demandasAtivas.filter(d=>{ if(!d.terminoPrevisto||isAtrasada(d)) return false; const diff=(new Date(d.terminoPrevisto+("T00:00:00"))-hoje2)/86400000; return diff>=0&&diff<=dias2; }).length; }
        const v7=vencendoEm(7), v15=vencendoEm(15), v30=vencendoEm(30);
        const concluidas30 = demandasConcluidas.filter(d=>{const c=d.concluidaEm||d.updatedAt||"";const dt=new Date(c);return (hoje2-dt)/86400000<=30;});
        const slaMedia = concluidas30.length>0 ? Math.round(concluidas30.filter(d=>d.inicio&&(d.concluidaEm||d.updatedAt)).reduce((s,d)=>{const ini=new Date(d.inicio+"T00:00:00");const fim=new Date(d.concluidaEm||d.updatedAt);return s+(fim-ini)/86400000;},0)/concluidas30.length) : null;

        return (
          <div style={{display:"flex",flexDirection:"column",gap:16}}>
            {/* Vencimentos */}
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:8}}>
              {[[v7,"Vencem em 7 dias","#BD3838"],[v15,"Vencem em 15 dias","#C9A200"],[v30,"Vencem em 30 dias","#185FA5"],[kpiAtrasadas,"Atrasadas","#BD3838"],[slaMedia!==null?`${slaMedia}d`:"–","SLA médio (30d)","#1E7A3C"]].map(([v,l,c])=>(
                <div key={l} className="metric" style={{borderLeft:`3px solid ${c}`}}>
                  <div className="metric-label">{l}</div>
                  <div className="metric-value" style={{color:c,fontSize:22}}>{v}</div>
                </div>
              ))}
            </div>

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
              {/* Gráfico por status */}
              <div className="card">
                <div style={{fontWeight:700,fontSize:13,marginBottom:12}}>Demandas por status</div>
                {porStatus.map(({s,n})=>(
                  <div key={s} style={{marginBottom:6}}>
                    <div style={{display:"flex",justifyContent:"space-between",fontSize:11,marginBottom:2}}>
                      <span style={{color:cores[s]||"#555",fontWeight:600}}>{s}</span>
                      <span style={{fontWeight:700}}>{n}</span>
                    </div>
                    <div style={{background:"#E0DED8",borderRadius:4,height:7,overflow:"hidden"}}>
                      <div style={{width:`${n/total*100}%`,height:"100%",background:cores[s]||"#888",borderRadius:4,transition:"width .4s"}}/>
                    </div>
                  </div>
                ))}
              </div>

              {/* Gráfico por cliente */}
              <div className="card">
                <div style={{fontWeight:700,fontSize:13,marginBottom:12}}>Top clientes (demandas ativas)</div>
                {porCli.length===0&&<div style={{fontSize:12,color:"#aaa",textAlign:"center",padding:16}}>Sem dados</div>}
                {porCli.map(({cli,n})=>(
                  <div key={cli} style={{marginBottom:6}}>
                    <div style={{display:"flex",justifyContent:"space-between",fontSize:11,marginBottom:2}}>
                      <span style={{fontWeight:600,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"75%"}}>{cli}</span>
                      <span style={{fontWeight:700}}>{n}</span>
                    </div>
                    <div style={{background:"#E0DED8",borderRadius:4,height:7,overflow:"hidden"}}>
                      <div style={{width:`${n/maxCli*100}%`,height:"100%",background:"#F5C400",borderRadius:4,transition:"width .4s"}}/>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Demandas vencendo em breve */}
            <div className="card">
              <div style={{fontWeight:700,fontSize:13,marginBottom:10}}><span className="emo">📅</span> Vencendo nos próximos 30 dias</div>
              {demandasAtivas.filter(d=>{if(!d.terminoPrevisto||isAtrasada(d))return false;const diff=(new Date(d.terminoPrevisto+"T00:00:00")-hoje2)/86400000;return diff>=0&&diff<=30;}).sort((a,b)=>a.terminoPrevisto.localeCompare(b.terminoPrevisto)).length===0
                ? <div style={{fontSize:12,color:"#aaa",textAlign:"center",padding:8}}>Nenhuma demanda vencendo nos próximos 30 dias.</div>
                : <div className="table-wrap"><table><thead><tr><th>Agência</th><th>Cliente</th><th>Tipo</th><th>Término</th><th>Dias restantes</th></tr></thead><tbody>
                  {demandasAtivas.filter(d=>{if(!d.terminoPrevisto||isAtrasada(d))return false;const diff=(new Date(d.terminoPrevisto+"T00:00:00")-hoje2)/86400000;return diff>=0&&diff<=30;}).sort((a,b)=>a.terminoPrevisto.localeCompare(b.terminoPrevisto)).map(d=>{
                    const diff=Math.ceil((new Date(d.terminoPrevisto+"T00:00:00")-hoje2)/86400000);
                    return(<tr key={d.id} style={{cursor:"pointer"}} onClick={()=>setDrawerAberto(d)}>
                      <td style={{fontWeight:600}}>{d.agenciaNome}</td>
                      <td style={{fontSize:12}}>{d.clienteNome}</td>
                      <td style={{fontSize:12}}>{d.tipoDemanda}</td>
                      <td style={{fontSize:12}}>{fmtDate(d.terminoPrevisto)}</td>
                      <td><span style={{background:diff<=7?"#FDEAEA":diff<=15?"#FFFBEA":"#EAF7EE",color:diff<=7?"#BD3838":diff<=15?"#C9A200":"#1E7A3C",borderRadius:8,padding:"1px 7px",fontSize:11,fontWeight:700}}>{diff}d</span></td>
                    </tr>);
                  })}
                </tbody></table></div>
              }
            </div>
          </div>
        );
      })()}

      {/* ── DRAWER ── */}
      {drawerAberto&&(<>
        <DrawerDetalhes demanda={drawerAberto} isGestor={isGestor}
          onClose={()=>setDrawerAberto(null)}
          onEdit={()=>setModalDemanda({demanda:drawerAberto})}
          onRegistrarAtualizacao={()=>setModalAtualizacao(drawerAberto)}
          onConfigurarEventos={()=>setModalEventos(drawerAberto)}
          addToast={addToast}/>
        <div onClick={()=>setDrawerAberto(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,.4)",zIndex:199}}/>
      </>)}

      {/* ── MODAIS ── */}
      {modalDemanda&&<DemandaModal demanda={modalDemanda.demanda} clientes={clientes} onClose={()=>setModalDemanda(null)} addToast={addToast}/>}
      {modalAtualizacao&&<ModalAtualizacao demanda={modalAtualizacao} onClose={()=>setModalAtualizacao(null)} addToast={addToast}/>}
      {modalEventos&&<ModalConfigurarEventos demanda={modalEventos} onClose={()=>setModalEventos(null)} addToast={addToast}/>}
      {confirmarExclusao&&<ModalExclusao nome={confirmarExclusao.nome} onCancelar={()=>setConfirmarExclusao(null)} onConfirmar={()=>excluir(confirmarExclusao.id,confirmarExclusao.nome)}/>}
    </div>
  );
}
