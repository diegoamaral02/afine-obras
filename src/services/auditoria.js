// src/services/auditoria.js — versionamento e log de auditoria
import { addDoc, collection, deleteDoc, doc, getDoc, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { carimbar } from "../utils/tempos";

const COM_TEMPOS = ["manutencoes", "obras", "emergenciais"];

// acrescenta as datas das etapas que esta gravação concluiu
async function comMarcos(colecao, id, payload, agora) {
  if (!COM_TEMPOS.includes(colecao)) return payload;
  const { marcos, ...resto } = payload;
  try {
    const antes = (await getDoc(doc(db, colecao, id))).data();
    const novos = carimbar(colecao, { id, ...antes }, { ...antes, ...resto }, agora);
    return Object.keys(novos).length ? { ...resto, marcos: { ...antes.marcos, ...novos } } : resto;
  } catch { return resto; } // sem leitura, salva a demanda mesmo assim
}

// Atualiza documento COM trilha de auditoria (batch atômico: historico + audit_log + updateDoc)
export async function updateComAuditoria(colecao, id, payload, userUid, userName) {
  const agora = new Date().toISOString();
  const gravar = await comMarcos(colecao, id, payload, agora);
  const batch = writeBatch(db);

  batch.set(doc(collection(db, colecao, id, "historico")), {
    campos: payload,
    alteradoPor: userUid,
    alteradoPorNome: userName || "–",
    alteradoEm: agora,
    tipo: "update",
  });

  batch.set(doc(collection(db, "audit_log")), {
    colecao, docId: id,
    campos: Object.keys(payload),
    alteradoPor: userUid,
    alteradoPorNome: userName || "–",
    alteradoEm: agora,
  });

  batch.update(doc(db, colecao, id), { ...gravar, updatedAt: agora, updatedBy: userUid });

  return batch.commit();
}

// Cria documento COM trilha de auditoria (batch atômico: set + audit_log)
export async function addComAuditoria(colecao, payload, userUid, userName) {
  const agora = new Date().toISOString();
  const newRef = doc(collection(db, colecao));
  const novos = COM_TEMPOS.includes(colecao) ? carimbar(colecao, {}, payload, agora) : {};
  const fullPayload = { ...payload, ...(Object.keys(novos).length ? { marcos: novos } : {}), createdAt: agora, createdBy: userUid, updatedAt: agora };

  const batch = writeBatch(db);
  batch.set(newRef, fullPayload);
  batch.set(doc(collection(db, "audit_log")), {
    colecao, docId: newRef.id,
    acao: "create",
    alteradoPor: userUid,
    alteradoPorNome: userName || "–",
    alteradoEm: agora,
  });

  await batch.commit();
  return newRef;
}

// Remove valores undefined recursivamente (Firestore não aceita undefined)
function sanitizar(obj) {
  if (!obj || typeof obj !== "object") return obj ?? null;
  if (Array.isArray(obj)) return obj.map(sanitizar);
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, sanitizar(v)])
  );
}

// Exclui documento COM trilha de auditoria — guarda um "retrato" do documento
// antes de apagar, já que depois de excluído não há mais como consultar o
// dado original (diferente de update/create, que mantêm o doc vivo).
export async function deleteComAuditoria(colecao, id, userUid, userName, snapshotData) {
  const agora = new Date().toISOString();
  await addDoc(collection(db, "audit_log"), {
    colecao, docId: id, acao: "delete",
    snapshot: snapshotData ? sanitizar(snapshotData) : null,
    alteradoPor: userUid, alteradoPorNome: userName || "–", alteradoEm: agora,
  });
  return deleteDoc(doc(db, colecao, id));
}
