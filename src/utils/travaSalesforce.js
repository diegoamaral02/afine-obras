// Demanda vinda do Salesforce: o que o Salesforce preencheu não se altera aqui (ADM e Gestão podem)
export const veioDoSales = m => !!m?.id && (m.origem === "salesforce" || !!m.salesforceId);
export const podeDestravar = u => !!u?.adm || ["adm", "gestao", "gestor"].includes(u?.departamento || u?.perfil);

// Para validar é preciso orçamento aprovado. Demanda criada à mão não tem processo de aprovação, a menos que esteja preenchido
export const aprovacaoOk = m => m?.statusAprovacao === "Aprovado" || (!m?.statusAprovacao && (!veioDoSales(m) || !!m?.semOrcamento));

// campo do formulário -> campos da demanda que dizem se o Salesforce já preencheu
const ORIGEM = {
  titulo: ["titulo"], cliente: ["cliente"], clienteId: ["clienteId", "cliente"], clienteNome: ["clienteNome"],
  agencia: ["agencia", "agenciaNome", "agenciaId"], agenciaId: ["agencia", "agenciaNome", "agenciaId"],
  logradouro: ["logradouro", "endereco"], numero: ["numero"], bairro: ["bairro"], cidade: ["cidade"], uf: ["uf"], cep: ["cep"],
  prioridade: ["prioridade"], numeroOT: ["numeroOT", "numeroCaso"], semOT: ["numeroOT", "numeroCaso"], numeroCaso: ["numeroCaso"],
  dataAbertura: ["dataAbertura"], dataPrevista: ["dataPrevista"], descExtra: ["descExtra", "descricao"],
  valorOrcamento: ["valorOrcamento"], statusAprovacao: ["statusAprovacao"],
};
const preenchido = v => !["", "(sem título)"].includes(String(v ?? "").trim());

// campo que veio vazio continua podendo ser preenchido
export const campoTravado = (m, campo) => veioDoSales(m) && (ORIGEM[campo] || []).some(k => preenchido(m[k]));

// Tira do que será gravado o que é do Salesforce. O status só muda pela entrega do campo ou pela conclusão do fiscal
export function semCamposDoSales(payload, manut, mudaStatus) {
  const gravar = { ...payload };
  Object.keys(ORIGEM).forEach(k => { if (campoTravado(manut, k)) delete gravar[k]; });
  if (!mudaStatus) { delete gravar.status; delete gravar.concluidaEm; }
  return gravar;
}
