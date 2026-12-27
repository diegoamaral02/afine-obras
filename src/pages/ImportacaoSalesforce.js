// src/pages/ImportacaoSalesforce.js
import { carimbar } from "../utils/tempos";
import React, { useState, useRef, useEffect } from "react";
import { collection, writeBatch, doc, Timestamp, getDocs, getDocsFromServer, updateDoc, setDoc } from "firebase/firestore";
import { lancarReceber, idsParaReceber } from "../utils/receber";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { isGestorOuAdm, getDepartamentoEfetivo } from "../constants/departamentos";
import { geocodificar } from "../utils/cep";
import { rotuloStatus } from "../constants/manutencao";
import { colunasCotacao } from "../utils/compararCotacoes";
import RevisaoCotacoes from "../components/RevisaoCotacoes";
import { compararImportacao, valorNumero, STATUS_FINAIS } from "../utils/compararImportacao";
import JSZip from "jszip";
import { lerXlsx } from "../utils/lerXlsx";
import { emModoRobo, avisarRobo, exigirValidacao, protegerStatus, mudancasDeStatus, notificarFiscais, registrarAtualizacao } from "../utils/robo";
import { hojeBrasilia } from "../utils/hojeBrasilia";

const CHAVE_PREF = "afine-import-sf";
const GRUPOS = [
  { tipo: "novo",   titulo: "Novas",                cor: "#10B981" },
  { tipo: "status", titulo: "Mudaram de status",    cor: "#F59E0B" },
  { tipo: "dados",  titulo: "Outros dados mudaram", cor: "#3B82F6" },
  { tipo: "igual",  titulo: "Sem mudança",          cor: "#6B7280" },
];

function podeImportar(userProfile) {
  const dep = getDepartamentoEfetivo(userProfile);
  return ["gestao", "adm", "fiscal", "compras"].includes(dep);
}

// ── Mapeamento de status Salesforce → Afine ───────────────────────────────────
// Remove acentos para comparação robusta
function semAcento(s) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const STATUS_MAP_RAW = {
  // Aberta / Novo
  "new": "ABERTA", "nova": "ABERTA", "novo": "ABERTA",
  "aberta": "ABERTA", "aberto": "ABERTA", "open": "ABERTA",
  // Em andamento
  "in progress": "EM ANDAMENTO", "em andamento": "EM ANDAMENTO", "working": "EM ANDAMENTO",
  "em execucao": "EM ANDAMENTO", "em execução": "EM ANDAMENTO",
  "em analise": "EM ANDAMENTO", "em analise": "EM ANDAMENTO",
  "andamento": "EM ANDAMENTO", "em processo": "EM ANDAMENTO",
  "escalonado": "EM ANDAMENTO", "escalado": "EM ANDAMENTO", "escalated": "EM ANDAMENTO",
  // Em pausa / Aguardando
  "pausado": "PAUSADO", "pausada": "PAUSADO", "on hold": "PAUSADO", "em pausa": "PAUSADO", "paused": "PAUSADO",
  "aguardando": "PAUSADO", "aguardando cliente": "PAUSADO", "waiting": "PAUSADO", "em espera": "PAUSADO",
  "pendencias": "PENDÊNCIAS", "pendencia": "PENDÊNCIAS", "pendente": "PENDÊNCIAS",
  "aguardando validacao": "AGUARDANDO VALIDAÇÃO",
  // Concluída — Salesforce exporta "Concluído" (masc.) ou "Concluída" (fem.)
  "closed": "CONCLUÍDA", "concluida": "CONCLUÍDA", "concluido": "CONCLUÍDA",
  "resolved": "CONCLUÍDA", "resolvido": "CONCLUÍDA", "resolvida": "CONCLUÍDA",
  "implantado": "CONCLUÍDA", "implantada": "CONCLUÍDA",
  "encerrado": "CONCLUÍDA", "encerrada": "CONCLUÍDA",
  "finalizado": "CONCLUÍDA", "finalizada": "CONCLUÍDA",
  "fechado": "CONCLUÍDA", "fechada": "CONCLUÍDA",
  // Cancelada
  "canceled": "CANCELADA", "cancelled": "CANCELADA",
  "cancelada": "CANCELADA", "cancelado": "CANCELADA",
};
// Busca no mapa sem acento para cobrir variações PT-BR
function mapStatus(raw) {
  const s = semAcento(raw);
  return STATUS_MAP_RAW[s] || null;
}

const PRIORIDADE_MAP = {
  "high": "alta", "alta": "alta",
  "medium": "normal", "normal": "normal", "média": "normal", "media": "normal", "médio": "normal", "medio": "normal",
  "low": "baixa", "baixa": "baixa",
  "critical": "CRÍTICA", "crítica": "CRÍTICA", "critica": "CRÍTICA",
};

const STATUS_COR = {
  "ABERTA": "#3B82F6", "EM ANDAMENTO": "#F59E0B",
  "PAUSADO": "#8B5CF6", "PENDÊNCIAS": "#EA580C", "AGUARDANDO VALIDAÇÃO": "#0E7490", "CONCLUÍDA": "#10B981", "CANCELADA": "#6B7280",
};

