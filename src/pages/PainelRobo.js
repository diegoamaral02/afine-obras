import React, { useEffect, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";

const ACOES = { atualizar: "Atualizar agora", cpa: "Atualizar CPA agora", versao: "Procurar versão nova", salvar: "Salvar no Salesforce", teste: "Somente teste" };
const caixa = { border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 14, marginBottom: 14, color: "#333" };
const botao = { border: "1px solid var(--border)", borderRadius: 8, background: "#fff", padding: "10px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", color: "#185FA5" };

const haQuanto = ms => ms < 90000 ? "agora há pouco" : ms < 3600000 ? `há ${Math.round(ms / 60000)} min`
  : ms < 86400000 ? `há ${Math.round(ms / 3600000)} h` : `há ${Math.round(ms / 86400000)} dia(s)`;

export default function PainelRobo() {
  const { userProfile } = useAuth();
  const podeVer = userProfile?.adm || ["adm", "gestao", "gestor"].includes(userProfile?.departamento || userProfile?.perfil);
  const [estado, setEstado] = useState(null);
  const [aviso, setAviso] = useState("");
  const [agora, setAgora] = useState(Date.now());

  useEffect(() => {
    if (!podeVer) return undefined;
    const parar = onSnapshot(doc(db, "agendamentos", "_roboStatus"), s => setEstado(s.data() || null), () => setAviso("Sem acesso aos dados do robô."));
    const relogio = setInterval(() => setAgora(Date.now()), 10000);
    return () => { parar(); clearInterval(relogio); };
  }, [podeVer]);

  if (!podeVer) return <div style={{ padding: 20 }}>Tela restrita a ADM e Gestão.</div>;

  const visto = estado?.visto ? new Date(estado.visto).getTime() : 0;
  const ligado = !!visto && agora - visto < 100000;

  async function enviar(acao) {
    if (acao === "salvar" && !window.confirm("O robô passará a gravar o CPA no Salesforce de verdade. Confirma?")) return;
    try {
      await setDoc(doc(db, "agendamentos", "_roboComando"), { id: Date.now(), acao, por: userProfile?.nome || "" });
      setAviso(`Comando enviado: ${ACOES[acao]}. O robô responde em alguns segundos.`);
    } catch { setAviso("Não foi possível enviar o comando."); }
  }
  const acionar = acao => (
    <button type="button" style={{ ...botao, opacity: ligado ? 1 : 0.5 }} disabled={!ligado} onClick={() => enviar(acao)}>{ACOES[acao]}</button>
  );

  return (
    <div style={{ padding: 16, maxWidth: 960 }}>
      <h2 style={{ marginBottom: 12 }}>Robô AFINE</h2>

      <div style={{ ...caixa, borderColor: ligado ? "#2D6A1F" : "#B83232" }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: ligado ? "#2D6A1F" : "#B83232" }}>
          ● {ligado ? "Ligado" : visto ? `Sem sinal ${haQuanto(agora - visto)}` : "O robô ainda não enviou sinal"}
        </div>
        {!ligado && <div style={{ fontSize: 12, marginTop: 4 }}>Confira no computador do robô se ele está ligado, com internet, com o robô aberto e com o AFINE logado.</div>}
        {estado && <>
          <div style={{ fontSize: 13, marginTop: 6 }}>Versão {estado.versao} · Modo: <strong>{estado.salvarCpa ? "SALVANDO no portal" : "somente teste"}</strong> · CPA salvos hoje: <strong>{estado.cpaHoje}</strong></div>
          <div style={{ fontSize: 13, marginTop: 4 }}>{estado.situacao}</div>
          {ligado && estado.precisaLogin && <div style={{ fontSize: 13, marginTop: 8, fontWeight: 700, color: "#B83232" }}>O robô parou: falta fazer login no computador dele.</div>}
        </>}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {acionar("atualizar")}{acionar("cpa")}{acionar("versao")}
        {estado && acionar(estado.salvarCpa ? "teste" : "salvar")}
      </div>
      {aviso && <div style={{ fontSize: 12, marginBottom: 12 }}>{aviso}</div>}

      <div style={caixa}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Registro (mais recente primeiro)</div>
        <div style={{ maxHeight: 420, overflow: "auto", fontSize: 12, fontFamily: "monospace" }}>
          {(estado?.registro || []).slice().reverse().map((l, i) => (
            <div key={i} style={{ padding: "3px 0", whiteSpace: "pre-wrap", borderBottom: "1px solid var(--border)", color: /NÃO|falhou|Falhou|Parado/.test(l) ? "#B83232" : "#333" }}>{l}</div>
          ))}
          {!estado?.registro?.length && <div>Nada registrado ainda.</div>}
        </div>
      </div>
    </div>
  );
}
