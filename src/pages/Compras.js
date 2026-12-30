// src/pages/Compras.js — v5: permissões revisadas + recusa/revisão + rastreio por etapa + PDF + catálogo de itens
import { sincronizarPagar } from "../utils/pagar";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { useEffect, useState, useMemo, useRef } from "react";
import ReactDOM from "react-dom";
import { collection, onSnapshot, addDoc, updateDoc, doc, getDocs, writeBatch, increment, query, limit, where } from "firebase/firestore";
import { useAgenda } from "../contexts/AgendaContext";
import { db } from "../firebase";
import { fmtDate } from "../utils/helpers";
import { useAuth } from "../contexts/AuthContext";
import Modal from "../components/Modal";
import { useToast } from "../hooks/useToast";
import { getAcesso, isCampo, isGestorOuAdm } from "../constants/departamentos";
import FiltroAvancado, { dentroPeriodo } from "../components/FiltroAvancado";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { enviarNotificacao, NOTIF } from "../hooks/useNotificacoes";
import DividirRecebimento from "../components/DividirRecebimento";
import ModalCatalogoItens from "../components/ModalCatalogoItens";
import { parseNFe } from "../utils/nfe";

// ── Regras de aprovação ───────────────────────────────────────────────────────
// Para MANUTENÇÃO: todos menos campo podem aprovar
// Para OBRA: apenas ADM pode aprovar
function podeAprovar(userProfile, demandaTipo) {
  const dep = userProfile?.departamento || userProfile?.perfil || "campo";
  const adm = userProfile?.adm === true;
  if (adm) return true;
  // Obras: ADM Master ou Gestão podem aprovar
  if (demandaTipo === "obra") return ["gestao","gestor","adm"].includes(dep);
  // Manutenção: todos menos campo
  return !["campo"].includes(dep);
}

// Quem pode avançar para cotação — todos
function podeEnviarCotacao() { return true; }

// Rastreio: campo padrão por etapa
function traceField(etapa) {
  return {
    "SOLICITAÇÃO":     { ator:"atorSolicitacao",     em:"solicitadoEm" },
    "COTAÇÃO":         { ator:"atorCotacao",          em:"cotadoEm" },
    "APROVADA":        { ator:"atorAprovacao",        em:"aprovadoEm" },
    "ORDEM DE COMPRA": { ator:"atorOC",               em:"ocEm" },
    "RECEBIDO":        { ator:"atorRecebimento",      em:"recebidoEm" },
    "AGUARD. NF":      { ator:"atorAguardNF",         em:"aguardNFEm" },
    "NF VINCULADA":    { ator:"atorNFVinculada",      em:"nfVinculadaEm" },
  }[etapa] || {};
}