// ── Parser CSV robusto — suporta campos multi-linha dentro de aspas ───────────
function parseCSV(text) {
  // Remove BOM UTF-8
  const clean = text.replace(/^﻿/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Detecta separador pela primeira linha não-vazia
  const firstNL = clean.indexOf("\n");
  const firstLine = firstNL > -1 ? clean.substring(0, firstNL) : clean;
  const sep = (firstLine.split(";").length > firstLine.split(",").length) ? ";" : ",";

  // Parse completo respeitando campos entre aspas com \n dentro
  const records = [];
  let field = "", fields = [], inQ = false;

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === '"') {
      if (inQ && clean[i + 1] === '"') { field += '"'; i++; }
      else inQ = !inQ;
    } else if (c === sep && !inQ) {
      fields.push(field.trim()); field = "";
    } else if (c === "\n" && !inQ) {
      fields.push(field.trim()); field = "";
      if (fields.some(f => f)) records.push(fields);
      fields = [];
    } else {
      field += c;
    }
  }
  // Última linha
  fields.push(field.trim());
  if (fields.some(f => f)) records.push(fields);

  if (records.length < 2) return { headers: [], rows: [] };

  // Tornar headers únicos: se "Status" aparece 3x → "Status", "Status_2", "Status_3"
  const rawHeaders = records[0].map(h => h.replace(/^"|"$/g, "").trim());
  const headerCount = {};
  const headers = rawHeaders.map(h => {
    if (!headerCount[h]) { headerCount[h] = 1; return h; }
    headerCount[h]++; return `${h}_${headerCount[h]}`;
  });
  const rows = records.slice(1)
    .map(vals => Object.fromEntries(headers.map((h, i) => [h, (vals[i] || "").trim()])))
    .filter(r => Object.values(r).some(v => v));

  return { headers, rows };
}

function normalizarData(val) {
  if (!val) return "";
  const iso = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = val.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return "";
}

// Remove HTML tags de campos como SLA (que vêm com <img .../> do Salesforce)
function limparHTML(val) {
  return (val || "").replace(/<[^>]+>/g, "").replace(/&[a-z]+;/gi, " ").trim();
}

// Parseia endereço completo: "Av. Paulista, 1000, SÃO PAULO, SP 01310-100"
function parsearEndereco(endStr) {
  if (!endStr) return {};
  // Padrão Salesforce: "Logradouro, Numero, CIDADE, UF CEP"
  const m = endStr.match(/^(.+?),\s*(\d+\S*),\s*(.+?),\s*([A-Z]{2})\s+([\d-]+)?$/);
  if (m) return { logradouro: m[1].trim(), numero: m[2].trim(), cidade: m[3].trim(), uf: m[4].trim(), cep: (m[5]||"").trim() };
  // Fallback: só tenta extrair UF e CEP do final
  const ufCep = endStr.match(/,\s*([A-Z]{2})\s+([\d-]{5,})?\s*$/);
  return { logradouro: endStr.replace(/,\s*[A-Z]{2}\s+[\d-]*\s*$/, "").trim(), uf: ufCep?.[1]||"", cep: ufCep?.[2]||"" };
}

function normalizarLinha(row, mapa) {
  const get = campo => {
    const col = mapa[campo];
    return col ? (row[col] || "").trim() : "";
  };

  const sfId = get("salesforceId");
  const statusRaw = get("status").toLowerCase();
  const prioRaw = get("prioridade").toLowerCase();

  // Título: usa Sintoma (campo principal desta planilha), fallback Descrição
  const sintomaRaw = get("sintoma");
  const tituloRaw  = get("titulo");
  const descRaw    = get("descricao");
  const titulo = (sintomaRaw && sintomaRaw !== "-")
    ? sintomaRaw
    : (tituloRaw && tituloRaw !== "-" && tituloRaw !== "–")
      ? tituloRaw
      : descRaw.replace(/\s+/g, " ").substring(0, 80).trim() || "(sem título)";

  // Endereço completo → campos separados
  const enderecoCompleto = get("endereco");
  const endParsed = parsearEndereco(enderecoCompleto);
  const endManual = { logradouro: get("logradouro"), numero: get("numero"), cidade: get("cidade"), uf: get("uf"), cep: get("cep"), bairro: get("bairro") };

  return {
    salesforceId: sfId,
    titulo,
    cliente: get("cliente"),
    // Endereço: prioriza campos manuais, fallback para parse do campo Endereço completo
    logradouro: endManual.logradouro || endParsed.logradouro || "",
    endereco:   endManual.logradouro || endParsed.logradouro || enderecoCompleto,
    numero:     endManual.numero     || endParsed.numero     || "",
    cidade:     endManual.cidade     || endParsed.cidade     || "",
    uf:         endManual.uf         || endParsed.uf         || "",
    cep:        endManual.cep        || endParsed.cep        || "",
    bairro:     endManual.bairro     || "",
    enderecoCompleto,
    status: mapStatus(statusRaw) || "ABERTA",
    statusLido: mapStatus(statusRaw),
    prioridadeLida: PRIORIDADE_MAP[prioRaw] || null,
    prioridade: PRIORIDADE_MAP[prioRaw] || "normal",
    sintoma: sintomaRaw || get("tipoServico"),
    tipoServico: get("tipoServico") || sintomaRaw,
    descricao: descRaw,
    descExtra: descRaw,
    dataPrevista: normalizarData(get("dataPrevista")),
    dataCriacao: normalizarData(get("dataCriacao")),
    dataLimiteAtendimento: normalizarData(get("dataLimiteAtendimento")),
    // "Criado por" do Salesforce NÃO é o gestor Afine — equipe preenche no sistema
    responsavelNome: "",
    criadoPorSalesforce: get("criadoPorSalesforce") || get("responsavelNome"),
    statusAprovacao: get("statusAprovacao"),
    valorOrcamento: valorNumero(get("valorOrcamento")),
    cpcAtendido: get("cpcAtendido"),
    cpaAtendido: get("cpaAtendido"),
    // SLA: limpa HTML que o Salesforce injeta ("<img .../> 18/05/2026" → "18/05/2026")
    slaAtendimento: limparHTML(get("slaAtendimento")),
    slaConclusao:   limparHTML(get("slaConclusao")),
    numeroCaso: sfId,
    numeroOT: sfId,
  };
}

