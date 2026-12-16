package br.com.seguradora.endosso.api.servlet;

import java.math.BigDecimal;
import javax.ejb.EJB;
import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;
import br.com.seguradora.endosso.core.service.EndossoService;

/**
 * Helper "temporario" criado na migracao Struts -> EJB3 em 2012.
 * Possui sobrecargas quase identicas com efeitos colaterais distintos.
 */
public class EndossoWebAdapterHelper {

    @EJB
    private EndossoService endossoService;

    // Sobrecarga 1: fluxo normal vindo do REST/Servlet sem alcada
    public EndossoCalculoResponseDTO normalizarEExecutar(EndossoCalculoRequestDTO req) {
        if (req.getCodigoRamo() == null || "".equals(req.getCodigoRamo().trim())) {
            req.setCodigoRamo("31"); // 31 = Automovel Casco default legado
        }
        return endossoService.processarCalculoEndosso(req);
    }

    // Sobrecarga 2: fluxo com alcada gerencial forcada (mesa de subscricao)
    public EndossoCalculoResponseDTO normalizarEExecutar(EndossoCalculoRequestDTO req, int nivelAlcadaForcada) {
        if (nivelAlcadaForcada >= 3) {
            return endossoService.processarEndossoComAlcadaEspecial(req, nivelAlcadaForcada);
        }
        return normalizarEExecutar(req);
    }

    // Sobrecarga 3: parametros soltos vindos de request.getParameter() do JSP antigo
    public EndossoCalculoResponseDTO normalizarEExecutar(String nrApol, String cdOper, String cdMotivo) {
        if ("OP_CANC_TOTAL".equals(cdOper) || "99".equals(cdOper)) {
            CancelamentoRequestDTO canc = new CancelamentoRequestDTO();
            return endossoService.cancelarApolicePorEndosso(canc);
        }
        EndossoCalculoRequestDTO dto = new EndossoCalculoRequestDTO();
        dto.setNumeroApolice(nrApol);
        dto.setTipoEndosso(cdOper != null ? cdOper : "ALT_COBERTURA");
        dto.setValorImportanciaSegurada(BigDecimal.TEN);
        return normalizarEExecutar(dto, 1);
    }
}
