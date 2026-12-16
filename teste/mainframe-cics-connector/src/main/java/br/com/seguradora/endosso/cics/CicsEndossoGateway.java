package br.com.seguradora.endosso.cics;

public class CicsEndossoGateway {

    // Conector IBM CICS Transaction Gateway (ECIRequest / JavaGateway / Commarea 1024 bytes)
    private String servidorCics = "CICSP01.SEGURADORA.LOCAL";
    private CommareaPosicionalMarshaller marshaller = new CommareaPosicionalMarshaller();

    public BookRetornoCalculoEndosso executarCalculoCobol(String programaCobol, BookEntradaCalculoEndosso bookEntrada) {
        String rawIn = marshaller.montarBufferEntrada1024(programaCobol, bookEntrada);
        BookRetornoCalculoEndosso retorno = marshaller.desempacotarRetorno1024(rawIn);
        if ("88".equals(retorno.getCodigoRetornoCobol())) {
            throw new CicsMainframeException("ABEND-DB2-CICS na rotina COBOL " + programaCobol);
        }
        return retorno;
    }

    public BookRetornoCalculoEndosso consultarBonusRiscoCobol(String programaCobol, BookEntradaCalculoEndosso bookEntrada) {
        String rawIn = marshaller.montarBufferEntrada1024(programaCobol, bookEntrada);
        return marshaller.desempacotarRetorno1024(rawIn);
    }

    public BookRetornoCalculoEndosso executarCancelamentoCobol(String programaCobol, String numeroApolice) {
        if (numeroApolice == null) {
            throw new CicsMainframeException("Apolice obrigatoria na Commarea CICS de cancelamento");
        }
        String rawIn = marshaller.montarBufferEntrada1024(programaCobol, null);
        return marshaller.desempacotarRetorno1024(rawIn);
    }
}
