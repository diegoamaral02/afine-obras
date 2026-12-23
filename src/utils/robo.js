// Apoio ao programa "AFINE Robô", que baixa os relatórios do Salesforce e importa sozinho
import { addDoc, collection, doc, getDocs, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { rotuloStatus } from "../constants/manutencao";
import { protegerStatus, mudancasDeStatus } from "./statusRobo";

export { protegerStatus, mudancasDeStatus };

export const emModoRobo = () => { try { return sessionStorage.getItem("afineRobo") === "1"; } catch { return false; } };

// O programa lê este valor para saber se terminou
export const avisarRobo = resultado => { window.__afineRobo = { ...resultado, em: Date.now() }; };

export const registrarAtualizacao = resumo =>
  setDoc(doc(db, "agendamentos", "_robo"), { ultima: new Date().toISOString(), ...resumo }).catch(() => {});

export async function notificarFiscais(mudancas) {
  if (!mudancas.length) return;
  const usuarios = (await getDocs(collection(db, "usuarios"))).docs.map(d => ({ id: d.id, ...d.data() }));
  const fiscais = usuarios.filter(u => (!u.status || u.status === "ATIVO") && (u.departamento || u.perfil) === "fiscal").map(u => u.id);
  const destinos = new Set([...fiscais, ...mudancas.map(m => m.responsavelId).filter(Boolean)]);
  const linha = m => `OT ${m.ot}: ${rotuloStatus(m.de)} → ${rotuloStatus(m.para)}${m.aplicado ? "" : " (não aplicado, conferir)"}`;
  const corpo = mudancas.slice(0, 5).map(linha).join(" · ") + (mudancas.length > 5 ? ` · e mais ${mudancas.length - 5}` : "");
  await Promise.all([...destinos].map(uid => addDoc(collection(db, "notificacoes", uid, "items"), {
    titulo: `Salesforce: ${mudancas.length} mudança(s) de status`, corpo,
    tipo: "warning", link: "/manutencao", lida: false, criadaEm: new Date().toISOString(),
  })));
}
