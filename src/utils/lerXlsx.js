// Lê o Excel "relatório formatado" exportado pelo Salesforce, no mesmo formato do CSV
const desescapar = t => t.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e.toLowerCase()]);

const textos = xml => desescapar([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(""));

export function tabelaDaPlanilha(folha, compartilhados = "") {
  const lista = [...compartilhados.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textos(m[1]));
  const linhas = [...folha.matchAll(/<row\b[^>]*?>([\s\S]*?)<\/row>/g)].map(l => {
    const celulas = {};
    for (const c of l[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const coluna = (c[1].match(/\br="([A-Z]+)/) || [])[1];
      const tipo = (c[1].match(/\bt="(\w+)"/) || [])[1];
      const corpo = c[2] || "";
      const v = (corpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const valor = tipo === "inlineStr" ? textos(corpo)
        : v === undefined ? ""
        : tipo === "s" ? lista[Number(v)] || ""
        : tipo === "str" ? desescapar(v)
        // "1.0" vira "1"; com casas decimais sai com vírgula, para 991.839 não virar novecentos mil
        : String(Number(v)).replace(".", ",");
      if (coluna && valor.trim()) celulas[coluna] = valor.trim();
    }
    return celulas;
  });
  // o cabeçalho é a primeira linha com várias colunas (antes dele vêm título e filtros)
  const inicio = linhas.findIndex(l => Object.keys(l).length >= 4);
  if (inicio < 0) return { headers: [], rows: [] };
  const colunas = Object.keys(linhas[inicio]);
  const headers = colunas.map(c => linhas[inicio][c]);
  const rows = [];
  for (const l of linhas.slice(inicio + 1)) {
    if (Object.values(l)[0] === "Total") break; // rodapé do relatório
    if (!colunas.some(c => l[c])) continue;
    rows.push(Object.fromEntries(colunas.map((c, i) => [headers[i], l[c] || ""])));
  }
  return { headers, rows };
}

export async function lerXlsx(bytes, JSZip) {
  const zip = await JSZip.loadAsync(bytes);
  const folha = await zip.file("xl/worksheets/sheet1.xml")?.async("string");
  if (!folha) throw new Error("planilha sem a primeira aba");
  const ss = zip.file("xl/sharedStrings.xml");
  return tabelaDaPlanilha(folha, ss ? await ss.async("string") : "");
}
