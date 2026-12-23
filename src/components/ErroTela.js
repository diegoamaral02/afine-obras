// Em vez de tela branca, mostra o erro e permite voltar
import React from "react";

export default class ErroTela extends React.Component {
  state = { erro: null };
  static getDerivedStateFromError(erro) { return { erro }; }
  componentDidCatch(erro, info) { console.error("Erro na tela:", erro, info?.componentStack); }
  render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;
    return (
      <div style={{ padding: 24, maxWidth: 480, margin: "40px auto", textAlign: "center" }}>
        <h2 style={{ fontSize: 18 }}>Algo deu errado nesta tela</h2>
        <p style={{ fontSize: 14 }}>Tire um print desta mensagem e envie ao escritório.</p>
        <pre style={{ fontSize: 11, textAlign: "left", whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "#f3f2ee", padding: 10, borderRadius: 8 }}>
          {String(erro?.message || erro)}{"\n"}{String(erro?.stack || "").split("\n").slice(1, 5).join("\n")}
        </pre>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Recarregar</button>
      </div>
    );
  }
}
