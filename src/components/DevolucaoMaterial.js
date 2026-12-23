import React, { useEffect, useRef, useState } from "react";
import { collection, doc, increment, onSnapshot, query, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import Modal from "./Modal";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { cancelada, encerrada, pendentes, totalSaidas, aDevolver } from "../utils/devolucao";

// Aviso de material a devolver em demandas canceladas ou concluídas; abre sozinho ao encerrar na tela
export default function DevolucaoMaterial({ tipo, colecao, demandas, nomeDe }) {
  const { userProfile } = useAuth();
  const [movs, setMovs] = useState([]);
  const [aberta, setAberta] = useState("");
  const [lista, setLista] = useState(false);
  const antes = useRef(new Map());

  useEffect(() => onSnapshot(query(collection(db, "movimentacoes"), where("demandaTipo", "==", tipo)),
    s => setMovs(s.docs.map(d => d.data())), () => {}), [tipo]);

  useEffect(() => {
    const virou = demandas.find(d => encerrada(d) && antes.current.get(d.id) === false);
    antes.current = new Map(demandas.map(d => [d.id, encerrada(d)]));
    if (virou && pendentes(movs, virou.id).length) setAberta(virou.id);
  }, [demandas, movs]);

  const fila = aDevolver(demandas, movs);
  const demanda = demandas.find(d => d.id === aberta);
  if (!fila.length && !demanda) return null;

  return (
    <>
      {fila.length > 0 && (
        <div style={{ border: "1px solid #E0A800", background: "#FFF3CD", borderRadius: 8, padding: "9px 12px", marginBottom: 12, fontSize: 13 }}>
          <button type="button" onClick={() => setLista(v => !v)}
            style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontWeight: 700, color: "#8A5A00", fontSize: 13 }}>
            ⚠ Material a devolver ao estoque ({fila.length}) {lista ? "▲" : "▼"}
          </button>
          {lista && fila.map(d => (
            <button key={d.id} type="button" onClick={() => setAberta(d.id)}
              style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderTop: "1px solid #E0A80055", background: "none", padding: "7px 0", cursor: "pointer", fontSize: 12 }}>
              {cancelada(d) ? "Cancelada" : "Concluída"} · {nomeDe(d)}
            </button>
          ))}
        </div>
      )}
      {demanda && (
        <FormDevolucao key={demanda.id} tipo={tipo} colecao={colecao} demanda={demanda} nome={nomeDe(demanda)}
          itens={pendentes(movs, demanda.id)} saidas={totalSaidas(movs, demanda.id)}
          usuario={userProfile?.nome || "–"} onClose={() => setAberta("")} />
      )}
    </>
  );
}

function FormDevolucao({ tipo, colecao, demanda, nome, itens, saidas, usuario, onClose }) {
  const [marcados, setMarcados] = useState({}); // materialId -> quantidade
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const escolhidos = itens.filter(i => marcados[i.materialId] !== undefined);
  const invalido = escolhidos.some(i => !(Number(marcados[i.materialId]) > 0 && Number(marcados[i.materialId]) <= i.saldo));

  async function gravar(devolver) {
    setSalvando(true);
    setErro("");
    try {
      const lote = writeBatch(db);
      devolver.forEach(i => {
        const qtd = Number(marcados[i.materialId]);
        lote.set(doc(collection(db, "movimentacoes")), {
          materialId: i.materialId, materialNome: i.nome, tipo: "entrada", devolucao: true, quantidade: qtd,
          demandaTipo: tipo, demandaId: demanda.id, demandaNome: nome,
          colaboradorNome: "", obs: cancelada(demanda) ? "Devolução: demanda cancelada" : "Devolução: sobra de demanda concluída",
          data: hojeBrasilia(), usuario, createdAt: new Date().toISOString(),
        });
        // entrada de devolução desfaz a saída, sem contar como compra nova
        lote.update(doc(db, "materiais_estoque", i.materialId), { saldo: increment(qtd), totalSaidas: increment(-qtd) });
      });
      lote.update(doc(db, colecao, demanda.id), { devolucaoVista: saidas });
      await lote.commit();
      onClose();
    } catch (e) {
      setErro("Não foi possível gravar: " + e.message);
      setSalvando(false);
    }
  }

  const grade = { display: "grid", gridTemplateColumns: "20px minmax(0,1fr) 70px 76px", gap: 8, alignItems: "center" };
  return (
    <Modal title={cancelada(demanda) ? "Demanda cancelada com material" : "Demanda concluída: sobrou material?"} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose} disabled={salvando}>Decidir depois</button>
        <button className="btn" onClick={() => gravar([])} disabled={salvando}>Nada a devolver</button>
        <button className="btn btn-primary" onClick={() => gravar(escolhidos)} disabled={salvando || !escolhidos.length || invalido}>
          {salvando ? "Gravando…" : "Devolver ao estoque"}
        </button>
      </>}>
      <div style={{ fontSize: 13, marginBottom: 10 }}>{nome}<br />Marque o que <strong>{cancelada(demanda) ? "não foi usado" : "sobrou"}</strong> para voltar ao estoque.</div>
      <div style={{ ...grade, fontSize: 11, color: "#7A7A7A" }}><span /><span>Material</span><span>Saiu</span><span>Devolver</span></div>
      {itens.map(i => {
        const marcado = marcados[i.materialId] !== undefined;
        const alternar = () => setMarcados(m => {
          const n = { ...m };
          if (marcado) delete n[i.materialId]; else n[i.materialId] = i.saldo;
          return n;
        });
        return (
          <div key={i.materialId} style={{ ...grade, borderTop: "1px solid var(--border)", padding: "8px 0", fontSize: 13 }}>
            <input type="checkbox" checked={marcado} onChange={alternar} aria-label={`Devolver ${i.nome}`} />
            <span>{i.nome}</span>
            <span>{String(i.saldo).replace(".", ",")}</span>
            <input type="number" min="0" max={i.saldo} step="any" disabled={!marcado} value={marcado ? marcados[i.materialId] : ""}
              onChange={e => setMarcados(m => ({ ...m, [i.materialId]: e.target.value }))} style={{ width: "100%" }} />
          </div>
        );
      })}
      {invalido && <div style={{ color: "#B83232", fontSize: 12 }}>A quantidade precisa ser maior que zero e no máximo o que saiu.</div>}
      {erro && <div style={{ color: "#B83232", fontSize: 12 }}>{erro}</div>}
    </Modal>
  );
}
