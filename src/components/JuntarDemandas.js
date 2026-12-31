import React, { useState } from "react";
import { updateComAuditoria } from "../services/auditoria";
import { useAuth } from "../contexts/AuthContext";
import { rotuloStatus } from "../constants/manutencao";
import { semVinculoSales, candidatas, temTrabalho, dadosDaJuncao } from "../utils/juntarDemandas";

export default function JuntarDemandas({ demanda, todas, addToast, onJuntou }) {
  const { userProfile, currentUser } = useAuth();
  const [juntando, setJuntando] = useState(false);
  const pode = userProfile?.adm || ["adm", "gestao", "gestor", "fiscal"].includes(userProfile?.departamento || userProfile?.perfil);
  if (!pode || !semVinculoSales(demanda)) return null;
  const lista = candidatas(demanda, todas);
  if (!lista.length) return null;

  async function juntar(sales) {
    const aviso = temTrabalho(sales)
      ? "\n\nATENÇÃO: a demanda do Sales também já tem fotos, materiais, equipe, observações ou OS. Esses registros ficam nela e NÃO passam para esta. Confira antes."
      : "";
    if (!window.confirm(`Juntar esta demanda com a OT ${sales.numeroOT || sales.salesforceId}?\n\nEsta continua, com os dados do Sales. A outra fica marcada como juntada e sai das listas.${aviso}`)) return;
    setJuntando(true);
    try {
      const uid = currentUser?.uid || "", nome = userProfile?.nome || currentUser?.email || "–";
      const agora = new Date().toISOString();
      await updateComAuditoria("manutencoes", demanda.id, { ...dadosDaJuncao(demanda, sales), updatedAt: agora }, uid, nome);
      await updateComAuditoria("manutencoes", sales.id, { juntadaEm: demanda.id, status: "CANCELADA", updatedAt: agora }, uid, nome);
      addToast("✓ Demandas juntadas.");
      onJuntou();
    } catch (e) {
      addToast("Erro ao juntar: " + e.message, "error");
    }
    setJuntando(false);
  }

  return (
    <div style={{ border: "1px solid #F5A623", background: "#FFF8E8", borderRadius: 8, padding: "10px 12px" }}>
      <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 4 }}>Possível duplicada na mesma agência</div>
      {lista.map(d => (
        <div key={d.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "6px 0", borderTop: "1px solid #F0E0B8" }}>
          <div style={{ fontSize: 12, minWidth: 0 }}>
            <strong>OT {d.numeroOT || d.salesforceId}</strong> · {d.titulo} · {rotuloStatus(d.status)}
          </div>
          <button type="button" className="btn btn-sm" disabled={juntando} onClick={() => juntar(d)} style={{ flexShrink: 0 }}>Juntar as duas</button>
        </div>
      ))}
    </div>
  );
}
