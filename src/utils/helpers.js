// src/utils/helpers.js

export function statusBadge(status) {
  const map = {
    // Obras
    "EM ANDAMENTO":         "badge-blue",
    "CONCLUÍDA":            "badge-green",
    "CONCLUÍDO":            "badge-green",
    "PLANEJAMENTO":         "badge-gray",
    "PARALISADA":           "badge-red",
    "PARALISADO":           "badge-red",
    "AGUARDANDO APROVAÇÃO": "badge-amber",
    // Manutenção
    "ABERTA":               "badge-red",
    "EM TRATAMENTO":        "badge-amber",
    "PAUSADO":              "badge-gray",
    "PENDÊNCIAS":           "badge-amber",
    "AGUARDANDO VALIDAÇÃO": "badge-blue",
    "AGUARDANDO PEÇAS":     "badge-amber",
    "CANCELADA":            "badge-gray",
    // Funcionários
    "ATIVO":                "badge-green",
    "AFASTADO":             "badge-amber",
    "DESLIGADO":            "badge-gray",
    // Genérico
    "NÃO INICIADO":         "badge-gray",
  };
  return map[status] || "badge-gray";
}

export function pctColor(pct) {
  if (pct === 100) return "green";
  if (pct >= 60)   return "blue";
  if (pct >= 30)   return "amber";
  return "red";
}

// Data sem hora ("2026-12-14") lida direto vira meia-noite UTC e aparece como o dia anterior
export const lerData = v => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + "T12:00:00" : v);

export function fmtDate(iso) {
  if (!iso) return "–";
  const d = iso.toDate ? iso.toDate() : lerData(iso);
  return d.toLocaleDateString("pt-BR");
}

export function initials(nome = "") {
  return nome.split(" ").map(p => p[0]).slice(0, 2).join("").toUpperCase();
}

export function todayISO() {
  return hojeBrasilia();
}

export function slugify(str) {
  return str.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]/g, "");
}

// Distância em km entre dois pontos geográficos (fórmula de Haversine)
export function distanciaKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180) * Math.cos(lat2*Math.PI/180) * Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// Retorna classe de cor por tipo de escopo
export function tipoColor(tipo) {
  const map = {
    "manutenção":  "badge-amber",
    "reforma":     "badge-blue",
    "instalação":  "badge-purple",
  };
  return map[(tipo || "").toLowerCase()] || "badge-gray";
}
