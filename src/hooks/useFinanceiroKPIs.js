// src/hooks/useFinanceiroKPIs.js — KPIs financeiros memoizados
import { hojeBrasilia } from "../utils/hojeBrasilia";
import { useMemo } from "react";

export const saldoAberto = l => (l.valor||0) - (l.status==="PARCIAL" ? Number(l.valorPago)||0 : 0);

export function useFinanceiroKPIs(lancs) {
  return useMemo(() => {
    const hoje = hojeBrasilia();
    // "em aberto" = ainda não pago/recebido; no parcial conta só o saldo que falta
    const emAberto = s => ["ABERTO","VENCIDO","PARCIAL"].includes(s);
    const pago     = s => ["PAGO","RECEBIDO"].includes(s);

    const totalRec  = lancs.filter(l=>l.tipo==="RECEBER"&&emAberto(l.status)).reduce((s,l)=>s+saldoAberto(l),0);
    const totalPag  = lancs.filter(l=>l.tipo==="PAGAR"  &&emAberto(l.status)).reduce((s,l)=>s+saldoAberto(l),0);
    const totalPago = lancs.filter(l=>l.tipo==="PAGAR").reduce((s,l)=>s+(pago(l.status)?(l.valor||0):l.status==="PARCIAL"?Number(l.valorPago)||0:0),0);
    // Vencidos: status VENCIDO OU ABERTO com data de vencimento passada
    const vencidos  = lancs.filter(l=>emAberto(l.status)&&(l.status==="VENCIDO"||(l.vencimento&&l.vencimento<hoje)));
    const saldo     = totalRec - totalPag;
    const fluxo6m   = Array.from({length:6},(_,i)=>{
      const d=new Date(); d.setMonth(d.getMonth()+i);
      const m=hojeBrasilia(d).slice(0,7);
      const rec=lancs.filter(l=>l.tipo==="RECEBER"&&emAberto(l.status)&&(l.vencimento||"").startsWith(m)).reduce((s,l)=>s+saldoAberto(l),0);
      const pag=lancs.filter(l=>l.tipo==="PAGAR"  &&emAberto(l.status)&&(l.vencimento||"").startsWith(m)).reduce((s,l)=>s+saldoAberto(l),0);
      const meses=["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
      return {label:meses[d.getMonth()],valor:rec-pag,rec,pag};
    });
    return { totalRec, totalPag, totalPago, saldo, vencidos, vencidosCount: vencidos.length, fluxo6m };
  }, [lancs]);
}
