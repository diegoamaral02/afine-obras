// Cálculo das preventivas recorrentes
export const FREQUENCIAS = [[1, "Mensal"], [2, "Bimestral"], [3, "Trimestral"], [6, "Semestral"], [12, "Anual"]];

const iso = d => d.toISOString().slice(0, 10);

// Soma meses mantendo o dia escolhido (31/01 + 1 mês = 28/02; depois volta ao dia 31)
export function somarMeses(data, meses, dia) {
  const [a, m, d] = data.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(dia || d, ultimo));
  return iso(alvo);
}

const menosDias = (data, n) => { const d = new Date(data + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return iso(d); };

// Está na hora de criar a demanda?
export function devida(plano, hoje) {
  return !!plano.ativa && !!plano.proxima && hoje >= menosDias(plano.proxima, Number(plano.antecedencia) || 0);
}

// Próxima visita depois de gerar uma: uma só demanda atrasada, sem acumular as perdidas
export function proximaData(plano, hoje) {
  let data = somarMeses(plano.proxima, Number(plano.frequencia), plano.dia);
  while (data <= hoje) data = somarMeses(data, Number(plano.frequencia), plano.dia);
  return data;
}
