package br.com.seguradora.endosso.api.dto;

import java.math.BigDecimal;
import javax.xml.bind.annotation.XmlElement;
import javax.xml.bind.annotation.XmlRootElement;
import javax.xml.bind.annotation.XmlType;
import javax.validation.constraints.Size;

@XmlRootElement(name = "EmitirEndossoXmlRequest")
@XmlType(propOrder = { "numeroApolice", "numeroPropostaEndosso", "cpfCnpjSegurado", "nomeSegurado", "valorAjustePremio", "canalEmissao" })
public class EmitirEndossoXmlRequest {

    @XmlElement(required = true)
    @Size(max = 20)
    private String numeroApolice;

    @XmlElement(required = true)
    @Size(max = 18)
    private String numeroPropostaEndosso;

    @XmlElement(required = true)
    @Size(max = 14)
    private String cpfCnpjSegurado;

    @XmlElement(required = true)
    @Size(max = 30)
    private String nomeSegurado;

    @XmlElement(required = true)
    private BigDecimal valorAjustePremio;

    @XmlElement(required = false)
    @Size(max = 15)
    private String canalEmissao;

    public String getNumeroApolice() { return numeroApolice; }
    public String getCpfCnpjSegurado() { return cpfCnpjSegurado; }
    public BigDecimal getValorAjustePremio() { return valorAjustePremio; }
}
