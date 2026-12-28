// Cria as demandas das preventivas que venceram. O número do documento é fixo
// (plano + data), então duas pessoas abrindo o sistema não duplicam.
import { collection, doc, getDocsFromServer, query, runTransaction, where } from "firebase/firestore";
import { db } from "../firebase";
import { devida, proximaData } from "../utils/preventivas";
import { hojeBrasilia } from "../utils/hojeBrasilia";

export default async function gerarPreventivas() {
  const hoje = hojeBrasilia();
  const planos = await getDocsFromServer(query(collection(db, "preventivas"), where("ativa", "==", true)));
  let criadas = 0;
  for (const p of planos.docs) {
    if (!devida(p.data(), hoje)) continue;
    criadas += await runTransaction(db, async t => {
      const plano = (await t.get(p.ref)).data();
      if (!plano || !devida(plano, hoje)) return 0;
      const ref = doc(db, "manutencoes", `prev_${p.id}_${plano.proxima}`);
      const existe = (await t.get(ref)).exists();
      if (!existe) {
        const agora = new Date().toISOString();
        t.set(ref, {
          titulo: plano.titulo, tipo: "preventiva", status: "ABERTA", prioridade: "normal",
          clienteId: plano.clienteId, cliente: plano.cliente, clienteNome: plano.cliente,
          agenciaId: plano.agenciaId || "", agencia: plano.agencia || "",
          logradouro: plano.logradouro || "", numero: plano.numero || "", bairro: plano.bairro || "",
          cidade: plano.cidade || "", uf: plano.uf || "", cep: plano.cep || "",
          fiscalId: plano.fiscalId || "", fiscalNome: plano.fiscalNome || "",
          dataAbertura: hoje, prazo: plano.proxima, preventivaId: p.id,
          createdAt: agora, updatedAt: agora, criadoPorNome: "Preventiva automática",
        });
      }
      t.update(p.ref, { proxima: proximaData(plano, hoje), ultimaGerada: hoje });
      return existe ? 0 : 1;
    });
  }
  return criadas;
}
