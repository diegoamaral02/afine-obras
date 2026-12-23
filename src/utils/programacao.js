// Regras da tela "Programar o dia"
const R = 6371;
export function km(a, b) {
  const rad = g => (g * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const temLocal = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && !!(p.lat || p.lng);

// Ordena pela visita mais próxima a partir da saída (linha reta); sem localização fica no fim
export function ordenarRota(paradas, saida) {
  const resto = paradas.filter(temLocal), sem = paradas.filter(p => !temLocal(p)), rota = [];
  let atual = temLocal(saida) ? saida : null, total = 0;
  while (resto.length) {
    const i = atual ? resto.reduce((m, p, k) => (km(atual, p) < km(atual, resto[m]) ? k : m), 0) : 0;
    const [p] = resto.splice(i, 1);
    const trecho = atual ? km(atual, p) : 0;
    total += trecho;
    rota.push({ ...p, trecho });
    atual = p;
  }
  return { rota: [...rota, ...sem.map(p => ({ ...p, trecho: null }))], total };
}

export function linkMaps(rota, saida) {
  const ponto = p => (temLocal(p) ? `${p.lat},${p.lng}` : p.endereco);
  const pontos = rota.map(ponto).filter(Boolean);
  if (!pontos.length) return "";
  const q = new URLSearchParams({ api: "1", destination: pontos[pontos.length - 1] });
  if (temLocal(saida)) q.set("origin", ponto(saida));
  if (pontos.length > 1) q.set("waypoints", pontos.slice(0, -1).slice(0, 9).join("|"));
  return `https://www.google.com/maps/dir/?${q}`;
}

export function somarDias(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const inicioSemana = iso => somarDias(iso, -((new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7));

// Atendida = o campo tocou em "Terminar serviço" no dia programado
export function indicador(programacoes, demandas, de, ate, diaDe) {
  const porId = new Map(demandas.map(d => [d.id, d]));
  let programadas = 0, atendidas = 0;
  programacoes.filter(p => p.dataInicio >= de && p.dataInicio <= ate).forEach(p =>
    (p.itens || []).forEach(i => {
      programadas++;
      const t = porId.get(i.id)?.concluidoCampoEm;
      if (t && diaDe(new Date(t)) === p.dataInicio) atendidas++;
    }));
  return { programadas, atendidas, pct: programadas ? Math.round((atendidas / programadas) * 100) : null };
}
