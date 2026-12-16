package br.com.seguradora.endosso.api.soap;

import javax.ejb.EJB;
import javax.jws.WebMethod;
import javax.jws.WebService;
import br.com.seguradora.endosso.api.dto.EmitirEndossoXmlRequest;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;
import br.com.seguradora.endosso.core.service.EndossoService;

@WebService(serviceName = "EndossoWebService", targetNamespace = "http://seguradora.com.br/endosso/ws")
public class EndossoSoapEndpoint {

    @EJB
    private EndossoService endossoService;

    @WebMethod(operationName = "emitirEndosso")
    public EndossoCalculoResponseDTO emitirEndosso(EmitirEndossoXmlRequest xmlRequest) {
        return endossoService.emitirEndossoOficialSoap(xmlRequest);
    }
}
