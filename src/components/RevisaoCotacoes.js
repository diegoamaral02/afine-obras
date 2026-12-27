// Revisão e gravação dos valores orçados vindos do relatório de cotações
import { carimbar } from "../utils/tempos";
import React, { useEffect, useRef, useState } from "react";
import { collection, doc, getDocsFromServer, writeBatch, Timestamp } from "firebase/firestore";
import { lancarReceber, idsParaReceber } from "../utils/receber";
import { db } from "../firebase";
import { compararCotacoes } from "../utils/compararCotacoes";
import { valorServicoSugerido } from "../utils/compararImportacao";

const GRUPOS = [
  { tipo: "novo",     titulo: "Valor novo",     cor: "#10B981" },
  { tipo: "alterado", titulo: "Valor alterado", cor: "#F59E0B" },
  { tipo: "igual",    titulo: "Sem mudança",    cor: "#6B7280" },
];
const fmt = v => `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`;

export default function RevisaoCotacoes({ linhas, colunas, onSair, auto, onFim }) {
  const jaGravou = useRef(false);
  const [analise, setAnalise] = useState(null);
  const [grupo, setGrupo] = useState("novo");
  const [preencher, setPreencher] = useState(true);
  const [estado, setEstado] = useState("lendo"); // lendo | revisao | gravando | fim
  const [erro, setErro] = useState("");
  const [gravadas, setGravadas] = useState(0);

  useEffect(() => {
    getDocsFromServer(collection(db, "manutencoes"))
      .then(snap => {
        setAnalise(compararCotacoes(linhas, colunas, snap.docs.map(d => ({ ...d.data(), id: d.id }))));
        setEstado("revisao");
      })
      .catch(e => setErro("Erro ao comparar com o sistema: " + e.message));
  }, [linhas, colunas]);

  // modo automático: grava assim que a comparação termina
  useEffect(() => {
    if (!auto || jaGravou.current) return;
    if (erro) { jaGravou.current = true; onFim({ erro }); }
    else if (estado === "revisao" && analise) {
      jaGravou.current = true;
      if (paraGravar.length) gravar(); else onFim({ ok: true, cotacoes: 0 });
    }
  });
  const avisou = useRef(false);
  useEffect(() => {
    if (!auto || avisou.current) return;
    if (estado === "fim") { avisou.current = true; onFim({ ok: true, cotacoes: gravadas }); }
    else if (erro && jaGravou.current) { avisou.current = true; onFim({ erro }); }
  });

  if (erro && !analise) return <div style={{ color: "#dc2626" }}>⚠️ {erro} <button className="btn" onClick={onSair}>Voltar</button></div>;
  if (!analise) return <div style={{ padding: 16, fontSize: 13 }}>Comparando com o sistema…</div>;

  // undefined quando o valor do serviço não muda
  const novoServico = i => {
    const status = i.statusAtual || (preencher ? i.aprovacao : "");
    const v = valorServicoSugerido(status, i.valor, i.servicoAtual, i.antes);
    return Number(v || 0) === Number(i.servicoAtual || 0) ? undefined : v;
  };
  const paraGravar = analise.itens
    .map(i => {
      const servico = novoServico(i);
      const marcos = preencher && i.aprovacao
        ? carimbar("manutencoes", { status: i.demandaStatus }, { statusAprovacao: i.aprovacao }, new Date().toISOString()) : {};
      return { id: i.id, dados: {
        ...(Object.keys(marcos).length ? { marcos } : {}),
        ...i.mudancas,
        ...(preencher && i.aprovacao ? { statusAprovacao: i.aprovacao } : {}),
        ...(servico !== undefined ? { valorServico: servico } : {}),
      } };
    })
    .filter(i => Object.keys(i.dados).length > 0);
  const aprovacoes = analise.itens.filter(i => i.aprovacao).length;
  const lista = analise.itens.filter(i => i.tipo === grupo);
  const celula = { padding: "5px 10px", borderBottom: "1px solid var(--border)" };

  async function gravar() {
    setEstado("gravando");
    setErro("");
    let feitas = 0;
    try {
      const agora = Timestamp.now();
      for (let i = 0; i < paraGravar.length; i += 450) {
        const lote = paraGravar.slice(i, i + 450);
        const batch = writeBatch(db);
        lote.forEach(({ id, dados }) => batch.set(doc(db, "manutencoes", id), { ...dados, updatedAt: agora }, { merge: true }));
        await batch.commit();
        feitas += lote.length;
      }
      await lancarReceber(...idsParaReceber(paraGravar)).catch(e => console.error("Contas a receber:", e));
      setGravadas(feitas);
      setEstado("fim");
    } catch (e) {
      setErro(`Erro ao gravar (${feitas} já gravadas): ${e.message}`);
      setEstado("revisao");
    }
  }

  if (estado === "fim") {
    return (
      <div>
        <div style={{ background: "#ecfdf5", border: "1px solid #6ee7b7", borderRadius: 8, padding: "14px 16px", marginBottom: 16, fontSize: 13 }}>
          <span className="emo">✅</span> {gravadas} demanda(s) atualizadas com os dados das cotações.
        </div>
        <button className="btn btn-primary" onClick={onSair}>+ Nova importação</button>
      </div>
    );
  }

  return (
    <div>
      <div style={{ fontSize: 12, color: "var(--cinza-med)", marginBottom: 10 }}>
        <strong>Arquivo de cotações.</strong> Cada OT recebe o valor da cotação aprovada ou, sem aprovada, o da mais recente. Canceladas e rascunhos ficam de fora.
        {analise.semDemanda > 0 && ` ${analise.semDemanda} OT(s) não existem no sistema e serão ignoradas.`}
      </div>
      {erro && <div style={{ color: "#dc2626", fontSize: 13, marginBottom: 10 }}>⚠️ {erro}</div>}

      <div className="kpi-row">
        {GRUPOS.map(g => (
          <div key={g.tipo} className="kpi-card" onClick={() => setGrupo(g.tipo)}
            style={{ borderLeftColor: g.cor, cursor: "pointer", boxShadow: grupo === g.tipo ? `0 0 0 2px ${g.cor}` : "none" }}>
            <div className="kpi-label">{g.titulo}</div>
            <div className="kpi-value">{analise.itens.filter(i => i.tipo === g.tipo).length}</div>
          </div>
        ))}
      </div>

      {aprovacoes > 0 && (
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 12, cursor: "pointer" }}>
          <input type="checkbox" checked={preencher} onChange={e => setPreencher(e.target.checked)} style={{ width: 15, height: 15 }} />
          <span>Preencher o status de aprovação de <strong>{aprovacoes} demanda(s)</strong> que estão sem nenhum, usando o status da cotação. Quem já tem status não muda.</span>
        </label>
      )}

      <div style={{ overflowX: "auto", marginBottom: 20 }}>
        <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {["OT", "Agência", "Cotação", "Valor orçado", "Valor do serviço", "Aprovação preenchida"].map(h => (
                <th key={h} style={{ padding: "7px 10px", textAlign: "left", borderBottom: "1px solid var(--border)" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, 100).map(i => (
              <tr key={i.id}>
                <td style={{ ...celula, fontFamily: "monospace", fontSize: 11 }}>{i.ot}</td>
                <td style={celula}>{i.agencia}</td>
                <td style={celula}>{i.numero}</td>
                <td style={{ ...celula, whiteSpace: "nowrap" }}>
                  {i.tipo === "alterado" && <span style={{ color: "var(--cinza-med)" }}>{fmt(i.antes)} → </span>}
                  <strong>{fmt(i.valor)}</strong>
                </td>
                <td style={{ ...celula, whiteSpace: "nowrap" }}>
                  {novoServico(i) === undefined ? "sem mudança" : novoServico(i) ? fmt(novoServico(i)) : "zerado (rejeitado)"}
                </td>
                <td style={celula}>{preencher && i.aprovacao ? i.aprovacao : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {lista.length === 0 && <div style={{ textAlign: "center", padding: 16, fontSize: 12, color: "var(--cinza-med)" }}>Nenhuma demanda neste grupo</div>}
        {lista.length > 100 && <div style={{ textAlign: "center", padding: 8, fontSize: 12, color: "var(--cinza-med)" }}>… e mais {lista.length - 100}</div>}
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn" onClick={onSair} disabled={estado === "gravando"}>Cancelar</button>
        <button className="btn btn-primary" onClick={gravar} disabled={estado === "gravando" || paraGravar.length === 0}>
          {estado === "gravando" ? "Gravando…" : paraGravar.length === 0 ? "Nada a gravar" : `Confirmar e gravar ${paraGravar.length} demanda(s)`}
        </button>
      </div>
    </div>
  );
}