// ── Mapa padrão: campos Afine → nome de coluna do CSV ─────────────────────────
const CAMPOS = [
  { key: "salesforceId",        label: "ID / Número do Caso (OT) *",  obrigatorio: true },
  { key: "titulo",              label: "Título / Assunto *",           obrigatorio: true },
  { key: "cliente",             label: "Cliente / Conta",              obrigatorio: false },
  { key: "status",              label: "Status",                       obrigatorio: false },
  { key: "prioridade",          label: "Prioridade",                   obrigatorio: false },
  { key: "cidade",              label: "Cidade",                       obrigatorio: false },
  { key: "uf",                  label: "UF / Estado",                  obrigatorio: false },
  { key: "endereco",            label: "Endereço (logradouro)",        obrigatorio: false },
  { key: "numero",              label: "Número",                       obrigatorio: false },
  { key: "cep",                 label: "CEP",                          obrigatorio: false },
  { key: "bairro",              label: "Bairro",                       obrigatorio: false },
  { key: "sintoma",             label: "Sintoma",                      obrigatorio: false },
  { key: "tipoServico",         label: "Tipo de Serviço",              obrigatorio: false },
  { key: "descricao",           label: "Descrição",                    obrigatorio: false },
  { key: "dataCriacao",         label: "Data de Criação",              obrigatorio: false },
  { key: "dataLimiteAtendimento",label: "Data Limite 1º Atendimento",  obrigatorio: false },
  { key: "dataPrevista",        label: "Data Limite Conclusão",        obrigatorio: false },
  { key: "responsavelNome",     label: "Responsável",                  obrigatorio: false },
  { key: "slaAtendimento",      label: "SLA de Atendimento",           obrigatorio: false },
  { key: "slaConclusao",        label: "SLA de Conclusão",             obrigatorio: false },
  { key: "statusAprovacao",     label: "Status do Processo de Aprovação", obrigatorio: false },
  { key: "valorOrcamento",      label: "Valor orçado",                 obrigatorio: false },
  { key: "criadoPorSalesforce", label: "Criado por: Nome completo",    obrigatorio: false },
  { key: "cpcAtendido",         label: "CPC Atendido",                 obrigatorio: false },
  { key: "cpaAtendido",         label: "CPA Atendido",                 obrigatorio: false },
];

// ── Sugestão automática de mapeamento por nome de coluna ──────────────────────
// Sugestões em ordem de prioridade — mais específico primeiro
// IMPORTANTE: não usar termos genéricos que aparecem dentro de outras palavras (ex: "id" dentro de "prioridade")
const SUGESTOES = {
  // "Número da ordem de trabalho" é a OT/caso do Salesforce
  salesforceId:          ["número da ordem de trabalho", "numero da ordem de trabalho", "número do caso", "numero do caso", "case number", "case_number", "casenumber", "sf_id", "salesforce_id"],
  titulo:                ["assunto", "subject", "case subject", "titulo", "título", "summary"],
  // "Conta: Nome da conta" é o cliente
  cliente:               ["conta: nome da conta", "nome da conta", "account name", "account_name", "cliente", "client", "empresa", "conta"],
  status:                ["status", "case_status", "case status"],
  prioridade:            ["prioridade", "priority", "severidade", "severity"],
  cidade:                ["cidade de cobrança", "cidade de cobranca", "cidade", "city", "municipio", "município"],
  uf:                    ["estado/província de cobrança", "uf", "estado_uf", "state"],
  endereco:              ["endereço", "endereco", "logradouro", "billing street", "rua", "address"],
  numero:                ["número", "numero", "num", "nr", "nº"],
  cep:                   ["cep", "zip", "postal_code", "postal code"],
  bairro:                ["bairro", "district", "neighborhood"],
  sintoma:               ["sintoma", "symptom"],
  tipoServico:           ["tipo de serviço", "tipo de servico", "tipo", "type", "service type"],
  descricao:             ["descrição", "descricao", "description", "detalhes", "details"],
  dataCriacao:           ["data de criação", "data de criacao", "data/hora de abertura", "created_date", "createdate"],
  dataLimiteAtendimento: ["data limite 1° atendimento", "data limite 1º atendimento", "data limite 1o atendimento", "data limite atendimento", "first response due date"],
  dataPrevista:          ["data limite conclusão", "data limite conclusao", "close_date", "due_date", "data_prevista", "prazo"],
  responsavelNome:       ["criado por: nome completo", "proprietário do caso", "proprietario do caso", "owner_name", "responsável", "responsavel"],
  slaAtendimento:        ["sla de atendimento", "sla atendimento", "sla_atendimento"],
  slaConclusao:          ["sla de conclusão", "sla de conclusao", "sla conclusao", "sla_conclusao"],
  statusAprovacao:       ["status do processo de aprovação", "status do processo de aprovacao", "approval status"],
  valorOrcamento:        ["total geral", "valor orçado", "valor do orçamento", "preço total"],
  criadoPorSalesforce:   ["criado por: nome completo", "criado por", "created by", "owner name"],
  cpcAtendido:           ["cpc atendido", "# cpc atendido", "cpc"],
  cpaAtendido:           ["cpa atendido", "# cpa atendido", "cpa"],
};

function sugerirMapa(headers) {
  const mapa = {};
  const usadas = new Set(); // evita atribuir a mesma coluna a dois campos

  CAMPOS.forEach(({ key }) => {
    const sugs = SUGESTOES[key] || [];

    // 1ª passagem: match exato (mais seguro)
    let encontrado = headers.find(h =>
      !usadas.has(h) && sugs.some(s => h.toLowerCase().trim() === s.toLowerCase())
    );

    // 2ª passagem: a sugestão começa com o cabeçalho (ex: "Data limite conclusão" começa com "data limite")
    if (!encontrado) {
      encontrado = headers.find(h =>
        !usadas.has(h) && sugs.some(s => h.toLowerCase().trim().startsWith(s.toLowerCase()))
      );
    }

    // 3ª passagem: o cabeçalho contém a sugestão completa (apenas para sugestões com 3+ palavras)
    if (!encontrado) {
      encontrado = headers.find(h =>
        !usadas.has(h) && sugs.some(s => s.split(" ").length >= 2 && h.toLowerCase().includes(s.toLowerCase()))
      );
    }

    mapa[key] = encontrado || "";
    if (encontrado) usadas.add(encontrado);
  });

  // Se título não foi mapeado, usa a mesma coluna do sintoma (CSV sem campo Assunto)
  if (!mapa["titulo"] && mapa["sintoma"]) {
    mapa["titulo"] = mapa["sintoma"];
  }

  return mapa;
}

