// Ícones grandes da visão de campo
import React from "react";

const TRACOS = {
  mapa: "M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  play: "M7 4l13 8-13 8z",
  alerta: "M12 3l10 18H2zM12 10v5M12 18v.5",
  data: "M4 5h16v16H4zM4 10h16M9 3v4M15 3v4",
  chave: "M14.5 6a4 4 0 0 0 5 5L10 20.5 3.5 14 13 4.5a4 4 0 0 0 1.5 1.5z",
  relogio: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l4 2",
  volta: "M19 12H5M11 6l-6 6 6 6",
  certo: "M4 13l5 5L20 7",
  camera: "M3 8h4l2-3h6l2 3h4v12H3zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  foto: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  chaves: "M8 15a5 5 0 1 1 4-2h9v4h-3v3h-4v-5",
  caneta: "M4 20l4-1L20 7l-3-3L5 16zM14 20h7",
  cadeado: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  material: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  dinheiro: "M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  bomba: "M4 21V4h10v17M2 21h14M7 7h4v4H7zM14 10h3v7a2 2 0 0 0 3 0V8l-3-3",
  comida: "M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 2-4 6-3 10h3",
  cama: "M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  pessoa: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-6 15-6 16 0",
  cartao: "M3 6h18v12H3zM3 10h18",
  pix: "M12 3l9 9-9 9-9-9z",
  painel: "M4 17a9 9 0 1 1 16 0zM12 14l4-4",
  nota: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  predio: "M5 21V3h14v18M3 21h18M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5",
  guindaste: "M7 21V3M4 21h6M7 4h13l-13 5M18 4v8M16 12h4v3h-4z",
  raio: "M13 2L4 14h7l-1 8 9-12h-7z",
  sair: "M10 4H4v16h6M9 12h12M17 8l4 4-4 4",
};

export default function IconeCampo({ nome, tam = 28 }) {
  return (
    <svg className="ic-campo" viewBox="0 0 24 24" width={tam} height={tam} aria-hidden="true">
      <path d={TRACOS[nome]} />
    </svg>
  );
}
