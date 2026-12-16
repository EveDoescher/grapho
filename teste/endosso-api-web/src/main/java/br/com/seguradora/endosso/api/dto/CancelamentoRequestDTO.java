package br.com.seguradora.endosso.api.dto;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class CancelamentoRequestDTO {

    @NotNull
    @Size(max = 20)
    private String numeroApolice;

    @NotNull
    @Size(max = 14)
    private String cpfCnpjSolicitante;

    @NotNull
    @Size(max = 3)
    private String motivoCancelamento;

    @Size(max = 60)
    private String observacaoMotivo;

    @NotNull
    private Boolean devolucaoProporcionalPremio;

    public String getNumeroApolice() { return numeroApolice; }
    public String getCpfCnpjSolicitante() { return cpfCnpjSolicitante; }
    public String getMotivoCancelamento() { return motivoCancelamento; }
    public Boolean getDevolucaoProporcionalPremio() { return devolucaoProporcionalPremio; }
}
