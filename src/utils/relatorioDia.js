// Relatório da programação do dia, pronto para imprimir ou salvar em PDF
const limpar = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function htmlRelatorio(data, linhas) {
  const dia = data.split("-").reverse().join("/");
  const corpo = linhas.map(l => `<tr>${[l.dia, l.agencia, l.endereco, l.tecnico, l.obs].map(v => `<td>${limpar(v)}</td>`).join("")}</tr>`).join("");
  return `<!doctype html><meta charset="utf-8"><title>Programação ${dia}</title><style>
@page{size:A4 landscape;margin:12mm}body{font:12px Arial,sans-serif;margin:0}h1{font-size:16px;margin:0 0 10px;border-bottom:3px solid #F5C800;padding-bottom:6px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}tr{break-inside:avoid}</style>
<h1>AFINE · Programação do dia ${dia}</h1><table><thead><tr><th>Dia</th><th>Agência</th><th>Endereço</th><th>Técnico</th><th>Observação</th></tr></thead><tbody>${corpo}</tbody></table>`;
}

export function abrirRelatorio(data, linhas) {
  const janela = window.open("", "_blank");
  if (!janela) return false;
  janela.document.write(htmlRelatorio(data, linhas));
  janela.document.close();
  janela.focus();
  setTimeout(() => janela.print(), 300);
  return true;
}
