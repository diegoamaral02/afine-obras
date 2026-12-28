// Fotos sem internet: ficam guardadas no aparelho (o service worker as exibe em
// /foto-local/...) e são enviadas quando o sinal volta.
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { doc, runTransaction } from "firebase/firestore";
import { db, storage, auth } from "../firebase";
import trocarPendente from "./trocarPendente";

const COFRE = "afine-fotos";
const CHAVE = "afine_fotos_pendentes";
const SETE_DIAS = 7 * 86400000;

const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || []; } catch { return []; } };
const gravar = lista => {
  localStorage.setItem(CHAVE, JSON.stringify(lista));
  window.dispatchEvent(new Event("afine-fotos"));
};
const mudar = (id, dados) => gravar(ler().map(p => (p.id === id ? { ...p, ...dados } : p)));
export const fotosAguardando = () => ler().filter(p => !p.url).length;

const comPrazo = (promessa, ms) => Promise.race([promessa, new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error("sem resposta")), ms))]);

async function subir(blob, caminho) {
  const enviado = await uploadBytes(storageRef(storage, caminho), blob, { contentType: "image/jpeg" });
  return getDownloadURL(enviado.ref);
}

/**
 * Envia a foto; sem sinal, guarda no aparelho. `registro` é "colecao/id" da demanda:
 * sem ele (cadastro ainda não salvo) não dá para completar depois.
 * Devolve { url } ou { url, pendente }.
 */
export async function enviarFoto(blob, caminho, registro) {
  const podeGuardar = !!registro && !!navigator.serviceWorker?.controller && "caches" in window;
  if (!podeGuardar) return { url: await subir(blob, caminho) };
  if (navigator.onLine) {
    try { return { url: await comPrazo(subir(blob, caminho), 30000) }; }
    catch (e) { if (e.code === "storage/unauthorized") throw e; }
  }
  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const local = `/foto-local/${id}.jpg`;
  const cofre = await caches.open(COFRE);
  await cofre.put(local, new Response(blob, { headers: { "Content-Type": "image/jpeg" } }));
  gravar([...ler(), { id, caminho, registro, local, criado: Date.now() }]);
  return { url: local, pendente: id };
}

let rodando = false;
export async function sincronizarFotos() {
  if (rodando || !navigator.onLine || !auth.currentUser) return;
  rodando = true;
  try {
    for (const item of ler()) {
      try {
        const cofre = await caches.open(COFRE);
        let url = item.url;
        if (!url) {
          const guardada = await cofre.match(item.local);
          if (!guardada) { gravar(ler().filter(p => p.id !== item.id)); continue; }
          url = await comPrazo(subir(await guardada.blob(), item.caminho), 60000);
          mudar(item.id, { url });
        }
        // Repete por uns dias: uma tela aberta antes do envio pode salvar o endereço antigo de novo
        const trocou = await runTransaction(db, async t => {
          const ref = doc(db, item.registro);
          const atual = await t.get(ref);
          const campos = atual.exists() ? trocarPendente(atual.data(), item.id, url) : {};
          if (Object.keys(campos).length) t.update(ref, campos);
          return Object.keys(campos).length > 0;
        });
        if (trocou) mudar(item.id, { aplicada: true });
        if (Date.now() - item.criado > SETE_DIAS && (item.aplicada || trocou)) {
          await cofre.delete(item.local);
          gravar(ler().filter(p => p.id !== item.id));
        }
      } catch (e) { console.warn("Foto aguardando envio:", e.code || e.message); }
    }
  } finally { rodando = false; }
}
