import React, { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

// OTs em que o robô salvou o CPA no Salesforce hoje
export default function CpaDoRobo({ manuts, hoje, onAbrir }) {
  const [dia, setDia] = useState(null);
  useEffect(() => onSnapshot(doc(db, "agendamentos", "_cpa"), s => setDia(s.data() || null), () => {}), []);

  const itens = dia?.data === hoje ? dia.itens || [] : [];
  const demandaDe = ot => manuts.find(m => [m.numeroOT, m.numeroCaso].some(v => String(v || "") === ot));

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 14, marginBottom: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>CPA atendidos hoje pelo robô</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: itens.length ? "#2D6A1F" : "#555" }}>{itens.length}</div>
      {itens.length === 0 && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhum CPA salvo pelo robô hoje.</div>}
      <div style={{ maxHeight: 220, overflowY: "auto" }}>
        {itens.map(i => {
          const m = demandaDe(i.ot);
          return (
            <button key={i.ot} type="button" disabled={!m} onClick={() => onAbrir(m)}
              style={{ display: "flex", flexWrap: "wrap", gap: 10, width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--border)", background: "none", padding: "7px 2px", fontSize: 12, cursor: m ? "pointer" : "default", color: "#333" }}>
              <strong style={{ color: "#185FA5" }}>{i.ot}</strong>
              <span style={{ flex: 1, minWidth: 140 }}>{m ? m.agencia || m.cliente || m.titulo : "demanda ainda não importada"}</span>
              <span style={{ color: "#7A7A7A" }}>salvo às {i.hora}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
