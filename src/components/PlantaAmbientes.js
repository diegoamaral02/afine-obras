// Planta padrão da agência: a pessoa toca no ambiente e a foto fica vinculada a ele
import React from "react";

export const AMBIENTES = [
  { setor:"Área externa", itens:[["Estacionamento"],["Fachada",2],["Cobertura"]] },
  { setor:"Atendimento ao público", itens:[["Hall de entrada",2],["AA",2],["Espera atendimento",2],["Espera caixa",2],["Gerência",2],["Caixas",2]] },
  { setor:"Área interna", itens:[["Abastecimento"],["Tesouraria"],["Sala online"],["Back office"],["Circulação",4],["Copa"],["Sala de descanso"],["WC PNE"],["WC funcionários fem."],["WC funcionários masc."],["Área ociosa / disponível"]] },
];
export const ORDEM_AMBIENTES = AMBIENTES.flatMap(s => s.itens.map(i => i[0]));

export const MIN_POR_AMBIENTE = 5;
// Ambientes em que já se tirou foto, mas ainda sem o mínimo
export const ambientesIncompletos = fotos => ORDEM_AMBIENTES
  .map(nome => ({ nome, n: fotos.filter(f => f.ambiente === nome).length }))
  .filter(a => a.n > 0 && a.n < MIN_POR_AMBIENTE);
export const textoIncompletos = fotos => ambientesIncompletos(fotos).map(a => `${a.nome} (${a.n}/${MIN_POR_AMBIENTE})`).join(", ");

export default function PlantaAmbientes({ fotos, ambiente, onAmbiente }) {
  return (
    <div className="planta">
      {AMBIENTES.map(s => (
        <div key={s.setor}>
          <div className="planta-setor">{s.setor}</div>
          <div className="planta-grade">
            {s.itens.map(([nome, largura = 1]) => {
              const n = fotos.filter(f => f.ambiente === nome).length;
              return (
                <button type="button" key={nome} onClick={() => onAmbiente(nome)} aria-pressed={ambiente === nome}
                  className={`planta-amb${n >= MIN_POR_AMBIENTE ? " com" : n ? " falta" : ""}${ambiente === nome ? " sel" : ""}`} style={{ gridColumn:`span ${largura}` }}>
                  {nome}{n > 0 && <small>{n >= MIN_POR_AMBIENTE ? `${n} fotos ✓` : `${n} de ${MIN_POR_AMBIENTE}`}</small>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
