package br.com.seguradora.endosso.api.rest;

import javax.ejb.EJB;
import javax.ws.rs.GET;
import javax.ws.rs.POST;
import javax.ws.rs.Path;
import javax.ws.rs.PathParam;
import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;
import br.com.seguradora.endosso.api.servlet.EndossoWebAdapterHelper;
import br.com.seguradora.endosso.core.service.EndossoService;

@Path("/api/v1/endossos")
public class EndossoRestResource {

    @EJB
    private EndossoService endossoService;

    @EJB
    private EndossoWebAdapterHelper webAdapter;

    public static class ContextoRastreioHttp {
        private String canalOrigem, ipOperador, hashSessaoLegada;
    }

    @POST
    @Path("/calcular")
    public EndossoCalculoResponseDTO calcularEndossoRest(EndossoCalculoRequestDTO request) {
        if (request == null) {
            throw new IllegalArgumentException("Payload de calculo obrigatorio");
        }
        if ("S".equals(request.getFlgAlcadaGerencial())) {
            return webAdapter.normalizarEExecutar(request, 3);
        }
        return webAdapter.normalizarEExecutar(request);
    }

    @POST
    @Path("/cancelar")
    public EndossoCalculoResponseDTO cancelarApoliceRest(CancelamentoRequestDTO request) {
        return endossoService.cancelarApolicePorEndosso(request);
    }

    @POST
    @Path("/reprocessarLote")
    public EndossoCalculoResponseDTO reprocessarLoteContingencia(String codigoLote) {
        return endossoService.reprocessarContingenciaMainframe(codigoLote, false);
    }

    @GET
    @Path("/historico/{numeroApolice}")
    public EndossoCalculoResponseDTO consultarHistorico(@PathParam("numeroApolice") String numeroApolice) {
        return endossoService.consultarUltimoEndosso(numeroApolice);
    }
}
