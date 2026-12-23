// Planta padrão da agência: a pessoa toca no ambiente e a foto fica vinculada a ele
import React from "react";

export const AMBIENTES = [
  { setor:"Área externa", itens:[["Estacionamento"],["Fachada",2],["Cobertura"]] },
  { setor:"Atendimento ao público", itens:[["Hall de entrada",2],["AA",2],["Espera atendimento",2],["Espera caixa",2],["Gerência",2],["Caixas",2]] },
  { setor:"Área interna", itens:[["Abastecimento"],["Tesouraria"],["Sala online"],["Back office"],["Circulação",4],["Copa"],["Sala de descanso"],["WC PNE"],["WC funcionários fem."],["WC funcionários masc."],["Área ociosa / disponível"]] },
];
export const ORDEM_AMBIENTES = AMBIENTES.flatMap(s => s.itens.map(i => i[0]));

export const MIN_POR_MOMENTO = 5; // 5 antes e 5 depois em cada ambiente fotografado

const contar = (fotos, nome) => {
  const doAmbiente = fotos.filter(f => f.ambiente === nome && !f.croqui);
  const depois = doAmbiente.filter(f => f.momento === "depois").length;
  return { nome, total: doAmbiente.length, depois, antes: doAmbiente.length - depois };
};
const completo = a => a.antes >= MIN_POR_MOMENTO && a.depois >= MIN_POR_MOMENTO;

export const ambientesUsados = fotos => ORDEM_AMBIENTES.map(n => contar(fotos, n)).filter(a => a.total > 0);
export const ambientesOk = fotos => { const u = ambientesUsados(fotos); return u.length > 0 && u.every(completo); };
export const textoPendencias = fotos => {
  const usados = ambientesUsados(fotos);
  if (!usados.length) return "Tire as fotos pelos ambientes: 5 antes e 5 depois.";
  return usados.filter(a => !completo(a)).map(a => `${a.nome} (antes ${Math.min(a.antes, 5)}/5, depois ${Math.min(a.depois, 5)}/5)`).join(", ");
};
export const resumoAmbientes = fotos => {
  const u = ambientesUsados(fotos);
  return u.length ? `${u.filter(completo).length} de ${u.length} ambiente(s)` : "nenhum ambiente";
};

export default function PlantaAmbientes({ fotos, ambiente, onAmbiente }) {
  return (
    <div className="planta">
      {AMBIENTES.map(s => (
        <div key={s.setor}>
          <div className="planta-setor">{s.setor}</div>
          <div className="planta-grade">
            {s.itens.map(([nome, largura = 1]) => {
              const a = contar(fotos, nome), n = a.total;
              return (
                <button type="button" key={nome} onClick={() => onAmbiente(nome)} aria-pressed={ambiente === nome}
                  className={`planta-amb${n ? (completo(a) ? " com" : " falta") : ""}${ambiente === nome ? " sel" : ""}`} style={{ gridColumn:`span ${largura}` }}>
                  {nome}{n > 0 && <small>{completo(a) ? `${n} fotos ✓` : `A ${a.antes} · D ${a.depois}`}</small>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
