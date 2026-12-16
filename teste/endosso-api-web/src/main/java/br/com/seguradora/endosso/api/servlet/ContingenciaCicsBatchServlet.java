package br.com.seguradora.endosso.api.servlet;

import javax.ejb.EJB;
import br.com.seguradora.endosso.core.service.EndossoService;

/**
 * Servlet de contingencia operacional quando a fila MQ/CICS trava no fechamento contabil.
 */
public class ContingenciaCicsBatchServlet {

    @EJB
    private EndossoService endossoService;

    public void doPost(String nrApolice, String transacaoCics) {
        if ("ENDP0099".equals(transacaoCics)) {
            endossoService.reprocessarContingenciaMainframe(nrApolice, true);
        } else {
            endossoService.reprocessarContingenciaMainframe(nrApolice, false);
        }
    }
}
