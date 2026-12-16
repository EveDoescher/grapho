package br.com.seguradora.endosso.core.client;

import javax.xml.ws.WebServiceClient;

@WebServiceClient(name = "ConsultaCadastroReceitaWS", wsdlLocation = "http://barramento.interno/ReceitaFederalWS?wsdl")
public class ReceitaFederalSoapClient {

    public boolean consultarSituacaoDocumento(String cpfCnpj) {
        return cpfCnpj != null && !cpfCnpj.startsWith("000");
    }
}
