// Junta a demanda criada à mão (S/OT) com a que entrou do Salesforce
import { mesmaAgencia } from "./proximidade";
import { chaveOT } from "./compararImportacao";

// o que a demanda que fica recebe da cópia do Sales
const DO_SALES = [
  "salesforceId", "numeroOT", "numeroCaso", "titulo", "cliente", "clienteId", "clienteNome", "agencia", "agenciaId", "agenciaNome",
  "logradouro", "endereco", "numero", "bairro", "cidade", "uf", "cep", "enderecoCompleto", "status", "statusSalesforce", "prioridade",
  "sintoma", "tipoServico", "descricao", "descExtra", "dataPrevista", "dataAbertura", "dataCriacao", "dataLimiteAtendimento",
  "criadoPorSalesforce", "statusAprovacao", "valorOrcamento", "valorServico", "numeroCotacao", "cpcAtendido", "cpaAtendido", "slaAtendimento", "slaConclusao",
];
const cancelada = d => /^CANCELAD/.test(d.status || "");
// nas demandas do Sales o campo "cliente" pode trazer o nome da agência; vale o cliente do cadastro
const comCliente = d => ({ ...d, cliente: d.clienteNome || d.cliente });

export const semVinculoSales = d => !!d && !d.salesforceId && !d.juntadaEm && !cancelada(d) && (d.semOT || !!chaveOT(d.numeroOT) || !d.numeroOT);

export function candidatas(manual, todas) {
  const k = chaveOT(manual.numeroOT);
  return todas.filter(d => d.id !== manual.id && d.salesforceId && !d.juntadaEm && !cancelada(d)
    && ((k && chaveOT(d.salesforceId) === k) || mesmaAgencia(comCliente(manual), comCliente(d))));
}

export const temTrabalho = d => ["fotos", "materiais", "observacoesLog", "alocadoIds", "custos"].some(k => d[k]?.length) || !!d.osDigital;

export function dadosDaJuncao(manual, sales) {
  const dados = { origem: "salesforce", semOT: false };
  DO_SALES.forEach(k => { if (![undefined, null, "", "(sem título)"].includes(sales[k])) dados[k] = sales[k]; });
  // serviço já entregue ou concluído aqui não volta atrás
  if (["AGUARDANDO VALIDAÇÃO", "CONCLUÍDA", "CONCLUÍDO"].includes(manual.status)) delete dados.status;
  if (!manual.lat && sales.lat) { dados.lat = sales.lat; dados.lng = sales.lng; }
  return dados;
}
