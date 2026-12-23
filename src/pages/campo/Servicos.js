// Meus serviços — equipe de campo, terceiros e empreiteiros
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../hooks/useToast";
import IconeCampo from "../../components/IconeCampo";
import { ManutencaoModal } from "../Manutencao";
import { EmergencialModal } from "../Emergencial";
import useMeusServicos, { hojeLocal } from "./useMeusServicos";

export default function Servicos() {
  const { currentUser } = useAuth();
  const { toasts, addToast } = useToast();
  const navigate = useNavigate();
  const { servicos, carregando } = useMeusServicos(currentUser?.uid);
  const [funcionarios, setFuncionarios] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [aberto, setAberto] = useState(null);
  const hoje = hojeLocal();

  useEffect(() => onSnapshot(query(collection(db, "usuarios"), where("status", "==", "ATIVO")),
    s => setFuncionarios(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {}), []);
  useEffect(() => onSnapshot(collection(db, "clientes"),
    s => setClientes(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {}), []);

  const ordenados = useMemo(() => {
    const peso = s => (s.prazo && s.prazo < hoje ? 0 : s.urgente ? 1 : 2);
    const vez = s => (s.doc.programadaPara === hoje ? s.doc.ordemRota || 99 : 1000);
    return [...servicos].sort((a, b) => vez(a) - vez(b) || peso(a) - peso(b) || (a.prazo || "9999").localeCompare(b.prazo || "9999"));
  }, [servicos, hoje]);

  function selo(s) {
    if (s.doc.programadaPara === hoje) return { classe: "azul", icone: "data", texto: `HOJE ${s.doc.ordemRota || ""}º` };
    if (s.prazo && s.prazo < hoje) return { classe: "vermelho", icone: "alerta", texto: "ATRASADO" };
    if (s.urgente) return { classe: "vermelho", icone: "alerta", texto: "URGENTE" };
    if (s.prazo === hoje) return { classe: "azul", icone: "data", texto: "HOJE" };
    if (s.prazo) return { classe: "azul", icone: "data", texto: s.prazo.split("-").reverse().slice(0, 2).join("/") };
    return null;
  }

  const ir = s => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.endereco)}`, "_blank");
  const comecar = s => (s.tipo === "obra" ? navigate("/obras") : setAberto(s));

  return (
    <div>
      <div className="toast-container">{toasts.map(t => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}</div>
      {carregando && <div className="spinner" />}
      {!carregando && ordenados.length === 0 && (
        <div className="campo-vazio"><IconeCampo nome="certo" tam={72} />Nenhum serviço</div>
      )}
      {ordenados.map(s => {
        const marca = selo(s);
        return (
          <div key={s.tipo + s.id} className={`campo-card${marca?.classe === "vermelho" ? " urgente" : ""}`}>
            {marca && <span className={`campo-selo ${marca.classe}`}><IconeCampo nome={marca.icone} tam={16} />{marca.texto}</span>}
            <h3>{s.local}</h3>
            <div className="campo-sub">{s.titulo}</div>
            <div className="campo-duo">
              <button className="campo-btn" disabled={!s.endereco} onClick={() => ir(s)}><IconeCampo nome="mapa" /> Ir</button>
              <button className="campo-btn azul" onClick={() => comecar(s)}><IconeCampo nome="play" /> Começar</button>
            </div>
          </div>
        );
      })}

      {aberto?.tipo === "manutencao" && (
        <ManutencaoModal manut={aberto.doc} obraId={aberto.doc.obraId} funcionarios={funcionarios}
          clientes={clientes} addToast={addToast} onClose={() => setAberto(null)} />
      )}
      {aberto?.tipo === "emergencial" && (
        <EmergencialModal item={aberto.doc} funcionarios={funcionarios} clientes={clientes}
          addToast={addToast} onClose={() => setAberto(null)} />
      )}
    </div>
  );
}
