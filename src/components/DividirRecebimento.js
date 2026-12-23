import React, { useState } from "react";
import Modal from "./Modal";

// No recebimento: quanto de cada item vai para a demanda; o resto fica no estoque
export default function DividirRecebimento({ itens, demandaNome, onConfirmar, onCancelar }) {
  const [para, setPara] = useState(() => itens.map(i => String(Number(i.qtd) || 0)));
  const invalido = itens.some((i, k) => !(para[k] !== "" && Number(para[k]) >= 0 && Number(para[k]) <= (Number(i.qtd) || 0)));
  const sobra = k => Math.round(((Number(itens[k].qtd) || 0) - (Number(para[k]) || 0)) * 1000) / 1000;
  const grade = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 62px 86px 62px", gap: 8, alignItems: "center" };
  return (
    <Modal title="Recebimento da compra" onClose={onCancelar}
      footer={<>
        <button className="btn" onClick={onCancelar}>Voltar</button>
        <button className="btn" onClick={() => onConfirmar(itens.map(() => 0))}>Tudo para o estoque</button>
        <button className="btn btn-primary" disabled={invalido} onClick={() => onConfirmar(para.map(Number))}>Confirmar recebimento</button>
      </>}>
      <div style={{ fontSize: 13, marginBottom: 10 }}>Para: <strong>{demandaNome || "demanda"}</strong><br />Informe quanto vai para a demanda; o resto fica no estoque.</div>
      <div style={{ ...grade, fontSize: 11, color: "#7A7A7A" }}><span>Material</span><span>Comprado</span><span>Para a demanda</span><span>Estoque</span></div>
      {itens.map((i, k) => (
        <div key={k} style={{ ...grade, borderTop: "1px solid var(--border)", padding: "8px 0", fontSize: 13 }}>
          <span>{i.nome}</span>
          <span>{i.qtd} {i.un}</span>
          <input type="number" min="0" max={i.qtd} step="any" value={para[k]} aria-label={`${i.nome} para a demanda`} style={{ width: "100%" }}
            onChange={e => setPara(p => p.map((v, n) => (n === k ? e.target.value : v)))} />
          <span style={{ color: sobra(k) > 0 ? "#2D6A1F" : "inherit", fontWeight: sobra(k) > 0 ? 700 : 400 }}>{sobra(k) > 0 ? `+${sobra(k)}` : "0"}</span>
        </div>
      ))}
      {invalido && <div style={{ color: "#B83232", fontSize: 12 }}>A quantidade para a demanda vai de zero até o total comprado.</div>}
    </Modal>
  );
}
