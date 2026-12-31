import { STATUS_ABERTOS } from "../constants/manutencao";
import { aprovacaoOk } from "../utils/travaSalesforce";
import { pendente, diasAte } from "../utils/prioridades";

export const SEM_FISCAL = "__sem__";
export const chaveFiscal = m => String(m.responsavelNome || "").trim().toLowerCase() || m.responsavelId || SEM_FISCAL;

const aberta = m => STATUS_ABERTOS.includes(m.status);
const prazo = m => String(m.dataPrevista || "").slice(0, 10);

export const ACOES = [
  { id: "atrasadas", rotulo: "Atrasadas",            cor: "#B83232", fundo: "#FCEAEA", passa: (m, hoje) => aberta(m) && !!prazo(m) && prazo(m) < hoje },
  { id: "vence3",    rotulo: "Vencem em 3 dias",     cor: "#8A5A00", fundo: "#FFF3CD", passa: (m, hoje) => aberta(m) && !!prazo(m) && diasAte(prazo(m), hoje) >= 0 && diasAte(prazo(m), hoje) <= 3 },
  { id: "validar",   rotulo: "Validar serviço",      cor: "#185FA5", fundo: "#E8F1FB", passa: m => m.status === "AGUARDANDO VALIDAÇÃO" && aprovacaoOk(m) },
  { id: "vistoria",  rotulo: "Fazer vistoria",       cor: "#333",    fundo: "#F1EFE8", passa: (m, hoje, orcado) => aberta(m) && pendente(m, "vistoria", orcado) },
  { id: "orcamento", rotulo: "Enviar orçamento",     cor: "#333",    fundo: "#F1EFE8", passa: (m, hoje, orcado) => aberta(m) && pendente(m, "orcamento", orcado) },
  { id: "programar", rotulo: "Vistoria e orçamento", cor: "#333",    fundo: "#F1EFE8", passa: (m, hoje, orcado) => aberta(m) && (pendente(m, "vistoria", orcado) || pendente(m, "orcamento", orcado)) },
  { id: "paradas",   rotulo: "Pendências e pausadas", cor: "#333",   fundo: "#F1EFE8", passa: m => ["PENDÊNCIAS", "PAUSADO"].includes(m.status) },
];

const dataBR = d => String(d).slice(0, 10).split("-").reverse().slice(0, 2).join("/");

// Próximo passo do fiscal em cada demanda (coluna "Ação do fiscal")
export function acaoDoFiscal(m, hoje, orcado) {
  if (!aberta(m)) return null;
  const a = (texto, cor, fundo) => ({ texto, cor, fundo });
  const urgente = ["#B83232", "#FCEAEA"], atencao = ["#8A5A00", "#FFF3CD"], agir = ["#185FA5", "#E8F1FB"], espera = ["#555", "#F1EFE8"];
  if (m.status === "AGUARDANDO VALIDAÇÃO") {
    if (aprovacaoOk(m)) return a("Validar serviço", ...agir);
    if (m.statusAprovacao === "Rejeitado") return a("Revisar orçamento", ...urgente);
    return m.statusAprovacao === "Aguardando Aprovação" || orcado ? a("Cobrar aprovação", ...atencao) : a("Enviar orçamento", ...atencao);
  }
  if (m.status === "PENDÊNCIAS") return a("Resolver pendência", ...urgente);
  if (m.status === "AGUARDANDO PEÇAS") return a("Acompanhar peças", ...espera);
  if (m.status === "PAUSADO") return a("Retomar serviço", ...atencao);
  if (m.statusAprovacao === "Rejeitado") return a("Revisar orçamento", ...urgente);
  if (m.statusAprovacao === "Aguardando Aprovação") return a("Cobrar aprovação", ...espera);
  if (m.statusAprovacao === "Aprovado") {
    return m.status === "EM ANDAMENTO" ? a("Acompanhar execução", ...espera) : a("Programar execução", ...agir);
  }
  if (orcado) return a("Cobrar aprovação", ...espera);
  const vistoria = String(m.dataVistoria || "").slice(0, 10);
  if (!vistoria) return a("Programar vistoria", ...atencao);
  return vistoria > hoje ? a(`Vistoria em ${dataBR(vistoria)}`, ...espera) : a("Enviar orçamento", ...atencao);
}
