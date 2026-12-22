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
          enviar(uid, {
            nome, local, ativo: true, lat: p.latitude, lng: p.longitude,
            precisao: Math.round(p.accuracy), atualizado: new Date().toISOString(),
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
      enviar(uid, { ativo: false, atualizado: new Date().toISOString() }).catch(() => {});
    };
  }, [trabalhando, uid, nome, local]);

  return trabalhando ? situacao || "iniciando" : null;
}
