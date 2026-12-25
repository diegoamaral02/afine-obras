// Onde cada cliente cadastrado aparece: obras, emergencial e/ou manutenção
export const MODULOS_CLIENTE = [["obras", "Obras"], ["emergencial", "Emergencial"], ["manutencao", "Manutenção"]];

// cadastro antigo, sem a escolha, aparece em tudo
export const apareceEm = (c, modulo) => !Array.isArray(c.modulos) || c.modulos.includes(modulo);

const simples = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const nomesDe = c => [c.razaoSocial, c.nome, c.nomeFantasia].map(simples).filter(Boolean);
const ehItau = c => nomesDe(c).some(n => n.includes("itau"));

// Itaú primeiro, depois em ordem alfabética
export const clientesDoModulo = (clientes, modulo) => clientes.filter(c => apareceEm(c, modulo))
  .sort((a, b) => ehItau(b) - ehItau(a) || (a.razaoSocial || a.nome || "").localeCompare(b.razaoSocial || b.nome || ""));

export function ehDoCliente(demanda, c) {
  if (demanda.clienteId) return demanda.clienteId === c.id;
  const nomes = nomesDe(c);
  return nomes.includes(simples(demanda.clienteNome)) || nomes.includes(simples(demanda.cliente));
}

// cadastro antigo, sem a escolha: só o Itaú usa Salesforce
export const usaSalesforce = c => c.usaSalesforce ?? ehItau(c);