// ── Componente principal ───────────────────────────────────────────────────────
const marcosDaImportacao = (atual, mudancas) => {
  const marcos = carimbar("manutencoes", atual, { ...atual, ...mudancas }, new Date().toISOString());
  return Object.keys(marcos).length ? { marcos } : {};
};

export default function ImportacaoSalesforce() {
  const { userProfile } = useAuth();
  const fileRef = useRef(null);

  const [etapa, setEtapa]       = useState("upload");   // upload | mapeamento | preview | importando | resultado
  const [headers, setHeaders]   = useState([]);
  const [rows, setRows]         = useState([]);
  const [mapa, setMapa]         = useState({});
  const [analise, setAnalise]   = useState(null); // { itens, ignoradas }
  const [grupo, setGrupo]       = useState("novo");
  const [reabrir, setReabrir]   = useState(false);
  const [analisando, setAnalisando] = useState(false);
  const [cotacoes, setCotacoes] = useState(null); // { linhas, colunas }
  const [verCotacoes, setVerCotacoes] = useState(false); // false enquanto revisa as OTs
  const [resultado, setResultado] = useState(null);
  const [erro, setErro]         = useState("");
  const [geo, setGeo]           = useState(null); // { total, feito, erros } — progresso geocodificação
  const [clientes, setClientes] = useState([]);
  const [clienteSel, setClienteSel] = useState(""); // id do cliente selecionado
  const [novoClienteNome, setNovoClienteNome] = useState("");

  useEffect(() => {
    getDocs(collection(db, "clientes")).then(snap => {
      setClientes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
  }, []);

  // ── Modo automático (AFINE Robô): confirma sozinho ──
  const auto = emModoRobo();
  const jaConfirmou = useRef(false);
  useEffect(() => {
    if (!auto || jaConfirmou.current) return;
    if (erro) return avisarRobo({ erro });
    if (etapa === "mapeamento") return avisarRobo({ erro: "Faça uma importação manual nesta janela para gravar as colunas e o cliente." });
    // só confirma com o cliente já carregado, senão as agências dele seriam apagadas
    if (etapa === "preview" && analise && clientes.some(c => c.id === clienteSel)) {
      jaConfirmou.current = true;
      confirmarImportacao();
    }
  });
  useEffect(() => {
    if (!auto || etapa !== "resultado" || !resultado) return;
    if (cotacoes) setVerCotacoes(true);
    else { registrarAtualizacao(resultado); avisarRobo({ ok: true, ...resultado }); }
  // eslint-disable-next-line
  }, [etapa, resultado]);

  if (!podeImportar(userProfile)) {
    return <div className="empty-state"><p>Acesso restrito a gestão, adm, fiscal e compras.</p></div>;
  }

  // ── Etapa 1: Upload do arquivo ───────────────────────────────────────────────
  // UTF-8 quando há BOM; senão windows-1252
  async function lerCsv(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4B) return lerXlsx(bytes, JSZip); // Excel
    const utf8 = bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
    return parseCSV(new TextDecoder(utf8 ? "utf-8" : "windows-1252").decode(bytes));
  }

  async function handleArquivo(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setErro("");
    let lidos;
    try {
      lidos = await Promise.all(files.map(lerCsv));
    } catch (err) {
      setErro("Não foi possível ler o arquivo: " + err.message);
      return;
    }
    if (lidos.some(a => !a.headers.length || !a.rows.length)) {
      setErro("Arquivo inválido: nenhuma linha encontrada.");
      return;
    }
    const deCotacao = lidos.filter(a => colunasCotacao(a.headers));
    const deOt = lidos.filter(a => !colunasCotacao(a.headers));
    if (deCotacao.length > 1 || deOt.length > 1) {
      setErro("Selecione no máximo um arquivo de ordens de trabalho e um de cotações.");
      return;
    }
    if (deCotacao.length) {
      setCotacoes({ linhas: deCotacao[0].rows, colunas: colunasCotacao(deCotacao[0].headers) });
      setVerCotacoes(!deOt.length);
    } else {
      setCotacoes(null);
    }
    if (!deOt.length) return;

    const { headers: hs, rows: rs } = deOt[0];
    setHeaders(hs);
    setRows(rs);
    let pref = null;
    try { pref = JSON.parse(localStorage.getItem(CHAVE_PREF)); } catch {}
    const mapaSalvo = pref?.mapa?.salesforceId && Object.values(pref.mapa).every(c => !c || hs.includes(c));
    if (mapaSalvo && pref.clienteSel) {
      const salvo = { ...pref.mapa, valorOrcamento: pref.mapa.valorOrcamento || sugerirMapa(hs).valorOrcamento };
      setMapa(salvo);
      setClienteSel(pref.clienteSel);
      analisar(rs, salvo);
    } else {
      setMapa(sugerirMapa(hs));
      setEtapa("mapeamento");
    }
  }

  // ── Etapa 2: Mapeamento ──────────────────────────────────────────────────────
  function avancarParaPreview() {
    if (!mapa.salesforceId || !mapa.titulo) {
      setErro("Mapeie pelo menos: ID do Caso e Título.");
      return;
    }
    if (!clienteSel && !novoClienteNome.trim()) {
      setErro("Selecione ou informe o nome do cliente (banco/empresa).");
      return;
    }
    analisar(rows, mapa);
  }

  async function analisar(linhas, mapaUsado) {
    setErro("");
    setAnalisando(true);
    try {
      const snap = await getDocsFromServer(collection(db, "manutencoes"));
      const res = compararImportacao(
        linhas.map(r => normalizarLinha(r, mapaUsado)),
        snap.docs.map(d => ({ ...d.data(), id: d.id }))
      );
      const validar = exigirValidacao(res);
      setAnalise(emModoRobo() ? protegerStatus(validar) : validar);
      setGrupo(GRUPOS.find(g => res.itens.some(i => i.tipo === g.tipo))?.tipo || "novo");
      setReabrir(false);
      setEtapa("preview");
    } catch (err) {
      setErro("Erro ao comparar com o sistema: " + err.message);
      setEtapa("mapeamento");
    } finally {
      setAnalisando(false);
    }
  }

  // O que será gravado: tudo menos "sem mudança"; reabertura só se autorizada
  function paraGravar() {
    return (analise?.itens || []).map(i => {
      if (!i.reabre || reabrir) return i;
      const { status, ...mudancas } = i.mudancas;
      return { ...i, mudancas };
    }).filter(i => i.tipo !== "igual" && Object.keys(i.mudancas).length > 0);
  }

  // ── Etapa 3: Preview e confirmação ──────────────────────────────────────────
  async function confirmarImportacao() {
    setEtapa("importando");
    try {
      const agora = Timestamp.now();
      const validos = analise.itens.map(i => i.dados);
      const gravar = paraGravar();

      // ── 1. Upsert cliente selecionado + agências ─────────────────────────────
      // Coleta agências únicas do CSV (campo "cliente" = "Nome da conta" = nome da agência)
      const agenciasMap = {}; // nome → { nome, agenciaFilial, cidade, endereco }
      validos.forEach(d => {
        const nome = (d.cliente || "").trim();
        if (!nome || agenciasMap[nome]) return;
        const match = nome.match(/^(\d+)\s*[-–]\s*(.+)$/);
        // Separa "Av. Giovanni Gronchi, 2911" em logradouro + número
        const enderecoRaw = d.endereco || "";
        const splitEnd = enderecoRaw.match(/^(.+?),\s*(\d+\S*)$/);
        const logradouro = splitEnd ? splitEnd[1].trim() : enderecoRaw;
        const numEnd = splitEnd ? splitEnd[2].trim() : (d.numero || "");

        agenciasMap[nome] = {
          nome,
          agenciaFilial: match ? match[1] : "",
          cidade: d.cidade || "",
          uf: d.uf || "",
          endereco: logradouro,
          numero: numEnd,
          cep: d.cep || "",
          bairro: d.bairro || "",
        };
      });

      // Resolve cliente: selecionado existente ou cria novo
      let clienteId = null;
      let clienteNomeStr = "";
      let agenciasExistentes = [];

      if (clienteSel) {
        // Usa cliente existente
        const cli = clientes.find(c => c.id === clienteSel);
        clienteId = clienteSel;
        clienteNomeStr = cli?.razaoSocial || cli?.nome || "";
        agenciasExistentes = cli?.agencias || [];
      } else {
        // Cria novo cliente com o nome digitado
        clienteNomeStr = novoClienteNome.trim();
        const refCliente = doc(collection(db, "clientes"));
        clienteId = refCliente.id;
        await setDoc(refCliente, {
          razaoSocial: clienteNomeStr, nome: clienteNomeStr, segmento: "Bancário", status: "ATIVO",
          agencias: [], createdAt: agora, updatedAt: agora,
        });
      }

      // Mescla agências novas nas existentes
      const agenciasExistentesNomes = new Set(agenciasExistentes.map(a => a.nome));
      const novasAgencias = Object.values(agenciasMap).filter(a => !agenciasExistentesNomes.has(a.nome));
      const todasAgencias = [
        ...agenciasExistentes,
        ...novasAgencias.map(a => ({ id: `ag_${a.agenciaFilial || a.nome.replace(/\W/g, "_")}`, ...a })),
      ];

      // Mapeia nome da agência → id para usar nas manutenções
      const agenciaNomeParaId = {};
      todasAgencias.forEach(a => { agenciaNomeParaId[a.nome] = a.id; });

      // Atualiza/cria o documento do cliente com todas as agências (garante razaoSocial e nome)
      await updateDoc(doc(db, "clientes", clienteId), { razaoSocial: clienteNomeStr, nome: clienteNomeStr, agencias: todasAgencias, updatedAt: agora });

      // ── 2. Grava só o que é novo ou mudou ────────────────────────────────────
      const LOTE = 450;
      for (let i = 0; i < gravar.length; i += LOTE) {
        const batch = writeBatch(db);
        gravar.slice(i, i + LOTE).forEach(({ tipo, id, dados, atual, mudancas }) => {
          const agenciaNome = (dados.cliente || "").trim();
          const vinculo = { agenciaId: agenciaNomeParaId[agenciaNome] || "", agenciaNome };
          batch.set(doc(db, "manutencoes", id), tipo === "novo"
            ? {
                ...dados, ...vinculo, clienteId, clienteNome: clienteNomeStr,
                dataAbertura: dados.dataCriacao || new Date().toLocaleDateString("sv-SE"),
                origem: "salesforce", createdAt: agora, updatedAt: agora, importadoEm: agora,
              }
            : {
                ...mudancas,
                ...((mudancas.statusSalesforce || mudancas.status) === "CONCLUÍDA" && !atual.dataConclusao ? { dataConclusao: hojeBrasilia() } : {}),
                ...("cliente" in mudancas ? vinculo : {}),
                ...(atual.clienteId ? {} : { clienteId, clienteNome: clienteNomeStr }),
                ...marcosDaImportacao(atual, mudancas),
                updatedAt: agora, importadoEm: agora,
              }, { merge: true });
        });
        await batch.commit();
      }

      try { localStorage.setItem(CHAVE_PREF, JSON.stringify({ mapa, clienteSel: clienteId })); } catch {}

      await lancarReceber(...idsParaReceber(gravar.filter(i => i.atual).map(i => ({ id: i.id, dados: i.mudancas }))))
        .catch(e => console.error("Contas a receber:", e));
      await notificarFiscais(mudancasDeStatus(gravar)).catch(e => console.error("Aviso aos fiscais:", e));

      const criadas = gravar.filter(i => i.tipo === "novo").length;
      setResultado({ criadas, atualizadas: gravar.length - criadas, total: validos.length, agencias: novasAgencias.length, cliente: clienteNomeStr });
      setEtapa("resultado");

      // ── 3. Geocodificação em background (só sem coordenada ou endereço novo) ──
      const paraGeocodificar = analise.itens.filter(i =>
        (i.dados.logradouro || i.dados.cidade) && !STATUS_FINAIS.includes(i.dados.status)
        && (i.enderecoMudou || !i.atual?.lat)
      );
      if (paraGeocodificar.length > 0) {
        setGeo({ total: paraGeocodificar.length, feito: 0, erros: 0 });
        (async () => {
          let feito = 0, erros = 0;
          for (const { id, dados } of paraGeocodificar) {
            try {
              const coords = await geocodificar(dados.logradouro, dados.numero, dados.bairro, dados.cidade, dados.uf);
              if (coords) await updateDoc(doc(db, "manutencoes", id), { lat: coords.lat, lng: coords.lng });
              else erros++;
            } catch { erros++; }
            feito++;
            setGeo({ total: paraGeocodificar.length, feito, erros });
            await new Promise(r => setTimeout(r, 400)); // respeita rate limit Nominatim
          }
        })();
      }
    } catch (err) {
      setErro("Erro ao importar: " + err.message);
      if (emModoRobo()) avisarRobo({ erro: err.message });
      setEtapa("preview");
    }
  }

  function reiniciar() {
    setCotacoes(null); setVerCotacoes(false);
    setEtapa("upload");
    setHeaders([]); setRows([]); setMapa({}); setAnalise(null); setGeo(null); setResultado(null); setErro(""); setClienteSel(""); setNovoClienteNome("");
    if (fileRef.current) fileRef.current.value = "";
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  if (cotacoes && verCotacoes) {
    return (
      <div>
        <div className="panel-header"><div className="panel-title"><span className="emo">🔄</span> Importação Salesforce · Cotações</div></div>
        <RevisaoCotacoes linhas={cotacoes.linhas} colunas={cotacoes.colunas} onSair={reiniciar}
          auto={auto} onFim={r => { if (!r.erro) registrarAtualizacao(resultado || {}); avisarRobo({ ...(resultado || {}), ...r }); }} />
      </div>
    );
  }

  return (
    <div>
      <div className="panel-header">
        <div>
          <div className="panel-title"><span className="emo">🔄</span> Importação Salesforce</div>
          <div style={{ fontSize: 12, color: "var(--cinza-med)" }}>
            Importe demandas do Salesforce via CSV — cria novas e atualiza existentes pelo ID do caso
          </div>
        </div>
      </div>

      {/* Barra de progresso */}
      <div style={{ display: "flex", gap: 0, marginBottom: 28, borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)" }}>
        {[
          { key: "upload",      label: "1. Arquivo" },
          { key: "mapeamento",  label: "2. Colunas" },
          { key: "preview",     label: "3. Revisão" },
          { key: "resultado",   label: "4. Resultado" },
        ].map(({ key, label }) => {
          const ativas = ["upload","mapeamento","preview","importando","resultado"];
          const idx = ativas.indexOf(etapa === "importando" ? "preview" : etapa);
          const meuIdx = ativas.indexOf(key);
          const ativo = etapa === key || (etapa === "importando" && key === "preview");
          const feito = meuIdx < idx;
          return (
            <div className={ativo?"sel-on":""} key={key} style={{
              flex: 1, padding: "10px 0", textAlign: "center", fontSize: 12, fontWeight: ativo ? 700 : 400,
              background: ativo ? "var(--afine-yellow)" : feito ? "#d1fae5" : "var(--cinza-lt)",
              color: ativo ? "var(--afine-black)" : feito ? "#065f46" : "var(--cinza-med)",
              borderRight: "1px solid var(--border)",
            }}>
              {feito ? "✓ " : ""}{label}
            </div>
          );
        })}
      </div>

      {erro && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 14px", marginBottom: 16, color: "#dc2626", fontSize: 13 }}>
          ⚠️ {erro}
        </div>
      )}

      {/* ── Etapa 1: Upload ── */}
      {etapa === "upload" && (
        <div style={{ maxWidth: 480 }}>
          <div style={{ background: "var(--cinza-lt)", borderRadius: 12, border: "2px dashed var(--border)", padding: "36px 24px", textAlign: "center", marginBottom: 20 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📁</div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Selecione os arquivos do Salesforce (CSV ou Excel)</div>
            <div style={{ fontSize: 12, color: "var(--cinza-med)", marginBottom: 16 }}>
              Ordens de trabalho e cotações: selecione os dois juntos (Ctrl + clique) ou apenas um
            </div>
            <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx" multiple onChange={handleArquivo}
              style={{ display: "none" }} id="sf-csv-input" />
            <label htmlFor="sf-csv-input" className="btn btn-primary" style={{ cursor: "pointer" }}>
              Escolher arquivos CSV
            </label>
          </div>

          <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "12px 16px", fontSize: 12 }}>
            <strong>Como exportar do Salesforce:</strong>
            <ol style={{ margin: "8px 0 0 16px", lineHeight: 1.8 }}>
              <li>Acesse <strong>Relatórios</strong> no Salesforce</li>
              <li>Abra o relatório de demandas/casos de manutenção</li>
              <li>Clique em <strong>Exportar → Formato: CSV</strong></li>
              <li>Faça o upload do arquivo exportado aqui</li>
            </ol>
          </div>
        </div>
      )}

      {/* ── Etapa 2: Mapeamento de colunas ── */}
      {etapa === "mapeamento" && (
        <div>
          <div style={{ marginBottom: 16, fontSize: 13, color: "var(--cinza-med)" }}>
            Arquivo lido: <strong>{rows.length} registros</strong>. Mapeie as colunas do CSV para os campos do sistema.
            Os campos com <span style={{ color: "#dc2626" }}>*</span> são obrigatórios.
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
            {CAMPOS.map(({ key, label, obrigatorio }) => (
              <div key={key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: obrigatorio ? "#1a1a1a" : "var(--cinza-med)" }}>
                  {label} {obrigatorio && <span style={{ color: "#dc2626" }}>*</span>}
                </label>
                <select
                  value={mapa[key] || ""}
                  onChange={e => setMapa(m => ({ ...m, [key]: e.target.value }))}
                  style={{ fontSize: 12, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--branco)" }}
                >
                  <option value="">— não mapear —</option>
                  {headers.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            ))}
          </div>

          {/* Preview das primeiras 3 linhas */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Prévia (3 primeiras linhas):</div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", fontSize: 11, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "var(--cinza-lt)" }}>
                    {headers.map(h => <th key={h} style={{ padding: "6px 8px", textAlign: "left", borderBottom: "1px solid var(--border)" }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 3).map((r, i) => (
                    <tr key={i}>
                      {headers.map(h => <td key={h} style={{ padding: "5px 8px", borderBottom: "1px solid var(--border)", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r[h]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Seleção de cliente ── */}
          <div style={{ marginTop: 20, padding: "16px", background: "var(--cinza-lt)", borderRadius: 10, border: "1px solid var(--border)" }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10 }}><span className="emo">🏢</span> Cliente responsável pelas demandas</div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <select
                value={clienteSel}
                onChange={e => { setClienteSel(e.target.value); setNovoClienteNome(""); }}
                style={{ flex: 1, minWidth: 200, padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 13 }}
              >
                <option value="">— Novo cliente —</option>
                {clientes.map(c => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
              </select>
              {!clienteSel && (
                <input
                  value={novoClienteNome}
                  onChange={e => setNovoClienteNome(e.target.value)}
                  placeholder="Nome do novo cliente (ex: ITAÚ)"
                  style={{ flex: 1, minWidth: 200, padding: "7px 10px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 13 }}
                />
              )}
            </div>
            <div style={{ fontSize: 11, color: "var(--cinza-med)", marginTop: 6 }}>
              As agências serão criadas automaticamente dentro deste cliente.
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button className="btn" onClick={reiniciar}>← Voltar</button>
            <button className="btn btn-primary" onClick={avancarParaPreview}>Avançar → Revisar</button>
          </div>
        </div>
      )}

      {analisando && (
        <div style={{ textAlign: "center", padding: "12px 0", fontSize: 13 }}>Comparando com o sistema…</div>
      )}

      {/* ── Etapa 3: Revisão ── */}
      {etapa === "preview" && analise && (() => {
        const lista = analise.itens.filter(i => i.tipo === grupo);
        const reaberturas = analise.itens.filter(i => i.reabre).length;
        const total = paraGravar().length;
        const celula = { padding: "5px 10px", borderBottom: "1px solid var(--border)" };
        return (
          <div>
            <div style={{ fontSize: 12, color: "var(--cinza-med)", marginBottom: 10 }}>
              Cliente: <strong>{clientes.find(c => c.id === clienteSel)?.nome || novoClienteNome}</strong>
              {analise.ignoradas > 0 && ` · ${analise.ignoradas} linha(s) sem número de OT válido serão ignoradas`}
            </div>

            <div className="kpi-row">
              {GRUPOS.map(g => (
                <div key={g.tipo} className="kpi-card" onClick={() => setGrupo(g.tipo)}
                  style={{ borderLeftColor: g.cor, cursor: "pointer", boxShadow: grupo === g.tipo ? `0 0 0 2px ${g.cor}` : "none" }}>
                  <div className="kpi-label">{g.titulo}</div>
                  <div className="kpi-value">{analise.itens.filter(i => i.tipo === g.tipo).length}</div>
                </div>
              ))}
            </div>

            {reaberturas > 0 && (
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 12, cursor: "pointer" }}>
                <input type="checkbox" checked={reabrir} onChange={e => setReabrir(e.target.checked)} style={{ width: 15, height: 15 }} />
                <span><strong>{reaberturas} demanda(s)</strong> estão concluídas ou canceladas no sistema, mas abertas no Salesforce. Marque para reabrir; desmarcado, o status do sistema é mantido.</span>
              </label>
            )}

            <div style={{ overflowX: "auto", marginBottom: 20 }}>
              <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["OT", "Título", "Agência", "Status", "Campos alterados"].map(h => (
                      <th key={h} style={{ padding: "7px 10px", textAlign: "left", borderBottom: "1px solid var(--border)" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lista.slice(0, 100).map(i => (
                    <tr key={i.id}>
                      <td style={{ ...celula, fontFamily: "monospace", fontSize: 11 }}>{i.dados.salesforceId}</td>
                      <td style={{ ...celula, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.dados.titulo}</td>
                      <td style={celula}>{i.dados.cliente}</td>
                      <td style={{ ...celula, whiteSpace: "nowrap" }}>
                        {i.tipo === "status" && <span style={{ color: "var(--cinza-med)" }}>{rotuloStatus(i.atual.status)} → </span>}
                        {(() => {
                          const st = i.tipo === "novo" || i.tipo === "status" ? i.dados.status : i.atual.status;
                          return <span style={{ color: STATUS_COR[st], fontWeight: 600 }}>{rotuloStatus(st)}</span>;
                        })()}
                      </td>
                      <td style={{ ...celula, fontSize: 11 }}>
                        {i.tipo === "novo" || i.tipo === "igual" ? "–" : Object.keys(i.mudancas).filter(c => c !== "status").map(c => c === "valorServico" ? "Valor do serviço" : CAMPOS.find(x => x.key === c)?.label.replace(" *", "") || c).join(", ") || "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {lista.length === 0 && <div style={{ textAlign: "center", padding: 16, fontSize: 12, color: "var(--cinza-med)" }}>Nenhuma demanda neste grupo</div>}
              {lista.length > 100 && <div style={{ textAlign: "center", padding: 8, fontSize: 12, color: "var(--cinza-med)" }}>… e mais {lista.length - 100}</div>}
            </div>

            {cotacoes && (
              <div style={{ fontSize: 12, marginBottom: 10 }}><span className="emo">📎</span> O arquivo de cotações será revisado em seguida.</div>
            )}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn" onClick={reiniciar}>Cancelar</button>
              {cotacoes && <button className="btn" onClick={() => setVerCotacoes(true)}>Pular para cotações</button>}
              <button className="btn" onClick={() => setEtapa("mapeamento")}>Ajustar colunas / cliente</button>
              <button className="btn btn-primary" onClick={confirmarImportacao} disabled={total === 0}>
                {total === 0 ? "Nada a gravar" : `Confirmar e gravar ${total} demanda(s)`}
              </button>
            </div>
          </div>
        );
      })()}

      {/* ── Importando ── */}
      {etapa === "importando" && (
        <div style={{ textAlign: "center", padding: "48px 0" }}>
          <div className="spinner" style={{ margin: "0 auto 16px" }} />
          <div style={{ fontWeight: 600 }}>Importando dados do Salesforce…</div>
          <div style={{ fontSize: 12, color: "var(--cinza-med)", marginTop: 6 }}>Aguarde, pode levar alguns segundos</div>
        </div>
      )}

      {/* ── Resultado ── */}
      {etapa === "resultado" && resultado && (
        <div>
          {/* Barra de progresso de geocodificação */}
          {geo && (
            <div style={{ marginBottom: 20, background: geo.feito < geo.total ? "#fffbea" : "#ecfdf5", border: `1px solid ${geo.feito < geo.total ? "#f0e090" : "#a7f3d0"}`, borderRadius: 8, padding: "12px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 13, color: geo.feito < geo.total ? "#7A5400" : "#2D6A1F" }}>
                  {geo.feito < geo.total ? "📍 Geocodificando endereços em background..." : "✅ Geocodificação concluída"}
                </span>
                <span style={{ fontSize: 12, color: "#7A7A7A" }}>{geo.feito} / {geo.total}</span>
              </div>
              <div style={{ background: "#e5e7eb", borderRadius: 4, height: 8, overflow: "hidden" }}>
                <div style={{ height: "100%", borderRadius: 4, background: geo.feito < geo.total ? "#C9A200" : "#2D6A1F", width: `${(geo.feito / geo.total) * 100}%`, transition: "width .4s" }}/>
              </div>
              {geo.erros > 0 && <div style={{ fontSize: 11, color: "#7A7A7A", marginTop: 4 }}>{geo.erros} endereço(s) não localizado(s) no mapa</div>}
              {geo.feito < geo.total && <div style={{ fontSize: 11, color: "#7A5400", marginTop: 4 }}>Sugestões de demandas próximas disponíveis ao término</div>}
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 24 }}>
            <div className="metric" style={{ background: "#ecfdf5" }}>
              <div className="metric-label">Demandas criadas</div>
              <div className="metric-value green">{resultado.criadas}</div>
            </div>
            <div className="metric" style={{ background: "#eff6ff" }}>
              <div className="metric-label">Atualizadas</div>
              <div className="metric-value" style={{ color: "#3B82F6" }}>{resultado.atualizadas}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Total processado</div>
              <div className="metric-value">{resultado.total}</div>
            </div>
            <div className="metric" style={{ background: "#fdf4ff" }}>
              <div className="metric-label">Agências criadas</div>
              <div className="metric-value" style={{ color: "#7c3aed" }}>{resultado.agencias ?? 0}</div>
            </div>
          </div>

          <div style={{ background: "#ecfdf5", border: "1px solid #6ee7b7", borderRadius: 8, padding: "14px 16px", marginBottom: 20, fontSize: 13 }}>
            <span className="emo">✅</span> Importação concluída! Demandas disponíveis em <strong>Manutenção</strong> e agências cadastradas em <strong>Clientes → {resultado.cliente}</strong>.
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            {cotacoes
              ? <button className="btn btn-primary" onClick={() => setVerCotacoes(true)}>Continuar → Cotações</button>
              : <button className="btn btn-primary" onClick={reiniciar}>+ Nova importação</button>}
          </div>
        </div>
      )}

      {/* ── Rodapé informativo (configuração SendGrid) ── */}
      {etapa === "upload" && (
        <div style={{ marginTop: 32, padding: "16px", background: "var(--cinza-lt)", borderRadius: 10, fontSize: 12 }}>
          <strong><span className="emo">🤖</span> Automatizar às 08:00 (via SendGrid)</strong>
          <p style={{ margin: "8px 0 0", color: "var(--cinza-med)", lineHeight: 1.7 }}>
            Para receber o CSV automaticamente por e-mail, configure o SendGrid Inbound Parse apontando para a Cloud Function
            <code style={{ background: "#e5e7eb", padding: "1px 4px", borderRadius: 3 }}> importarSalesforceCsv</code>.
            Instrução completa: peça ao administrador do sistema para configurar.
          </p>
        </div>
      )}
    </div>
  );
}
