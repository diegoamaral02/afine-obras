// functions/index.js — Node 22 runtime
const { onDocumentCreated }    = require("firebase-functions/v2/firestore");
const { onRequest }            = require("firebase-functions/v2/https");
const { defineSecret }         = require("firebase-functions/params");
const { initializeApp }        = require("firebase-admin/app");
const { getMessaging }         = require("firebase-admin/messaging");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");

initializeApp();
const db  = getFirestore();
const fcm = getMessaging();

// ── Chave secreta para autenticar chamadas do SendGrid/e-mail ──────────────────
const SF_IMPORT_KEY = defineSecret("SF_IMPORT_KEY");

// ── Mapeamento de status Salesforce → Afine ───────────────────────────────────
const STATUS_MAP = {
  "new": "ABERTA", "nova": "ABERTA", "aberta": "ABERTA", "open": "ABERTA",
  "in progress": "EM ANDAMENTO", "em andamento": "EM ANDAMENTO", "working": "EM ANDAMENTO",
  "em execução": "EM ANDAMENTO", "em execucao": "EM ANDAMENTO", "em análise": "EM ANDAMENTO",
  "on hold": "EM PAUSA", "em pausa": "EM PAUSA", "paused": "EM PAUSA", "aguardando": "EM PAUSA",
  "closed": "CONCLUÍDA", "concluída": "CONCLUÍDA", "concluido": "CONCLUÍDA",
  "resolved": "CONCLUÍDA", "implantado": "CONCLUÍDA", "implantada": "CONCLUÍDA",
  "encerrado": "CONCLUÍDA", "encerrada": "CONCLUÍDA", "finalizado": "CONCLUÍDA",
  "canceled": "CANCELADA", "cancelled": "CANCELADA", "cancelada": "CANCELADA", "cancelado": "CANCELADA",
};

const PRIORIDADE_MAP = {
  "high":     "alta",
  "alta":     "alta",
  "medium":   "normal",
  "normal":   "normal",
  "média":    "normal",
  "media":    "normal",
  "low":      "baixa",
  "baixa":    "baixa",
  "critical": "CRÍTICA",
  "crítica":  "CRÍTICA",
  "critica":  "CRÍTICA",
};

// ── Parser CSV simples (suporta campos com vírgula dentro de aspas) ────────────
function parseCSV(text) {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];

  function parseLine(line) {
    const fields = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (inQ && line[i+1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (c === "," && !inQ) {
        fields.push(cur.trim()); cur = "";
      } else {
        cur += c;
      }
    }
    fields.push(cur.trim());
    return fields;
  }

  const headers = parseLine(lines[0]).map(h => h.toLowerCase().trim());
  return lines.slice(1).map(line => {
    const vals = parseLine(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (vals[i] || "").trim(); });
    return obj;
  }).filter(r => Object.values(r).some(v => v));
}

// ── Normaliza uma linha CSV para o modelo de manutenção do Firestore ──────────
function normalizarLinha(row) {
  // Aceita variações de nome de coluna do Salesforce
  const get = (...keys) => {
    for (const k of keys) {
      const val = row[k] || row[k.toLowerCase()] || row[k.toUpperCase()];
      if (val && val.trim()) return val.trim();
    }
    return "";
  };

  const sfId     = get("id", "case_number", "casenumber", "sf_id", "salesforce_id", "numero");
  const statusRaw = get("status", "estado", "case_status").toLowerCase();
  const prioRaw   = get("priority", "prioridade", "severidade", "severity").toLowerCase();

  return {
    salesforceId:   sfId,
    titulo:         get("subject", "titulo", "título", "assunto", "summary", "nome"),
    cliente:        get("account_name", "account name", "cliente", "client", "empresa"),
    cidade:         get("cidade", "city", "municipio", "município"),
    uf:             get("uf", "state", "estado_uf"),
    status:         STATUS_MAP[statusRaw] || "ABERTA",
    prioridade:     PRIORIDADE_MAP[prioRaw] || "normal",
    tipoServico:    get("type", "tipo", "tipo_servico", "type_of_work", "service_type"),
    descricao:      get("description", "descricao", "descrição", "detalhes", "details"),
    dataPrevista:   normalizarData(get("close_date", "due_date", "data_prevista", "dataprevista", "prazo")),
    dataCriacao:    normalizarData(get("created_date", "createdate", "data_criacao", "data de criação")),
    responsavelNome:get("owner_name", "owner name", "responsavel", "responsável", "assigned_to"),
    numeroCaso:     sfId,
  };
}

