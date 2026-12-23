// Programação do dia das equipes: agrupa por agência, ordena a rota e guarda o indicador
import React, { useEffect, useMemo, useState } from "react";
import { arrayRemove, arrayUnion, collection, doc, onSnapshot, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../hooks/useToast";
import { isCampo } from "../constants/departamentos";
import { STATUS_ABERTOS } from "../constants/manutencao";
import { buscarCEP, geocodificar, formatarCEP } from "../utils/cep";
import { mesmaAgencia, agenciasDe } from "../utils/proximidade";
import { REGIOES, regiaoDe } from "../utils/cpaCpc";
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { km, temLocal, ordenarRota, linkMaps, somarDias, inicioSemana, indicador } from "../utils/programacao";

const COLECOES = { manutencao: "manutencoes", emergencial: "emergenciais", obra: "obras" };
const br = iso => iso.split("-").reverse().slice(0, 2).join("/");

function normalizar(tipo, d) {
  const prazo = String((tipo === "manutencao" ? d.dataPrevista : tipo === "emergencial" ? d.previsaoConclusao : d.termino) || "").slice(0, 10);
  const ag = agenciasDe(d)[0];
  const rua = d.logradouro || d.endereco;
  return {
    ...d, tipo, prazo, agencia: ag?.nome || d.nome || d.cliente || "Sem agência",
    lat: Number(d.lat ?? NaN), lng: Number(d.lng ?? NaN),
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
  const [config, setConfig] = useState({ equipes: [], escritorio: null });
  useEffect(() => {
    if (!permitido) return;
    const a = onSnapshot(query(collection(db, "agendamentos"), where("tipo", "==", "programacao")), s => setProgramacoes(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
    const b = onSnapshot(doc(db, "agendamentos", "_equipes"), s => setConfig({ equipes: [], escritorio: null, ...s.data() }), () => {});
    return () => { a(); b(); };
  }, [permitido]);

  const [data, setData] = useState(() => somarDias(hojeBrasilia(), 1));
  const [equipeId, setEquipeId] = useState("");
  const [membros, setMembros] = useState([]);
  const [saida, setSaida] = useState("escritorio");
  const [cep, setCep] = useState("");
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
    setSaida(salva?.saidaDe || equipe?.saidaDe || "escritorio");
  // eslint-disable-next-line
  }, [equipeId, data, salva?.id, equipe?.id]);

  const pontoSaida = saida === "escritorio" ? config.escritorio : usuarios.find(u => u.id === saida)?.pontoSaida;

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
    return lista.map(g => {
      const local = g.itens.find(temLocal) || g.itens[0];
      return { ...g, lat: local.lat, lng: local.lng, endereco: local.endereco, regiao: local.regiao, prazo: g.itens[0].prazo };
    });
  }, [demandas, programacoes, data, equipeId, marcados]);

  const escolhidos = grupos.filter(g => g.itens.some(i => marcados.includes(i.id)));
  const { rota, total } = ordenarRota(escolhidos, pontoSaida);
  const termo = busca.trim().toLowerCase();
  const distancia = g => temLocal(g) && escolhidos.length ? Math.min(...escolhidos.filter(temLocal).map(e => km(e, g))) : null;
  const sugestoes = grupos.filter(g => (!zona || g.regiao === zona) &&
    (!termo || [g.nome, ...g.itens.map(i => `${i.numeroCaso || i.numeroOT || ""} ${i.resumo}`)].join(" ").toLowerCase().includes(termo)));

  const alternar = g => {
    const ids = g.itens.map(i => i.id);
    setMarcados(m => ids.some(i => m.includes(i)) ? m.filter(i => !ids.includes(i)) : [...m, ...ids]);
  };
  const alternarItem = id => setMarcados(m => m.includes(id) ? m.filter(i => i !== id) : [...m, id]);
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
    if (await guardarConfig({ equipes: [...config.equipes, { id, nome, membros: [], saidaDe: "escritorio" }] })) { setEquipeId(id); setNova(""); }
  }
  const fixarEquipe = async () => {
    if (await guardarConfig({ equipes: config.equipes.map(e => e.id === equipeId ? { ...e, membros, saidaDe: saida } : e) })) addToast("✓ Equipe fixa atualizada.");
  };

  async function salvarSaida() {
    const c = cep.replace(/\D/g, "");
    const end = c.length === 8 ? await buscarCEP(c) : null;
    const geo = end && await geocodificar(end.logradouro, "", end.bairro, end.cidade, end.uf);
    if (!geo) return addToast("Não encontrei esse CEP.", "error");
    const ponto = { ...geo, cep: formatarCEP(c) };
    try {
      if (saida === "escritorio") await setDoc(doc(db, "agendamentos", "_equipes"), { escritorio: ponto }, { merge: true });
      else await updateDoc(doc(db, "usuarios", saida), { pontoSaida: ponto });
      setCep(""); addToast("✓ Ponto de saída salvo.");
    } catch { addToast("Sem permissão: peça a um usuário de gestão ou adm para cadastrar este CEP.", "error"); }
  }

  async function salvar() {
    if (!equipeId) return addToast("Escolha ou crie a equipe.", "error");
    if (!membros.length) return addToast("Marque quem vai.", "error");
    setSalvando(true);
    try {
      const lote = writeBatch(db);
      const antigos = salva?.itens || [];
      const itens = [];
      rota.forEach((g, ordem) => g.itens.filter(i => marcados.includes(i.id)).forEach(i => {
        const campo = i.tipo === "obra" ? "equipeIds" : "alocadoIds";
        // guarda só quem esta programação acrescentou, para poder desfazer depois
        const antes = antigos.find(a => a.id === i.id)?.adicionados || [];
        const adicionados = [...new Set([...antes, ...membros.filter(m => !(i[campo] || []).includes(m))])].filter(m => membros.includes(m));
        itens.push({ id: i.id, tipo: i.tipo, agencia: g.nome, ordem: ordem + 1, adicionados });
        lote.update(doc(db, COLECOES[i.tipo], i.id), {
          [campo]: arrayUnion(...membros), programadaPara: data, ordemRota: ordem + 1,
          ...(i.tipo !== "obra" ? { alocadoNomes: arrayUnion(...membros.map(nomeDe)) } : {}),
        });
      }));
      antigos.filter(a => !marcados.includes(a.id) && demandas.some(d => d.id === a.id)).forEach(a => {
        const tirar = a.adicionados || [];
        lote.update(doc(db, COLECOES[a.tipo], a.id), {
          programadaPara: "", ordemRota: 0,
          ...(tirar.length ? { [a.tipo === "obra" ? "equipeIds" : "alocadoIds"]: arrayRemove(...tirar) } : {}),
          ...(tirar.length && a.tipo !== "obra" ? { alocadoNomes: arrayRemove(...tirar.map(nomeDe)) } : {}),
        });
      });
      const titulo = `${equipe.nome}: ${rota.map(g => g.nome).join(", ") || "sem visitas"}`;
      lote.set(doc(db, "agendamentos", `prog_${data}_${equipeId}`), {
        tipo: "programacao", equipeId, equipeNome: equipe.nome, funcionarios: membros, saidaDe: saida, itens,
        dataInicio: data, dataFim: data, demandaTipo: "livre", demandaId: "", demandaLivre: titulo, demandaNome: titulo,
        titulo, publico: true, privado: false, criadorId: currentUser?.uid || "", criadorNome: userProfile?.nome || "", autor: userProfile?.nome || "",
      });
      await lote.commit();
      addToast("✓ Programação salva. A equipe já vê os serviços no celular.");
    } catch (e) { addToast("Erro ao salvar: " + e.message, "error"); }
    setSalvando(false);
  }

  if (!permitido) return <div className="empty-state"><p>Acesso restrito ao escritório.</p></div>;

  const texto = () => [`Programação ${br(data)} - ${equipe?.nome || ""}`,
    ...rota.map((g, k) => `${k + 1}. ${g.nome} - ${g.endereco}\n   ${g.itens.filter(i => marcados.includes(i.id)).map(i => i.resumo).join("; ")}`),
    linkMaps(rota, pontoSaida)].join("\n");
  const semana = inicioSemana(hoje);
  const ind = (lista, de, ate) => indicador(lista, demandas, de, ate, hojeBrasilia);
  const linhasIndicador = [{ id: "", nome: "Todas as equipes" }, ...config.equipes].map(e => {
    const l = e.id ? programacoes.filter(p => p.equipeId === e.id) : programacoes;
    return { nome: e.nome, atual: ind(l, semana, hoje), antes: ind(l, somarDias(semana, -7), somarDias(semana, -1)) };
  });

  const campo = { padding: "7px 9px", borderRadius: 6, border: "1px solid var(--border)", fontSize: 13 };
  const caixa = { border: "1px solid var(--border)", borderRadius: 10, background: "#fff", padding: 14, minWidth: 0 };
  return (
    <div>
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      <div className="panel-header"><div className="panel-title">Programar o dia</div></div>

      <div style={{ ...caixa, marginBottom: 12, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <input type="date" value={data} onChange={e => setData(e.target.value || data)} style={campo} />
        <select value={equipeId} onChange={e => setEquipeId(e.target.value)} style={campo}>
          <option value="">Escolha a equipe</option>{config.equipes.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
        <input value={nova} onChange={e => setNova(e.target.value)} placeholder="Nome de nova equipe" style={campo} />
        <button className="btn btn-sm" onClick={criarEquipe} disabled={!nova.trim()}>+ Criar equipe</button>
        {equipeId && <>
          <div style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 6 }}>
            {gente.map(u => (
              <label key={u.id} style={{ ...campo, display: "flex", gap: 6, cursor: "pointer", background: membros.includes(u.id) ? "var(--afine-yellow-lt)" : "#fff" }}>
                <input type="checkbox" checked={membros.includes(u.id)} onChange={() => setMembros(m => m.includes(u.id) ? m.filter(x => x !== u.id) : [...m, u.id])} />{u.nome}
              </label>
            ))}
          </div>
          <span style={{ fontSize: 12 }}>Saída:</span>
          <select value={saida} onChange={e => setSaida(e.target.value)} style={campo}>
            <option value="escritorio">Escritório</option>{membros.map(m => <option key={m} value={m}>Casa de {nomeDe(m)}</option>)}
          </select>
          <input value={cep} onChange={e => setCep(formatarCEP(e.target.value))} placeholder={pontoSaida ? `CEP ${pontoSaida.cep} (trocar)` : "Cadastrar CEP de saída"} style={{ ...campo, width: 190 }} />
          {cep && <button className="btn btn-sm" onClick={salvarSaida}>Salvar CEP</button>}
          <button className="btn btn-sm" onClick={fixarEquipe}>Gravar como equipe fixa</button>
        </>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(290px,1fr))", gap: 12, alignItems: "start" }}>
        <div style={caixa}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Demandas por agência <span style={{ fontWeight: 400, fontSize: 11, color: "#7A7A7A" }}>mais urgentes primeiro</span></div>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Agência, OT ou serviço" style={{ ...campo, flex: 1, minWidth: 0 }} />
            <select value={zona} onChange={e => setZona(e.target.value)} style={campo}><option value="">Todas as zonas</option>{REGIOES.map(r => <option key={r}>{r}</option>)}</select>
          </div>
          <div style={{ maxHeight: 460, overflowY: "auto" }}>
            {sugestoes.slice(0, 80).map(g => {
              const marcadas = g.itens.filter(i => marcados.includes(i.id)).length;
              const dist = distancia(g);
              return (
                <div key={g.chave} style={{ borderTop: "1px solid var(--border)", padding: "7px 0" }}>
                  <label style={{ display: "flex", gap: 8, cursor: "pointer" }}>
                    <input type="checkbox" checked={marcadas > 0} onChange={() => alternar(g)} />
                    <span style={{ flex: 1 }}>
                      <strong style={{ fontSize: 13 }}>{g.nome}</strong> · {g.itens.length} demanda(s)
                      <span style={{ display: "block", fontSize: 11, color: corPrazo(g.prazo) }}>{prazoTexto(g.prazo)} · {g.regiao}{!marcadas && dist !== null ? ` · ${dist.toFixed(1).replace(".", ",")} km da rota` : ""}</span>
                    </span>
                  </label>
                  {marcadas > 0 && g.itens.map(i => (
                    <label key={i.id} style={{ display: "flex", gap: 6, fontSize: 12, padding: "3px 0 0 26px", cursor: "pointer" }}>
                      <input type="checkbox" checked={marcados.includes(i.id)} onChange={() => alternarItem(i.id)} />
                      <span>{i.numeroCaso || i.numeroOT || i.tipo} · {i.resumo} <span style={{ color: corPrazo(i.prazo) }}>({prazoTexto(i.prazo)})</span></span>
                    </label>
                  ))}
                </div>
              );
            })}
            {sugestoes.length > 80 && <div style={{ fontSize: 11, color: "#7A7A7A" }}>Mais {sugestoes.length - 80} agências: use a busca ou a zona.</div>}
          </div>
        </div>

        <div style={caixa}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Rota do dia <span style={{ fontWeight: 400, fontSize: 11, color: "#7A7A7A" }}>
            {rota.length} agência(s){temLocal(pontoSaida) ? "" : " · sem ponto de saída"} · cerca de {total.toFixed(1).replace(".", ",")} km em linha reta</span></div>
          {rota.map((g, k) => (
            <div key={g.chave} style={{ display: "flex", gap: 8, borderTop: "1px solid var(--border)", padding: "7px 0" }}>
              <span style={{ flex: "none", width: 22, height: 22, borderRadius: 11, background: "#F5C800", textAlign: "center", lineHeight: "22px", fontSize: 12, fontWeight: 700 }}>{k + 1}</span>
              <div style={{ fontSize: 13 }}>{g.nome}
                <div style={{ fontSize: 11, color: g.trecho === null ? "#B83232" : "#7A7A7A" }}>
                  {g.trecho === null ? "sem localização no mapa" : g.trecho ? `${g.trecho.toFixed(1).replace(".", ",")} km` : ""} {g.endereco}</div>
              </div>
            </div>
          ))}
          {!rota.length && <div style={{ fontSize: 12, color: "#7A7A7A" }}>Marque as agências ao lado.</div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            <button className="btn btn-sm" disabled={!rota.length} onClick={() => window.open(linkMaps(rota, pontoSaida), "_blank")}>Abrir no Maps</button>
            <button className="btn btn-sm" disabled={!rota.length} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(texto())}`, "_blank")}>Enviar no WhatsApp</button>
            <button className="btn btn-primary" disabled={salvando || (!rota.length && !salva)} onClick={salvar}>{salvando ? "Salvando…" : "Salvar programação"}</button>
          </div>
        </div>
      </div>

      <div style={{ ...caixa, marginTop: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Indicador da semana <span style={{ fontWeight: 400, fontSize: 11, color: "#7A7A7A" }}>atendida = “Terminar serviço” no dia programado</span></div>
        {linhasIndicador.map(l => {
          const dif = l.atual.pct !== null && l.antes.pct !== null ? l.atual.pct - l.antes.pct : null;
          return (
            <div key={l.nome} style={{ display: "flex", flexWrap: "wrap", gap: 10, borderTop: "1px solid var(--border)", padding: "6px 0", fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 140 }}>{l.nome}</span>
              <span>{l.atual.atendidas} de {l.atual.programadas}</span>
              <strong>{l.atual.pct === null ? "–" : `${l.atual.pct}%`}</strong>
              {dif !== null && <span style={{ color: dif > 0 ? "#2D6A1F" : dif < 0 ? "#B83232" : "#555" }}>{dif > 0 ? `▲ ${dif}` : dif < 0 ? `▼ ${-dif}` : "="} vs semana anterior</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
