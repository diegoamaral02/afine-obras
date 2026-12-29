import React from "react";
import { STATUS_ABERTOS } from "../constants/manutencao";
import { pendente, diasAte, textoPrazo } from "../utils/prioridades";

export const SEM_FISCAL = "__sem__";
export const chaveFiscal = m => String(m.responsavelNome || "").trim().toLowerCase() || m.responsavelId || SEM_FISCAL;

const aberta = m => STATUS_ABERTOS.includes(m.status);
const prazo = m => String(m.dataPrevista || "").slice(0, 10);

export const ACOES = [
  { id: "atrasadas", rotulo: "Atrasadas",            cor: "#B83232", fundo: "#FCEAEA", passa: (m, hoje) => aberta(m) && !!prazo(m) && prazo(m) < hoje },
  { id: "vence3",    rotulo: "Vencem em 3 dias",     cor: "#8A5A00", fundo: "#FFF3CD", passa: (m, hoje) => aberta(m) && !!prazo(m) && diasAte(prazo(m), hoje) >= 0 && diasAte(prazo(m), hoje) <= 3 },
  { id: "validar",   rotulo: "Validar serviço",      cor: "#185FA5", fundo: "#E8F1FB", passa: m => m.status === "AGUARDANDO VALIDAÇÃO" },
  { id: "vistoria",  rotulo: "Fazer vistoria",       cor: "#333",    fundo: "#F1EFE8", passa: (m, hoje, orcado) => aberta(m) && pendente(m, "vistoria", orcado) },
  { id: "orcamento", rotulo: "Enviar orçamento",     cor: "#333",    fundo: "#F1EFE8", passa: (m, hoje, orcado) => aberta(m) && pendente(m, "orcamento", orcado) },
  { id: "paradas",   rotulo: "Pendências e pausadas", cor: "#333",   fundo: "#F1EFE8", passa: m => ["PENDÊNCIAS", "PAUSADO"].includes(m.status) },
];

const dataBR = d => String(d).slice(0, 10).split("-").reverse().slice(0, 2).join("/");

// Próximo passo do fiscal em cada demanda (coluna "Ação do fiscal")
export function acaoDoFiscal(m, hoje, orcado) {
  if (!aberta(m)) return null;
  const a = (texto, cor, fundo) => ({ texto, cor, fundo });
  const urgente = ["#B83232", "#FCEAEA"], atencao = ["#8A5A00", "#FFF3CD"], agir = ["#185FA5", "#E8F1FB"], espera = ["#555", "#F1EFE8"];
  if (m.status === "AGUARDANDO VALIDAÇÃO") return a("Validar serviço", ...agir);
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

export default function ResumoFiscal({ demandas, selecionado, onSelecionar, acao, onAcao, onAbrir, hoje, foiOrcado }) {
  const grupos = {};
  demandas.filter(aberta).forEach(m => {
    const k = chaveFiscal(m);
    if (!grupos[k]) grupos[k] = { nome: m.responsavelNome || "Sem nome", total: 0 };
    grupos[k].total++;
  });
  const semFiscal = grupos[SEM_FISCAL]?.total || 0;
  const fiscais = Object.entries(grupos).filter(([k]) => k !== SEM_FISCAL).sort((a, b) => a[1].nome.localeCompare(b[1].nome));
  const totalAbertas = demandas.filter(aberta).length;

  const botao = (id, texto, alerta) => {
    const ativo = selecionado === id;
    return (
      <button key={id || "todos"} type="button" aria-pressed={ativo} onClick={() => onSelecionar(id)}
        style={{ border: `2px solid ${ativo ? "#185FA5" : alerta ? "#B83232" : "var(--border)"}`, background: ativo ? "#E8F1FB" : "#fff",
          color: ativo ? "#185FA5" : alerta ? "#B83232" : "#333", borderRadius: 8, padding: "8px 14px", fontSize: 14, fontWeight: ativo ? 700 : 500, cursor: "pointer" }}>
        {texto}
      </button>
    );
  };

  const doFiscal = selecionado ? demandas.filter(m => chaveFiscal(m) === selecionado) : [];
  const nome = grupos[selecionado]?.nome || doFiscal[0]?.responsavelNome || "";

  // primeiro o que já venceu, depois o que está para vencer, depois o que espera validação
  const comecar = [];
  for (const a of ACOES.slice(0, 3)) {
    doFiscal.filter(m => a.passa(m, hoje, foiOrcado(m)) && !comecar.some(x => x.m.id === m.id))
      .sort((x, y) => (prazo(x) || "9999").localeCompare(prazo(y) || "9999"))
      .forEach(m => comecar.push({ m, a }));
  }

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Fiscal responsável</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {botao("", `Todos · ${totalAbertas}`)}
        {fiscais.map(([k, g]) => botao(k, `${g.nome} · ${g.total}`))}
        {semFiscal > 0 && botao(SEM_FISCAL, `Sem fiscal · ${semFiscal}`, true)}
      </div>

      {selecionado && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 12, marginTop: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
            {selecionado === SEM_FISCAL ? "Demandas sem fiscal" : `O que ${nome || "o fiscal"} precisa fazer`}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 8 }}>
            {ACOES.map(a => {
              const qtd = doFiscal.filter(m => a.passa(m, hoje, foiOrcado(m))).length;
              return (
                <button key={a.id} type="button" aria-pressed={acao === a.id} onClick={() => onAcao(acao === a.id ? "" : a.id)}
                  style={{ textAlign: "left", border: `2px solid ${acao === a.id ? a.cor : "transparent"}`, borderRadius: 8, padding: "8px 10px", background: a.fundo, color: a.cor, cursor: "pointer" }}>
                  <div style={{ fontSize: 24, fontWeight: 700 }}>{qtd}</div>
                  <div style={{ fontSize: 12 }}>{a.rotulo}</div>
                </button>
              );
            })}
          </div>
          {comecar.length > 0 && <div style={{ fontSize: 12, fontWeight: 700, margin: "10px 0 2px" }}>Comece por estas</div>}
          {comecar.slice(0, 5).map(({ m, a }) => (
            <button key={m.id} type="button" onClick={() => onAbrir(m)}
              style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, width: "100%", textAlign: "left", border: "none", borderBottom: "1px solid var(--border)", background: "none", padding: "7px 0", fontSize: 12, cursor: "pointer", color: "#333" }}>
              <span><strong>{m.numeroCaso || m.numeroOT || "S/OT"}</strong> · {m.agencia || m.cliente || m.titulo}</span>
              <span style={{ color: a.cor, fontWeight: 700 }}>{a.id === "validar" ? "validar serviço" : textoPrazo(prazo(m), hoje)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
