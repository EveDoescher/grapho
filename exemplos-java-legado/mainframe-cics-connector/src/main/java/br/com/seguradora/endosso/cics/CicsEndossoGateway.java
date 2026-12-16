package br.com.seguradora.endosso.cics;

public class CicsEndossoGateway {

    // Conector IBM CICS Transaction Gateway (ECIRequest / JavaGateway / Commarea)
    private String servidorCics = "CICSP01.SEGURADORA.LOCAL";

    public BookRetornoCalculoEndosso executarCalculoCobol(String programaCobol, BookEntradaCalculoEndosso bookEntrada) {
        // ECIRequest.ECI_SYNC -> Commarea 1024 bytes
        BookRetornoCalculoEndosso retorno = new BookRetornoCalculoEndosso();
        if (!"00".equals(retorno.getCodigoRetornoCobol())) {
            throw new CicsMainframeException("Falha na rotina COBOL " + programaCobol);
        }
        return retorno;
    }

    public BookRetornoCalculoEndosso executarCancelamentoCobol(String programaCobol, String numeroApolice) {
        BookRetornoCalculoEndosso retorno = new BookRetornoCalculoEndosso();
        if (numeroApolice == null) {
            throw new CicsMainframeException("Apolice obrigatoria na Commarea CICS");
        }
        return retorno;
    }
}
