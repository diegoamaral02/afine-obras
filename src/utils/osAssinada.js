// A OS é assinada no papel: vale a foto do documento assinado.
// Registros antigos com assinatura na tela e os termos de obra continuam valendo.
export const osAssinada = (os, fotos) => (fotos || []).length > 0
  || !!os && (!!os.assinGerente || os.modelo === "termo_recebimento" || os.modelo === "termo_chaves");
