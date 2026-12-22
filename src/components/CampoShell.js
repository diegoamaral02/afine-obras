// Casca da equipe de campo: só Serviços, Custos e Ponto
import React from "react";
import { Routes, Route, Navigate, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import IconeCampo from "./IconeCampo";
import useRastreio from "../hooks/useRastreio";
import Servicos from "../pages/campo/Servicos";
import Custos from "../pages/campo/Custos";
import Obras from "../pages/Obras";
import PontoEletronico from "../pages/PontoEletronico";

export default function CampoShell({ filaOffline, online, onObraSelect }) {
  const { userProfile, logout } = useAuth();
  const rastreio = useRastreio();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Terceiros e empreiteiros não têm ponto
  const temPonto = !["empreiteiro", "terceiro"].includes(userProfile?.departamento);
  const titulo = pathname === "/custos" ? "Custos" : pathname === "/ponto" ? "Ponto" : "Meus serviços";

  async function sair() {
    if (!window.confirm("Sair do sistema?")) return;
    await logout();
    navigate("/login");
  }

  return (
    <div className="campo-app">
      <div className="campo-topo">
        <b>{titulo}</b>
        {!online && <span className="campo-offline">Sem internet</span>}
        {filaOffline.pendentes > 0 && (
          <button type="button" className="campo-offline" onClick={filaOffline.tentarSincronizar}
            disabled={filaOffline.sincronizando || !online}>
            {filaOffline.sincronizando ? "Enviando..." : `Enviar (${filaOffline.pendentes})`}
          </button>
        )}
        {rastreio && (
          <span className={`campo-gps ${rastreio}`}>
            {rastreio === "ok" ? "Localização ativa" : rastreio === "erro" ? "Localização falhou" : "Localizando..."}
          </span>
        )}
        <button type="button" className="campo-sair" onClick={sair} aria-label="Sair"><IconeCampo nome="sair" /></button>
      </div>
      <div className="campo-corpo">
        <Routes>
          <Route path="/" element={<Servicos />} />
          <Route path="/custos" element={<Custos />} />
          <Route path="/obras" element={<Obras onObraSelect={onObraSelect} />} />
          {temPonto && <Route path="/ponto" element={<PontoEletronico />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      <nav className="campo-nav">
        <NavLink to="/" end><IconeCampo nome="chave" />Serviços</NavLink>
        <NavLink to="/custos"><IconeCampo nome="dinheiro" />Custos</NavLink>
        {temPonto && <NavLink to="/ponto"><IconeCampo nome="relogio" />Ponto</NavLink>}
      </nav>
    </div>
  );
}
