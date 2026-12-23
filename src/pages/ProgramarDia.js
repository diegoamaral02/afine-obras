// Programação do dia: equipes por agência, relatório do dia e indicador
import React, { useEffect, useMemo, useState } from "react";
import { arrayRemove, arrayUnion, collection, doc, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import "./ProgramarDia.css";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../hooks/useToast";
import { isCampo } from "../constants/departamentos";
import { STATUS_ABERTOS } from "../constants/manutencao";
import { mesmaAgencia, agenciasDe } from "../utils/proximidade";
import { REGIOES, regiaoDe } from "../utils/cpaCpc";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { somarDias, inicioSemana, indicador } from "../utils/programacao";
import { exportarExcel } from "../utils/exportExcel";
import { abrirRelatorio } from "../utils/relatorioDia";

const COLECOES = { manutencao: "manutencoes", emergencial: "emergenciais", obra: "obras" };
const br = iso => iso.split("-").reverse().slice(0, 2).join("/");

function normalizar(tipo, d) {
  const prazo = String((tipo === "manutencao" ? d.dataPrevista : tipo === "emergencial" ? d.previsaoConclusao : d.termino) || "").slice(0, 10);
  const ag = agenciasDe(d)[0];
  const rua = d.logradouro || d.endereco;
  return {
    ...d, tipo, prazo, agencia: ag?.nome || d.nome || d.cliente || "Sem agência",
    endereco: rua ? [rua, d.numero || d.endNumero, d.cidade || d.endCidade].filter(Boolean).join(", ") : "",
    regiao: regiaoDe(d.cep || d.endCep, d.cidade || d.endCidade),
    resumo: d.sintoma || d.titulo || d.nome || "",
  };
}
const aberta = d => d.tipo === "manutencao" ? STATUS_ABERTOS.includes(d.status) && d.status !== "AGUARDANDO VALIDAÇÃO"
  : d.tipo === "emergencial" ? ["ABERTA", "EM ANDAMENTO"].includes(d.status) : d.status === "EM ANDAMENTO";

function useColecao(nome, ativo) {
  const [docs, setDocs] = useState([]);
  useEffect(() => ativo ? onSnapshot(collection(db, nome), s => setDocs(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {}) : undefined, [nome, ativo]);
  return docs;
}

export default function ProgramarDia() {
  const { currentUser, userProfile } = useAuth();
  const { toasts, addToast } = useToast();
  const permitido = !!userProfile && !isCampo(userProfile);
  const hoje = hojeBrasilia();

  const manuts = useColecao("manutencoes", permitido), emerg = useColecao("emergenciais", permitido), obras = useColecao("obras", permitido);
  const usuarios = useColecao("usuarios", permitido);
  const [programacoes, setProgramacoes] = useState([]);
  const [config, setConfig] = useState({ equipes: [] });
  useEffect(() => {
    if (!permitido) return;
    const a = onSnapshot(query(collection(db, "agendamentos"), where("tipo", "==", "programacao")), s => setProgramacoes(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
    const b = onSnapshot(doc(db, "agendamentos", "_equipes"), s => setConfig({ equipes: [], ...s.data() }), () => {});
    return () => { a(); b(); };
  }, [permitido]);

  const [data, setData] = useState(() => somarDias(hojeBrasilia(), 1));
  const [equipeId, setEquipeId] = useState("");
  const [membros, setMembros] = useState([]);
  const [obs, setObs] = useState({}); // observação do fiscal por agência
  const [zona, setZona] = useState("");
  const [busca, setBusca] = useState("");
  const [marcados, setMarcados] = useState([]); // ids das demandas
  const [nova, setNova] = useState("");
  const [salvando, setSalvando] = useState(false);

  const equipe = config.equipes.find(e => e.id === equipeId);
  const gente = usuarios.filter(u => (!u.status || u.status === "ATIVO") && ["campo", "empreiteiro", "terceiro"].includes(u.departamento || u.perfil));
  const nomeDe = id => usuarios.find(u => u.id === id)?.nome || "?";
  const demandas = useMemo(() => [
    ...manuts.map(d => normalizar("manutencao", d)), ...emerg.map(d => normalizar("emergencial", d)), ...obras.map(d => normalizar("obra", d)),
  ], [manuts, emerg, obras]);
  const salva = programacoes.find(p => p.dataInicio === data && p.equipeId === equipeId);

  // ao trocar equipe ou data, carrega o que já estava salvo
  useEffect(() => {
    setMembros(salva?.funcionarios || equipe?.membros || []);
    setMarcados((salva?.itens || []).map(i => i.id));
    setObs(Object.fromEntries((salva?.itens || []).map(i => [i.id, i.obs || ""])));
  // eslint-disable-next-line
  }, [equipeId, data, salva?.id, equipe?.id]);

  // demandas abertas agrupadas por agência, as mais urgentes primeiro
  const grupos = useMemo(() => {
    const ocupadas = new Set(programacoes.filter(p => p.dataInicio === data && p.equipeId !== equipeId).flatMap(p => (p.itens || []).map(i => i.id)));
    const lista = [];
    demandas.filter(d => (aberta(d) && !ocupadas.has(d.id)) || marcados.includes(d.id))
      .sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999"))
      .forEach(d => {
        const g = lista.find(x => mesmaAgencia(x.itens[0], d));
        if (!g) return lista.push({ chave: d.id, nome: d.agencia, itens: [d] });
        g.itens.push(d);
      });
    return lista.map(g => ({ ...g, endereco: (g.itens.find(i => i.endereco) || g.itens[0]).endereco, regiao: g.itens[0].regiao, prazo: g.itens[0].prazo }));
  }, [demandas, programacoes, data, equipeId, marcados]);

  const escolhidos = grupos.filter(g => g.itens.some(i => marcados.includes(i.id)));
  const termo = busca.trim().toLowerCase();
  const sugestoes = grupos.filter(g => (!zona || g.regiao === zona) &&
    (!termo || [g.nome, ...g.itens.map(i => `${i.numeroCaso || i.numeroOT || ""} ${i.resumo}`)].join(" ").toLowerCase().includes(termo)));

  const alternar = g => {
    const ids = g.itens.map(i => i.id);
    setMarcados(m => ids.some(i => m.includes(i)) ? m.filter(i => !ids.includes(i)) : [...m, ...ids]);
  };
  const alternarItem = id => setMarcados(m => m.includes(id) ? m.filter(i => i !== id) : [...m, id]);
  const obsDe = g => g.itens.map(i => obs[i.id]).find(Boolean) || "";
  const escreverObs = (g, texto) => setObs(o => ({ ...o, ...Object.fromEntries(g.itens.map(i => [i.id, texto])) }));
  const tecnicos = (ids, nomeEquipe) => ids.map(nomeDe).join(", ") || nomeEquipe;

  const prazoTexto = p => !p ? "sem prazo" : p < hoje ? `vencida em ${br(p)}` : p === hoje ? "vence hoje" : `vence ${br(p)}`;
  const corPrazo = p => p && p < hoje ? "#B83232" : p && p <= somarDias(hoje, 3) ? "#8A5A00" : "#7A7A7A";

  async function guardarConfig(novo) {
    try { await setDoc(doc(db, "agendamentos", "_equipes"), novo, { merge: true }); return true; }
    catch (e) { addToast("Não foi possível salvar a equipe: " + e.message, "error"); return false; }
  }
  async function criarEquipe() {
    const nome = nova.trim();
    if (!nome) return;
    const id = `eq_${Date.now()}`;
    if (await guardarConfig({ equipes: [...config.equipes, { id, nome, membros: [] }] })) { setEquipeId(id); setNova(""); }
  }
  const fixarEquipe = async () => {
    if (await guardarConfig({ equipes: config.equipes.map(e => e.id === equipeId ? { ...e, membros } : e) })) addToast("✓ Equipe fixa atualizada.");
  };

  // tira da demanda o que a programação colocou
  const desfazer = (lote, a) => {
    if (!demandas.some(d => d.id === a.id)) return;
    const tirar = a.adicionados || [];
    lote.update(doc(db, COLECOES[a.tipo], a.id), {
      programadaPara: "", equipeProgramada: "", tecnicosProgramados: "", obsProgramacao: "",
      ...(tirar.length ? { [a.tipo === "obra" ? "equipeIds" : "alocadoIds"]: arrayRemove(...tirar) } : {}),
      ...(tirar.length && a.tipo !== "obra" ? { alocadoNomes: arrayRemove(...tirar.map(nomeDe)) } : {}),
    });
  };

  async function excluirEquipe() {
    const futuras = programacoes.filter(p => p.equipeId === equipeId && p.dataInicio >= hoje);
    const aviso = futuras.length ? `\n\nAs programações de hoje em diante (${futuras.length}) também serão canceladas.` : "";
    if (!window.confirm(`Excluir a equipe "${equipe.nome}"?${aviso}\n\nO histórico dos dias anteriores é mantido.`)) return;
    try {
      const lote = writeBatch(db);
      futuras.forEach(p => { (p.itens || []).forEach(a => desfazer(lote, a)); lote.delete(doc(db, "agendamentos", p.id)); });
      lote.set(doc(db, "agendamentos", "_equipes"), { equipes: config.equipes.filter(e => e.id !== equipeId) }, { merge: true });
      await lote.commit();
      setEquipeId(""); addToast("✓ Equipe excluída.");
    } catch (e) { addToast("Erro ao excluir: " + e.message, "error"); }
  }

  async function salvar() {
    if (!equipeId) return addToast("Escolha ou crie a equipe.", "error");
    setSalvando(true);
    try {
      const lote = writeBatch(db);
      const antigos = salva?.itens || [];
      const itens = [];
      escolhidos.forEach(g => g.itens.filter(i => marcados.includes(i.id)).forEach(i => {
        const campo = i.tipo === "obra" ? "equipeIds" : "alocadoIds";
        // guarda só quem esta programação acrescentou, para poder desfazer depois
        const antes = antigos.find(a => a.id === i.id)?.adicionados || [];
        const adicionados = [...new Set([...antes, ...membros.filter(m => !(i[campo] || []).includes(m))])].filter(m => membros.includes(m));
        const texto = obsDe(g).trim();
        itens.push({ id: i.id, tipo: i.tipo, agencia: g.nome, endereco: g.endereco || "", obs: texto, adicionados });
        lote.update(doc(db, COLECOES[i.tipo], i.id), {
          programadaPara: data, equipeProgramada: equipe.nome, tecnicosProgramados: tecnicos(membros, equipe.nome), obsProgramacao: texto,
          ...(membros.length ? { [campo]: arrayUnion(...membros) } : {}),
          ...(membros.length && i.tipo !== "obra" ? { alocadoNomes: arrayUnion(...membros.map(nomeDe)) } : {}),
        });
      }));
      antigos.filter(a => !marcados.includes(a.id)).forEach(a => desfazer(lote, a));
      const titulo = `${equipe.nome}: ${escolhidos.map(g => g.nome).join(", ") || "sem visitas"}`;
      lote.set(doc(db, "agendamentos", `prog_${data}_${equipeId}`), {
        tipo: "programacao", equipeId, equipeNome: equipe.nome, funcionarios: membros, tecnicos: tecnicos(membros, equipe.nome), itens,
        dataInicio: data, dataFim: data, demandaTipo: "livre", demandaId: "", demandaLivre: titulo, demandaNome: titulo,
        titulo, publico: true, privado: false, criadorId: currentUser?.uid || "", criadorNome: userProfile?.nome || "", autor: userProfile?.nome || "",
      });
      await lote.commit();
      addToast(membros.length ? "✓ Programação salva. A equipe já vê os serviços no celular." : "✓ Programação salva. Sem usuário marcado, não aparece no celular.");
    } catch (e) { addToast("Erro ao salvar: " + e.message, "error"); }
    setSalvando(false);
  }

  if (!permitido) return <div className="empty-state"><p>Acesso restrito ao escritório.</p></div>;

  const doDia = programacoes.filter(p => p.dataInicio === data).sort((a, b) => (a.equipeNome || "").localeCompare(b.equipeNome || ""));
  const linhas = [];
  doDia.forEach(p => (p.itens || []).forEach(i => {
    const l = linhas.find(x => x.equipeId === p.equipeId && x.agencia === i.agencia);
    if (!l) linhas.push({ equipeId: p.equipeId, dia: data.split("-").reverse().join("/"), agencia: i.agencia, endereco: i.endereco || "", tecnico: p.tecnicos || p.equipeNome, obs: i.obs || "" });
  }));
  const textoWhats = () => [`Programação ${br(data)}`, ...linhas.map(l => `\n*${l.agencia}*\nTécnico: ${l.tecnico}\n${l.endereco}${l.obs ? `\nObs.: ${l.obs}` : ""}`)].join("\n");
  const excel = () => exportarExcel(linhas, `programacao_${data}`, [
    { key: "dia", header: "Dia" }, { key: "agencia", header: "Agência" }, { key: "endereco", header: "Endereço" },
    { key: "tecnico", header: "Técnico" }, { key: "obs", header: "Observação" },
  ]);
  const semana = inicioSemana(hoje);
  const ind = (lista, de, ate) => indicador(lista, demandas, de, ate, hojeBrasilia);
  const linhasIndicador = [{ id: "", nome: "Todas as equipes" }, ...config.equipes].map(e => {
    const l = e.id ? programacoes.filter(p => p.equipeId === e.id) : programacoes;
    return { nome: e.nome, atual: ind(l, semana, hoje), antes: ind(l, somarDias(semana, -7), somarDias(semana, -1)) };
  });

  return (
    <div className="prog">
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header"><div className="panel-title">Programar o dia</div></div>

      <div className="prog-caixa prog-barra">
        <input type="date" value={data} onChange={e => setData(e.target.value || data)} aria-label="Data" />
        <select value={equipeId} onChange={e => setEquipeId(e.target.value)} aria-label="Equipe">
          <option value="">Escolha a equipe</option>{config.equipes.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
        <div className="prog-nova">
          <input value={nova} onChange={e => setNova(e.target.value)} placeholder="Nome de nova equipe" />
          <button className="btn btn-sm" onClick={criarEquipe} disabled={!nova.trim()}>+ Criar equipe</button>
        </div>
        {equipeId && <>
          <div className="prog-equipe">
            {gente.map(u => (
              <label key={u.id} className={`prog-pessoa${membros.includes(u.id) ? " sim" : ""}`}>
                <input type="checkbox" checked={membros.includes(u.id)} onChange={() => setMembros(m => m.includes(u.id) ? m.filter(x => x !== u.id) : [...m, u.id])} />{u.nome}
              </label>
            ))}
          </div>
          <div className="prog-equipe">
            <span style={{ fontSize: 12, color: "#7A7A7A" }}>{membros.length ? `${membros.length} pessoa(s) marcada(s)` : "Nenhum usuário marcado: o nome da equipe vai como técnico"}</span>
            <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={fixarEquipe}>Gravar como equipe fixa</button>
            <button className="btn btn-sm" style={{ color: "#B83232" }} onClick={excluirEquipe}>Excluir equipe</button>
          </div>
        </>}
      </div>

      <div className="prog-colunas">
        <div className="prog-caixa">
          <div className="prog-titulo">Demandas por agência<span>mais urgentes primeiro</span></div>
          <div className="prog-filtros">
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar agência, OT ou serviço" />
            <select value={zona} onChange={e => setZona(e.target.value)} aria-label="Zona"><option value="">Todas as zonas</option>{REGIOES.map(r => <option key={r}>{r}</option>)}</select>
          </div>
          <div className="prog-lista">
            {sugestoes.slice(0, 80).map(g => {
              const marcadas = g.itens.filter(i => marcados.includes(i.id)).length;
              return (
                <div key={g.chave} className={`prog-item${marcadas ? " sim" : ""}`}>
                  <label className="prog-linha">
                    <input type="checkbox" checked={marcadas > 0} onChange={() => alternar(g)} />
                    <span className="prog-nome">{g.nome}
                      <small><span style={{ color: corPrazo(g.prazo), fontWeight: g.prazo && g.prazo < hoje ? 700 : 400 }}>{prazoTexto(g.prazo)}</span> · {g.regiao}</small>
                    </span>
                    <span className="prog-qtd">{g.itens.length} {g.itens.length === 1 ? "demanda" : "demandas"}</span>
                  </label>
                  {marcadas > 0 && g.itens.map(i => (
                    <label key={i.id} className="prog-demanda">
                      <input type="checkbox" checked={marcados.includes(i.id)} onChange={() => alternarItem(i.id)} />
                      <span>{i.numeroCaso || i.numeroOT || i.tipo} · {i.resumo} <span style={{ color: corPrazo(i.prazo) }}>({prazoTexto(i.prazo)})</span></span>
                    </label>
                  ))}
                </div>
              );
            })}
            {!sugestoes.length && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhuma demanda aberta com esse filtro.</div>}
            {sugestoes.length > 80 && <div style={{ fontSize: 11, color: "#7A7A7A" }}>Mais {sugestoes.length - 80} agências: use a busca ou a zona.</div>}
          </div>
        </div>

        <div className="prog-caixa">
          <div className="prog-titulo">Programação da equipe<span>{escolhidos.length} agência(s)</span></div>
          {escolhidos.map(g => (
            <div key={g.chave} className="prog-parada">
              <div style={{ fontWeight: 600 }}>{g.nome}</div>
              <div style={{ fontSize: 11, color: "#7A7A7A" }}>{g.endereco || "sem endereço cadastrado"}</div>
              <textarea rows={2} value={obsDe(g)} onChange={e => escreverObs(g, e.target.value)} placeholder="Observação do fiscal (opcional)" />
            </div>
          ))}
          {!escolhidos.length && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Escolha a equipe e marque as agências na lista.</div>}
          <div className="prog-acoes">
            <button className="btn btn-primary" disabled={salvando || (!escolhidos.length && !salva)} onClick={salvar}>{salvando ? "Salvando…" : "Salvar programação"}</button>
          </div>
        </div>
      </div>

      <div className="prog-caixa" style={{ marginTop: 12 }}>
        <div className="prog-titulo">Relatório do dia {br(data)}<span>todas as equipes já salvas</span></div>
        {linhas.length ? (
          <div style={{ overflowX: "auto" }}>
            <table className="prog-tabela">
              <thead><tr><th>Dia</th><th>Agência</th><th>Endereço</th><th>Técnico</th><th>Observação</th></tr></thead>
              <tbody>{linhas.map((l, k) => <tr key={k}><td>{l.dia}</td><td>{l.agencia}</td><td>{l.endereco}</td><td>{l.tecnico}</td><td>{l.obs}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhuma programação salva para este dia.</div>}
        <div className="prog-acoes">
          <button className="btn btn-sm" disabled={!linhas.length} onClick={() => abrirRelatorio(data, linhas) || addToast("Libere pop-ups para gerar o relatório.", "error")}>Imprimir / PDF</button>
          <button className="btn btn-sm" disabled={!linhas.length} onClick={excel}>Excel</button>
          <button className="btn btn-sm" disabled={!linhas.length} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(textoWhats())}`, "_blank")}>Enviar no WhatsApp</button>
        </div>
      </div>

      <div className="prog-caixa" style={{ marginTop: 12 }}>
        <div className="prog-titulo">Indicador da semana<span>atendida = “Terminar serviço” no dia programado</span></div>
        {linhasIndicador.map(l => {
          const dif = l.atual.pct !== null && l.antes.pct !== null ? l.atual.pct - l.antes.pct : null;
          return (
            <div key={l.nome} className="prog-ind">
              <span>{l.nome}</span>
              <span>{l.atual.atendidas} de {l.atual.programadas}</span>
              <strong>{l.atual.pct === null ? "–" : `${l.atual.pct}%`}</strong>
              <span style={{ color: dif > 0 ? "#2D6A1F" : dif < 0 ? "#B83232" : "#7A7A7A" }}>{dif === null ? "" : dif > 0 ? `▲ ${dif} vs semana anterior` : dif < 0 ? `▼ ${-dif} vs semana anterior` : "= semana anterior"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
