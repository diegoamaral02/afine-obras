import { useEffect } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { emModoRobo } from "../utils/robo";

const BATIDA = 30000; // grava o estado quando muda e, sem mudança, a cada 30s

// Só roda na janela do AFINE Robô: publica o estado dele e entrega os comandos do painel
export default function PonteRobo() {
  useEffect(() => {
    if (!emModoRobo()) return undefined;
    window.__roboPonte = true;
    window.__roboComandos = window.__roboComandos || [];
    let enviado = "", quando = 0;
    const publicar = () => {
      const texto = JSON.stringify(window.__roboEstado || null);
      if (!window.__roboEstado || (texto === enviado && Date.now() - quando < BATIDA)) return;
      enviado = texto; quando = Date.now();
      setDoc(doc(db, "agendamentos", "_roboStatus"), { ...window.__roboEstado, visto: new Date().toISOString() }).catch(() => {});
    };
    const relogio = setInterval(publicar, 5000);
    const parar = onSnapshot(doc(db, "agendamentos", "_roboComando"), s => {
      const c = s.data();
      // comando antigo (robô estava desligado) não é executado depois
      if (!c?.id || Date.now() - c.id > 5 * 60000 || c.id <= Number(localStorage.getItem("afineRoboComando") || 0)) return;
      localStorage.setItem("afineRoboComando", String(c.id));
      window.__roboComandos.push(c);
    }, () => {});
    return () => { clearInterval(relogio); parar(); window.__roboPonte = false; };
  }, []);
  return null;
}
