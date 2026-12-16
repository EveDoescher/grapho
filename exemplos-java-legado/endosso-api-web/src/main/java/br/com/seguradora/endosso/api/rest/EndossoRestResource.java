package br.com.seguradora.endosso.api.rest;

import javax.ejb.EJB;
import javax.ws.rs.GET;
import javax.ws.rs.POST;
import javax.ws.rs.Path;
import javax.ws.rs.PathParam;
import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;
import br.com.seguradora.endosso.core.service.EndossoService;

@Path("/api/v1/endossos")
public class EndossoRestResource {

    @EJB
    private EndossoService endossoService;

    @POST
    @Path("/calcular")
    public EndossoCalculoResponseDTO calcularEndossoRest(EndossoCalculoRequestDTO request) {
        if (request == null) {
            throw new IllegalArgumentException("Payload de calculo obrigatorio");
        }
        return endossoService.processarCalculoEndosso(request);
    }

    @POST
    @Path("/cancelar")
    public EndossoCalculoResponseDTO cancelarApoliceRest(CancelamentoRequestDTO request) {
        return endossoService.cancelarApolicePorEndosso(request);
    }

    @GET
    @Path("/historico/{numeroApolice}")
    public EndossoCalculoResponseDTO consultarHistorico(@PathParam("numeroApolice") String numeroApolice) {
        return endossoService.consultarUltimoEndosso(numeroApolice);
    }
}
