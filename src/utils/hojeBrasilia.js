// Data de hoje (AAAA-MM-DD) no horário de Brasília; toISOString usa UTC e vira o dia às 21h
export const hojeBrasilia = (agora = new Date()) =>
  agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
