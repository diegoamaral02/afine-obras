// Ícones de linha do menu
const TRACOS = {
  "/": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "/painel-manutencao": "M4 20V10M10 20V4M16 20v-7M2 20h20",
  "/importacao-salesforce": "M12 4v11M7 10l5 5 5-5M4 20h16",
  "/rastreamento": "M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  "/programar": "M6 19a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM8 17h7a3 3 0 000-6H9a3 3 0 010-6h7",
  "/calendario": "M4 5h16v16H4zM4 10h16M9 3v4M15 3v4",
  "/obras": "M4 21V4h10v17M14 9h6v12M2 21h20M8 8h2M8 12h2M8 16h2",
  "/emergencial": "M12 3l10 18H2zM12 10v5M12 18v.5",
  "/manutencao": "M14.5 6a4 4 0 0 0 5 5L10 20.5 3.500 14 13 4.500a4 4 0 0 0 1.500 1.500z",
  "/gerenciamento": "M6 4h12v17H6zM9 4V3h6v1M9 10h6M9 14h6",
  "/compras": "M3 4h3l2 11h10l2-8H7M9 20v.5M17 20v.5",
  "/materiais": "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  "/ferramentas": "M14 4l6 6-3 3-6-6zM12 9l-9 9 3 3 9-9",
  "/fornecedores": "M2 6h12v11H2zM14 10h4l4 4v3h-8M6 20v.5M18 20v.5",
  "/comercial/clientes": "M4 21V3h16v18M2 21h20M8 7h2M14 7h2M8 11h2M14 11h2M10 21v-5h4v5",
  "/equipe": "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-7 13-7 14 0M16 4a4 4 0 0 1 0 7M18 15c2 1 3.500 3 4 6",
  "/funcionarios": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-6 15-6 16 0",
  "/ponto": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l4 2",
  "/financeiro": "M12 3v18M17 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H6",
  "/despesas": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  "/bi": "M3 17l6-6 4 4 8-8M15 7h6v6",
  "/checklist-templates": "M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2",
  "/analistas": "M5 3h14v18H5zM12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 17c1-3 7-3 8 0",
  "/garantias": "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5",
  "/robo": "M5 9h14v10H5zM12 9V5M12 4v.5M9 13v.5M15 13v.5M9 16h6M2 13v3M22 13v3",
  "/audit-log": "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15 15l6 6",
};

export default function IconeMenu({ rota }) {
  return (
    <svg className="nav-svg" viewBox="0 0 24 24" aria-hidden="true">
      <path d={TRACOS[rota] || TRACOS["/"]} />
    </svg>
  );
}
