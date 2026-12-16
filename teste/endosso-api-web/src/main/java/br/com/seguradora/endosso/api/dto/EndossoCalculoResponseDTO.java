package br.com.seguradora.endosso.api.dto;

import java.math.BigDecimal;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class EndossoCalculoResponseDTO {

    @NotNull
    @Size(max = 24)
    private String protocoloEndosso;

    @NotNull
    @Size(max = 16)
    private String protocoloMainframeCics;

    @NotNull
    private BigDecimal valorPremioLiquido;

    @NotNull
    private BigDecimal valorIof;

    @NotNull
    private BigDecimal valorPremioTotal;

    @NotNull
    @Size(max = 20)
    private String situacaoProcessamento;
}
