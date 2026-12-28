// Preventivas recorrentes (contratos com visita periódica)
import React, { useEffect, useState } from "react";
import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { FREQUENCIAS } from "../utils/preventivas";
import gerarPreventivas from "../services/gerarPreventivas";
import { isCampo, isExterno } from "../constants/departamentos";
import { clientesDoModulo } from "../utils/clientesModulo";
import { fmtDate } from "../utils/helpers";

const VAZIO = { clienteId: "", agenciaId: "", agencia: "", titulo: "", frequencia: 1, proxima: "", antecedencia: 7, responsavelId: "" };

export default function Preventivas({ clientes, funcionarios, addToast }) {
  const [planos, setPlanos] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  useEffect(() => onSnapshot(collection(db, "preventivas"),
    s => setPlanos(s.docs.map(d => ({ id: d.id, ...d.data() }))),
    () => addToast("Sem permissão para ler as preventivas.", "error")), [addToast]);

  const lista = clientesDoModulo(clientes || [], "manutencao");
  const cliente = (clientes || []).find(c => c.id === form.clienteId);
  const agencias = cliente?.agencias || [];
  const fiscais = (funcionarios || []).filter(f => !isCampo(f) && !isExterno(f));

  function limpar() { setForm(VAZIO); setEditando(null); }

  async function salvar(e) {
    e.preventDefault();
    if (!cliente || !form.titulo.trim() || !form.proxima) { addToast("Preencha cliente, serviço e a data da próxima visita.", "error"); return; }
    setSalvando(true);
    const ag = agencias.find(a => a.id === form.agenciaId);
    const fiscal = fiscais.find(f => f.id === form.responsavelId);
    const dados = {
      clienteId: cliente.id, cliente: cliente.razaoSocial || cliente.nome || "",
      agenciaId: ag?.id || "", agencia: ag?.nome || form.agencia.trim(),
      logradouro: ag?.endereco || "", numero: ag?.numero || "", bairro: ag?.bairro || "", cidade: ag?.cidade || "", uf: ag?.uf || "", cep: ag?.cep || "",
      titulo: form.titulo.trim(), frequencia: Number(form.frequencia), proxima: form.proxima, dia: Number(form.proxima.slice(8)),
      antecedencia: Math.max(0, Number(form.antecedencia) || 0),
      responsavelId: fiscal?.id || "", responsavelNome: fiscal?.nome || "",
    };
    try {
      if (editando) await updateDoc(doc(db, "preventivas", editando), dados);
      else await addDoc(collection(db, "preventivas"), { ...dados, ativa: true, criadoEm: new Date().toISOString() });
      limpar();
      const n = await gerarPreventivas();
      addToast(n ? `Preventiva salva. ${n} demanda(s) criada(s).` : "Preventiva salva.");
    } catch (err) { addToast("Não foi possível salvar. " + (err.code || err.message), "error"); }
    setSalvando(false);
  }

  const falhou = () => addToast("Não foi possível alterar.", "error");
  const nomeFreq = n => FREQUENCIAS.find(f => f[0] === n)?.[1] || `${n} meses`;
  const campo = (rotulo, filho) => <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "#5a5a5a" }}>{rotulo}{filho}</label>;

  return (
    <div>
      <form className="card" onSubmit={salvar} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginBottom: 14 }}>
        {campo("Cliente", <select value={form.clienteId} onChange={e => setForm(p => ({ ...p, clienteId: e.target.value, agenciaId: "", agencia: "" }))}>
          <option value="">Selecione...</option>
          {lista.map(c => <option key={c.id} value={c.id}>{c.razaoSocial || c.nome}</option>)}
        </select>)}
        {campo("Agência", agencias.length
          ? <select value={form.agenciaId} onChange={e => set("agenciaId", e.target.value)}>
              <option value="">Selecione...</option>
              {agencias.map(a => <option key={a.id} value={a.id}>{a.nome}{a.cidade ? ` — ${a.cidade}` : ""}</option>)}
            </select>
          : <input value={form.agencia} onChange={e => set("agencia", e.target.value)} />)}
        {campo("Serviço", <input value={form.titulo} onChange={e => set("titulo", e.target.value)} placeholder="Ex: preventiva de ar-condicionado" />)}
        {campo("Repetir", <select value={form.frequencia} onChange={e => set("frequencia", e.target.value)}>
          {FREQUENCIAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>)}
        {campo("Próxima visita", <input type="date" value={form.proxima} onChange={e => set("proxima", e.target.value)} />)}
        {campo("Criar a demanda quantos dias antes", <input type="number" min="0" max="90" value={form.antecedencia} onChange={e => set("antecedencia", e.target.value)} />)}
        {campo("Responsável (fiscal)", <select value={form.responsavelId} onChange={e => set("responsavelId", e.target.value)}>
          <option value="">Sem responsável</option>
          {fiscais.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
        </select>)}
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <button type="submit" className="btn btn-primary" disabled={salvando}>{editando ? "Salvar alteração" : "Salvar preventiva"}</button>
          {editando && <button type="button" className="btn" onClick={limpar}>Cancelar</button>}
        </div>
      </form>

      {planos.length === 0 && <div className="card">Nenhuma preventiva cadastrada.</div>}
      {[...planos].sort((a, b) => a.proxima.localeCompare(b.proxima)).map(p => (
        <div key={p.id} className="card" style={{ marginBottom: 8, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", opacity: p.ativa ? 1 : .6 }}>
          <div style={{ flex: "1 1 260px" }}>
            <b>{p.titulo}</b>
            <div style={{ fontSize: 12, color: "#5a5a5a" }}>{[p.cliente, p.agencia, nomeFreq(p.frequencia), p.ativa ? `próxima ${fmtDate(p.proxima)}` : "pausada", p.responsavelNome].filter(Boolean).join(" · ")}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { setEditando(p.id); setForm({ ...VAZIO, ...p }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
          <button type="button" className="btn btn-sm" onClick={() => updateDoc(doc(db, "preventivas", p.id), { ativa: !p.ativa }).catch(falhou)}>{p.ativa ? "Pausar" : "Retomar"}</button>
          <button type="button" className="btn btn-sm" style={{ color: "var(--vermelho)" }}
            onClick={() => { if (window.confirm("Excluir esta preventiva? As demandas já criadas continuam.")) deleteDoc(doc(db, "preventivas", p.id)).catch(falhou); }}>Excluir</button>
        </div>
      ))}
    </div>
  );
}
