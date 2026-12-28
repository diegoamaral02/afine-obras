// Gera um link temporário para o cliente acompanhar um técnico
import React, { useEffect, useState } from "react";
import { collection, deleteDoc, doc, onSnapshot, setDoc, Timestamp, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";

const PRAZOS = [["30 min", 30], ["1 h", 60], ["2 h", 120], ["4 h", 240], ["Fim do dia", 0]];
const enderecoDe = id => `${window.location.origin}/acompanhar/${id}`;
const hora = t => t.toDate().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function novoCodigo() {
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, "0")).join("");
}

export default function CompartilharRastreio({ pessoas }) {
  const { currentUser } = useAuth();
  const [tecnico, setTecnico] = useState("");
  const [minutos, setMinutos] = useState(60);
  const [links, setLinks] = useState([]);
  const [aviso, setAviso] = useState("");
  const [gerando, setGerando] = useState(false);

  useEffect(() => onSnapshot(collection(db, "links_rastreio"), s => {
    const agora = Date.now();
    const todos = s.docs.map(d => ({ id: d.id, ...d.data() }));
    setLinks(todos.filter(l => l.ativo && l.expiraEm.toMillis() > agora));
    // apaga o que venceu há mais de um dia
    todos.filter(l => l.expiraEm.toMillis() < agora - 86400000).forEach(l => deleteDoc(doc(db, "links_rastreio", l.id)).catch(() => {}));
  }, () => setAviso("Sem permissão para os links.")), []);

  async function copiar(id) {
    try { await navigator.clipboard.writeText(enderecoDe(id)); setAviso("Link copiado."); }
    catch { window.prompt("Copie o link:", enderecoDe(id)); }
  }

  async function gerar() {
    const p = pessoas.find(x => x.id === tecnico);
    if (!p) { setAviso("Escolha o técnico."); return; }
    setGerando(true);
    const agora = new Date();
    const fim = minutos ? new Date(agora.getTime() + minutos * 60000) : new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59);
    const id = novoCodigo();
    try {
      await setDoc(doc(db, "links_rastreio", id), {
        tecnicoId: p.id, tecnicoNome: (p.nome || "Técnico").split(" ")[0], // cliente vê só o primeiro nome
        ativo: true, trabalhando: !!p.ativo, expiraEm: Timestamp.fromDate(fim),
        criadoPor: currentUser.uid, criadoEm: Timestamp.now(),
        ...(p.ativo && p.lat != null ? { lat: p.lat, lng: p.lng, atualizado: p.atualizado } : {}),
      });
      await copiar(id);
    } catch (e) { setAviso("Não foi possível gerar o link. " + (e.code || e.message)); }
    setGerando(false);
  }

  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <b>Compartilhar com o cliente</b>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
        <select value={tecnico} onChange={e => setTecnico(e.target.value)} aria-label="Técnico" style={{ minWidth: 200 }}>
          <option value="">Escolha o técnico...</option>
          {[...pessoas].sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map(p =>
            <option key={p.id} value={p.id}>{p.nome}{p.ativo ? "" : " (rastreio parado)"}</option>)}
        </select>
        <span style={{ fontSize: 12 }}>Expira em</span>
        {PRAZOS.map(([rotulo, m]) => (
          <button key={rotulo} type="button" aria-pressed={minutos === m} className={`btn btn-sm${minutos === m ? " btn-primary" : ""}`} onClick={() => setMinutos(m)}>{rotulo}</button>
        ))}
        <button type="button" className="btn btn-sm btn-primary" disabled={gerando} onClick={gerar}>Gerar link</button>
      </div>
      {aviso && <div role="status" style={{ fontSize: 12, marginTop: 6 }}>{aviso}</div>}
      {links.map(l => (
        <div key={l.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8, fontSize: 13 }}>
          <span><b>{l.tecnicoNome}</b> · até {hora(l.expiraEm)}{l.trabalhando ? "" : " · sem posição agora"}</span>
          <button type="button" className="btn btn-sm" onClick={() => copiar(l.id)}>Copiar</button>
          <a className="btn btn-sm" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Acompanhe o técnico da AFINE: ${enderecoDe(l.id)}`)}`}>WhatsApp</a>
          <button type="button" className="btn btn-sm" style={{ color: "var(--vermelho)" }}
            onClick={() => updateDoc(doc(db, "links_rastreio", l.id), { ativo: false }).catch(() => setAviso("Não foi possível encerrar."))}>Encerrar agora</button>
        </div>
      ))}
    </div>
  );
}
