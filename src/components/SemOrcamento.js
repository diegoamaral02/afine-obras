// Demanda do Salesforce que não passa por orçamento: ADM ou Gestão libera a validação, com motivo
import React, { useState } from "react";
import { updateComAuditoria } from "../services/auditoria";
import { useAuth } from "../contexts/AuthContext";
import { aprovacaoOk, podeDestravar } from "../utils/travaSalesforce";

export default function SemOrcamento({ demanda, addToast, onLiberou }) {
  const { userProfile, currentUser } = useAuth();
  const [salvando, setSalvando] = useState(false);
  const lib = demanda.semOrcamento;

  if (lib && !demanda.statusAprovacao) return (
    <div style={{ fontSize: 12, color: "#555", background: "#F1EFE8", borderRadius: 8, padding: "8px 12px" }}>
      <strong>Sem necessidade de orçamento</strong>, liberado por {lib.porNome} em {new Date(lib.em).toLocaleDateString("pt-BR")}. Motivo: {lib.motivo}
    </div>
  );
  // com orçamento ou processo de aprovação em andamento não há o que liberar
  if (!podeDestravar(userProfile) || aprovacaoOk(demanda) || demanda.statusAprovacao || demanda.valorOrcamento
    || /^(CONCLU|CANCELAD)/.test(demanda.status || "")) return null;

  async function liberar() {
    const motivo = window.prompt("Por que esta demanda não precisa de orçamento?")?.trim();
    if (!motivo) return;
    setSalvando(true);
    try {
      const uid = currentUser?.uid || "", nome = userProfile?.nome || currentUser?.email || "–";
      const em = new Date().toISOString();
      await updateComAuditoria("manutencoes", demanda.id, { semOrcamento: { motivo, porId: uid, porNome: nome, em }, updatedAt: em }, uid, nome);
      addToast("✓ Liberada sem orçamento.");
      onLiberou();
    } catch (e) {
      addToast("Erro ao liberar: " + e.message, "error");
    }
    setSalvando(false);
  }

  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", border: "1px solid var(--borda)", borderRadius: 8, padding: "8px 12px" }}>
      <span style={{ fontSize: 12, color: "#555" }}>Sem orçamento no Sales. Para concluir, é preciso liberar.</span>
      <button type="button" className="btn btn-sm" disabled={salvando} onClick={liberar}>Não precisa de orçamento</button>
    </div>
  );
}
