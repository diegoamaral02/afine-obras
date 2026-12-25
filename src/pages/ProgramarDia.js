// Programação do dia: quem vai em cada agência, relatório do dia e indicador
import React, { useEffect, useMemo, useState } from "react";
import { arrayRemove, arrayUnion, collection, doc, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import "./ProgramarDia.css";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../hooks/useToast";
import { isCampo, getDepartamentoEfetivo } from "../constants/departamentos";
import { STATUS_ABERTOS } from "../constants/manutencao";
const FECHADOS = ["AGUARDANDO VALIDAÇÃO", "CONCLUÍDA", "CONCLUÍDO", "CANCELADA", "CANCELADO"];
const TIPOS = [["", "Todas"], ["manutencao", "Manutenção"], ["emergencial", "Emergencial"], ["obra", "Obras"]];
const NOME_TIPO = Object.fromEntries(TIPOS.slice(1));
import { mesmaAgencia, agenciasDe } from "../utils/proximidade";
import { REGIOES, regiaoDe } from "../utils/cpaCpc";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { somarDias, inicioSemana, indicador } from "../utils/programacao";
import { exportarExcel } from "../utils/exportExcel";
import { abrirRelatorio } from "../utils/relatorioDia";

const COLECOES = { manutencao: "manutencoes", emergencial: "emergenciais", obra: "obras" };
const br = iso => iso.split("-").reverse().slice(0, 2).join("/");

const otDe = d => d.numeroOT || d.salesforceId || d.numeroCaso || "";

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
const aberta = d => d.tipo === "manutencao" ? STATUS_ABERTOS.includes(d.status) && d.status !== "AGUARDANDO VALIDAÇÃO" : !FECHADOS.includes(d.status);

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
  const [editId, setEditId] = useState(""); // programação salva que está sendo alterada
  const [pessoas, setPessoas] = useState([]); // id do usuário, ou "n:Nome" para quem não tem login
  const [obs, setObs] = useState({}); // observação do fiscal por agência
  const [zona, setZona] = useState("");
  const [tipo, setTipo] = useState("");
  const [busca, setBusca] = useState("");
  const [buscaPessoa, setBuscaPessoa] = useState("");
  const [marcados, setMarcados] = useState([]); // ids das demandas
  const [salvando, setSalvando] = useState(false);

  const ativos = usuarios.filter(u => !u.status || u.status === "ATIVO");
  // só o departamento campo; quem já estava marcado continua visível para poder desmarcar
  const semLogin = [...new Set([...(config.nomes || []), ...pessoas.filter(x => x.startsWith("n:")).map(x => x.slice(2))])];
  const nomeDe = id => id.startsWith("n:") ? id.slice(2) : usuarios.find(u => u.id === id)?.nome || "?";
  const opcoes = [
    ...ativos.filter(u => getDepartamentoEfetivo(u) === "campo" || pessoas.includes(u.id)).sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map(u => u.id),
    ...semLogin.map(n => "n:" + n),
  ];
  const demandas = useMemo(() => [
    ...manuts.map(d => normalizar("manutencao", d)), ...emerg.map(d => normalizar("emergencial", d)), ...obras.map(d => normalizar("obra", d)),
  ], [manuts, emerg, obras]);
  const salva = programacoes.find(p => p.id === editId);

  const limpar = () => { setEditId(""); setPessoas([]); setMarcados([]); setObs({}); };
  const editar = p => {
    setEditId(p.id);
    setPessoas(p.pessoas || (p.funcionarios?.length ? p.funcionarios : [`n:${p.equipeNome}`]));
    setMarcados((p.itens || []).map(i => i.id));
    setObs(Object.fromEntries((p.itens || []).map(i => [i.id, i.obs || ""])));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const alternarPessoa = id => setPessoas(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id]);

  // demandas abertas agrupadas por agência, as mais urgentes primeiro
  const grupos = useMemo(() => {
    const ocupadas = new Set(programacoes.filter(p => p.dataInicio === data && p.id !== editId).flatMap(p => (p.itens || []).map(i => i.id)));
    const lista = [];
    demandas.filter(d => (aberta(d) && !ocupadas.has(d.id)) || marcados.includes(d.id))
      .sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999"))
      .forEach(d => {
        const g = lista.find(x => mesmaAgencia(x.itens[0], d));
        if (!g) return lista.push({ chave: d.id, nome: d.agencia, itens: [d] });
        g.itens.push(d);
      });
    return lista.map(g => ({ ...g, endereco: (g.itens.find(i => i.endereco) || g.itens[0]).endereco, regiao: g.itens[0].regiao, prazo: g.itens[0].prazo }));
  }, [demandas, programacoes, data, editId, marcados]);

  const escolhidos = grupos.filter(g => g.itens.some(i => marcados.includes(i.id)));
  const termo = busca.trim().toLowerCase();
  // a lista mostra só o tipo e a zona escolhidos; o que já foi marcado continua na programação
  const sugestoes = grupos.map(g => ({ ...g, visiveis: g.itens.filter(i => !tipo || i.tipo === tipo) })).filter(g => g.visiveis.length &&
    (!zona || g.regiao === zona) &&
    (!termo || [g.nome, ...g.visiveis.map(i => `${otDe(i)} ${i.numeroCaso || ""} ${i.resumo}`)].join(" ").toLowerCase().includes(termo)));
  const contagem = t => demandas.filter(d => aberta(d) && (!t || d.tipo === t)).length;

  const alternar = g => {
    const ids = g.visiveis.map(i => i.id);
    setMarcados(m => ids.some(i => m.includes(i)) ? m.filter(i => !ids.includes(i)) : [...m, ...ids]);
  };
  const alternarItem = id => setMarcados(m => m.includes(id) ? m.filter(i => i !== id) : [...m, id]);
  const obsDe = g => g.itens.map(i => obs[i.id]).find(Boolean) || "";
  const escreverObs = (g, texto) => setObs(o => ({ ...o, ...Object.fromEntries(g.itens.map(i => [i.id, texto])) }));

  const prazoTexto = p => !p ? "sem prazo" : p < hoje ? `vencida em ${br(p)}` : p === hoje ? "vence hoje" : `vence ${br(p)}`;
  const corPrazo = p => p && p < hoje ? "#B83232" : p && p <= somarDias(hoje, 3) ? "#8A5A00" : "#7A7A7A";

  async function guardarConfig(novo) {
    try { await setDoc(doc(db, "agendamentos", "_equipes"), novo, { merge: true }); return true; }
    catch (e) { addToast("Não foi possível salvar: " + e.message, "error"); return false; }
  }
  // nome digitado que não existe no cadastro: fica na lista para as próximas vezes
  async function incluirNome() {
    const nome = buscaPessoa.trim();
    if (!nome) return;
    if (await guardarConfig({ nomes: [...new Set([...(config.nomes || []), nome])] })) { alternarPessoa("n:" + nome); setBuscaPessoa(""); }
  }
  // exclui um nome digitado; as programações já salvas continuam com ele
  async function excluirNome(nome) {
    if (!window.confirm(`Excluir o nome "${nome}" da lista?`)) return;
    if (await guardarConfig({ nomes: (config.nomes || []).filter(n => n !== nome) })) setPessoas(l => l.filter(x => x !== "n:" + nome));
  }
  const doGrupo = e => e.membros?.length ? e.membros : [`n:${e.nome}`];
  const usarEquipe = id => { const e = config.equipes.find(x => x.id === id); if (e) setPessoas(l => [...new Set([...l, ...doGrupo(e)])]); };
  async function salvarEquipe() {
    const nome = window.prompt("Nome da equipe:", pessoas.map(nomeDe).join(" + "));
    if (nome?.trim() && await guardarConfig({ equipes: [...config.equipes, { id: `eq_${Date.now()}`, nome: nome.trim(), membros: pessoas }] })) addToast("✓ Equipe salva.");
  }
  async function excluirEquipe(e) {
    if (window.confirm(`Excluir a equipe "${e.nome}"? As programações já salvas continuam.`)) await guardarConfig({ equipes: config.equipes.filter(x => x.id !== e.id) });
  }

  // tira da demanda o que a programação colocou
  const retirar = (lote, a, ids) => {
    if (!ids.length) return;
    lote.update(doc(db, COLECOES[a.tipo], a.id), {
      [a.tipo === "obra" ? "equipeIds" : "alocadoIds"]: arrayRemove(...ids),
      ...(a.tipo !== "obra" ? { alocadoNomes: arrayRemove(...ids.map(nomeDe)) } : {}),
    });
  };
  const desfazer = (lote, a) => {
    if (!demandas.some(d => d.id === a.id)) return;
    lote.update(doc(db, COLECOES[a.tipo], a.id), { programadaPara: "", equipeProgramada: "", tecnicosProgramados: "", obsProgramacao: "" });
    retirar(lote, a, a.adicionados || []);
  };

  async function excluirProgramacao(p) {
    if (!window.confirm(`Excluir a programação de ${p.tecnicos || p.equipeNome} em ${br(p.dataInicio)}?`)) return;
    try {
      const lote = writeBatch(db);
      (p.itens || []).forEach(a => desfazer(lote, a));
      lote.delete(doc(db, "agendamentos", p.id));
      await lote.commit();
      if (p.id === editId) limpar();
      addToast("✓ Programação excluída.");
    } catch (e) { addToast("Erro ao excluir: " + e.message, "error"); }
  }

  async function salvar() {
    if (!pessoas.length) return addToast("Escolha quem vai executar.", "error");
    if (!escolhidos.length) return addToast("Marque as demandas.", "error");
    setSalvando(true);
    try {
      const lote = writeBatch(db);
      const antigos = salva?.itens || [];
      const logins = pessoas.filter(x => !x.startsWith("n:"));
      const tecnicos = pessoas.map(nomeDe).join(", ");
      const itens = [];
      escolhidos.forEach(g => g.itens.filter(i => marcados.includes(i.id)).forEach(i => {
        const campo = i.tipo === "obra" ? "equipeIds" : "alocadoIds";
        // guarda só quem esta programação acrescentou, para poder desfazer depois
        const antes = antigos.find(a => a.id === i.id)?.adicionados || [];
        const adicionados = [...new Set([...antes.filter(m => logins.includes(m)), ...logins.filter(m => !(i[campo] || []).includes(m))])];
        const texto = obsDe(g).trim();
        itens.push({ id: i.id, tipo: i.tipo, agencia: g.nome, endereco: g.endereco || "", obs: texto, adicionados });
        lote.update(doc(db, COLECOES[i.tipo], i.id), {
          programadaPara: data, equipeProgramada: tecnicos, tecnicosProgramados: tecnicos, obsProgramacao: texto,
          ...(logins.length ? { [campo]: arrayUnion(...logins) } : {}),
          ...(logins.length && i.tipo !== "obra" ? { alocadoNomes: arrayUnion(...logins.map(nomeDe)) } : {}),
        });
        retirar(lote, i, antes.filter(m => !logins.includes(m))); // quem saiu da programação
      }));
      antigos.filter(a => !marcados.includes(a.id)).forEach(a => desfazer(lote, a));
      const titulo = `${tecnicos}: ${escolhidos.map(g => g.nome).join(", ")}`;
      lote.set(doc(db, "agendamentos", editId || `prog_${data}_${Date.now()}`), {
        tipo: "programacao", equipeNome: tecnicos, pessoas, funcionarios: logins, tecnicos, itens,
        dataInicio: data, dataFim: data, demandaTipo: "livre", demandaId: "", demandaLivre: titulo, demandaNome: titulo,
        titulo, publico: true, privado: false, criadorId: currentUser?.uid || "", criadorNome: userProfile?.nome || "", autor: userProfile?.nome || "",
      });
      await lote.commit();
      limpar();
      addToast(logins.length ? "✓ Programação salva. Quem tem login já vê no celular." : "✓ Programação salva. Sem usuário com login, não aparece no celular.");
    } catch (e) { addToast("Erro ao salvar: " + e.message, "error"); }
    setSalvando(false);
  }

  if (!permitido) return <div className="empty-state"><p>Acesso restrito ao escritório.</p></div>;

  const doDia = programacoes.filter(p => p.dataInicio === data).sort((a, b) => (a.tecnicos || a.equipeNome || "").localeCompare(b.tecnicos || b.equipeNome || ""));
  const linhas = [];
  doDia.forEach(p => (p.itens || []).forEach(i => {
    const l = linhas.find(x => x.prog === p.id && x.agencia === i.agencia);
    if (!l) linhas.push({ prog: p.id, dia: data.split("-").reverse().join("/"), agencia: i.agencia, endereco: i.endereco || "", tecnico: p.tecnicos || p.equipeNome, obs: i.obs || "" });
  }));
  const textoWhats = () => [`Programação ${br(data)}`, ...linhas.map(l => `\n*${l.agencia}*\nTécnico: ${l.tecnico}\n${l.endereco}${l.obs ? `\nObs.: ${l.obs}` : ""}`)].join("\n");
  const excel = () => exportarExcel(linhas, `programacao_${data}`, [
    { key: "dia", header: "Dia" }, { key: "agencia", header: "Agência" }, { key: "endereco", header: "Endereço" },
    { key: "tecnico", header: "Técnico" }, { key: "obs", header: "Observação" },
  ]);
  const semana = inicioSemana(hoje);
  const ind = (lista, de, ate) => indicador(lista, demandas, de, ate, hojeBrasilia);
  const quem = p => p.pessoas || p.funcionarios || [];
  const daQuinzena = programacoes.filter(p => p.dataInicio >= somarDias(semana, -7) && p.dataInicio <= hoje);
  const linhasIndicador = [{ id: "", nome: "Todos" }, ...[...new Set(daQuinzena.flatMap(quem))].map(id => ({ id, nome: nomeDe(id) }))].map(e => {
    const l = e.id ? programacoes.filter(p => quem(p).includes(e.id)) : programacoes;
    return { nome: e.nome, atual: ind(l, semana, hoje), antes: ind(l, somarDias(semana, -7), somarDias(semana, -1)) };
  });

  return (
    <div className="prog">
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header"><div className="panel-title">Programar o dia</div></div>

      <div className="prog-caixa">
        <div className="prog-barra">
          <input type="date" value={data} onChange={e => { setData(e.target.value || data); limpar(); }} aria-label="Data" />
          <strong style={{ fontSize: 13 }}>Quem vai executar</strong>
          <span style={{ fontSize: 12, color: "#7A7A7A" }}>{pessoas.length ? `${pessoas.length} marcado(s)` : "marque quantos quiser"}</span>
          <div className="prog-nova">
            <input value={buscaPessoa} onChange={e => setBuscaPessoa(e.target.value)} placeholder="Buscar ou digitar um nome" />
            <button className="btn btn-sm" onClick={incluirNome} disabled={!buscaPessoa.trim()}>+ Incluir nome</button>
          </div>
        </div>
        <div className="prog-pessoas">
          {opcoes.filter(id => pessoas.includes(id) || nomeDe(id).toLowerCase().includes(buscaPessoa.trim().toLowerCase())).map(id => (
            <span key={id} className="prog-chip">
            <label className={`prog-pessoa${pessoas.includes(id) ? " sim" : ""}`}>
              <input type="checkbox" checked={pessoas.includes(id)} onChange={() => alternarPessoa(id)} />{nomeDe(id)}
            </label>
              {id.startsWith("n:") && <button type="button" onClick={() => excluirNome(nomeDe(id))} aria-label={`Excluir o nome ${nomeDe(id)}`} title="Excluir nome">×</button>}
            </span>
          ))}
        </div>
        <div className="prog-equipe">
          {config.equipes.length > 0 && <>
            <span style={{ fontSize: 12, color: "#7A7A7A" }}>Equipes salvas:</span>
            {config.equipes.map(e => (
              <span key={e.id} className="prog-salva">
                <button type="button" onClick={() => usarEquipe(e.id)}>{e.nome}</button>
                <button type="button" onClick={() => excluirEquipe(e)} aria-label={`Excluir equipe ${e.nome}`} title="Excluir equipe">×</button>
              </span>
            ))}
          </>}
          <button className="btn btn-sm" style={{ marginLeft: "auto" }} disabled={pessoas.length < 2} onClick={salvarEquipe}>Salvar seleção como equipe</button>
        </div>
      </div>

      <div className="prog-colunas">
        <div className="prog-caixa">
          <div className="prog-titulo">Demandas por agência<span>mais urgentes primeiro</span></div>
          <div className="prog-tipos">
            {TIPOS.map(([v, nome]) => <button key={v} type="button" className={tipo === v ? "sim" : ""} onClick={() => setTipo(v)}>{nome} ({contagem(v)})</button>)}
          </div>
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
                      {g.visiveis.some(otDe) && <small style={{ color: "#1A1A1A" }}>OT {g.visiveis.map(otDe).filter(Boolean).join(", ")}</small>}
                      <small>{[...new Set(g.visiveis.map(i => NOME_TIPO[i.tipo]))].join(" + ")} · <span style={{ color: corPrazo(g.prazo), fontWeight: g.prazo && g.prazo < hoje ? 700 : 400 }}>{prazoTexto(g.prazo)}</span> · {g.regiao}</small>
                    </span>
                    <span className="prog-qtd">{g.visiveis.length} {g.visiveis.length === 1 ? "demanda" : "demandas"}</span>
                  </label>
                  {marcadas > 0 && g.visiveis.map(i => (
                    <label key={i.id} className="prog-demanda">
                      <input type="checkbox" checked={marcados.includes(i.id)} onChange={() => alternarItem(i.id)} />
                      <span><strong>{NOME_TIPO[i.tipo]}</strong> {otDe(i) && `OT ${otDe(i)}`} · {i.resumo} <span style={{ color: corPrazo(i.prazo) }}>({prazoTexto(i.prazo)})</span></span>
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
          <div className="prog-titulo">{editId ? "Alterando programação" : "Nova programação"}<span>{escolhidos.length} agência(s)</span></div>
          {escolhidos.map(g => (
            <div key={g.chave} className="prog-parada">
              <div style={{ fontWeight: 600 }}>{g.nome}</div>
              <div style={{ fontSize: 11, color: "#7A7A7A" }}>{g.endereco || "sem endereço cadastrado"}</div>
              <textarea rows={2} value={obsDe(g)} onChange={e => escreverObs(g, e.target.value)} placeholder="Observação do fiscal (opcional)" />
            </div>
          ))}
          {!escolhidos.length && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Marque as pessoas acima e as agências na lista.</div>}
          <div className="prog-acoes">
            {(editId || pessoas.length > 0 || marcados.length > 0) && <button className="btn btn-sm" onClick={limpar}>{editId ? "Cancelar alteração" : "Limpar"}</button>}
            <button className="btn btn-primary" disabled={salvando || !escolhidos.length} onClick={salvar}>{salvando ? "Salvando…" : "Salvar programação"}</button>
          </div>
        </div>
      </div>

      <div className="prog-caixa" style={{ marginTop: 12 }}>
        <div className="prog-titulo">Relatório do dia {br(data)}<span>todas as programações salvas</span></div>
        {linhas.length ? (
          <div style={{ overflowX: "auto" }}>
            <table className="prog-tabela">
              <thead><tr><th>Dia</th><th>Agência</th><th>Endereço</th><th>Técnico</th><th>Observação</th></tr></thead>
              <tbody>{linhas.map((l, k) => <tr key={k}><td>{l.dia}</td><td>{l.agencia}</td><td>{l.endereco}</td><td>{l.tecnico}</td><td>{l.obs}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <div style={{ fontSize: 12, color: "#7A7A7A" }}>Nenhuma programação salva para este dia.</div>}
        {doDia.map(p => (
          <div key={p.id} className="prog-salvas">
            <span><strong>{p.tecnicos || p.equipeNome}</strong> · {(p.itens || []).length} demanda(s)</span>
            <button className="btn btn-sm" onClick={() => editar(p)}>Alterar</button>
            <button className="btn btn-sm" style={{ color: "#B83232" }} onClick={() => excluirProgramacao(p)}>Excluir</button>
          </div>
        ))}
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
