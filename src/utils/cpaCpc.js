// Indicadores CPA e CPC da manutenção (campos importados do Salesforce)
export const META = 90;
export const REGIOES = ["Zona Leste", "Zona Sul", "Zona Norte", "Zona Oeste", "Centro", "Fora da capital", "Sem região"];

const semAcento = t => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

// Zona da capital paulista pela faixa do CEP
export function regiaoDe(cep, cidade) {
  const n = String(cep || "").replace(/\D/g, "").padStart(8, "0");
  const prefixo = Number(n) ? Number(n.slice(0, 2)) : 0;
  const c = semAcento(cidade);
  if (c && c !== "sao paulo" && c !== "sp") return "Fora da capital";
  const zona = { 1: "Centro", 2: "Zona Norte", 3: "Zona Leste", 4: "Zona Sul", 5: "Zona Oeste", 8: "Zona Leste" }[prefixo];
  if (zona) return zona;
  return prefixo ? "Fora da capital" : "Sem região";
}

export function marcado(v) {
  const t = semAcento(v);
  if (["sim", "true"].includes(t)) return true;
  if (["nao", "false"].includes(t)) return false;
  const n = t ? Number(t.replace(",", ".")) : NaN;
  return n === 1 ? true : n === 0 ? false : null;
}

// true atendida, false não atendida, null fora da conta
export function resultado(m, tipo, hoje) {
  const r = marcado(tipo === "cpa" ? m.cpaAtendido : m.cpcAtendido);
  if (r !== false) return r;
  // "não" com a demanda ainda dentro do prazo não é descumprimento
  const prazo = String((tipo === "cpa" && m.dataLimiteAtendimento) || m.dataPrevista || "").slice(0, 10);
  return m.status !== "CONCLUÍDA" && prazo >= hoje ? null : false;
}

export function indicador(lista, tipo, hoje) {
  const r = lista.map(m => resultado(m, tipo, hoje)).filter(x => x !== null);
  const ok = r.filter(Boolean).length;
  return { ok, total: r.length, pct: r.length ? Math.floor((ok / r.length) * 1000) / 10 : null };
}

export const mesDe = m => String(m.dataPrevista || "").slice(0, 7);
export const semanaDe = m => Math.ceil(Number(String(m.dataPrevista || "").slice(8, 10)) / 7);

export function ultimosMeses(hoje, n = 6) {
  const [a, mes] = hoje.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(a, mes - n + i, 1)).toISOString().slice(0, 7));
}
