// src/contexts/AgendaContext.js — v2: filtrado por perfil + memoizado
import { hojeBrasilia } from "../utils/hojeBrasilia";
import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import { collection, onSnapshot, query, where, limit, orderBy, doc, setDoc, arrayUnion, arrayRemove } from "firebase/firestore";
import { db } from "../firebase";
import { addComAuditoria, updateComAuditoria, deleteComAuditoria } from "../services/auditoria";
import { useAuth } from "./AuthContext";

const AgendaContext = createContext();
export function useAgenda() { return useContext(AgendaContext); }

export function AgendaProvider({ children }) {
  const { currentUser, userProfile } = useAuth();
  const [agendamentos, setAgendamentos] = useState([]);

  const [ocultos, setOcultos] = useState([]);
  const [obras,        setObras]        = useState([]);
  const [manutencoes,  setManutencoes]  = useState([]);
  const [funcionarios, setFuncionarios] = useState([]);
  const [loading,      setLoading]      = useState(true);

  // Detecta perfil considerando tanto o sistema novo (departamento) quanto o legado (perfil)
  // BUG CORRIGIDO: antes só olhava userProfile.perfil, então usuários com apenas
  // "departamento" definido (ex: gestao, financeiro) caíam no fallback "campo".
  // BUG CORRIGIDO 2: empreiteiro e terceiro também têm acesso restrito (só suas demandas),
  // mas não eram incluídos no isCampo, então viam todo o calendário global.
  const dep = userProfile?.departamento || userProfile?.perfil || "campo";
  const isCampo = userProfile?.adm !== true && ["campo","empreiteiro","terceiro"].includes(dep);
  const isGestor = !isCampo;

  useEffect(() => {
    if (!currentUser) return;

    // Agendamentos: campo vê só os seus, demais perfis veem todos
    // BUG CORRIGIDO: a consulta de "campo" combinava where(array-contains) + orderBy,
    // o que exige um índice composto no Firestore. Sem esse índice, o onSnapshot
    // nunca disparava (nem sucesso nem erro), deixando o calendário "carregando"
    // para sempre. Agora ordenamos no cliente em vez de depender do índice.
    const qAg = isGestor
      ? query(collection(db,"agendamentos"), orderBy("dataInicio","desc"), limit(200))
      : query(collection(db,"agendamentos"),
          where("funcionarios","array-contains", currentUser.uid), limit(100));

    const u1 = onSnapshot(qAg, snap => {
      const lista = snap.docs.map(d=>({id:d.id,...d.data()}));
      if (!isGestor) lista.sort((a,b)=> (b.dataInicio||"").localeCompare(a.dataInicio||""));
      setAgendamentos(lista);
      setLoading(false);
    }, () => setLoading(false));

    // Itens removidos do calendário (documento sem dataInicio: não entra na consulta acima)
    const u5 = onSnapshot(doc(db,"agendamentos","_ocultos"), s => setOcultos(s.data()?.ids || []), ()=>{});

    // Obras: busca todas (leitura já é liberada a todos autenticados nas regras).
    // BUG CORRIGIDO: antes filtrava por "userProfile.obras", uma lista manual que
    // nunca é preenchida pelo fluxo real de alocação (que usa equipeIds[] dentro
    // da própria obra, definido em Obras.js). Isso fazia o campo nunca ver as
    // obras em que está de fato alocado. A filtragem por equipeIds é feita nas
    // páginas (Obras.js, Calendario.js).
    const u2 = onSnapshot(collection(db,"obras"), snap => setObras(snap.docs.map(d=>({id:d.id,...d.data()}))), ()=>{});

    // Manutenções: onSnapshot para atualizações em tempo real
    const u3 = onSnapshot(query(collection(db,"manutencoes"), limit(2000)),
      snap => setManutencoes(snap.docs.map(d=>({id:d.id,...d.data()}))),
      ()=>{}
    );

    // Funcionários: apenas perfis de gestão precisam da lista completa
    let u4 = ()=>{};
    if (isGestor) {
      u4 = onSnapshot(query(collection(db,"usuarios"),limit(200)), snap =>
        setFuncionarios(snap.docs.map(d=>({id:d.id,...d.data()})).filter(f=>f.status==="ATIVO"||!f.status))
      , ()=>{});
    }

    return ()=>{u1(); u5();u2();u3();u4();};
  }, [currentUser, isGestor]);

  // Memoizados para não recalcular a cada render
  const agendamentosDodia = useCallback((dataISO) =>
    agendamentos.filter(a => a.dataInicio <= dataISO && a.dataFim >= dataISO),
    [agendamentos]
  );

  const agendaFuncionario = useCallback((funcId, dataISO) =>
    agendamentos.filter(a =>
      a.dataInicio <= dataISO && a.dataFim >= dataISO &&
      (a.funcionarios||[]).includes(funcId)
    ), [agendamentos]
  );

  const funcOcupado = useCallback((funcId, dataInicio, dataFim, ignorarId) =>
    agendamentos.some(a =>
      a.id !== ignorarId &&
      (a.funcionarios||[]).includes(funcId) &&
      a.dataInicio <= dataFim && a.dataFim >= dataInicio
    ), [agendamentos]
  );

  const equipeHoje = useCallback((obraId) => {
    const hoje = hojeBrasilia();
    const agsHoje = agendamentos.filter(a =>
      a.dataInicio <= hoje && a.dataFim >= hoje &&
      (!obraId || a.demandaId === obraId)
    );
    const funcIds = [...new Set(agsHoje.flatMap(a=>a.funcionarios||[]))];
    return funcionarios.filter(f => funcIds.includes(f.id)||funcIds.includes(f.uid));
  }, [agendamentos, funcionarios]);

  async function criarAgendamento(payload) {
    const docRef = await addComAuditoria("agendamentos", payload, currentUser?.uid, userProfile?.nome);
    return docRef.id;
  }

  async function atualizarAgendamento(id, payload) {
    await updateComAuditoria("agendamentos", id, payload, currentUser?.uid, userProfile?.nome);
  }

  // Tira (ou devolve) um evento de obra/manutenção do calendário, sem alterar o cadastro
  async function ocultarDoCalendario(eventoId, ocultar) {
    await setDoc(doc(db,"agendamentos","_ocultos"), { ids: ocultar ? arrayUnion(eventoId) : arrayRemove(eventoId) }, { merge: true });
  }

  async function deletarAgendamento(id) {
    await deleteComAuditoria("agendamentos", id, currentUser?.uid, userProfile?.nome);
  }

  const value = useMemo(() => ({
    agendamentos, obras, manutencoes, funcionarios, loading,
    agendamentosDodia, agendaFuncionario, funcOcupado,
    criarAgendamento, atualizarAgendamento, deletarAgendamento, equipeHoje, ocultos, ocultarDoCalendario,
  }), [agendamentos, obras, manutencoes, funcionarios, loading,
      agendamentosDodia, agendaFuncionario, funcOcupado, equipeHoje, ocultos]);

  return <AgendaContext.Provider value={value}>{children}</AgendaContext.Provider>;
}