// ── Geração de PDF ────────────────────────────────────────────────────────────
function gerarPDFCompra(compra) {
  const w = window.open("", "_blank");
  if (!w) { alert("Permita pop-ups para gerar o PDF."); return; }

  const fmt = v => v ? `R$ ${Number(v).toLocaleString("pt-BR",{minimumFractionDigits:2})}` : "–";
  const dt  = v => v ? new Date(v).toLocaleString("pt-BR") : "–";
  const dtD = v => v ? new Date(v+"T12:00").toLocaleDateString("pt-BR") : "–";

  const ETAPAS_PDF = [
    { id:"SOLICITAÇÃO",     label:"Solicitação",      ator:"atorSolicitacao",    em:"solicitadoEm",  icone:"📝" },
    { id:"COTAÇÃO",         label:"Cotação",           ator:"atorCotacao",        em:"cotadoEm",      icone:"💬" },
    { id:"APROVADA",        label:"Aprovação",         ator:"atorAprovacao",      em:"aprovadoEm",    icone:"✅" },
    { id:"ORDEM DE COMPRA", label:"Ordem de Compra",   ator:"atorOC",             em:"ocEm",          icone:"📋" },
    { id:"RECEBIDO",        label:"Recebimento",       ator:"atorRecebimento",    em:"recebidoEm",    icone:"📦" },
    { id:"AGUARD. NF",      label:"Aguard. NF",        ator:"atorAguardNF",       em:"aguardNFEm",    icone:"🧾" },
    { id:"NF VINCULADA",    label:"NF Vinculada",      ator:"atorNFVinculada",    em:"nfVinculadaEm", icone:"✔️" },
  ];

  const STATUS_CORES = {
    "SOLICITAÇÃO":"#4A4A4A","COTAÇÃO":"#185FA5","APROVADA":"#C9A200",
    "ORDEM DE COMPRA":"#7B4F00","RECEBIDO":"#2D6A1F",
    "AGUARD. NF":"#1A5A10","NF VINCULADA":"#0F3D0A",
    "RECUSADA":"#B83232","EM REVISÃO":"#8A6000",
  };

  const corStatus = STATUS_CORES[compra.status] || "#4A4A4A";
  const agora = new Date().toLocaleString("pt-BR");

  const itensHTML = (compra.itens||[]).map(it=>
    `<tr><td style="padding:5px 8px;border-bottom:1px solid #eee">${it.nome}</td>
     <td style="padding:5px 8px;border-bottom:1px solid #eee;text-align:right">${it.qtd}</td>
     <td style="padding:5px 8px;border-bottom:1px solid #eee">${it.un}</td></tr>`
  ).join("");

  const timelineHTML = ETAPAS_PDF.filter(e => compra[e.ator]).map(e => `
    <div style="display:flex;gap:12px;align-items:flex-start;margin-bottom:12px">
      <div style="width:32px;height:32px;background:${STATUS_CORES[e.id]||"#4A4A4A"};border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0">${e.icone}</div>
      <div>
        <div style="font-weight:700;font-size:13px">${e.label}</div>
        <div style="font-size:12px;color:#555">Por: <strong>${compra[e.ator]||"–"}</strong></div>
        <div style="font-size:11px;color:#888">${dt(compra[e.em])}</div>
      </div>
    </div>
  `).join("");

  w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
<title>Compra — ${compra.titulo}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,sans-serif;font-size:13px;color:#1A1A1A;padding:24px;max-width:800px;margin:0 auto}
.header{background:#1A1A1A;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center}
.header h1{font-size:18px;font-weight:700;color:#F5C800}
.header p{font-size:11px;opacity:.5;margin-top:4px}
.yellow-bar{background:#F5C800;height:4px;margin-bottom:20px;border-radius:0 0 4px 4px}
.status-badge{display:inline-block;padding:4px 14px;border-radius:20px;color:#fff;font-weight:700;font-size:13px;background:${corStatus}}
.section{margin-bottom:20px;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden}
.section-title{background:#f5f5f3;padding:10px 14px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#555;border-bottom:1px solid #e0e0e0}
.section-body{padding:14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.field label{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.05em;display:block;margin-bottom:2px}
.field strong{font-size:13px;font-weight:600}
table{width:100%;border-collapse:collapse}
th{background:#1A1A1A;color:#F5C800;padding:7px 8px;text-align:left;font-size:11px}
tr:nth-child(even){background:#fafaf8}
.recusa{background:#FCEBEB;border:1px solid #F5C2C2;border-radius:8px;padding:12px;margin-bottom:16px}
.footer{text-align:center;font-size:10px;color:#aaa;margin-top:24px;padding-top:12px;border-top:1px solid #eee}
@media print{button{display:none!important}}
</style></head><body>
<div class="header">
  <div><h1>Pedido de Compra</h1><p>AFINE A.F. Nery Arquitetura e Construção</p></div>
  <div style="text-align:right">
    <span class="status-badge">${compra.status}</span>
    <div style="font-size:10px;color:rgba(255,255,255,.4);margin-top:4px">Emitido: ${agora}</div>
  </div>
</div>
<div class="yellow-bar"></div>

<div class="section">
  <div class="section-title">Identificação</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Título</label><strong>${compra.titulo||"–"}</strong></div>
      <div class="field"><label>Demanda vinculada</label><strong>${compra.demandaNome||compra.demandaTipo||"–"}</strong></div>
      <div class="field"><label>Urgência</label><strong>${compra.urgencia||"normal"}</strong></div>
      ${compra.dataEntrega?`<div class="field"><label>Data necessária</label><strong>${fmtDate(compra.dataEntrega)}</strong></div>`:""}
      <div class="field"><label>Criado em</label><strong>${dt(compra.createdAt)}</strong></div>
    </div>
  </div>
</div>

<div class="section">
  <div class="section-title">Itens solicitados</div>
  <div class="section-body" style="padding:0">
    <table>
      <thead><tr><th>Item</th><th style="text-align:right">Qtd.</th><th>Un.</th></tr></thead>
      <tbody>${itensHTML||"<tr><td colspan='3' style='padding:10px;color:#888'>Nenhum item</td></tr>"}</tbody>
    </table>
  </div>
</div>

${compra.fornecedorNome||compra.valorCotado?`
<div class="section">
  <div class="section-title">Cotação</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Fornecedor</label><strong>${compra.fornecedorNome||"–"}</strong></div>
      <div class="field"><label>Valor cotado</label><strong>${fmt(compra.valorCotado)}</strong></div>
      <div class="field"><label>Prazo de entrega</label><strong>${dtD(compra.prazoEntrega)}</strong></div>
      <div class="field"><label>Responsável</label><strong>${compra.atorCotacao||"–"}</strong></div>
    </div>
    ${compra.obsCotacao?`<p style="margin-top:8px;font-size:12px;color:#555"><em>${compra.obsCotacao}</em></p>`:""}
  </div>
</div>`:""}

${compra.valorAprovado?`
<div class="section">
  <div class="section-title">Aprovação</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Valor aprovado</label><strong style="color:#2D6A1F">${fmt(compra.valorAprovado)}</strong></div>
      <div class="field"><label>Forma de pagamento</label><strong>${compra.formaPagamento||"–"}</strong></div>
      <div class="field"><label>Aprovado por</label><strong>${compra.atorAprovacao||"–"}</strong></div>
      <div class="field"><label>Data aprovação</label><strong>${dt(compra.aprovadoEm)}</strong></div>
    </div>
    ${compra.obsAprovacao?`<p style="margin-top:8px;font-size:12px;color:#555"><em>${compra.obsAprovacao}</em></p>`:""}
  </div>
</div>`:""}

${compra.numeroPedido?`
<div class="section">
  <div class="section-title">Ordem de Compra</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Número OC</label><strong>${compra.numeroPedido}</strong></div>
      <div class="field"><label>Prazo confirmado</label><strong>${dtD(compra.prazoOC)}</strong></div>
      <div class="field"><label>Emitido por</label><strong>${compra.atorOC||"–"}</strong></div>
      <div class="field"><label>Data emissão</label><strong>${dt(compra.ocEm)}</strong></div>
    </div>
    ${compra.obsOC?`<p style="margin-top:8px;font-size:12px;color:#555"><em>${compra.obsOC}</em></p>`:""}
  </div>
</div>`:""}

${compra.dataRecebimento?`
<div class="section">
  <div class="section-title">Recebimento</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Data</label><strong>${dtD(compra.dataRecebimento)}</strong></div>
      <div class="field"><label>Resultado</label><strong>${compra.tipoReceb==="conforme"?"✅ Conforme":compra.tipoReceb==="troca"?"🔄 Troca":"↩️ Devolução"}</strong></div>
      <div class="field"><label>Conferido por</label><strong>${compra.atorRecebimento||"–"}</strong></div>
    </div>
    ${compra.obsReceb?`<p style="margin-top:8px;font-size:12px;color:#B83232"><strong>Observação:</strong> ${compra.obsReceb}</p>`:""}
  </div>
</div>`:""}

${compra.numeroNF?`
<div class="section">
  <div class="section-title">Nota Fiscal</div>
  <div class="section-body">
    <div class="grid">
      <div class="field"><label>Número NF</label><strong>${compra.numeroNF}</strong></div>
      <div class="field"><label>Valor NF</label><strong>${fmt(compra.valorNF)}</strong></div>
      <div class="field"><label>Data emissão</label><strong>${dtD(compra.dataNF)}</strong></div>
      <div class="field"><label>Vinculado por</label><strong>${compra.atorNFVinculada||compra.atorAguardNF||"–"}</strong></div>
    </div>
    ${compra.obsNF?`<p style="margin-top:8px;font-size:12px;color:#555"><em>${compra.obsNF}</em></p>`:""}
  </div>
</div>`:""}

${compra.motivoRecusa?`
<div class="recusa">
  <strong style="color:#B83232">⚠️ ${compra.status==="RECUSADA"?"Recusada":"Em revisão"}</strong>
  <p style="margin-top:6px;font-size:12px">${compra.motivoRecusa}</p>
  <p style="font-size:11px;color:#888;margin-top:4px">Por: ${compra.atorRecusa||"–"} · ${dt(compra.recusadoEm)}</p>
</div>`:""}

<div class="section">
  <div class="section-title">Trilha de aprovação</div>
  <div class="section-body">${timelineHTML||"<p style='color:#888;font-size:12px'>Sem registros</p>"}</div>
</div>

<div class="footer">
  AFINE A.F. Nery Arquitetura e Construção · Documento gerado em ${agora}
</div>
<br>
<div style="text-align:center">
  <button onclick="window.print()" style="background:#1A1A1A;color:#F5C800;border:none;padding:10px 28px;border-radius:6px;font-size:14px;cursor:pointer;margin-right:10px">🖨️ Imprimir / Salvar PDF</button>
  <button onclick="window.close()" style="background:#eee;border:none;padding:10px 20px;border-radius:6px;font-size:14px;cursor:pointer">Fechar</button>
</div>
</body></html>`);
  w.document.close();
}

// ── Definição das etapas ──────────────────────────────────────────────────────
const ETAPAS = [
  { id:"SOLICITAÇÃO",     label:"Solicitação",     icone:"📝", cor:"#4A4A4A", proximaLabel:"Enviar para Cotação →",      proxima:"COTAÇÃO" },
  { id:"COTAÇÃO",         label:"Cotação",          icone:"💬", cor:"#185FA5", proximaLabel:"Enviar para Aprovação →",    proxima:"APROVADA" },
  { id:"APROVADA",        label:"Aprovada",         icone:"✅", cor:"#C9A200", proximaLabel:"Gerar Ordem de Compra →",    proxima:"ORDEM DE COMPRA" },
  { id:"ORDEM DE COMPRA", label:"Ordem de Compra",  icone:"📋", cor:"#7B4F00", proximaLabel:"Confirmar Recebimento →",   proxima:"RECEBIDO" },
  { id:"RECEBIDO",        label:"Recebido",         icone:"📦", cor:"#2D6A1F", proximaLabel:"Enviar para Aguard. NF →",  proxima:"AGUARD. NF" },
  { id:"AGUARD. NF",      label:"Aguard. NF",       icone:"🧾", cor:"#1A5A10", proximaLabel:"Concluir (NF Vinculada) →", proxima:"NF VINCULADA" },
  { id:"NF VINCULADA",    label:"NF Vinculada",     icone:"✔️", cor:"#0F3D0A", proximaLabel:null,                        proxima:null },
  { id:"RECUSADA",        label:"Recusada",         icone:"❌", cor:"#B83232", proximaLabel:null,                        proxima:null },
  { id:"EM REVISÃO",      label:"Em revisão",       icone:"🔄", cor:"#8A6000", proximaLabel:"Reenviar como solicitação →",proxima:"SOLICITAÇÃO" },
];

const ETAPAS_BARRA = ETAPAS.filter(e=>!["RECUSADA","EM REVISÃO"].includes(e.id));

// ── Mapa de fornecedores (abre nova aba com Leaflet + OpenStreetMap) ──────────
function abrirMapaFornecedores(fornecedores, endObraRef) {
  const fAtivos = fornecedores.filter(f=>f.status!=="BLOQUEADO" && (f.logradouro||f.cidade));
  const fornJson = JSON.stringify(fAtivos.map(f=>({
    id: f.id,
    nome: f.razaoSocial||f.nomeFantasia||"Fornecedor",
    categoria: f.categoria||"",
    tel: f.tel||"",
    bairro: f.bairro||"",
    cidade: f.cidade||"",
    end: [f.logradouro,f.numero,f.bairro,f.cidade,f.uf].filter(Boolean).join(", "),
  })));
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fornecedores — Afine</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:sans-serif;display:flex;height:100vh}
  #sidebar{width:300px;min-width:220px;overflow-y:auto;background:#fff;border-right:1px solid #e0e0e0;display:flex;flex-direction:column}
  #sidebar h2{padding:12px 14px;font-size:14px;border-bottom:1px solid #eee;background:#1A6B8A;color:#fff}
  #obra-ref{padding:8px 12px;font-size:11px;background:#fffbea;border-bottom:1px solid #f0e090;color:#7A5400}
  #search{padding:8px 12px;border-bottom:1px solid #eee}
  #search input{width:100%;padding:6px 8px;border:1px solid #ddd;border-radius:4px;font-size:12px}
  #lista{flex:1;overflow-y:auto}
  .item{padding:9px 12px;border-bottom:1px solid #f0f0f0;cursor:pointer;font-size:12px}
  .item:hover{background:#f5f5f5}
  .item strong{display:block;font-size:13px;margin-bottom:2px}
  .item .cat{display:inline-block;font-size:10px;background:#f0f0f0;border-radius:3px;padding:1px 5px;margin-right:4px}
  .item .loc{color:#7A7A7A;font-size:11px;margin-top:2px}
  .item a{color:#C9A200;font-size:10px;font-weight:700;text-decoration:none}
  #map{flex:1;height:100%}
  #status{padding:6px 12px;font-size:11px;color:#7A7A7A;background:#f9f9f9;border-top:1px solid #eee;text-align:center}
</style>
</head>
<body>
<div id="sidebar">
  <h2>📌 Fornecedores (${fAtivos.length})</h2>
  <div id="obra-ref">📍 Obra: ${endObraRef||"–"}</div>
  <div id="search"><input id="q" placeholder="Filtrar por nome ou bairro..." oninput="filtrar()"></div>
  <div id="lista"></div>
  <div id="status">Geocodificando endereços...</div>
</div>
<div id="map"></div>
<script>
const FORNS = ${fornJson};
const OBRA_END = ${JSON.stringify(endObraRef||"")};
const map = L.map('map').setView([-23.55, -46.63], 11);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap'}).addTo(map);
const markers = [];
const geocoded = [];
let pending = 0;

// Pin vermelho para a obra
const redIcon = L.icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
  iconSize:[25,41],iconAnchor:[12,41],popupAnchor:[1,-34],shadowSize:[41,41]
});

async function geocode(end) {
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(end+', Brasil'));
    const d = await r.json();
    if (d[0]) return [parseFloat(d[0].lat), parseFloat(d[0].lon)];
  } catch(e){}
  return null;
}

async function init() {
  // Geocodifica e plota pin vermelho da obra
  if (OBRA_END) {
    const obraCoords = await geocode(OBRA_END);
    if (obraCoords) {
      const m = L.marker(obraCoords, {icon: redIcon, zIndexOffset: 1000}).addTo(map);
      m.bindPopup('<strong style="color:#B83232">📍 Local da obra</strong><br>'+OBRA_END+'<br><a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(OBRA_END)+'" target="_blank">🗺️ Abrir no Maps</a>');
      m.openPopup();
    }
  }

  pending = FORNS.length;
  document.getElementById('status').textContent = 'Geocodificando 0 / '+pending+'...';
  let done = 0;
  for (const f of FORNS) {
    const coords = f.end ? await geocode(f.end) : null;
    done++;
    document.getElementById('status').textContent = 'Geocodificando '+done+' / '+pending+'...';
    geocoded.push({...f, coords});
    if (coords) {
      const m = L.marker(coords).addTo(map);
      const mapsUrl = 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(f.end);
      m.bindPopup('<strong>'+f.nome+'</strong><br>'+(f.categoria?'<em>'+f.categoria+'</em><br>':'')+(f.bairro||'')+'<br><a href="'+mapsUrl+'" target="_blank">🗺️ Abrir no Maps</a>'+(f.tel?'<br>📞 '+f.tel:''));
      markers.push({f,m});
    }
    await new Promise(r=>setTimeout(r,300)); // respeita rate limit Nominatim
  }
  document.getElementById('status').textContent = done+' fornecedores / '+markers.length+' no mapa';
  renderLista();
  if (markers.length>0) {
    const group = L.featureGroup(markers.map(x=>x.m));
    map.fitBounds(group.getBounds().pad(0.2));
  }
}

function renderLista(q) {
  const lista = document.getElementById('lista');
  const filtro = (q||document.getElementById('q').value).toLowerCase();
  lista.innerHTML = geocoded.filter(f=>!filtro||(f.nome+f.bairro+f.categoria).toLowerCase().includes(filtro)).map(f=>{
    const mapsUrl = 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(f.end||f.cidade);
    return '<div class="item" onclick="focar(\\'' + f.id + '\\')"><strong>'+f.nome+'</strong>'+(f.categoria?'<span class="cat">'+f.categoria+'</span>':'')+
    (f.bairro||f.cidade?'<div class="loc">📍 '+(f.bairro?f.bairro+', ':'')+f.cidade+'</div>':'')+(f.end?'<a href="'+mapsUrl+'" target="_blank" onclick="event.stopPropagation()">🗺️ Maps</a>':'')+'</div>';
  }).join('');
}

function filtrar() { renderLista(); }

function focar(id) {
  const item = markers.find(x=>x.f.id===id);
  if (item) { map.setView(item.m.getLatLng(), 15); item.m.openPopup(); }
}

init();
</script>
</body>
</html>`;
  const w = window.open("","_blank");
  if (!w) { alert("Permita pop-ups para abrir o mapa."); return; }
  w.document.write(html);
  w.document.close();
}

// ── Modal busca de fornecedor ─────────────────────────────────────────────────
function ModalBuscaFornecedor({ fornecedores, demandaSelecionada, onSelect, onClose }) {
  const [busca,      setBusca]      = useState("");
  const [catFiltro,  setCatFiltro]  = useState("");
  const [bairroFiltro, setBairroFiltro] = useState("");

  const obraBairro = demandaSelecionada?.bairro || "";
  const obraCidade = demandaSelecionada?.cidade || "";

  const categorias = useMemo(()=>[...new Set(fornecedores.map(f=>f.categoria).filter(Boolean))].sort(),[fornecedores]);
  const bairros    = useMemo(()=>[...new Set(fornecedores.map(f=>f.bairro).filter(Boolean))].sort(),[fornecedores]);

  const filtrados = useMemo(()=>{
    const q = busca.toLowerCase();
    return fornecedores.filter(f=>{
      if (f.status==="BLOQUEADO") return false;
      const mBusca = !q || (f.razaoSocial||"").toLowerCase().includes(q) || (f.nomeFantasia||"").toLowerCase().includes(q) || (f.bairro||"").toLowerCase().includes(q) || (f.cidade||"").toLowerCase().includes(q);
      const mCat   = !catFiltro    || f.categoria===catFiltro;
      const mBairro = !bairroFiltro || f.bairro===bairroFiltro;
      return mBusca && mCat && mBairro;
    });
  },[fornecedores, busca, catFiltro, bairroFiltro]);

  // Ordena: mesma cidade/bairro que a obra primeiro
  const ordenados = useMemo(()=>[...filtrados].sort((a,b)=>{
    const score = f => (obraBairro && f.bairro===obraBairro ? 2 : 0) + (obraCidade && f.cidade===obraCidade ? 1 : 0);
    return score(b)-score(a);
  }),[filtrados, obraBairro, obraCidade]);

  const endObra = demandaSelecionada ? [demandaSelecionada.logradouro, demandaSelecionada.numero, demandaSelecionada.bairro, demandaSelecionada.cidade].filter(Boolean).join(", ") : "";

  return (
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.5)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div style={{background:"var(--bg,#fff)",borderRadius:12,width:"100%",maxWidth:520,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",boxShadow:"0 8px 32px rgba(0,0,0,.2)"}}>
        <div style={{padding:"14px 16px 10px",borderBottom:"1px solid var(--borda)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontWeight:700,fontSize:14}}>Selecionar fornecedor</div>
            {endObra && <div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}><span className="emo">📍</span> Obra: {endObra}</div>}
          </div>
          <button onClick={onClose} style={{background:"none",border:"none",fontSize:18,cursor:"pointer",color:"#7A7A7A"}}>✕</button>
        </div>
        <div style={{padding:"10px 16px",display:"flex",flexDirection:"column",gap:8,borderBottom:"1px solid var(--borda)"}}>
          <input
            autoFocus
            placeholder="Buscar por nome, bairro ou cidade..."
            value={busca}
            onChange={e=>setBusca(e.target.value)}
            style={{padding:"8px 10px",border:"1px solid var(--border)",borderRadius:6,fontSize:13,width:"100%"}}
          />
          <div style={{display:"flex",gap:8}}>
            <select value={catFiltro} onChange={e=>setCatFiltro(e.target.value)} style={{flex:1,padding:"6px 8px",border:"1px solid var(--border)",borderRadius:6,fontSize:12}}>
              <option value="">Todas as categorias</option>
              {categorias.map(c=><option key={c}>{c}</option>)}
            </select>
            <select value={bairroFiltro} onChange={e=>setBairroFiltro(e.target.value)} style={{flex:1,padding:"6px 8px",border:"1px solid var(--border)",borderRadius:6,fontSize:12}}>
              <option value="">Todos os bairros</option>
              {bairros.map(b=><option key={b}>{b}</option>)}
            </select>
          </div>
        </div>
        <div style={{overflowY:"auto",flex:1,padding:"4px 0"}}>
          {ordenados.length===0 && <div style={{padding:"16px",fontSize:13,color:"#999",textAlign:"center"}}>Nenhum fornecedor encontrado</div>}
          {ordenados.map(f=>{
            const proximo = obraBairro && f.bairro===obraBairro ? "mesmo bairro" : obraCidade && f.cidade===obraCidade ? "mesma cidade" : null;
            const endForn = [f.bairro, f.cidade].filter(Boolean).join(", ");
            const mapsUrl = [f.logradouro, f.numero, f.bairro, f.cidade, f.uf].filter(Boolean).join(", ");
            return (
              <div key={f.id}
                onClick={()=>{onSelect(f);onClose();}}
                style={{padding:"10px 16px",cursor:"pointer",borderBottom:"1px solid var(--borda)",display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}
                onMouseEnter={e=>e.currentTarget.style.background="var(--bg-hover,#f5f5f5)"}
                onMouseLeave={e=>e.currentTarget.style.background=""}
              >
                <div>
                  <div style={{fontWeight:600,fontSize:13}}>{f.razaoSocial||f.nomeFantasia}</div>
                  {f.categoria&&<span style={{fontSize:10,background:"var(--bg-hover,#f0f0f0)",borderRadius:4,padding:"1px 5px",marginRight:4}}>{f.categoria}</span>}
                  {endForn&&<div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}><span className="emo">📍</span> {endForn}
                    {mapsUrl&&<a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsUrl)}`} target="_blank" rel="noopener noreferrer" onClick={e=>e.stopPropagation()} style={{marginLeft:6,color:"var(--afine-yellow-dk)",fontSize:10,fontWeight:600}}>Maps</a>}
                  </div>}
                </div>
                {proximo&&<span style={{fontSize:10,color:"#2D6A1F",fontWeight:700,background:"rgba(45,106,31,.1)",borderRadius:4,padding:"2px 6px",whiteSpace:"nowrap",marginLeft:8}}><span className="emo">✅</span> {proximo}</span>}
              </div>
            );
          })}
          <div style={{padding:"10px 16px",borderTop:"1px solid var(--borda)"}}>
            <div onClick={()=>{onSelect({id:"outro",razaoSocial:""});onClose();}}
              style={{cursor:"pointer",fontSize:13,color:"#185FA5",fontWeight:600,padding:"6px 0"}}
            >+ Outro (não cadastrado)</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Modal de cotação por grupo de itens ──────────────────────────────────────
function ModalCotacaoGrupo({ grupoIdx, grupo, todosItens, fornecedores, demandaSelecionada, onSave, onClose }) {
  const overlayRef = React.useRef(null);
  React.useEffect(() => { overlayRef.current?.scrollTo({ top:0 }); }, []);
  const [itensIdx, setItensIdx] = useState(grupo.itensIdx ?? todosItens.map((_,i)=>i));
  const emptyC = () => ({ fornecedorId:"", fornecedorNome:"", valorCotado:"", frete:"", prazoEntrega:"", obs:"", itensValores:[] });
  const [cots, setCots] = useState(() => grupo.cotacoes?.length ? grupo.cotacoes.map(c=>({...emptyC(),...c})) : [emptyC()]);
  const [detalharIdx, setDetalharIdx] = useState(null);
  const [mfIdx, setMfIdx] = useState(null);

  const nomeForn = c => c.fornecedorNome || (fornecedores.find(f=>f.id===c.fornecedorId)?.nomeFantasia) || (fornecedores.find(f=>f.id===c.fornecedorId)?.razaoSocial) || "Fornecedor";
  const fmtBRL = v => `R$ ${parseFloat(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}`;

  function setCot(idx,field,val) { setCots(p=>p.map((c,i)=>i===idx?{...c,[field]:val}:c)); }
  function setCotItem(cotIdx,posIdx,valorUnit) {
    setCots(prev=>prev.map((c,i)=>{
      if (i!==cotIdx) return c;
      const iv=[...(c.itensValores||[])];
      iv[posIdx]={...iv[posIdx],valorUnit};
      const soma=iv.reduce((acc,v,j)=>acc+parseFloat(v?.valorUnit||0)*parseFloat(todosItens[itensIdx[j]]?.qtd||1),0);
      const all=iv.length>=itensIdx.length&&iv.every(v=>v?.valorUnit);
      return {...c,itensValores:iv,valorCotado:all?soma.toFixed(2):c.valorCotado};
    }));
  }

  // Quadro de concorrência do grupo
  const cotsV = cots.filter(c=>c.fornecedorId||c.fornecedorNome||parseFloat(c.valorCotado)>0||c.itensValores?.some(v=>parseFloat(v?.valorUnit)>0));
  const temPorItem = cotsV.some(c=>c.itensValores?.some(v=>v?.valorUnit));
  const totais = cotsV.map(c=>(parseFloat(c.valorCotado)||0)+(parseFloat(c.frete)||0));
  const totsPos = totais.filter(v=>v>0);
  const totalMin = totsPos.length?Math.min(...totsPos):0;
  const idxMin = totalMin>0?totais.indexOf(totalMin):-1;
  let totalDist=0, distOK=false, totalDistItens=0;
  const fornUsadosDist = new Set();
  if (temPorItem && itensIdx.length>0) {
    // para cada item, achar o fornecedor com menor preço unitário
    const mapa = itensIdx.map((_,pos)=>{
      const vals = cotsV.map((c,ci)=>({u:parseFloat(c.itensValores?.[pos]?.valorUnit||0),ci})).filter(x=>x.u>0);
      if (!vals.length) return null;
      return vals.reduce((a,b)=>a.u<=b.u?a:b);
    });
    distOK = mapa.every(x=>x!==null);
    if (distOK) {
      mapa.forEach((best,pos)=>{
        const custo = best.u * parseFloat(todosItens[itensIdx[pos]]?.qtd||1);
        totalDistItens += custo;
        fornUsadosDist.add(best.ci);
      });
      // soma frete de cada fornecedor único usado
      let freteDist=0;
      fornUsadosDist.forEach(ci=>{ freteDist+=parseFloat(cotsV[ci]?.frete||0); });
      totalDist = totalDistItens + freteDist;
    }
  }

  return ReactDOM.createPortal(
    <div ref={overlayRef} style={{position:"fixed",inset:0,background:"rgba(0,0,0,.55)",zIndex:9999,display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"30px 8px 60px"}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
      <div style={{background:"#fff",borderRadius:12,width:"min(800px,96vw)",maxHeight:"calc(100vh - 90px)",overflowY:"auto",padding:"20px 24px",position:"relative",boxShadow:"0 8px 40px rgba(0,0,0,.18)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
          <div style={{fontWeight:700,fontSize:15,color:"#185FA5"}}>✏️ {grupo.nome || `Grupo ${grupoIdx+1}`}</div>
          <button onClick={onClose} style={{background:"none",border:"none",fontSize:18,cursor:"pointer",color:"#999"}}>✕</button>
        </div>

        <div className="barra-acoes" style={{"--base":"-20px",position:"sticky",top:-20,zIndex:2,background:"#fff",padding:"10px 0",marginBottom:12,borderBottom:"1px solid var(--border)",display:"flex",justifyContent:"flex-end",gap:8}}>
          <button className="btn btn-sm" onClick={onClose}>Cancelar</button>
          <button className="btn btn-sm btn-primary" onClick={()=>onSave({...grupo,itensIdx,cotacoes:cots})}>Salvar grupo</button>
        </div>

        {/* Itens do grupo */}
        <div style={{marginBottom:14}}>
          <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em",marginBottom:6}}>Itens incluídos neste grupo</div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
            {todosItens.map((item,j)=>{
              const sel=itensIdx.includes(j);
              return (
                <label key={j} style={{display:"flex",alignItems:"center",gap:4,cursor:"pointer",padding:"4px 8px",border:`1px solid ${sel?"#185FA5":"#ddd"}`,borderRadius:6,background:sel?"#f0f4ff":"#fafafa",fontSize:12}}>
                  <input type="checkbox" checked={sel} onChange={()=>setItensIdx(p=>sel?p.filter(x=>x!==j):[...p,j].sort((a,b)=>a-b))} style={{accentColor:"#185FA5"}}/>
                  <span style={{fontWeight:sel?600:"normal",color:sel?"#185FA5":"#555"}}>{item.nome||item.descricao||`Item ${j+1}`}</span>
                  <span style={{color:"#999",fontSize:10}}>({item.qtd} {item.un})</span>
                </label>
              );
            })}
          </div>
        </div>

        <div style={{fontSize:11,fontWeight:700,color:"#185FA5",textTransform:"uppercase",letterSpacing:".06em",marginBottom:8}}>Fornecedores cotados</div>
        {cots.map((cot,idx)=>(
          <div key={idx} style={{border:"1px solid var(--borda)",borderRadius:8,padding:"12px 12px 8px",marginBottom:10,position:"relative"}}>
            <div style={{fontSize:11,fontWeight:700,color:"#185FA5",marginBottom:8}}>Fornecedor {idx+1} {cotsV.length<3&&idx===cots.length-1&&<span style={{color:"#C9A200",fontWeight:600,fontSize:10}}>({cotsV.length}/3 — recomendado 3)</span>}</div>
            {cots.length>1&&<button type="button" onClick={()=>setCots(p=>p.filter((_,i)=>i!==idx))} style={{position:"absolute",top:8,right:8,background:"none",border:"none",cursor:"pointer",color:"var(--vermelho)",fontSize:14}}>✕</button>}
            <div className="form-grid">
              <div className="form-group span-2">
                <label className="required">Fornecedor</label>
                <button type="button" onClick={()=>setMfIdx(idx)} style={{width:"100%",padding:"8px 12px",border:"1px solid var(--border)",borderRadius:6,background:"var(--bg,#fff)",cursor:"pointer",fontSize:13,textAlign:"left",display:"flex",justifyContent:"space-between",alignItems:"center",color:cot.fornecedorId?"inherit":"#999"}}>
                  <span>{cot.fornecedorId==="outro"?(cot.fornecedorNome||"Outro (não cadastrado)"):(cot.fornecedorId?(fornecedores.find(f=>f.id===cot.fornecedorId)?.razaoSocial||"Fornecedor selecionado"):"🔍 Selecionar fornecedor...")}</span>
                  <span style={{fontSize:11,color:"#185FA5",fontWeight:600}}>Buscar</span>
                </button>
              </div>
              {cot.fornecedorId==="outro"&&<div className="form-group span-2"><label className="required">Nome do fornecedor</label><input value={cot.fornecedorNome} onChange={e=>setCot(idx,"fornecedorNome",e.target.value)} placeholder="Ex: Leroy Merlin"/></div>}
              <div className="form-group"><label>Valor cotado (R$)</label><input type="number" value={cot.valorCotado} onChange={e=>setCot(idx,"valorCotado",e.target.value)} placeholder="0,00"/></div>
              <div className="form-group"><label>Frete (R$)</label><input type="number" value={cot.frete||""} onChange={e=>setCot(idx,"frete",e.target.value)} placeholder="0,00 (se houver)"/></div>
              <div className="form-group"><label>Prazo de entrega</label><input type="date" value={cot.prazoEntrega} onChange={e=>setCot(idx,"prazoEntrega",e.target.value)}/></div>
              <div className="form-group span-2"><label>Observações</label><textarea value={cot.obs} onChange={e=>setCot(idx,"obs",e.target.value)} rows={2} placeholder="Condições negociadas, validade..."/></div>
            </div>
            {itensIdx.length>0&&(
              <div style={{marginTop:4}}>
                <button type="button" onClick={()=>setDetalharIdx(detalharIdx===idx?null:idx)} style={{background:"none",border:"none",cursor:"pointer",fontSize:11,color:"#185FA5",fontWeight:600,padding:"2px 0"}}>
                  {detalharIdx===idx?"▼":"▶"} Detalhar preço por item
                </button>
                {detalharIdx===idx&&(
                  <table style={{width:"100%",borderCollapse:"collapse",marginTop:6,fontSize:12}}>
                    <thead><tr style={{background:"#f5f8ff"}}>
                      <th style={{padding:"4px 8px",textAlign:"left",fontWeight:600,color:"#185FA5",border:"1px solid #e0e8f0"}}>Item</th>
                      <th style={{padding:"4px 8px",textAlign:"center",fontWeight:600,color:"#185FA5",border:"1px solid #e0e8f0",width:60}}>Qtd</th>
                      <th style={{padding:"4px 8px",textAlign:"center",fontWeight:600,color:"#185FA5",border:"1px solid #e0e8f0",width:110}}>Preço unit. (R$)</th>
                      <th style={{padding:"4px 8px",textAlign:"right",fontWeight:600,color:"#185FA5",border:"1px solid #e0e8f0",width:100}}>Subtotal</th>
                    </tr></thead>
                    <tbody>{itensIdx.map((ji,pos)=>{
                      const item=todosItens[ji];
                      const unit=parseFloat(cot.itensValores?.[pos]?.valorUnit||0);
                      const qtd=parseFloat(item?.qtd||1);
                      return (
                        <tr key={ji} style={{background:pos%2?"#fafafa":"#fff"}}>
                          <td style={{padding:"4px 8px",border:"1px solid #e0e8f0"}}>{item?.nome||item?.descricao||`Item ${ji+1}`} <span style={{color:"#999",fontSize:10}}>{item?.un}</span></td>
                          <td style={{padding:"4px 8px",border:"1px solid #e0e8f0",textAlign:"center"}}>{qtd}</td>
                          <td style={{padding:"4px 8px",border:"1px solid #e0e8f0"}}>
                            <input type="number" value={cot.itensValores?.[pos]?.valorUnit||""} onChange={e=>setCotItem(idx,pos,e.target.value)} placeholder="0,00" style={{width:"100%",border:"1px solid #ddd",borderRadius:4,padding:"2px 6px",fontSize:12,textAlign:"right"}}/>
                          </td>
                          <td style={{padding:"4px 8px",border:"1px solid #e0e8f0",textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{unit>0?`R$ ${(unit*qtd).toLocaleString("pt-BR",{minimumFractionDigits:2})}`:"—"}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        ))}
        <button type="button" className="btn btn-sm" onClick={()=>setCots(p=>[...p,emptyC()])} style={{marginBottom:12}}>+ Adicionar fornecedor</button>

        {/* Quadro de concorrência do grupo */}
        {cotsV.length>0&&(
          <div style={{border:"2px solid #185FA5",borderRadius:10,overflow:"hidden",marginBottom:16}}>
            <div style={{background:"#185FA5",padding:"7px 14px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <span style={{color:"#fff",fontWeight:700,fontSize:13}}><span className="emo">📊</span> Concorrência deste grupo</span>
              {cotsV.length<3?<span style={{background:"#C9A200",color:"#fff",borderRadius:4,padding:"2px 8px",fontSize:11,fontWeight:700}}>⚠️ {cotsV.length}/3</span>:<span style={{background:"#2D6A1F",color:"#fff",borderRadius:4,padding:"2px 8px",fontSize:11,fontWeight:700}}><span className="emo">✅</span> {cotsV.length} cotações</span>}
            </div>
            {temPorItem&&itensIdx.length>0?(
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                  <thead><tr style={{background:"#f0f4ff"}}>
                    <th style={{padding:"6px 10px",textAlign:"left",border:"1px solid #d0d8f0",color:"#185FA5",fontWeight:700}}>Item</th>
                    {cotsV.map((c,ci)=><th key={ci} style={{padding:"6px 10px",textAlign:"center",border:"1px solid #d0d8f0",color:"#185FA5",fontWeight:700,minWidth:110}}>{nomeForn(c)}</th>)}
                  </tr></thead>
                  <tbody>
                    {itensIdx.map((ji,pos)=>{
                      const item=todosItens[ji];
                      const qtd=parseFloat(item?.qtd||1);
                      const us=cotsV.map(c=>parseFloat(c.itensValores?.[pos]?.valorUnit||0));
                      const minU=Math.min(...us.filter(u=>u>0));
                      return (
                        <tr key={ji} style={{background:pos%2?"#fafafa":"#fff"}}>
                          <td style={{padding:"5px 10px",border:"1px solid #e5e9f8"}}>{item?.nome||`Item ${ji+1}`} <span style={{color:"#999",fontSize:10}}>({qtd} {item?.un})</span></td>
                          {cotsV.map((c,ci)=>{
                            const u=parseFloat(c.itensValores?.[pos]?.valorUnit||0);
                            const best=u>0&&u===minU;
                            return <td key={ci} style={{padding:"5px 10px",border:"1px solid #e5e9f8",textAlign:"center",background:best?"#ecfdf5":"",fontWeight:best?700:"normal",color:best?"#2D6A1F":"inherit"}}>
                              {u>0?<>{fmtBRL(u)}<br/><span style={{fontSize:10,color:best?"#2D6A1F":"#999"}}>sub: {fmtBRL(u*qtd)}</span></>:<span style={{color:"#ccc"}}>—</span>}
                            </td>;
                          })}
                        </tr>
                      );
                    })}
                    <tr style={{background:"#f0f4ff",fontWeight:700}}>
                      <td style={{padding:"6px 10px",border:"1px solid #d0d8f0",color:"#185FA5"}}>Total c/ frete</td>
                      {cotsV.map((c,ci)=>{
                        const v=parseFloat(c.valorCotado)||0;
                        const fr=parseFloat(c.frete)||0;
                        const tot=v+fr;
                        const best=tot>0&&tot===totalMin;
                        return <td key={ci} style={{padding:"6px 10px",border:"1px solid #d0d8f0",textAlign:"center",background:best?"#ecfdf5":"",color:best?"#2D6A1F":"#185FA5"}}>
                          {tot>0?<>{fmtBRL(tot)}{fr>0&&<span style={{fontSize:10,display:"block",color:"#888"}}>prod: {fmtBRL(v)} + frete: {fmtBRL(fr)}</span>}</>:"—"}
                          {best&&<span style={{fontSize:10,display:"block",color:"#2D6A1F"}}><span className="emo">✅</span> mais barato</span>}
                        </td>;
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            ):(
              <div style={{display:"flex",gap:8,padding:12,flexWrap:"wrap"}}>
                {cotsV.map((c,ci)=>{
                  const v=parseFloat(c.valorCotado)||0;
                  const fr=parseFloat(c.frete)||0;
                  const tot=v+fr;
                  const best=tot>0&&tot===totalMin;
                  return(
                  <div key={ci} style={{flex:"1 1 120px",border:`2px solid ${best?"#2D6A1F":"#e0e0e0"}`,borderRadius:8,padding:"8px 12px",background:best?"#ecfdf5":"#fafafa",textAlign:"center"}}>
                    <div style={{fontSize:11,fontWeight:700,color:"#185FA5",marginBottom:4,wordBreak:"break-word"}}>{nomeForn(c)}</div>
                    <div style={{fontSize:16,fontWeight:700,color:best?"#2D6A1F":"#333"}}>{tot>0?fmtBRL(tot):"Sem valor"}</div>
                    {fr>0&&<div style={{fontSize:10,color:"#777",marginTop:1}}>prod: {fmtBRL(v)} + frete: {fmtBRL(fr)}</div>}
                    {best&&<div style={{fontSize:10,color:"#2D6A1F",marginTop:2}}><span className="emo">✅</span> Mais barato</div>}
                  </div>
                );})}
              </div>
            )}
            {temPorItem&&distOK&&totalDist>0&&totalMin>0&&idxMin>=0&&(()=>{
              const freteDist=[...fornUsadosDist].reduce((s,ci)=>s+parseFloat(cotsV[ci]?.frete||0),0);
              const economia=Math.abs(totalMin-totalDist);
              const distMelhor=totalDist<totalMin;
              return(
              <div style={{padding:"10px 14px",borderTop:"1px solid #d0d8f0",background:"#f8faff",display:"flex",gap:12,flexWrap:"wrap",alignItems:"center"}}>
                <div style={{flex:"1 1 140px",textAlign:"center"}}>
                  <div style={{fontSize:11,color:"#7A7A7A"}}><span className="emo">🏪</span> Centralizada</div>
                  <div style={{fontSize:15,fontWeight:700,color:!distMelhor?"#2D6A1F":"#185FA5"}}>{fmtBRL(totalMin)}</div>
                  <div style={{fontSize:10,color:"#7A7A7A"}}>{nomeForn(cotsV[idxMin])}</div>
                  {!distMelhor&&<div style={{fontSize:10,color:"#2D6A1F",fontWeight:600}}><span className="emo">✅</span> mais vantajoso</div>}
                </div>
                <div style={{flex:"1 1 160px",textAlign:"center"}}>
                  <div style={{fontSize:11,color:"#7A7A7A"}}>🏪🏪 Distribuída ({fornUsadosDist.size} forn.)</div>
                  <div style={{fontSize:15,fontWeight:700,color:distMelhor?"#2D6A1F":"#333"}}>{fmtBRL(totalDist)}</div>
                  <div style={{fontSize:10,color:"#7A7A7A"}}>itens: {fmtBRL(totalDistItens)}{freteDist>0&&` + frete: ${fmtBRL(freteDist)}`}</div>
                  {distMelhor&&<div style={{fontSize:10,color:"#2D6A1F",fontWeight:600}}><span className="emo">✅</span> mais vantajoso</div>}
                </div>
                <div style={{flex:"1 1 120px",background:distMelhor?"#ecfdf5":"#f0f4ff",border:`1px solid ${distMelhor?"#a7f3d0":"#c3d0f0"}`,borderRadius:8,padding:"8px",textAlign:"center"}}>
                  <div style={{fontSize:12,fontWeight:700,color:distMelhor?"#2D6A1F":"#185FA5"}}>
                    {distMelhor?`💰 ${fmtBRL(economia)}`:`💰 ${fmtBRL(economia)}`}
                  </div>
                  <div style={{fontSize:10,color:distMelhor?"#2D6A1F":"#185FA5"}}>
                    {distMelhor?"economia distribuindo":"economia centralizando"}
                  </div>
                </div>
              </div>
              );
            })()}
          </div>
        )}


        {mfIdx!==null&&(
          <ModalBuscaFornecedor fornecedores={fornecedores} demandaSelecionada={demandaSelecionada}
            onSelect={f=>{setCot(mfIdx,"fornecedorId",f.id);if(f.id!=="outro")setCot(mfIdx,"fornecedorNome",f.razaoSocial||f.nomeFantasia||"");else setCot(mfIdx,"fornecedorNome","");setMfIdx(null);}}
            onClose={()=>setMfIdx(null)}/>
        )}
      </div>
    </div>
  , document.body);
}

// ── Modal principal ───────────────────────────────────────────────────────────
function CompraModal({ compra, obras, manutencoes, emergenciais, fornecedores, onClose, addToast }) {
  const { userProfile, currentUser } = useAuth();
  const isNova   = !compra?.id;
  const etapaAtual = isNova ? "SOLICITAÇÃO" : (compra?.status || "SOLICITAÇÃO");
  const etapaInfo  = ETAPAS.find(e=>e.id===etapaAtual);
  const nomeUser   = userProfile?.nome || currentUser?.email || "–";
  const agora      = () => new Date().toISOString();

  // Campos de formulário
  const [titulo,         setTitulo]         = useState(compra?.titulo          || "");
  const [demandaTipo,    setDemandaTipo]     = useState(compra?.demandaTipo     || "obra");
  const [demandaId,      setDemandaId]       = useState(compra?.demandaId       || "");
  const [demandaBusca,   setDemandaBusca]    = useState("");
  const [urgencia,       setUrgencia]        = useState(compra?.urgencia        || "normal");
  const [dataEntrega,    setDataEntrega]     = useState(compra?.dataEntrega     || "");
  const [obs,            setObs]             = useState(compra?.obs             || "");
  const [itens,          setItens]           = useState(compra?.itens           || []);
  // Cotação — array de fornecedores cotados
  const itensRef = compra?.itens || [];
  function buildGruposIniciais() {
    const allIdx = itensRef.map((_,i)=>i);
    const baseC = c => ({ fornecedorId:"", fornecedorNome:"", valorCotado:"", prazoEntrega:"", obs:"", itensValores:[], ...c });
    if (compra?.grupos?.length) return compra.grupos;
    // migrar de cotacoes flat
    const cots = compra?.cotacoes?.length
      ? compra.cotacoes.map(baseC)
      : compra?.fornecedorId||compra?.fornecedorNome
        ? [baseC({ fornecedorId:compra.fornecedorId||"", fornecedorNome:compra.fornecedorNome||"", valorCotado:compra.valorCotado||"", prazoEntrega:compra.prazoEntrega||"", obs:compra.obsCotacao||"" })]
        : [baseC({})];
    return [{ id:"g0", nome:"Todos os itens", itensIdx:allIdx, cotacoes:cots }];
  }
  const [grupos, setGrupos] = useState(buildGruposIniciais);
  const [modalGrupoIdx, setModalGrupoIdx] = useState(null);
  // backward compat: campos legados derivados do primeiro grupo
  const cotacoes = grupos[0]?.cotacoes || [];
  const fornecedorId   = cotacoes[0]?.fornecedorId   || "";
  const valorCotado    = cotacoes[0]?.valorCotado    || "";
  const prazoEntrega   = cotacoes[0]?.prazoEntrega   || "";
  const obsCotacao     = cotacoes[0]?.obs            || "";
  const [modalFornIdx, setModalFornIdx] = useState(null);
  const [detalharItensIdx, setDetalharItensIdx] = useState(null);
  // Aprovação
  const [valorAprovado,  setValorAprovado]   = useState(compra?.valorAprovado   || "");
  const [formaPagamento, setFormaPagamento]  = useState(compra?.formaPagamento  || "");
  const [obsAprovacao,   setObsAprovacao]    = useState(compra?.obsAprovacao    || "");
  const [decisaoCompra,  setDecisaoCompra]   = useState(compra?.decisaoCompra   || "");
  // OC
  const [numeroPedido,   setNumeroPedido]    = useState(compra?.numeroPedido    || "");
  const [prazoOC,        setPrazoOC]         = useState(compra?.prazoOC         || "");
  const [obsOC,          setObsOC]           = useState(compra?.obsOC           || "");
  // Recebimento
  const [tipoReceb,      setTipoReceb]       = useState(compra?.tipoReceb       || "conforme");
  const [dataRecebimento,setDataRecebimento] = useState(compra?.dataRecebimento || hojeBrasilia());
  const [obsReceb,       setObsReceb]        = useState(compra?.obsReceb        || "");
  // NF
  const [numeroNF,       setNumeroNF]        = useState(compra?.numeroNF        || "");
  const [valorNF,        setValorNF]         = useState(compra?.valorNF         || "");
  const [dataNF,         setDataNF]          = useState(compra?.dataNF          || "");
  const [obsNF,          setObsNF]           = useState(compra?.obsNF           || "");
  // Recusa / Revisão
  const [modalRecusa,    setModalRecusa]     = useState(null); // null | "recusa" | "revisao"
  const [motivoRecusa,   setMotivoRecusa]    = useState("");
  const [saving,         setSaving]          = useState(false);
  const [dividir,        setDividir]         = useState(null); // status aguardando a divisão do recebimento
  // Itens
  const [itemNome,       setItemNome]        = useState("");
  const [itemQtd,        setItemQtd]         = useState("");
  const [itemUn,         setItemUn]          = useState("un");
  const [itemObs,        setItemObs]         = useState("");
  const [mostrarCatalogo, setMostrarCatalogo] = useState(false);

  const demandas = demandaTipo === "obra" ? obras : demandaTipo === "emergencial" ? emergenciais : manutencoes;
  const demandasFiltradas = demandas.filter(d => {
    const q = demandaBusca.toLowerCase();
    return !q || (d.numeroOT||"").toLowerCase().includes(q) || (d.agenciaNome||"").toLowerCase().includes(q) || (d.titulo||"").toLowerCase().includes(q) || (d.nome||"").toLowerCase().includes(q);
  });
  const demandaLabel = d => demandaTipo === "manutencao" ? (d.numeroOT ? `OS ${d.numeroOT} — ` : "") + (d.agenciaNome || d.titulo) : (d.nome || d.titulo);
  const demandaSelecionada = demandas.find(d => d.id === demandaId);
  const endDemanda = demandaSelecionada ? [demandaSelecionada.logradouro, demandaSelecionada.numero, demandaSelecionada.bairro, demandaSelecionada.cidade, demandaSelecionada.uf].filter(Boolean).join(", ") : "";
  const mapsDemanda = endDemanda ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endDemanda)}` : null;
  const SearchDemanda = (
    <div style={{display:"flex",flexDirection:"column",gap:4}}>
      <input
        placeholder={demandaTipo==="manutencao"?"Buscar por OS ou agência...":demandaTipo==="emergencial"?"Buscar por título...":"Buscar obra..."}
        value={demandaBusca}
        onChange={e=>setDemandaBusca(e.target.value)}
        style={{padding:"6px 10px",border:"1px solid var(--border)",borderRadius:6,fontSize:13}}
      />
      {demandaSelecionada && !demandaBusca && (
        <div style={{fontSize:12,padding:"5px 8px",background:"rgba(26,107,138,.08)",borderRadius:5,color:"#1A6B8A",fontWeight:600}}>
          ✓ {demandaLabel(demandaSelecionada)}
        </div>
      )}
      <div style={{border:"1px solid var(--border)",borderRadius:6,maxHeight:160,overflowY:"auto",background:"#fff"}}>
        {demandasFiltradas.length === 0
          ? <div style={{padding:"8px 10px",fontSize:12,color:"#999"}}>Nenhum resultado</div>
          : demandasFiltradas.map(d => (
            <div
              key={d.id}
              onClick={()=>{setDemandaId(d.id);setDemandaBusca("");}}
              style={{padding:"7px 10px",fontSize:12,cursor:"pointer",background:d.id===demandaId?"rgba(26,107,138,.12)":"transparent",borderBottom:"1px solid var(--border)",color:d.id===demandaId?"#1A6B8A":"inherit",fontWeight:d.id===demandaId?600:400}}
              onMouseEnter={e=>e.currentTarget.style.background=d.id===demandaId?"rgba(26,107,138,.12)":"var(--bg-hover,#f5f5f5)"}
              onMouseLeave={e=>e.currentTarget.style.background=d.id===demandaId?"rgba(26,107,138,.12)":"transparent"}
            >
              {demandaLabel(d)}
            </div>
          ))
        }
      </div>
    </div>
  );
  const fornSel  = fornecedores.find(f=>f.id===fornecedorId);
  const canAprovar = podeAprovar(userProfile, demandaTipo);
  // NF-e import
  const fileInputRef             = useRef(null);
  const [nfeImportada,  setNfeImportada]  = useState(null);   // { numero, emitente }
  const [fornecedorNomeNFe, setFornecedorNomeNFe] = useState(compra?.fornecedorNomeNFe || "");

  function handleNFeFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const { emitente, nota, itens: nfeItens, totais } = parseNFe(ev.target.result);
        // Mapeia itens NF-e → formato do sistema {nome, qtd, un}
        const novosItens = nfeItens.map(it => ({
          nome: it.descricao,
          qtd:  it.quantidade,
          un:   it.unidade || "un",
        }));
        if (novosItens.length) setItens(novosItens);
        // Fornecedor: tenta casar pelo nome, caso contrário armazena como texto livre
        const nomeEmit = emitente.razaoSocial || emitente.nomeFantasia;
        if (nomeEmit) {
          const match = fornecedores.find(f =>
            f.razaoSocial?.toLowerCase().trim() === nomeEmit.toLowerCase().trim()
          );
          if (match) {
            setFornecedorId(match.id);
          } else {
            setFornecedorNomeNFe(nomeEmit);
          }
        }
        // Título (só preenche se estiver vazio)
        if (!titulo && (nota.natureza || nota.numero)) {
          setTitulo(nota.natureza || `Compra NF-e ${nota.numero}`);
        }
        // Valor total → valorCotado (nova solicitação) / valorNF (aguardando NF)
        if (etapaAtual === "AGUARD. NF") {
          if (nota.numero) setNumeroNF(nota.numero);
          if (nota.dataEmissao) setDataNF(nota.dataEmissao);
          if (totais.total) setValorNF(String(totais.total));
        } else {
          if (totais.total) setValorCotado(String(totais.total));
        }
        setNfeImportada({ numero: nota.numero, emitente });
        addToast("NF-e importada — revise os dados antes de salvar");
      } catch (err) {
        addToast("Erro ao ler NF-e: " + err.message, "error");
      }
      // Limpa o input para permitir re-importação do mesmo arquivo
      e.target.value = "";
    };
    reader.readAsText(file, "utf-8");
  }

  const [editandoVinculo, setEditandoVinculo] = useState(false);
  const podeCorrigirVinculo = !isNova && (userProfile?.adm===true || userProfile?.departamento==="gestao") && !["SOLICITAÇÃO","EM REVISÃO"].includes(etapaAtual);

  async function salvarCorrecaoVinculo() {
    if (!demandaId && demandaTipo!=="geral") { addToast("Selecione a demanda correta.","error"); return; }
    const demandaNomeCorrigido = demandaTipo==="geral" ? "" : (demandas.find(d=>d.id===demandaId)?.nome || demandas.find(d=>d.id===demandaId)?.titulo || "");
    setSaving(true);
    try {
      await updateComAuditoria("compras", compra.id, {
        demandaTipo, demandaId: demandaTipo==="geral"?"":demandaId, demandaNome: demandaNomeCorrigido,
        vinculoCorrigidoEm: agora(), vinculoCorrigidoPor: nomeUser,
      }, currentUser?.uid, nomeUser);
      addToast("✓ Vínculo da demanda corrigido!");
      setEditandoVinculo(false);
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  function addItem() {
    if (!itemNome||!itemQtd) { addToast("Informe o item e a quantidade.","error"); return; }
    const novoItem = {nome:itemNome,qtd:Number(itemQtd),un:itemUn};
    if (itemObs) novoItem.obs = itemObs;
    setItens(p=>[...p,novoItem]);
    setItemNome(""); setItemQtd(""); setItemObs("");
  }

  function buildPayload(novoStatus) {
    const base = {
      titulo, demandaTipo, demandaId,
      demandaNome: demandas.find(d=>d.id===demandaId)?.nome||demandas.find(d=>d.id===demandaId)?.titulo||compra?.demandaNome||"",
      urgencia, dataEntrega: dataEntrega||null, obs, itens,
      grupos: grupos.map(g=>({ ...g, cotacoes: g.cotacoes.map(c=>{ const fS=fornecedores.find(f=>f.id===c.fornecedorId); return {...c,fornecedorNome:c.fornecedorId==="outro"?c.fornecedorNome:(fS?.razaoSocial||c.fornecedorNome||""),valorCotado:Number(c.valorCotado)||0}; }) })),
      cotacoes: cotacoes.map(c => {
        const fSel = fornecedores.find(f=>f.id===c.fornecedorId);
        return { ...c, fornecedorNome: c.fornecedorId==="outro" ? c.fornecedorNome : (fSel?.razaoSocial||c.fornecedorNome||""), valorCotado: Number(c.valorCotado)||0 };
      }),
      // legados (primeira cotação) para exibição em etapas posteriores
      fornecedorId: cotacoes[0]?.fornecedorId==="outro" ? "" : (cotacoes[0]?.fornecedorId||""),
      fornecedorNome: (() => { const c=cotacoes[0]; if(!c) return ""; const fS=fornecedores.find(f=>f.id===c.fornecedorId); return c.fornecedorId==="outro" ? c.fornecedorNome : (fS?.razaoSocial||c.fornecedorNome||""); })(),
      fornecedorNomeNFe,
      valorCotado: Number(cotacoes[0]?.valorCotado)||0, prazoEntrega: cotacoes[0]?.prazoEntrega||"", obsCotacao: cotacoes[0]?.obs||"",
      valorAprovado:Number(valorAprovado)||compra?.valorAprovado||0, formaPagamento, obsAprovacao, decisaoCompra,
      numeroPedido, prazoOC, obsOC,
      tipoReceb, dataRecebimento, obsReceb,
      numeroNF, valorNF:Number(valorNF)||0, dataNF, obsNF,
      status: novoStatus || etapaAtual,
      autorNome: compra?.autorNome || nomeUser,
      autorId: compra?.autorId || currentUser?.uid || null,
      updatedAt: agora(),
    };
    // FIX: grava o ator da etapa ATUAL (quem executa esta etapa), não a próxima
    if (novoStatus && novoStatus !== etapaAtual) {
      const tfAtual = traceField(etapaAtual);
      if (tfAtual.ator && !base[tfAtual.ator]) {
        base[tfAtual.ator] = nomeUser;
        base[tfAtual.em]   = agora();
      }
    }
    // Preservar todos os atorXXX já gravados
    if (compra) {
      ["atorSolicitacao","solicitadoEm","atorCotacao","cotadoEm","atorAprovacao","aprovadoEm",
       "atorOC","ocEm","atorRecebimento","recebidoEm","atorAguardNF","aguardNFEm",
       "atorNFVinculada","nfVinculadaEm"].forEach(k=>{
        if (compra[k] && !base[k]) base[k] = compra[k];
      });
    }
    return base;
  }

  // ── Unificação real de estoque ──────────────────────────────────────────
  // Disparado uma única vez, exatamente no momento em que o recebimento é
  // confirmado como "conforme" (transição RECEBIDO → AGUARD. NF). Cria/atualiza
  // o item no estoque central (materiais_estoque) e registra a entrada.
  async function lancarEntradaEstoque(paraDemanda = []) {
    const snap = await getDocs(collection(db,"materiais_estoque"));
    const existentes = snap.docs.map(d=>({id:d.id,...d.data()}));
    const demandaNomeAtual = demandaTipo==="geral" ? "" : (demandas.find(d=>d.id===demandaId)?.nome || demandas.find(d=>d.id===demandaId)?.titulo || "");
    const batch = writeBatch(db);

    for (const [indice, it] of itens.entries()) {
      const nomeNorm = it.nome.trim().toLowerCase();
      let found = existentes.find(m => m.nome.trim().toLowerCase()===nomeNorm && m.un===it.un);
      let itemId;

      if (found) {
        itemId = found.id;
      } else {
        const novoRef = doc(collection(db,"materiais_estoque"));
        itemId = novoRef.id;
        const novo = { nome: it.nome, un: it.un, categoria: "", saldo: 0, estoqueMin: 0, totalEntradas: 0, totalSaidas: 0, criadoAutomaticamente: true, createdAt: agora() };
        batch.set(novoRef, novo);
        existentes.push({ id: itemId, ...novo }); // evita duplicar item se houver 2 linhas iguais na mesma compra
      }

      const movRef = doc(collection(db,"movimentacoes"));
      batch.set(movRef, {
        materialId: itemId, materialNome: it.nome, tipo: "entrada", quantidade: Number(it.qtd)||0,
        data: hojeBrasilia(),
        demandaTipo, demandaId: demandaTipo==="geral"?"":demandaId, demandaNome: demandaNomeAtual,
        origem: "compra", compraId: compra.id, usuario: nomeUser, createdAt: agora(),
        obs: `Recebido conforme — compra "${titulo}"`,
      });
      // a parte da demanda sai na hora; a sobra fica no saldo
      const qtd = Number(it.qtd)||0;
      const vai = Math.min(Math.max(Number(paraDemanda[indice])||0, 0), qtd);
      if (vai > 0) batch.set(doc(collection(db,"movimentacoes")), {
        materialId: itemId, materialNome: it.nome, tipo: "saida", quantidade: vai,
        data: hojeBrasilia(), demandaTipo, demandaId, demandaNome: demandaNomeAtual,
        origem: "compra", compraId: compra.id, usuario: nomeUser, createdAt: agora(),
        colaboradorNome: "", obs: `Para a demanda no recebimento — compra "${titulo}"`,
      });
      batch.update(doc(db,"materiais_estoque",itemId), {
        saldo: increment(qtd - vai),
        totalEntradas: increment(qtd),
        totalSaidas: increment(vai),
      });
    }

    await batch.commit();
  }

  async function atualizarContaPagar(id) {
    try {
      const r = await sincronizarPagar(id);
      if (r) addToast(`✓ Conta a pagar ${r} no Financeiro.`);
    } catch (e) { addToast("Compra salva, mas a conta a pagar não foi atualizada: " + e.message, "warning"); }
  }

  async function salvar(novoStatus, paraDemanda) {
    if (!titulo) { addToast("Informe o título.","error"); return; }
    if (isNova && !itens.length) { addToast("Adicione pelo menos 1 item.","error"); return; }
    // Validação de campos obrigatórios por etapa
    if (etapaAtual === "COTAÇÃO" && novoStatus && novoStatus !== "COTAÇÃO" && novoStatus !== "EM REVISÃO" && novoStatus !== "RECUSADA") {
      const cotValidas = cotacoes.filter(c=>c.fornecedorId||c.fornecedorNome);
      if (!cotValidas.length) { addToast("Adicione ao menos um fornecedor antes de avançar.","error"); return; }
      if (cotValidas.some(c=>c.fornecedorId==="outro"&&!c.fornecedorNome?.trim())) { addToast("Informe o nome do fornecedor para todos os campos 'Outro'.","error"); return; }
      if (!valorCotado)  { addToast("Informe o valor cotado antes de avançar.","error"); return; }
    }
    if (etapaAtual === "AGUARD. NF" && novoStatus === "NF VINCULADA") {
      if (!numeroNF?.trim()) { addToast("Informe o número da NF antes de vincular.","error"); return; }
    }
    // Validação de aprovação
    if (novoStatus === "APROVADA" && !canAprovar) {
      addToast(demandaTipo==="obra"
        ? "Somente o ADM pode aprovar compras vinculadas a obras."
        : "Você não tem permissão para aprovar esta compra.", "error");
      return;
    }
    // antes de dar entrada, pergunta quanto vai para a demanda
    if (compra?.id && etapaAtual==="RECEBIDO" && novoStatus==="AGUARD. NF" && tipoReceb==="conforme"
        && !compra?.estoqueLancado && demandaTipo!=="geral" && demandaId && !paraDemanda) {
      setDividir(novoStatus);
      return;
    }
    setDividir(null);
    setSaving(true);
    try {
      const data = buildPayload(novoStatus);
      if (novoStatus === "APROVADA" && etapaAtual !== "APROVADA") data.gerarPagar = true;
      // Confirma recebimento conforme → lança entrada no estoque central uma única vez
      const confirmandoRecebimentoConforme =
        compra?.id && etapaAtual==="RECEBIDO" && novoStatus==="AGUARD. NF" &&
        tipoReceb==="conforme" && !compra?.estoqueLancado;
      if (confirmandoRecebimentoConforme) data.estoqueLancado = true;

      if (compra?.id) {
        await updateComAuditoria("compras", compra.id, data, currentUser?.uid, nomeUser);
        if (confirmandoRecebimentoConforme) await lancarEntradaEstoque(paraDemanda);
        await atualizarContaPagar(compra.id);
        // Notificar solicitante quando compra for aprovada
        if (novoStatus === "APROVADA" && compra.solicitanteId && compra.solicitanteId !== currentUser?.uid) {
          await enviarNotificacao(compra.solicitanteId, NOTIF.COMPRA_APROVADA(titulo)).catch(()=>{});
        }
        addToast(novoStatus && novoStatus!==etapaAtual ? `✓ Movido para: ${novoStatus}` : "Salvo!");
      } else {
        data.atorSolicitacao = nomeUser;
        data.solicitadoEm    = agora();
        data.solicitanteId   = currentUser?.uid || null;
        await addComAuditoria("compras", data, currentUser?.uid, nomeUser);
        addToast("✓ Solicitação criada!");
        // Notificar adm, gestao, fiscal, financeiro, compras, estoquista
        const DEPTS_NOTIF = ["adm","gestao","fiscal","financeiro","compras","estoquista"];
        getDocs(query(collection(db,"usuarios"),where("departamento","in",DEPTS_NOTIF))).then(snap=>{
          snap.docs.forEach(d=>{
            if (d.id !== currentUser?.uid)
              enviarNotificacao(d.id, NOTIF.NOVA_COMPRA(titulo, nomeUser)).catch(()=>{});
          });
        }).catch(()=>{});
      }
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  async function recusarOuRevisar(tipo) {
    if (!motivoRecusa.trim()) { addToast(`Informe o motivo ${tipo==="recusa"?"da recusa":"da revisão"}.`,"error"); return; }
    setSaving(true);
    const novoStatus = tipo==="recusa" ? "RECUSADA" : "EM REVISÃO";
    try {
      await updateComAuditoria("compras", compra.id, {
        status:       novoStatus,
        motivoRecusa: motivoRecusa,
        atorRecusa:   nomeUser,
        recusadoEm:   agora(),
      }, currentUser?.uid, nomeUser);
      await atualizarContaPagar(compra.id);
      addToast(tipo==="recusa"?"Compra recusada.":"Enviado para revisão.");
      onClose();
    } catch(err) { addToast("Erro: "+err.message,"error"); }
    setSaving(false);
  }

  const fmt = v => v ? `R$ ${Number(v).toLocaleString("pt-BR",{minimumFractionDigits:2})}` : "";

  // Pode recusar/revisar: quem pode aprovar pode também recusar
  const podeRecusar = !isNova && canAprovar && !["RECUSADA","NF VINCULADA"].includes(etapaAtual);

  if (dividir) {
    const d = demandas.find(x=>x.id===demandaId);
    return <DividirRecebimento itens={itens} demandaNome={d?.nome||d?.titulo||compra?.demandaNome}
      onConfirmar={q=>salvar(dividir, q)} onCancelar={()=>setDividir(null)} />;
  }

  return (
    <Modal title={isNova?"Nova solicitação de compra":compra.titulo} onClose={onClose}
      footer={
        <div style={{display:"flex",gap:8,width:"100%",justifyContent:"space-between",flexWrap:"wrap"}}>
          <div style={{display:"flex",gap:6}}>
            <button className="btn" onClick={onClose}>Fechar</button>
            {/* PDF */}
            {!isNova && (
              <button className="btn btn-sm" onClick={()=>gerarPDFCompra({...compra,...buildPayload(null)})} title="Gerar PDF">
                <span className="emo">📄</span> PDF
              </button>
            )}
            {/* Recusar / Revisar */}
            {podeRecusar && (
              <>
                <button className="btn btn-sm" onClick={()=>setModalRecusa("revisao")}
                  style={{background:"var(--afine-yellow-lt)",borderColor:"var(--afine-yellow-dk)",color:"var(--afine-yellow-dk)"}}>
                  <span className="emo">🔄</span> Revisão
                </button>
                <button className="btn btn-sm" onClick={()=>setModalRecusa("recusa")}
                  style={{background:"var(--vermelho-lt)",borderColor:"rgba(184,50,50,.3)",color:"var(--vermelho)"}}>
                  ❌ Recusar
                </button>
              </>
            )}
          </div>
          <div style={{display:"flex",gap:8}}>
            {!isNova && <button className="btn" onClick={()=>salvar(etapaAtual)} disabled={saving}>Salvar rascunho</button>}
            {isNova
              ? <button className="btn btn-primary" onClick={()=>salvar("SOLICITAÇÃO")} disabled={saving}>{saving?"Criando...":"✓ Criar solicitação"}</button>
              : etapaInfo?.proxima
                ? (() => {
                    const podeEtapa = etapaInfo.proxima === "APROVADA" ? canAprovar : true;
                    return (
                      <button className="btn btn-primary" onClick={()=>salvar(etapaInfo.proxima)} disabled={saving||!podeEtapa}
                        title={!podeEtapa?(demandaTipo==="obra"?"Apenas ADM pode aprovar obras":"Sem permissão"):""}
                        style={{opacity:podeEtapa?1:.5}}>
                        {saving?"Salvando...":etapaInfo.proximaLabel}
                      </button>
                    );
                  })()
                : etapaAtual==="EM REVISÃO"
                  ? <button className="btn btn-primary" onClick={()=>salvar("SOLICITAÇÃO")} disabled={saving}>↩️ Reenviar para Solicitação</button>
                  : null
            }
          </div>
        </div>
      }>

      {/* Sub-modal recusa/revisão */}
      {modalRecusa && (
        <div style={{position:"fixed",inset:0,zIndex:200,background:"rgba(0,0,0,.6)",display:"flex",alignItems:"center",justifyContent:"center"}}>
          <div style={{background:"#fff",borderRadius:12,padding:24,width:420,boxShadow:"0 20px 60px rgba(0,0,0,.4)"}}>
            <div style={{fontWeight:700,fontSize:16,marginBottom:6,color:modalRecusa==="recusa"?"var(--vermelho)":"var(--afine-yellow-dk)"}}>
              {modalRecusa==="recusa"?"❌ Recusar compra":"🔄 Solicitar revisão"}
            </div>
            <p style={{fontSize:12,color:"#7A7A7A",marginBottom:14}}>
              {modalRecusa==="recusa"
                ?"A compra será marcada como RECUSADA. Informe o motivo:"
                :"A compra voltará para o solicitante revisar. Informe o que precisa ser corrigido:"}
            </p>
            <textarea value={motivoRecusa} onChange={e=>setMotivoRecusa(e.target.value)} rows={4}
              placeholder={`Motivo ${modalRecusa==="recusa"?"da recusa":"da revisão"}... (obrigatório)`}
              style={{width:"100%",padding:"8px 12px",borderRadius:8,border:`2px solid ${modalRecusa==="recusa"?"var(--vermelho)":"var(--afine-yellow-dk)"}`,
                fontSize:13,fontFamily:"inherit",resize:"vertical"}}/>
            <div style={{display:"flex",gap:8,marginTop:14,justifyContent:"flex-end"}}>
              <button className="btn" onClick={()=>{setModalRecusa(null);setMotivoRecusa("");}}>Cancelar</button>
              <button onClick={()=>recusarOuRevisar(modalRecusa)} disabled={saving||!motivoRecusa.trim()}
                className="btn btn-primary"
                style={{background:modalRecusa==="recusa"?"var(--vermelho)":"var(--afine-yellow-dk)",
                  opacity:!motivoRecusa.trim()?.5:1}}>
                {saving?"Salvando...":modalRecusa==="recusa"?"Confirmar recusa":"Enviar para revisão"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{display:"flex",flexDirection:"column",gap:16}}>
        {/* Input de arquivo oculto para NF-e */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xml"
          style={{display:"none"}}
          onChange={handleNFeFile}
        />

        {/* Badge NF-e importada */}
        {nfeImportada && (
          <div style={{
            display:"flex",alignItems:"center",gap:10,padding:"9px 14px",
            background:"#FFFBEA",border:"2px solid var(--afine-yellow-dk)",
            borderRadius:8,fontSize:13,
          }}>
            <span style={{fontSize:16}}>📄</span>
            <span style={{flex:1,fontWeight:600,color:"var(--afine-yellow-dk)"}}>
              NF-e n.º <strong>{nfeImportada.numero}</strong> importada
              {nfeImportada.emitente?.razaoSocial && (
                <span style={{fontWeight:400,color:"#7A7A7A"}}> · {nfeImportada.emitente.razaoSocial}</span>
              )}
            </span>
            <button
              onClick={()=>setNfeImportada(null)}
              style={{background:"none",border:"none",cursor:"pointer",color:"#7A7A7A",fontSize:14,lineHeight:1,padding:2}}
              title="Fechar aviso"
            >✕</button>
          </div>
        )}

        {/* Badge de etapa */}
        {!isNova && (
          <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",
            background:etapaInfo?.cor||"#4A4A4A",borderRadius:8,color:"#fff"}}>
            <span style={{fontSize:18}}>{etapaInfo?.icone}</span>
            <div style={{flex:1}}>
              <div style={{fontSize:13,fontWeight:700}}>{etapaInfo?.label}</div>
              {etapaInfo?.proxima && <div style={{fontSize:10,opacity:.6}}>Próximo: {etapaInfo.proxima}</div>}
            </div>
            {/* Rastreio do responsável por esta etapa */}
            {(() => {
              const tf = traceField(etapaAtual);
              return compra?.[tf.ator]
                ? <div style={{fontSize:10,textAlign:"right",opacity:.7}}>por {compra[tf.ator]}</div>
                : null;
            })()}
          </div>
        )}

        {/* Correção de vínculo de demanda (ADM/Gestão, etapas avançadas) */}
        {podeCorrigirVinculo && (
          <div style={{border:"1px solid var(--border)",borderRadius:8,padding:10}}>
            {!editandoVinculo ? (
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div style={{fontSize:12,color:"#7A7A7A"}}>Vinculado a: <strong>{compra.demandaNome||compra.demandaTipo||"–"}</strong></div>
                <button className="btn btn-sm" onClick={()=>setEditandoVinculo(true)}><span className="emo">🔧</span> Corrigir vínculo</button>
              </div>
            ) : (
              <div style={{display:"flex",flexDirection:"column",gap:8}}>
                <div className="alert alert-warning" style={{fontSize:11,marginBottom:0}}>
                  ⚠️ Isso só corrige a qual obra/manutenção esta compra está vinculada. Não altera a etapa, itens ou valores já registrados.
                </div>
                <div className="form-grid">
                  <div className="form-group">
                    <label>Vinculado a</label>
                    <select value={demandaTipo} onChange={e=>{setDemandaTipo(e.target.value);setDemandaId("");setDemandaBusca("");}}>
                      <option value="obra">Obra</option>
                      <option value="manutencao">Manutenção</option>
                      <option value="emergencial">Emergencial</option>
                      <option value="ferramentas">Ferramentas</option>
                      <option value="geral">Estoque geral</option>
                    </select>
                  </div>
                  {demandaTipo!=="geral"&&demandaTipo!=="ferramentas" && (
                    <div className="form-group">
                      <label>Qual {demandaTipo==="obra"?"obra":demandaTipo==="emergencial"?"emergencial":"manutenção"}?</label>
                      {SearchDemanda}
                    </div>
                  )}
                </div>
                <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
                  <button className="btn btn-sm" onClick={()=>setEditandoVinculo(false)}>Cancelar</button>
                  <button className="btn btn-sm btn-primary" onClick={salvarCorrecaoVinculo} disabled={saving}>{saving?"Salvando...":"Salvar vínculo"}</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Alerta de recusa/revisão */}
        {compra?.motivoRecusa && (
          <div style={{background:"var(--vermelho-lt)",border:"1px solid rgba(184,50,50,.3)",borderRadius:8,padding:10,fontSize:12}}>
            <strong style={{color:"var(--vermelho)"}}>
              {compra.status==="RECUSADA"?"❌ Recusada":"🔄 Em revisão"} por {compra.atorRecusa}
            </strong>
            <p style={{marginTop:4,color:"#4A4A4A"}}>{compra.motivoRecusa}</p>
          </div>
        )}

        {/* ── SOLICITAÇÃO ─────────────────────────────── */}
        {(isNova || etapaAtual==="SOLICITAÇÃO" || etapaAtual==="EM REVISÃO") && (
          <>
            <div className="form-group">
              <label className="required">Título da compra</label>
              <input value={titulo} onChange={e=>setTitulo(e.target.value)} placeholder="Ex: Cabos elétricos — AG 0442"/>
            </div>
            <div className="form-grid">
              <div className="form-group">
                <label>Vinculado a</label>
                <select value={demandaTipo} onChange={e=>{setDemandaTipo(e.target.value);setDemandaId("");setDemandaBusca("");}}>
                  <option value="obra">Obra</option>
                  <option value="manutencao">Manutenção</option>
                  <option value="emergencial">Emergencial</option>
                  <option value="ferramentas">Ferramentas</option>
                  <option value="geral">Estoque geral</option>
                </select>
              </div>
              {demandaTipo!=="geral"&&demandaTipo!=="ferramentas" && (
                <div className="form-group">
                  <label>Qual {demandaTipo==="obra"?"obra":demandaTipo==="emergencial"?"emergencial":"manutenção"}?</label>
                  {SearchDemanda}
                  {endDemanda && (
                    <div style={{marginTop:4,fontSize:11,color:"#7A7A7A",display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                      <span className="emo">📍</span> {endDemanda}
                      {mapsDemanda && <a href={mapsDemanda} target="_blank" rel="noopener noreferrer" style={{color:"var(--afine-yellow-dk)",fontWeight:600,fontSize:11}}><span className="emo">🗺️</span> Ver no Maps</a>}
                    </div>
                  )}
                </div>
              )}
              <div className="form-group">
                <label>Urgência</label>
                <select value={urgencia} onChange={e=>setUrgencia(e.target.value)}>
                  {["baixa","normal","alta","urgente"].map(u=><option key={u}>{u}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Data necessária do material</label>
                <input type="date" value={dataEntrega} onChange={e=>setDataEntrega(e.target.value)}/>
              </div>
            </div>
            <div style={{fontSize:11,fontWeight:700,color:"#7A7A7A",textTransform:"uppercase",letterSpacing:".06em"}}>Itens solicitados</div>

            {/* Botão importar NF-e */}
            <button
              type="button"
              onClick={()=>fileInputRef.current?.click()}
              style={{
                display:"flex",alignItems:"center",justifyContent:"center",gap:8,
                padding:"9px 16px",marginBottom:4,
                border:"2px dashed var(--afine-yellow-dk)",borderRadius:8,
                background:"#FFFBEA",color:"#7A5400",cursor:"pointer",
                fontSize:13,fontWeight:600,width:"100%",
              }}
            >
              <span className="emo">📄</span> Importar NF-e (XML) — preenche itens automaticamente
            </button>

            {/* Botão catálogo de itens */}
            <button
              type="button"
              onClick={()=>setMostrarCatalogo(true)}
              style={{
                display:"flex",alignItems:"center",justifyContent:"center",gap:8,
                padding:"9px 16px",marginBottom:4,
                border:"2px dashed var(--afine-yellow)",borderRadius:8,
                background:"#fffbea",color:"#1A1A1A",cursor:"pointer",
                fontSize:13,fontWeight:600,width:"100%",
              }}
            >
              <span className="emo">📦</span> Selecionar do Catálogo por Tipo de Serviço
            </button>

            {/* Modal catálogo */}
            {mostrarCatalogo && (
              <ModalCatalogoItens
                itensJaAdicionados={itens.map(i=>({item:i.nome}))}
                onFechar={()=>setMostrarCatalogo(false)}
                onConfirmar={(novosItens)=>{
                  setItens(prev=>[
                    ...prev,
                    ...novosItens.map(i=>({nome:i.item,qtd:i.qtd,un:i.unidade}))
                  ]);
                  setMostrarCatalogo(false);
                }}
              />
            )}

            <div style={{display:"flex",gap:6,alignItems:"flex-end",flexWrap:"wrap"}}>
              <div className="form-group" style={{flex:2,minWidth:140}}><label>Item avulso</label><input value={itemNome} onChange={e=>setItemNome(e.target.value)} placeholder="Ex: Cabo 10mm²"/></div>
              <div className="form-group" style={{width:80}}><label>Qtd.</label><input type="number" min="1" value={itemQtd} onChange={e=>setItemQtd(e.target.value)}/></div>
              <div className="form-group" style={{width:80}}><label>Un.</label>
                <select value={itemUn} onChange={e=>setItemUn(e.target.value)}>
                  {["un","m","m²","kg","saco","cx","rolo","litro"].map(u=><option key={u}>{u}</option>)}
                </select>
              </div>
              <button className="btn btn-primary btn-sm" onClick={addItem} style={{marginBottom:1}}>+ Add</button>
            </div>
            <div className="form-group" style={{marginTop:-4}}>
              <label>Obs. do item</label>
              <input value={itemObs} onChange={e=>setItemObs(e.target.value)} placeholder="Ex: cor branca, 110V..." style={{fontSize:12}}/>
            </div>
            {itens.length>0&&(<div className="table-wrap"><table><thead><tr><th>Item</th><th>Qtd.</th><th>Un.</th><th>Obs.</th><th></th></tr></thead>
              <tbody>{itens.map((it,i)=>(
                <tr key={i}>
                  <td style={{fontWeight:500}}>{it.nome}</td><td>{it.qtd}</td><td>{it.un}</td>
                  <td style={{fontSize:11,color:"#7A7A7A",fontStyle:"italic"}}>{it.obs||"—"}</td>
                  <td><button className="btn btn-sm" style={{color:"var(--vermelho)"}} onClick={()=>setItens(p=>p.filter((_,j)=>j!==i))}>✕</button></td>
                </tr>))}</tbody>
            </table></div>)}
            <div className="form-group"><label>Observações</label><textarea value={obs} onChange={e=>setObs(e.target.value)} rows={2}/></div>
          </>
        )}

        {/* ── COTAÇÃO ─────────────────────────────────── */}
        {!isNova && etapaAtual==="COTAÇÃO" && (
          <>
            <ResumoItens itens={compra.itens} demandaNome={compra.demandaNome}/>
            <InfoDataNecessaria dataEntrega={compra.dataEntrega}/>
            {endDemanda && (
              <div style={{background:"rgba(26,107,138,.06)",border:"1px solid rgba(26,107,138,.2)",borderRadius:8,padding:"8px 12px",fontSize:12,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:6,marginBottom:4}}>
                <div>📍 <strong>Local da {demandaTipo==="obra"?"obra":demandaTipo==="emergencial"?"emergencial":"manutenção"}:</strong> {endDemanda}</div>
                <div style={{display:"flex",gap:8,alignItems:"center"}}>
                  {mapsDemanda && <a href={mapsDemanda} target="_blank" rel="noopener noreferrer" style={{fontSize:11,color:"var(--afine-yellow-dk)",fontWeight:600}}><span className="emo">🗺️</span> Ver no Maps</a>}
                  <button type="button" onClick={()=>abrirMapaFornecedores(fornecedores,endDemanda)} style={{background:"none",border:"1px solid #185FA5",borderRadius:4,cursor:"pointer",fontSize:11,color:"#185FA5",fontWeight:600,padding:"2px 8px"}}><span className="emo">📌</span> Fornecedores no mapa</button>
                </div>
              </div>
            )}
            {/* ── GRUPOS DE COTAÇÃO ─────────────────────── */}
            <div style={{fontSize:11,fontWeight:700,color:'#185FA5',textTransform:'uppercase',letterSpacing:'.06em',marginBottom:8}}>Grupos de cotação</div>
            <div style={{fontSize:11,color:'#7A7A7A',marginBottom:10}}>
              Organize os itens em grupos por tipo de fornecedor. Cada grupo deve ter mínimo 3 cotações antes de avançar.
            </div>
            {grupos.map((grupo, gi)=>{
              const nCots = (grupo.cotacoes||[]).filter(c=>c.fornecedorId||c.fornecedorNome).length;
              const itensDGrupo = (grupo.itensIdx||[]).map(j=>compra.itens?.[j]).filter(Boolean);
              const fmtBRL = v => `R$ ${parseFloat(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2})}`;
              const totais = (grupo.cotacoes||[]).filter(c=>c.fornecedorId||c.fornecedorNome).map(c=>parseFloat(c.valorCotado)||0).filter(v=>v>0);
              const minTotal = totais.length?Math.min(...totais):0;
              return (
                <div key={gi} style={{border:`2px solid ${nCots>=3?'#2D6A1F':nCots>0?'#C9A200':'#ddd'}`,borderRadius:10,marginBottom:10,overflow:'hidden'}}>
                  <div style={{background:nCots>=3?'#ecfdf5':nCots>0?'#fffbea':'#fafafa',padding:'10px 14px',display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:6}}>
                    <div>
                      <div style={{fontWeight:700,fontSize:13,color:nCots>=3?'#2D6A1F':nCots>0?'#7A5400':'#555'}}>
                        {grupo.nome||`Grupo ${gi+1}`}
                        <span style={{marginLeft:8,fontSize:11,fontWeight:600,color:nCots>=3?'#2D6A1F':nCots>0?'#C9A200':'#aaa'}}>
                          {nCots>=3?'✅':'⚠️'} {nCots}/3 cotações
                        </span>
                      </div>
                      <div style={{fontSize:11,color:'#7A7A7A',marginTop:2}}>
                        {itensDGrupo.length>0
                          ? itensDGrupo.map(it=>it?.nome||it?.descricao).filter(Boolean).join(' · ')
                          : <em>Nenhum item selecionado</em>}
                      </div>
                      {minTotal>0&&<div style={{fontSize:12,fontWeight:600,color:'#185FA5',marginTop:3}}>Menor cotação: {fmtBRL(minTotal)}</div>}
                    </div>
                    <div style={{display:'flex',gap:6,alignItems:'center'}}>
                      {grupos.length>1&&<button type='button' onClick={()=>setGrupos(p=>p.filter((_,i)=>i!==gi))} style={{background:'none',border:'1px solid #ddd',borderRadius:4,cursor:'pointer',color:'var(--vermelho)',fontSize:12,padding:'3px 8px'}}>Remover</button>}
                      <button type='button' className='btn btn-sm btn-primary' onClick={()=>setModalGrupoIdx(gi)}>✏️ Cotar itens</button>
                    </div>
                  </div>
                  {nCots>0&&(
                    <div style={{padding:'8px 14px',borderTop:'1px solid #eee',display:'flex',gap:8,flexWrap:'wrap'}}>
                      {(grupo.cotacoes||[]).filter(c=>c.fornecedorId||c.fornecedorNome).map((c,ci)=>{
                        const nF=c.fornecedorNome||(fornecedores.find(f=>f.id===c.fornecedorId)?.nomeFantasia)||(fornecedores.find(f=>f.id===c.fornecedorId)?.razaoSocial)||'Fornecedor';
                        const v=parseFloat(c.valorCotado)||0;
                        const best=v>0&&v===minTotal;
                        return <div key={ci} style={{fontSize:11,border:`1px solid ${best?'#2D6A1F':'#ddd'}`,borderRadius:6,padding:'3px 8px',background:best?'#ecfdf5':'#f9f9f9',color:best?'#2D6A1F':'#555'}}>
                          {best&&'✅ '}{nF} {v>0&&<strong>{fmtBRL(v)}</strong>}
                        </div>;
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            <button type='button' className='btn btn-sm' onClick={()=>{
              const allIdx=(compra.itens||[]).map((_,i)=>i);
              setGrupos(p=>[...p,{id:`g${Date.now()}`,nome:`Grupo ${p.length+1}`,itensIdx:allIdx,cotacoes:[]}]);
            }} style={{marginBottom:8}}>+ Novo grupo de cotação</button>

            {modalGrupoIdx!==null&&(
              <ModalCotacaoGrupo
                grupoIdx={modalGrupoIdx}
                grupo={grupos[modalGrupoIdx]}
                todosItens={compra.itens||[]}
                fornecedores={fornecedores}
                demandaSelecionada={demandaSelecionada}
                onSave={grupoAtualizado=>{
                  setGrupos(p=>p.map((g,i)=>i===modalGrupoIdx?grupoAtualizado:g));
                  setModalGrupoIdx(null);
                }}
                onClose={()=>setModalGrupoIdx(null)}
              />
            )}
          </>
        )}

        {/* ── APROVADA ─────────────────────────────────── */}
        {!isNova && etapaAtual==="APROVADA" && (
          <>
            <ResumoItens itens={compra.itens} demandaNome={compra.demandaNome}/>
            <InfoDataNecessaria dataEntrega={compra.dataEntrega}/>
            <ResumoCotacao valorCotado={compra.valorCotado} fornecedorNome={compra.fornecedorNome} prazoEntrega={compra.prazoEntrega} cotacoes={compra.cotacoes}/>

            {/* Quadro de concorrência resumido para o aprovador */}
            {(compra.grupos||[]).length>0 && (
              <div style={{border:"2px solid #185FA5",borderRadius:10,overflow:"hidden",marginBottom:12}}>
                <div style={{background:"#185FA5",padding:"7px 14px",display:"flex",alignItems:"center",gap:8}}>
                  <span style={{color:"#fff",fontWeight:700,fontSize:13}}><span className="emo">📊</span> Quadro de Concorrência</span>
                </div>
                {(compra.grupos||[]).map((g,gi)=>{
                  const cotsV=(g.cotacoes||[]).filter(c=>c.fornecedorId||c.fornecedorNome);
                  const fmtBRL=v=>`R$ ${parseFloat(v||0).toLocaleString("pt-BR",{minimumFractionDigits:2})}`;
                  const totais=cotsV.map(c=>parseFloat(c.valorCotado)||0).filter(v=>v>0);
                  const minT=totais.length?Math.min(...totais):0;
                  const nF=c=>(c.fornecedorNome||(fornecedores.find(f=>f.id===c.fornecedorId)?.nomeFantasia)||(fornecedores.find(f=>f.id===c.fornecedorId)?.razaoSocial)||"Fornecedor");
                  if (!cotsV.length) return null;
                  return (
                    <div key={gi} style={{padding:"10px 14px",borderTop:gi>0?"1px solid #d0d8f0":"none"}}>
                      <div style={{fontWeight:700,fontSize:12,color:"#185FA5",marginBottom:6}}>{g.nome||`Grupo ${gi+1}`}</div>
                      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                        {cotsV.map((c,ci)=>{const v=parseFloat(c.valorCotado)||0;const best=v>0&&v===minT;return(
                          <div key={ci} style={{flex:"1 1 120px",border:`2px solid ${best?"#2D6A1F":"#e0e0e0"}`,borderRadius:8,padding:"6px 10px",background:best?"#ecfdf5":"#fafafa",textAlign:"center"}}>
                            <div style={{fontSize:11,fontWeight:700,color:"#185FA5",wordBreak:"break-word"}}>{nF(c)}</div>
                            <div style={{fontSize:15,fontWeight:700,color:best?"#2D6A1F":"#333"}}>{v>0?fmtBRL(v):"—"}</div>
                            {best&&<div style={{fontSize:10,color:"#2D6A1F"}}><span className="emo">✅</span> Mais barato</div>}
                            {c.prazoEntrega&&<div style={{fontSize:10,color:"#7A7A7A"}}>Prazo: {new Date(c.prazoEntrega+"T12:00").toLocaleDateString("pt-BR")}</div>}
                          </div>
                        );})}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Decisão de compra */}
            {canAprovar && (
              <div style={{marginBottom:14,border:"1px solid #d0d8f0",borderRadius:10,overflow:"hidden"}}>
                <div style={{background:"#f0f4ff",padding:"8px 14px",fontWeight:700,fontSize:12,color:"#185FA5"}}><span className="emo">💡</span> Decisão de compra</div>
                <div style={{padding:"10px 14px",display:"flex",gap:10,flexWrap:"wrap"}}>
                  {[
                    {val:"centralizada", label:"🏪 Centralizada", desc:"Um único fornecedor para todos os itens"},
                    {val:"distribuida",  label:"🏪🏪 Distribuída", desc:"Melhor preço por item, múltiplos fornecedores"},
                    {val:"personalizada",label:"✏️ Personalizada", desc:"Seleção manual por item"},
                  ].map(op=>(
                    <label key={op.val} style={{flex:"1 1 150px",border:`2px solid ${decisaoCompra===op.val?"#185FA5":"#e0e0e0"}`,borderRadius:8,padding:"8px 12px",cursor:"pointer",background:decisaoCompra===op.val?"#f0f4ff":"#fff"}}>
                      <input type="radio" name="decisao" value={op.val} checked={decisaoCompra===op.val} onChange={()=>setDecisaoCompra(op.val)} style={{accentColor:"#185FA5",marginRight:6}}/>
                      <strong style={{fontSize:12,color:"#185FA5"}}>{op.label}</strong>
                      <div style={{fontSize:11,color:"#7A7A7A",marginTop:2}}>{op.desc}</div>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {compra.decisaoCompra&&!canAprovar&&(
              <div style={{background:"#f0f4ff",border:"1px solid #d0d8f0",borderRadius:8,padding:"8px 12px",marginBottom:10,fontSize:12}}>
                <span className="emo">💡</span> Decisão: <strong style={{color:"#185FA5"}}>{compra.decisaoCompra==="centralizada"?"🏪 Compra centralizada":compra.decisaoCompra==="distribuida"?"🏪🏪 Compra distribuída":"✏️ Personalizada"}</strong>
              </div>
            )}

            {!canAprovar && (
              <div className="alert alert-warning" style={{fontSize:12}}>
                <span className="emo">🔒</span> {demandaTipo==="obra"?"Apenas ADM pode gerar OC para obras.":"Você não tem permissão para gerar a OC."}
              </div>
            )}
            <div className="alert alert-warning" style={{fontSize:12}}>
              ⚠️ Ao gerar a Ordem de Compra, o valor será registrado como comprometido no financeiro.
            </div>
            <div style={{fontSize:11,fontWeight:700,color:"#C9A200",textTransform:"uppercase",letterSpacing:".06em"}}>Dados da aprovação</div>
            <div className="form-grid">
              <div className="form-group">
                <label className="required">Valor aprovado (R$)</label>
                <input type="number" value={valorAprovado} onChange={e=>setValorAprovado(e.target.value)} placeholder={String(compra.valorCotado||"0,00")}/>
                {compra.valorCotado&&valorAprovado&&Math.abs(Number(valorAprovado)-compra.valorCotado)>0.01&&(
                  <span style={{fontSize:11,color:Number(valorAprovado)<compra.valorCotado?"var(--verde)":"var(--vermelho)",fontWeight:600}}>
                    {Number(valorAprovado)<compra.valorCotado?"▼ Economia":"▲ Acréscimo"}: R$ {Math.abs(Number(valorAprovado)-compra.valorCotado).toLocaleString("pt-BR",{minimumFractionDigits:2})}
                  </span>
                )}
              </div>
              <div className="form-group">
                <label>Forma de pagamento</label>
                <select value={formaPagamento} onChange={e=>setFormaPagamento(e.target.value)}>
                  <option value="">Selecione...</option>
                  {["À vista","30 dias","30/60","30/60/90","Boleto","PIX"].map(f=><option key={f}>{f}</option>)}
                </select>
              </div>
            </div>
            <div className="form-group"><label>Observações</label><textarea value={obsAprovacao} onChange={e=>setObsAprovacao(e.target.value)} rows={2}/></div>
          </>
        )}

        {/* ── ORDEM DE COMPRA ──────────────────────────── */}
        {!isNova && etapaAtual==="ORDEM DE COMPRA" && (
          <>
            <ResumoItens itens={compra.itens} demandaNome={compra.demandaNome}/>
            <InfoDataNecessaria dataEntrega={compra.dataEntrega}/>
            <ResumoCotacao valorCotado={compra.valorCotado} fornecedorNome={compra.fornecedorNome} prazoEntrega={compra.prazoEntrega} cotacoes={compra.cotacoes}/>
            {compra.valorAprovado&&<div style={{background:"var(--verde-lt)",borderRadius:8,padding:10,fontSize:12}}><span className="emo">✅</span> Aprovado: <strong style={{color:"var(--verde)"}}>R$ {Number(compra.valorAprovado).toLocaleString("pt-BR",{minimumFractionDigits:2})}</strong>{compra.formaPagamento&&<> · {compra.formaPagamento}</>}</div>}
            <div style={{fontSize:11,fontWeight:700,color:"#7B4F00",textTransform:"uppercase",letterSpacing:".06em"}}>Ordem de Compra</div>
            <div className="form-grid">
              <div className="form-group"><label>Nº do pedido / OC</label><input value={numeroPedido} onChange={e=>setNumeroPedido(e.target.value)} placeholder="OC-2025-001"/></div>
              <div className="form-group"><label>Prazo confirmado</label><input type="date" value={prazoOC} onChange={e=>setPrazoOC(e.target.value)}/></div>
            </div>
            <div className="form-group"><label>Observações</label><textarea value={obsOC} onChange={e=>setObsOC(e.target.value)} rows={2}/></div>
          </>
        )}

        {/* ── RECEBIDO ─────────────────────────────────── */}
        {!isNova && etapaAtual==="RECEBIDO" && (
          <>
            <ResumoItens itens={compra.itens} demandaNome={compra.demandaNome}/>
            <InfoDataNecessaria dataEntrega={compra.dataEntrega}/>
            {compra.numeroPedido&&<div style={{background:"var(--cinza-lt)",borderRadius:8,padding:10,fontSize:12}}><span className="emo">📋</span> {compra.numeroPedido}{compra.fornecedorNome&&<> · {compra.fornecedorNome}</>}{compra.prazoOC&&<> · Prazo: {fmtDate(compra.prazoOC)}</>}</div>}
            <div style={{fontSize:11,fontWeight:700,color:"#2D6A1F",textTransform:"uppercase",letterSpacing:".06em"}}>Conferência do recebimento</div>
            <div className="form-group">
              <label className="required">Resultado</label>
              <select value={tipoReceb} onChange={e=>setTipoReceb(e.target.value)}
                style={{fontWeight:600,background:tipoReceb==="conforme"?"var(--verde-lt)":tipoReceb==="troca"?"var(--afine-yellow-lt)":"var(--vermelho-lt)",
                  color:tipoReceb==="conforme"?"var(--verde)":tipoReceb==="troca"?"var(--afine-yellow-dk)":"var(--vermelho)"}}>
                <option value="conforme">✅ Concluído — tudo conforme</option>
                <option value="troca">🔄 Troca — material incorreto ou com defeito</option>
                <option value="devolucao">↩️ Devolução — material não aceito</option>
              </select>
            </div>
            <div className="form-group"><label className="required">Data de recebimento</label><input type="date" value={dataRecebimento} onChange={e=>setDataRecebimento(e.target.value)}/></div>
            {tipoReceb!=="conforme"&&(
              <div className="form-group">
                <label className="required" style={{color:tipoReceb==="troca"?"var(--afine-yellow-dk)":"var(--vermelho)"}}>
                  Motivo {tipoReceb==="troca"?"da troca":"da devolução"}
                </label>
                <textarea value={obsReceb} onChange={e=>setObsReceb(e.target.value)} rows={3}
                  placeholder={tipoReceb==="troca"?"Descreva o problema e o que foi solicitado ao fornecedor...":"Descreva a não conformidade e os próximos passos..."}
                  style={{borderColor:tipoReceb==="troca"?"var(--afine-yellow-dk)":"var(--vermelho)"}}/>
              </div>
            )}
            {tipoReceb==="conforme"&&<div className="form-group"><label>Observações (opcional)</label><textarea value={obsReceb} onChange={e=>setObsReceb(e.target.value)} rows={2}/></div>}
          </>
        )}

        {/* ── AGUARD. NF ───────────────────────────────── */}
        {!isNova && etapaAtual==="AGUARD. NF" && (
          <>
            <ResumoItens itens={compra.itens} demandaNome={compra.demandaNome}/>
            <InfoDataNecessaria dataEntrega={compra.dataEntrega}/>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,background:"var(--cinza-lt)",borderRadius:8,padding:10,fontSize:12}}>
              {compra.fornecedorNome&&<span>🤝 <strong>{compra.fornecedorNome}</strong></span>}
              {compra.valorAprovado&&<span>✅ <strong style={{color:"var(--verde)"}}>R$ {Number(compra.valorAprovado).toLocaleString("pt-BR",{minimumFractionDigits:2})}</strong></span>}
              {compra.numeroPedido&&<span><span className="emo">📋</span> OC: <strong>{compra.numeroPedido}</strong></span>}
              {compra.dataRecebimento&&<span><span className="emo">📦</span> Recebido: <strong>{fmtDate(compra.dataRecebimento)}</strong></span>}
            </div>
            {/* Importar NF-e na etapa de vinculação */}
            <button
              type="button"
              onClick={()=>fileInputRef.current?.click()}
              style={{
                display:"flex",alignItems:"center",justifyContent:"center",gap:8,
                padding:"9px 16px",
                border:"2px dashed var(--afine-yellow-dk)",borderRadius:8,
                background:"#FFFBEA",color:"#7A5400",cursor:"pointer",
                fontSize:13,fontWeight:600,width:"100%",
              }}
            >
              <span className="emo">📄</span> Importar NF-e (XML) — preenche número, data e valor
            </button>
            <div style={{fontSize:11,fontWeight:700,color:"#1A5A10",textTransform:"uppercase",letterSpacing:".06em"}}>Nota Fiscal</div>
            <div className="form-grid">
              <div className="form-group"><label className="required">Número da NF</label><input value={numeroNF} onChange={e=>setNumeroNF(e.target.value)} placeholder="NF-4521"/></div>
              <div className="form-group">
                <label className="required">Valor da NF (R$)</label>
                <input type="number" value={valorNF} onChange={e=>setValorNF(e.target.value)} placeholder="0,00"/>
                {compra.valorAprovado&&valorNF&&Math.abs(Number(valorNF)-compra.valorAprovado)>0.01&&(
                  <span style={{fontSize:11,color:Number(valorNF)>compra.valorAprovado?"var(--vermelho)":"var(--verde)",fontWeight:600}}>
                    {Number(valorNF)>compra.valorAprovado?"⚠ Acima":"✓ Abaixo"} do aprovado
                  </span>
                )}
              </div>
              <div className="form-group"><label>Data emissão NF</label><input type="date" value={dataNF} onChange={e=>setDataNF(e.target.value)}/></div>
            </div>
            <div className="form-group"><label>Observações</label><textarea value={obsNF} onChange={e=>setObsNF(e.target.value)} rows={2}/></div>
          </>
        )}

        {/* ── NF VINCULADA (concluído) ─────────────────── */}
        {!isNova && etapaAtual==="NF VINCULADA" && (
          <div style={{textAlign:"center",padding:"16px 0"}}>
            <div style={{fontSize:44,marginBottom:10}}>✅</div>
            <div style={{fontSize:17,fontWeight:700,color:"var(--verde)",marginBottom:6}}>Compra concluída!</div>
            <div style={{fontSize:12,color:"#7A7A7A",marginBottom:16}}>Arquivada e disponível para consulta.</div>
            <div style={{background:"var(--cinza-lt)",borderRadius:10,padding:14,textAlign:"left",fontSize:12}}>
              {compra.fornecedorNome&&<div style={{marginBottom:5}}><span className="emo">🤝</span> Fornecedor: <strong>{compra.fornecedorNome}</strong></div>}
              {compra.valorNF&&<div style={{marginBottom:5}}><span className="emo">🧾</span> Valor NF: <strong>R$ {Number(compra.valorNF).toLocaleString("pt-BR",{minimumFractionDigits:2})}</strong></div>}
              {compra.numeroNF&&<div style={{marginBottom:5}}><span className="emo">📄</span> NF: <strong>{compra.numeroNF}</strong></div>}
              {compra.dataRecebimento&&<div><span className="emo">📦</span> Recebido: <strong>{fmtDate(compra.dataRecebimento)}</strong></div>}
            </div>
          </div>
        )}

        {/* ── RECUSADA ─────────────────────────────────── */}
        {!isNova && etapaAtual==="RECUSADA" && (
          <div style={{textAlign:"center",padding:"16px 0"}}>
            <div style={{fontSize:44,marginBottom:10}}>❌</div>
            <div style={{fontSize:17,fontWeight:700,color:"var(--vermelho)",marginBottom:6}}>Compra recusada</div>
            <div style={{background:"var(--vermelho-lt)",border:"1px solid rgba(184,50,50,.3)",borderRadius:10,padding:14,textAlign:"left",fontSize:12,marginTop:12}}>
              <div style={{fontWeight:600,color:"var(--vermelho)",marginBottom:4}}>Motivo da recusa:</div>
              <p>{compra.motivoRecusa}</p>
              <p style={{color:"#888",marginTop:6,fontSize:11}}>Por {compra.atorRecusa} · {fmtDate(compra.recusadoEm?.split("T")[0])}</p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ── Sub-componentes ───────────────────────────────────────────────────────────
function InfoDataNecessaria({ dataEntrega }) {
  if (!dataEntrega) return null;
  const hoje = hojeBrasilia();
  const atrasado = dataEntrega < hoje;
  return (
    <div style={{display:"flex",alignItems:"center",gap:8,padding:"7px 12px",borderRadius:7,marginBottom:8,
      background: atrasado ? "var(--vermelho-lt,#fff0f0)" : "rgba(24,95,165,.07)",
      border: `1px solid ${atrasado ? "var(--vermelho)" : "rgba(24,95,165,.25)"}`,
      fontSize:12,fontWeight:600}}>
      <span style={{fontSize:15}}>📅</span>
      <span style={{color:"#555"}}>Data necessária do material:</span>
      <span style={{color: atrasado ? "var(--vermelho)" : "#185FA5"}}>
        {fmtDate(dataEntrega)}{atrasado ? " ⚠️ Prazo vencido" : ""}
      </span>
    </div>
  );
}

function ResumoItens({ itens, demandaNome }) {
  if (!itens?.length) return null;
  return (
    <div style={{background:"var(--cinza-lt)",borderRadius:8,padding:10}}>
      {demandaNome&&<div style={{fontSize:11,color:"#7A7A7A",marginBottom:4}}>Pedido · {demandaNome}</div>}
      {itens.map((it,i)=>(
        <div key={i} style={{padding:"4px 0",borderBottom:i<itens.length-1?"1px solid var(--border)":"none"}}>
          <div style={{display:"flex",gap:8,fontSize:12}}>
            <span style={{flex:1,fontWeight:500}}>{it.nome}</span>
            <span style={{color:"#7A7A7A"}}>{it.qtd} {it.un}</span>
          </div>
          {it.obs&&<div style={{fontSize:11,color:"#7A7A7A",marginTop:1,fontStyle:"italic"}}>↳ {it.obs}</div>}
        </div>
      ))}
    </div>
  );
}

function ResumoCotacao({ valorCotado, fornecedorNome, prazoEntrega, cotacoes }) {
  const lista = cotacoes?.length ? cotacoes : (fornecedorNome||valorCotado ? [{ fornecedorNome, valorCotado, prazoEntrega }] : []);
  if (!lista.length) return null;
  return (
    <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:8}}>
      {lista.map((c,i)=>(
        <div key={i} style={{background:"rgba(24,95,165,.06)",border:"1px solid rgba(24,95,165,.2)",borderRadius:8,padding:10,fontSize:12,display:"flex",gap:16,flexWrap:"wrap"}}>
          {lista.length>1&&<span style={{fontWeight:700,color:"#185FA5",fontSize:11}}>Forn. {i+1}</span>}
          {c.fornecedorNome&&<span>🤝 <strong>{c.fornecedorNome}</strong></span>}
          {c.valorCotado&&<span><span className="emo">💬</span> Cotado: <strong>R$ {Number(c.valorCotado).toLocaleString("pt-BR",{minimumFractionDigits:2})}</strong></span>}
          {c.prazoEntrega&&<span><span className="emo">📅</span> {fmtDate(c.prazoEntrega)}</span>}
          {c.obs&&<span style={{color:"#7A7A7A",fontStyle:"italic"}}>{c.obs}</span>}
        </div>
      ))}
    </div>
  );
}

// ── Página Principal ──────────────────────────────────────────────────────────
export default function Compras() {
  const { userProfile, currentUser } = useAuth();
  const { obras } = useAgenda();
  const souCampo = isCampo(userProfile);
  const nomeUser = userProfile?.nome || currentUser?.email || "–";
  const { toasts, addToast } = useToast();
  const isGestor = isGestorOuAdm(userProfile);
  const [compras,      setCompras]      = useState([]);
  const [manutencoes,  setManutencoes]  = useState([]);
  const [emergenciais, setEmergenciais] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [etapaAtiva,   setEtapaAtiva]   = useState("SOLICITAÇÃO");
  const [search,       setSearch]       = useState("");
  const [modal,        setModal]        = useState(null);
  const [excluindo,    setExcluindo]    = useState(null); // { id, titulo }

  useEffect(()=>{
    const u1=onSnapshot(query(collection(db,"compras"),limit(1000)),snap=>{const d=snap.docs.map(x=>({id:x.id,...x.data()}));const ts=v=>v?.toMillis?.()??(v?new Date(v).getTime():0);d.sort((a,b)=>ts(b.createdAt)-ts(a.createdAt));setCompras(d);setLoading(false);});
    const u2=onSnapshot(collection(db,"manutencoes"),snap=>setManutencoes(snap.docs.map(d=>({id:d.id,...d.data()}))));
    const u3=onSnapshot(collection(db,"fornecedores"),snap=>setFornecedores(snap.docs.map(d=>({id:d.id,...d.data()}))));
    const u4=onSnapshot(query(collection(db,"emergenciais"),limit(500)),snap=>setEmergenciais(snap.docs.map(d=>({id:d.id,...d.data()}))),()=>{});
    return()=>{u1();u2();u3();u4();};
  },[]);

  // Campo só vê as próprias solicitações (compatível com registros antigos sem autorId, via nome)
  const comprasVisiveis = useMemo(()=>{
    if (!souCampo) return compras;
    return compras.filter(c => c.autorId ? c.autorId===currentUser?.uid : c.autorNome===nomeUser);
  },[compras, souCampo, currentUser, nomeUser]);

  const [filtros, setFiltros] = useState({ periodo:{de:"",ate:""}, fornecedorId:"", autorNome:"" });

  const comprasFiltradas = useMemo(()=>{
    const q=search.toLowerCase();
    return comprasVisiveis.filter(c=>{
      const mEtapa = c.status===etapaAtiva;
      const mQ = !q||c.titulo?.toLowerCase().includes(q)||c.demandaNome?.toLowerCase().includes(q)||c.fornecedorNome?.toLowerCase().includes(q);
      const mPeriodo = dentroPeriodo(c.solicitadoEm, filtros.periodo);
      const mForn = !filtros.fornecedorId || c.fornecedorId===filtros.fornecedorId;
      const mAutor = !filtros.autorNome || c.autorNome===filtros.autorNome;
      return mEtapa && mQ && mPeriodo && mForn && mAutor;
    });
  },[comprasVisiveis,etapaAtiva,search,filtros]);

  const kpis = useMemo(()=>({
    solicit:      comprasVisiveis.filter(c=>c.status==="SOLICITAÇÃO").length,
    cotacao:      comprasVisiveis.filter(c=>c.status==="COTAÇÃO").length,
    aprovadas:    comprasVisiveis.filter(c=>c.status==="APROVADA").length,
    oc:           comprasVisiveis.filter(c=>c.status==="ORDEM DE COMPRA").length,
    aguardNF:     comprasVisiveis.filter(c=>c.status==="AGUARD. NF").length,
    revisao:      comprasVisiveis.filter(c=>c.status==="EM REVISÃO").length,
    recusadas:    comprasVisiveis.filter(c=>c.status==="RECUSADA").length,
    comprometido: comprasVisiveis.filter(c=>["APROVADA","ORDEM DE COMPRA"].includes(c.status)).reduce((s,c)=>s+(c.valorAprovado||0),0),
  }),[comprasVisiveis]);

  const fmt = v=>`R$ ${Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:0})}`;

  return (
    <div>
      <div className="toast-container">{toasts.map(t=><div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header">
        <div><div className="panel-title">Compras</div><div style={{fontSize:12,color:"#7A7A7A"}}>{comprasVisiveis.length} pedido(s){souCampo?" seu(s)":" totais"}</div></div>
        <button className="btn btn-primary" onClick={()=>setModal({compra:null})}>+ Nova solicitação</button>
      </div>

      <div className="metrics-grid" style={{marginBottom:16}}>
        <div className="metric"><div className="metric-label">Solicitações</div><div className="metric-value amber">{kpis.solicit}</div></div>
        <div className="metric"><div className="metric-label">Em cotação</div><div className="metric-value" style={{color:"#185FA5"}}>{kpis.cotacao}</div></div>
        <div className="metric"><div className="metric-label">Aguard. OC</div><div className="metric-value yellow">{kpis.aprovadas}</div></div>
        <div className="metric"><div className="metric-label">Em OC</div><div className="metric-value" style={{color:"#7B4F00"}}>{kpis.oc}</div></div>
        <div className="metric"><div className="metric-label">Aguard. NF</div><div className="metric-value amber">{kpis.aguardNF}</div></div>
        <div className="metric"><div className="metric-label">Em revisão</div><div className="metric-value" style={{color:"#8A6000"}}>{kpis.revisao}</div></div>
        {kpis.recusadas>0&&<div className="metric"><div className="metric-label">Recusadas</div><div className="metric-value red">{kpis.recusadas}</div></div>}
        <div className="metric"><div className="metric-label">Comprometido</div><div className="metric-value red" style={{fontSize:15}}>{fmt(kpis.comprometido)}</div></div>
      </div>

      {/* Barra de etapas */}
      <div className="sub-abas" style={{display:"flex",gap:0,marginBottom:16,borderRadius:10,overflow:"hidden",border:"1px solid var(--border)"}}>
        {[...ETAPAS_BARRA,{id:"EM REVISÃO",label:"Em revisão",icone:"🔄",cor:"#8A6000"},{id:"RECUSADA",label:"Recusada",icone:"❌",cor:"#B83232"}].map((e,i,arr)=>{
          const count=comprasVisiveis.filter(c=>c.status===e.id).length;
          const ativa=etapaAtiva===e.id;
          return (
            <button key={e.id} onClick={()=>setEtapaAtiva(e.id)}
              style={{flex:1,padding:"10px 4px",border:"none",cursor:"pointer",
                background:ativa?e.cor:"var(--cinza-lt)",color:ativa?"#fff":"#4A4A4A",
                borderRight:i<arr.length-1?"1px solid var(--border)":"none",
                transition:"all .15s",position:"relative"}}>
              <div style={{fontSize:13,marginBottom:1}}>{e.icone}</div>
              <div style={{fontSize:9,fontWeight:700,lineHeight:1.2}}>{e.label}</div>
              {count>0&&<div style={{position:"absolute",top:4,right:4,background:ativa?"rgba(255,255,255,.3)":e.cor,color:"#fff",fontSize:9,fontWeight:700,borderRadius:10,padding:"1px 5px"}}>{count}</div>}
            </button>
          );
        })}
      </div>

      <div className="search-bar">🔍<input placeholder={`Buscar...`} value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button onClick={()=>setSearch("")} style={{background:"none",border:"none",cursor:"pointer",color:"#7A7A7A"}}>✕</button>}</div>

      <FiltroAvancado
        campos={[
          { tipo:"periodo", key:"periodo", label:"Período de solicitação" },
          { tipo:"select", key:"fornecedorId", label:"Fornecedor", opcoes: fornecedores.map(f=>({value:f.id,label:f.razaoSocial})) },
          { tipo:"select", key:"autorNome", label:"Solicitante", opcoes: [...new Set(comprasVisiveis.map(c=>c.autorNome).filter(Boolean))].map(n=>({value:n,label:n})) },
        ]}
        valores={filtros} onChange={setFiltros}
        onLimpar={()=>setFiltros({ periodo:{de:"",ate:""}, fornecedorId:"", autorNome:"" })}
      />

      {loading&&<div className="spinner"/>}
      {!loading&&comprasFiltradas.length===0&&(
        <div className="empty-state">
          <div className="empty-icon">{ETAPAS.find(e=>e.id===etapaAtiva)?.icone||"📋"}</div>
          <p>Nenhuma compra em <strong>{etapaAtiva}</strong></p>
          {etapaAtiva==="SOLICITAÇÃO"&&<button className="btn btn-primary" style={{marginTop:12}} onClick={()=>setModal({compra:null})}>+ Nova solicitação</button>}
        </div>
      )}

      {!loading&&comprasFiltradas.length>0&&(
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          {comprasFiltradas.map(c=>{
            const ei=ETAPAS.find(e=>e.id===c.status);
            return (
              <div key={c.id} className="rdo-card" style={{borderLeft:`4px solid ${ei?.cor||"#ccc"}`}}>
                <div className="rdo-header">
                  <div style={{flex:1}}>
                    <div style={{fontWeight:600,fontSize:14}}>{c.titulo}</div>
                    <div style={{fontSize:12,color:"#7A7A7A",marginTop:2}}>
                      {c.demandaNome||c.demandaTipo}{c.fornecedorNome&&<> · <strong>{c.fornecedorNome}</strong></>}
                      {c.autorNome&&<> · {c.autorNome}</>}
                    </div>
                    <div style={{display:"flex",gap:10,marginTop:5,flexWrap:"wrap",fontSize:12}}>
                      {c.urgencia&&c.urgencia!=="normal"&&<span className={`badge ${c.urgencia==="urgente"?"badge-red":c.urgencia==="alta"?"badge-amber":"badge-gray"}`} style={{fontSize:10}}>{c.urgencia}</span>}
                      {c.valorCotado>0&&<span><span className="emo">💬</span> {fmt(c.valorCotado)}</span>}
                      {c.valorAprovado>0&&<span style={{color:"var(--verde)"}}><span className="emo">✅</span> {fmt(c.valorAprovado)}</span>}
                      {c.numeroPedido&&<span><span className="emo">📋</span> {c.numeroPedido}</span>}
                      {c.tipoReceb&&c.tipoReceb!=="conforme"&&<span className="badge badge-amber" style={{fontSize:10}}>⚠ {c.tipoReceb}</span>}
                      {c.numeroNF&&<span><span className="emo">🧾</span> NF {c.numeroNF}</span>}
                      {c.motivoRecusa&&<span style={{color:"var(--vermelho)",fontSize:11}}>❌ {c.motivoRecusa.slice(0,40)}</span>}
                    </div>
                    {c.itens?.length>0&&<div style={{marginTop:4,fontSize:11,color:"#7A7A7A"}}>{c.itens.slice(0,3).map(it=>`${it.nome} (${it.qtd}${it.un})`).join(" · ")}{c.itens.length>3&&` +${c.itens.length-3}`}</div>}
                  </div>
                  <div style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:6}}>
                    <div style={{display:"flex",gap:6}}>
                      <button className="btn btn-sm" onClick={()=>gerarPDFCompra(c)} title="Gerar PDF" style={{padding:"4px 8px"}}>📄</button>
                      {isGestor&&<button className="btn btn-sm" onClick={e=>{e.stopPropagation();setExcluindo({id:c.id,titulo:c.titulo});}} title="Excluir" style={{padding:"4px 8px",color:"var(--vermelho)"}}>🗑️</button>}
                      <button className="btn btn-sm btn-primary" onClick={()=>setModal({compra:c})}>
                        {["NF VINCULADA","RECUSADA"].includes(c.status)?"👁️ Ver":"✏️ Abrir"}
                      </button>
                    </div>
                    <span style={{fontSize:10,color:"#7A7A7A"}}>{fmtDate(c.updatedAt||c.createdAt)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {excluindo&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.6)",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div style={{background:"#fff",borderRadius:12,padding:28,maxWidth:400,width:"100%",boxShadow:"0 20px 60px rgba(0,0,0,.4)",textAlign:"center"}}>
            <div style={{fontSize:40,marginBottom:12}}>🗑️</div>
            <div style={{fontWeight:700,fontSize:16,marginBottom:8}}>Excluir compra?</div>
            <div style={{fontSize:13,color:"#7A7A7A",marginBottom:20}}>"{excluindo.titulo}"<br/>Esta ação não pode ser desfeita.</div>
            <div style={{display:"flex",gap:10,justifyContent:"center"}}>
              <button className="btn" onClick={()=>setExcluindo(null)}>Cancelar</button>
              <button className="btn" style={{background:"var(--vermelho)",color:"#fff",borderColor:"var(--vermelho)"}}
                onClick={async()=>{
                  try{
                    await deleteComAuditoria("compras",excluindo.id,currentUser?.uid,nomeUser,{titulo:excluindo.titulo});
                    await sincronizarPagar(excluindo.id).catch(()=>addToast("A conta a pagar desta compra não foi cancelada. Confira no Financeiro.","warning"));
                    addToast(`Compra "${excluindo.titulo}" excluída.`);
                  }catch(e){addToast("Erro ao excluir: "+e.message,"error");}
                  setExcluindo(null);
                }}>
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
      {modal&&<CompraModal compra={modal.compra} obras={obras} manutencoes={manutencoes} emergenciais={emergenciais} fornecedores={fornecedores} onClose={()=>setModal(null)} addToast={addToast}/>}
    </div>
  );
}
