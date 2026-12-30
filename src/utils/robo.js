// Apoio ao programa "AFINE Robô", que baixa os relatórios do Salesforce e importa sozinho
import { addDoc, collection, doc, getDocs, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { rotuloStatus } from "../constants/manutencao";
import { protegerStatus, mudancasDeStatus, exigirValidacao } from "./statusRobo";

export { protegerStatus, mudancasDeStatus, exigirValidacao };

export const emModoRobo = () => { try { return sessionStorage.getItem("afineRobo") === "1"; } catch { return false; } };

// O programa lê este valor para saber se terminou
export const avisarRobo = resultado => { window.__afineRobo = { ...resultado, em: Date.now() }; };

// O robô entrega as OTs em que salvou o CPA hoje; o Painel de Manutenção lê daqui
function registrarCpaDoDia() {
  try {
    const dia = JSON.parse(sessionStorage.getItem("afineRoboCpa") || "null");
    if (dia?.data) setDoc(doc(db, "agendamentos", "_cpa"), dia).catch(() => {});
  } catch {}
}

export const registrarAtualizacao = resumo => (registrarCpaDoDia(),
  setDoc(doc(db, "agendamentos", "_robo"), { ultima: new Date().toISOString(), ...resumo }).catch(() => {}));

export async function notificarFiscais(mudancas) {
  if (!mudancas.length) return;
  const usuarios = (await getDocs(collection(db, "usuarios"))).docs.map(d => ({ id: d.id, ...d.data() }));
  const fiscais = usuarios.filter(u => (!u.status || u.status === "ATIVO") && (u.departamento || u.perfil) === "fiscal").map(u => u.id);
  const destinos = new Set([...fiscais, ...mudancas.map(m => m.responsavelId).filter(Boolean)]);
  const linha = m => `OT ${m.ot}: ${rotuloStatus(m.de)} → ${rotuloStatus(m.para)}${m.aplicado ? "" : " (não aplicado, conferir)"}`;
  const corpo = mudancas.slice(0, 5).map(linha).join(" · ") + (mudancas.length > 5 ? ` · e mais ${mudancas.length - 5}` : "");
  const avisar = (uid, titulo, texto) => addDoc(collection(db, "notificacoes", uid, "items"), {
    titulo, corpo: texto, tipo: "warning", link: "/manutencao", lida: false, criadaEm: new Date().toISOString(),
  });
  // para validar: vai ao fiscal responsável; sem responsável, a todos os fiscais
  const porFiscal = new Map();
  mudancas.filter(m => m.aplicado && m.para === "AGUARDANDO VALIDAÇÃO").forEach(m =>
    (m.responsavelId ? [m.responsavelId] : fiscais).forEach(uid => porFiscal.set(uid, [...(porFiscal.get(uid) || []), m.ot])));
  await Promise.all([...porFiscal].map(([uid, ots]) => avisar(uid, `Validar: ${ots.length} demanda(s) concluída(s) no Salesforce`,
    `OT ${ots.slice(0, 8).join(", ")}${ots.length > 8 ? ` e mais ${ots.length - 8}` : ""}. Confira e conclua em Manutenção.`)));
  await Promise.all([...destinos].map(uid => addDoc(collection(db, "notificacoes", uid, "items"), {
    titulo: `Salesforce: ${mudancas.length} mudança(s) de status`, corpo,
    tipo: "warning", link: "/manutencao", lida: false, criadaEm: new Date().toISOString(),
  })));
}
