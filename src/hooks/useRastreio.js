// Rastreio do departamento Campo no app Android, somente entre a entrada e a saída do ponto.
// No navegador comum não faz nada.
import { useEffect, useState } from "react";
import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { auth, db, app } from "../firebase";
import { useAuth } from "../contexts/AuthContext";

const BackgroundGeolocation = registerPlugin("BackgroundGeolocation");
const INTERVALO_MS = 60000;

// Envio pela rede nativa do Android: a rede do navegador interno é
// limitada depois de 5 minutos em segundo plano.
let token = null;
async function obterToken() {
  if (token && Date.now() < token.expira) return token.valor;
  const r = await CapacitorHttp.post({
    url: `https://securetoken.googleapis.com/v1/token?key=${app.options.apiKey}`,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    data: { grant_type: "refresh_token", refresh_token: auth.currentUser.refreshToken },
  });
  if (r.status !== 200) throw new Error("token " + r.status);
  token = { valor: r.data.id_token, uid: r.data.user_id, expira: Date.now() + 50 * 60000 };
  return token.valor;
}

async function enviar(uid, campos) {
  if (token && token.uid !== uid) token = null;
  const fields = {};
  Object.entries(campos).forEach(([chave, v]) => {
    fields[chave] = typeof v === "number" ? { doubleValue: v }
      : typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };
  });
  const mascara = Object.keys(campos).map(c => `updateMask.fieldPaths=${c}`).join("&");
  const r = await CapacitorHttp.patch({
    url: `https://firestore.googleapis.com/v1/projects/${app.options.projectId}/databases/(default)/documents/localizacoes/${uid}?${mascara}`,
    headers: { Authorization: `Bearer ${await obterToken()}`, "Content-Type": "application/json" },
    data: { fields },
  });
  if (r.status !== 200) throw new Error("envio " + r.status);
}

// Links compartilhados com clientes: recebem a mesma posição enquanto não vencem
async function atualizarLinks(uid, campos, mascara) {
  const base = `https://firestore.googleapis.com/v1/projects/${app.options.projectId}/databases/(default)/documents`;
  const headers = { Authorization: `Bearer ${await obterToken()}`, "Content-Type": "application/json" };
  const r = await CapacitorHttp.post({
    url: `${base}:runQuery`, headers,
    data: { structuredQuery: { from: [{ collectionId: "links_rastreio" }],
      where: { fieldFilter: { field: { fieldPath: "tecnicoId" }, op: "EQUAL", value: { stringValue: uid } } } } },
  });
  if (r.status !== 200) return;
  const fields = {};
  Object.entries(campos).forEach(([chave, v]) => {
    fields[chave] = typeof v === "number" ? { doubleValue: v }
      : typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };
  });
  const caminhos = mascara.map(c => `updateMask.fieldPaths=${c}`).join("&");
  for (const { document } of r.data) {
    const f = document?.fields;
    if (!f?.ativo?.booleanValue || Date.parse(f.expiraEm?.timestampValue) <= Date.now()) continue;
    await CapacitorHttp.patch({ url: `https://firestore.googleapis.com/v1/${document.name}?${caminhos}`, headers, data: { fields } });
  }
}

// Trilha do dia: fica guardada no celular até ser enviada, para não haver buracos sem internet
const chaveTrilha = uid => `afine-trilha-${uid}`;
const lerTrilha = uid => { try { return JSON.parse(localStorage.getItem(chaveTrilha(uid))) || []; } catch { return []; } };
const gravarTrilha = (uid, lista) => localStorage.setItem(chaveTrilha(uid), JSON.stringify(lista.slice(-2000)));

