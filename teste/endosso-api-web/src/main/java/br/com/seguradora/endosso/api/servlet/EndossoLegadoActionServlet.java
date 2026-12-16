package br.com.seguradora.endosso.api.servlet;

import javax.ejb.EJB;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.core.service.EndossoService;

/**
 * ActionServlet legado mapeado em /legado/endossoAction.do no web.xml.
 * Mistura parsing posicional de query string, codigos numericos obscuros e chamadas diretas.
 */
public class EndossoLegadoActionServlet {

    @EJB
    private EndossoWebAdapterHelper adapterHelper;

    @EJB
    private EndossoService endossoService;

    public void doPost(String rawTpOper, String rawApolice, String rawMotivo, String flgSuper) {
        if (rawApolice == null || rawApolice.length() < 5) {
            throw new IllegalArgumentException("ERR-WEB-002: NR_APOL_LEG INVALIDO");
        }
        if ("S".equals(flgSuper) && !"OP_CANC_TOTAL".equals(rawTpOper)) {
            EndossoCalculoRequestDTO req = new EndossoCalculoRequestDTO();
            req.setNumeroApolice(rawApolice);
            req.setTipoEndosso(rawTpOper);
            adapterHelper.normalizarEExecutar(req, 4);
        } else if ("HIST".equals(rawTpOper)) {
            endossoService.consultarUltimoEndosso(rawApolice);
        } else {
            adapterHelper.normalizarEExecutar(rawApolice, rawTpOper, rawMotivo);
        }
    }

    public void doGet(String rawApolice) {
        endossoService.consultarUltimoEndosso(rawApolice);
    }
}
