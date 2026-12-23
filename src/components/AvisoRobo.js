import React, { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

// "Última atualização" do Salesforce; só aparece depois que o robô rodar uma vez
export default function AvisoRobo() {
  const [ultima, setUltima] = useState("");
  const [, setRelogio] = useState(0);
  useEffect(() => onSnapshot(doc(db, "agendamentos", "_robo"), s => setUltima(s.data()?.ultima || ""), () => {}), []);
  useEffect(() => { const t = setInterval(() => setRelogio(n => n + 1), 60000); return () => clearInterval(t); }, []);
  if (!ultima) return null;
  const atrasado = Date.now() - Date.parse(ultima) > 2 * 3600000;
  const quando = new Date(ultima).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div style={{ fontSize: 12, color: atrasado ? "#B83232" : "#2D6A1F", fontWeight: atrasado ? 700 : 400 }}>
      {atrasado ? "⚠ Salesforce sem atualizar desde " : "✓ Salesforce atualizado em "}{quando}
    </div>
  );
}