let enviandoTrilha = false;
async function enviarTrilha(uid) {
  if (enviandoTrilha) return;
  enviandoTrilha = true;
  try {
    const porDia = {};
    lerTrilha(uid).forEach(p => (porDia[new Date(p.t).toLocaleDateString("en-CA")] ||= []).push(p));
    const base = `projects/${app.options.projectId}/databases/(default)/documents`;
    for (const [dia, pontos] of Object.entries(porDia)) {
      const r = await CapacitorHttp.post({
        url: `https://firestore.googleapis.com/v1/${base}:commit`,
        headers: { Authorization: `Bearer ${await obterToken()}`, "Content-Type": "application/json" },
        data: { writes: [{ transform: {
          document: `${base}/localizacoes/${uid}/dias/${dia}`,
          fieldTransforms: [{ fieldPath: "pontos", appendMissingElements: { values: pontos.map(p => ({ mapValue: { fields: {
            t: { stringValue: p.t }, lat: { doubleValue: p.lat }, lng: { doubleValue: p.lng }, p: { doubleValue: p.p },
          } } })) } }],
        } }] },
      });
      if (r.status !== 200) throw new Error("trilha " + r.status);
      const enviados = new Set(pontos.map(p => p.t));
      gravarTrilha(uid, lerTrilha(uid).filter(p => !enviados.has(p.t)));
    }
  } finally {
    enviandoTrilha = false;
  }
}

/** Devolve null fora do app/expediente, ou a situação do rastreio */
export default function useRastreio() {
  const { currentUser, userProfile } = useAuth();
  const [ponto, setPonto] = useState(null); // última batida de hoje
  const [situacao, setSituacao] = useState(null);
  const uid = currentUser?.uid;
  const nome = userProfile?.nome || currentUser?.email || "";
  const ativo = Capacitor.isNativePlatform() && !!uid
    && (userProfile?.departamento || userProfile?.perfil) === "campo";

  useEffect(() => {
    if (!ativo) return;
    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);
    return onSnapshot(
      query(collection(db, "pontos"), where("usuarioId", "==", uid), where("timestamp", ">=", inicio.toISOString())),
      s => setPonto(s.docs.map(d => d.data()).sort((a, b) => a.timestamp.localeCompare(b.timestamp)).pop() || null),
      () => setPonto(null)
    );
  }, [ativo, uid]);

  const trabalhando = ativo && ponto?.tipo === "ENTRADA";
  const local = ponto?.vinculoNome || "";

  useEffect(() => {
    if (!trabalhando) return;
    let id = null, parado = false, ultimo = 0;
    (async () => {
      try { await LocalNotifications.requestPermissions(); } catch {}
      if (parado) return;
      id = await BackgroundGeolocation.addWatcher(
        { backgroundTitle: "AFINE Campo", backgroundMessage: "Localização ativa durante o expediente", requestPermissions: true, stale: false, distanceFilter: 0 },
        (p, erro) => {
          if (erro) {
            setSituacao("erro");
            if (erro.code === "NOT_AUTHORIZED" && window.confirm("Permita a localização para continuar. Abrir os ajustes?")) BackgroundGeolocation.openSettings();
            return;
          }
          if (parado || Date.now() - ultimo < INTERVALO_MS) return;
          ultimo = Date.now();
          const agora = new Date().toISOString();
          gravarTrilha(uid, [...lerTrilha(uid), { t: agora, lat: p.latitude, lng: p.longitude, p: Math.round(p.accuracy) }]);
          enviarTrilha(uid).catch(() => {});
          atualizarLinks(uid, { lat: p.latitude, lng: p.longitude, atualizado: agora, trabalhando: true }, ["lat", "lng", "atualizado", "trabalhando"]).catch(() => {});
          enviar(uid, {
            nome, local, ativo: true, lat: p.latitude, lng: p.longitude,
            precisao: Math.round(p.accuracy), atualizado: agora,
          }).then(() => setSituacao("ok")).catch(() => { ultimo = 0; setSituacao("erro"); });
        }
      );
      if (parado) BackgroundGeolocation.removeWatcher({ id });
    })();

    return () => {
      parado = true;
      setSituacao(null);
      if (id) BackgroundGeolocation.removeWatcher({ id });
      // saiu para almoço, encerrou o dia ou saiu do sistema
      enviarTrilha(uid).catch(() => {});
      enviar(uid, { ativo: false, atualizado: new Date().toISOString() }).catch(() => {});
      // fora do expediente o cliente não vê posição: lat e lng são apagados do link
      atualizarLinks(uid, { trabalhando: false }, ["trabalhando", "lat", "lng"]).catch(() => {});
    };
  }, [trabalhando, uid, nome, local]);

  return trabalhando ? situacao || "iniciando" : null;
}
