package br.com.seguradora.endosso.core.integracao;

import javax.ejb.EJB;
import br.com.seguradora.endosso.cics.BookEntradaCalculoEndosso;
import br.com.seguradora.endosso.cics.BookRetornoCalculoEndosso;
import br.com.seguradora.endosso.cics.CicsEndossoGateway;

public class RoteadorCanalCicsAdapter {

    @EJB
    private CicsEndossoGateway cicsEndossoGateway;

    public BookRetornoCalculoEndosso despacharCalculoSincrono(BookEntradaCalculoEndosso book) {
        return cicsEndossoGateway.executarCalculoCobol("ENDP0042", book);
    }

    public BookRetornoCalculoEndosso despacharValidacaoRiscoBonus(BookEntradaCalculoEndosso book) {
        return cicsEndossoGateway.consultarBonusRiscoCobol("ENDPRISC", book);
    }

    public BookRetornoCalculoEndosso despacharEstornoCancelamento(String nrApolice) {
        return cicsEndossoGateway.executarCancelamentoCobol("ENDP0099", nrApolice);
    }
}
