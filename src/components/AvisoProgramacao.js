// Mostra dentro da demanda a equipe programada na tela "Programar o dia"
import React from "react";

export default function AvisoProgramacao({ d }) {
  if (!d?.programadaPara) return null;
  return (
    <div style={{ border: "1px solid #F5C800", background: "#FFFBEA", borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 13 }}>
      <strong>Programada para {d.programadaPara.split("-").reverse().join("/")}</strong> · {d.equipeProgramada}
      {d.tecnicosProgramados && d.tecnicosProgramados !== d.equipeProgramada ? ` · Técnico(s): ${d.tecnicosProgramados}` : ""}
      {d.obsProgramacao && <div style={{ marginTop: 2 }}>Obs.: {d.obsProgramacao}</div>}
    </div>
  );
}
