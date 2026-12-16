package br.com.seguradora.endosso.core.service;

import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EmitirEndossoXmlRequest;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;

public interface EndossoService {

    EndossoCalculoResponseDTO processarCalculoEndosso(EndossoCalculoRequestDTO request);

    EndossoCalculoResponseDTO processarEndossoComAlcadaEspecial(EndossoCalculoRequestDTO request, int nivelAlcada);

    EndossoCalculoResponseDTO cancelarApolicePorEndosso(CancelamentoRequestDTO request);

    EndossoCalculoResponseDTO consultarUltimoEndosso(String numeroApolice);

    EndossoCalculoResponseDTO emitirEndossoOficialSoap(EmitirEndossoXmlRequest xmlRequest);

    EndossoCalculoResponseDTO reprocessarContingenciaMainframe(String chaveOuApolice, boolean modoCancelamento);
}
