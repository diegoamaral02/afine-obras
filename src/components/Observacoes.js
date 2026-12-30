import React, { useEffect, useState } from "react";
import { arrayUnion, doc, onSnapshot, runTransaction, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";

const quando = iso => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const cartao = { fontSize: 13, color: "#1a1a1a", background: "#f8f8f8", border: "1px solid #eee", borderRadius: 6, padding: "8px 12px", marginBottom: 6 };
const autor = { fontSize: 11, color: "#777", fontWeight: 600, marginBottom: 3 };
const texto = { whiteSpace: "pre-wrap", lineHeight: 1.5, overflowWrap: "anywhere" };
const link = { border: "none", background: "none", color: "#185FA5", fontSize: 11, fontWeight: 700, cursor: "pointer", padding: 0, marginLeft: 8 };

// Lista só para leitura (resumos): mais recente primeiro; "antiga" é o texto livre de antes, sem autor
export function ListaObservacoes({ itens, antiga, onEditar, meuId }) {
  return (
    <>
      {(itens || []).slice().reverse().map(o => (
        <div key={o.id} style={cartao}>
          <div style={autor}>
            {o.autorNome} · {quando(o.em)}{o.editadoEm ? ` · editado em ${quando(o.editadoEm)}` : ""}
            {onEditar && o.autorId === meuId && <button type="button" style={link} onClick={() => onEditar(o)}>Editar</button>}
          </div>
          <div style={texto}>{o.texto}</div>
        </div>
      ))}
      {antiga && <div style={cartao}><div style={autor}>Anotação anterior (sem autor)</div><div style={texto}>{antiga}</div></div>}
    </>
  );
}

// Registro já salvo: grava na hora. Registro novo (sem id): vai junto quando salvar o cadastro
export default function Observacoes({ colecao, id, locais, onLocais, antiga }) {
  const { currentUser, userProfile } = useAuth();
  const [salvas, setSalvas] = useState([]);
  const [novo, setNovo] = useState("");
  const [editando, setEditando] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!id) return undefined;
    return onSnapshot(doc(db, colecao, id), s => setSalvas(s.data()?.observacoesLog || []), () => setErro("Não foi possível carregar as observações."));
  }, [colecao, id]);

  const itens = id ? salvas : locais || [];
  const falhou = () => setErro("A observação não foi salva. Confira a internet e tente de novo.");

  function gravar() {
    const t = novo.trim();
    if (!t) return;
    setErro("");
    const agora = new Date().toISOString();
    if (!editando) {
      const item = { id: `${Date.now()}-${currentUser.uid.slice(0, 6)}`, texto: t, autorId: currentUser.uid, autorNome: userProfile?.nome || currentUser.email, em: agora };
      // sem esperar o servidor: sem internet o aparelho guarda e envia depois
      if (id) updateDoc(doc(db, colecao, id), { observacoesLog: arrayUnion(item) }).catch(falhou);
      else onLocais([...itens, item]);
    } else {
      const trocar = lista => lista.map(o => o.id === editando && o.autorId === currentUser.uid ? { ...o, texto: t, editadoEm: agora } : o);
      if (id) runTransaction(db, async tr => {
        const ref = doc(db, colecao, id);
        tr.update(ref, { observacoesLog: trocar((await tr.get(ref)).data()?.observacoesLog || []) });
      }).catch(falhou);
      else onLocais(trocar(itens));
    }
    setNovo(""); setEditando(null);
  }

  return (
    <div className="form-group" style={{ gridColumn: "1 / -1", margin: "0 0 12px" }}>
      <label>Observações</label>
      <textarea value={novo} onChange={e => setNovo(e.target.value)} rows={3} placeholder="Escreva a observação e clique em Adicionar" />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "6px 0 8px" }}>
        <button type="button" className="btn btn-primary" disabled={!novo.trim()} onClick={gravar}>{editando ? "Salvar edição" : "Adicionar observação"}</button>
        {editando && <button type="button" className="btn" onClick={() => { setEditando(null); setNovo(""); }}>Cancelar</button>}
        {novo.trim() && <span style={{ fontSize: 11, color: "#B83232" }}>Ainda não adicionada</span>}
        {erro && <span style={{ fontSize: 11, color: "#B83232" }}>{erro}</span>}
      </div>
      <ListaObservacoes itens={itens} antiga={antiga} meuId={currentUser?.uid} onEditar={o => { setEditando(o.id); setNovo(o.texto); }} />
    </div>
  );
}
