// Regras da tela "Programar o dia"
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
