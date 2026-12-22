// Passos do serviço em botões grandes (equipe de campo)
import React from "react";
import IconeCampo from "./IconeCampo";

export default function MenuPassos({ local, endereco, onIr, passos, podeTerminar, onTerminar, aviso }) {
  const atual = passos.find(p => !p.ok)?.id;
  return (
    <div className="campo-passos">
      {local && <div className="campo-local">{local}</div>}
      {endereco && (
        <button type="button" className="campo-btn" onClick={onIr}><IconeCampo nome="mapa" /> Ir</button>
      )}
      {passos.map(p => (
        <button type="button" key={p.id} onClick={() => p.abrir()}
          className={`campo-passo${p.ok ? " ok" : p.id === atual ? " atual" : ""}`}>
          <IconeCampo nome={p.ok ? "certo" : p.icone} tam={34} />
          {p.nome}
          <span>{p.info || (p.ok ? "Pronto" : "Falta")}</span>
        </button>
      ))}
      {aviso && <div className="campo-aviso"><IconeCampo nome="alerta" /> {aviso}</div>}
      <button type="button" className={`campo-btn verde${podeTerminar ? "" : " travado"}`}
        disabled={!podeTerminar} onClick={onTerminar}>
        <IconeCampo nome={podeTerminar ? "certo" : "cadeado"} /> Terminar serviço
      </button>
    </div>
  );
}