function normalizarData(val) {
  if (!val) return "";
  // Formatos: DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD, DD-MM-YYYY
  const iso = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = val.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const us = val.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (us) return `${us[3]}-${us[1]}-${us[2]}`;
  return "";
}

// ── Endpoint: recebe CSV por POST (usado pelo SendGrid Inbound Parse) ─────────
// Header obrigatório: x-sf-import-key: <valor do secret SF_IMPORT_KEY>
exports.importarSalesforceCsv = onRequest(
  { secrets: [SF_IMPORT_KEY], cors: false, region: "us-central1" },
  async (req, res) => {
    if (req.method !== "POST") {
      return res.status(405).send("Method Not Allowed");
    }

    // Autenticação
    const chave = req.headers["x-sf-import-key"] || req.body?.chave;
    if (chave !== SF_IMPORT_KEY.value()) {
      return res.status(401).send("Unauthorized");
    }

    try {
      // Aceita CSV direto no body (texto) ou no campo "csv" do multipart (SendGrid)
      let csvText = "";
      if (typeof req.body === "string") {
        csvText = req.body;
      } else if (req.body?.csv) {
        csvText = req.body.csv;
      } else if (req.body?.text) {
        csvText = req.body.text; // SendGrid envia o texto do e-mail em req.body.text
      } else {
        return res.status(400).json({ error: "CSV não encontrado no body" });
      }

      const linhas = parseCSV(csvText);
      if (!linhas.length) return res.status(400).json({ error: "CSV vazio ou inválido" });

      const batch   = db.batch();
      let criadas   = 0;
      let atualizadas = 0;

      for (const row of linhas) {
        const dados = normalizarLinha(row);
        if (!dados.salesforceId) continue;

        // Busca por salesforceId para upsert
        const snap = await db.collection("manutencoes")
          .where("salesforceId", "==", dados.salesforceId)
          .limit(1).get();

        const agora = Timestamp.now();

        if (snap.empty) {
          const ref = db.collection("manutencoes").doc();
          batch.set(ref, {
            ...dados,
            origem: "salesforce",
            createdAt: agora,
            updatedAt: agora,
            importadoEm: agora,
          });
          criadas++;
        } else {
          const ref = snap.docs[0].ref;
          batch.update(ref, {
            ...dados,
            updatedAt: agora,
            importadoEm: agora,
          });
          atualizadas++;
        }
      }

      await batch.commit();
      console.log(`SF Import: ${criadas} criadas, ${atualizadas} atualizadas`);
      return res.status(200).json({ ok: true, criadas, atualizadas, total: linhas.length });

    } catch (err) {
      console.error("Erro importação SF:", err);
      return res.status(500).json({ error: err.message });
    }
  }
);

// Gatilho: nova notificação criada em notificacoes/{uid}/items/{docId}
exports.enviarPushNotificacao = onDocumentCreated(
  "notificacoes/{uid}/items/{docId}",
  async event => {
    const uid    = event.params.uid;
    const notif  = event.data?.data();
    if (!notif) return;

    // Busca todos os tokens FCM do usuário destinatário
    const tokensSnap = await db
      .collection("usuarios").doc(uid).collection("fcmTokens")
      .get();

    if (tokensSnap.empty) return;

    const tokens = tokensSnap.docs.map(d => d.data().token).filter(Boolean);
    if (!tokens.length) return;

    const mensagem = {
      notification: {
        title: notif.titulo || "Afine Obras",
        body:  notif.corpo  || "",
      },
      data: {
        tipo: notif.tipo  || "info",
        link: notif.link  || "/",
      },
      tokens,
    };

    try {
      const resp = await fcm.sendEachForMulticast(mensagem);

      // Remove tokens inválidos do Firestore
      const invalidos = [];
      resp.responses.forEach((r, i) => {
        if (!r.success) {
          const code = r.error?.code;
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            invalidos.push(tokens[i]);
          }
        }
      });

      if (invalidos.length) {
        const batch = db.batch();
        tokensSnap.docs.forEach(d => {
          if (invalidos.includes(d.data().token)) batch.delete(d.ref);
        });
        await batch.commit();
      }
    } catch (err) {
      console.error("FCM erro:", err);
    }
  }
);
