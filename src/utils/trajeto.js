// Cálculos do histórico de localização
export function metros(a, b) {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) * r / 2);
  const y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}

// Descarta leituras imprecisas e coloca em ordem de horário
export function limparTrajeto(pontos) {
  return pontos.filter(p => !(p.p > 100)).sort((a, b) => a.t.localeCompare(b.t));
}

// Paradas: ficou num raio de 80 m por pelo menos 5 minutos
export function paradas(trajeto, raio = 80, minimo = 5) {
  const lista = [];
  for (let i = 0; i < trajeto.length;) {
    let j = i;
    while (j + 1 < trajeto.length && metros(trajeto[i], trajeto[j + 1]) <= raio) j++;
    const min = Math.round((new Date(trajeto[j].t) - new Date(trajeto[i].t)) / 60000);
    if (min >= minimo) {
      lista.push({ lat: trajeto[i].lat, lng: trajeto[i].lng, inicio: trajeto[i].t, fim: trajeto[j].t, min });
      i = j + 1;
    } else i++;
  }
  return lista;
}

// Trechos sem envio por mais de 10 minutos não são ligados no mapa
export function trechos(trajeto, maximo = 10) {
  const partes = [];
  trajeto.forEach((p, i) => {
    if (!i || new Date(p.t) - new Date(trajeto[i - 1].t) > maximo * 60000) partes.push([]);
    partes[partes.length - 1].push(p);
  });
  return partes;
}

export const DIAS_HISTORICO = 90;

export function diaDeCorte(hoje = new Date()) {
  const d = new Date(hoje);
  d.setDate(d.getDate() - (DIAS_HISTORICO - 1));
  return d.toLocaleDateString("en-CA"); // dias anteriores a este são apagados
}
