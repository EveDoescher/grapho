package br.com.seguradora.endosso.cics;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class BookRetornoCalculoEndosso {

    @NotNull
    @Size(max = 2)
    private String codigoRetornoCobol;

    @NotNull
    @Size(max = 16)
    private String protocoloMainframe;

    @Size(max = 80)
    private String mensagemErroCobol;

    public String getCodigoRetornoCobol() {
        return codigoRetornoCobol;
    }

    public String getProtocoloMainframe() {
        return protocoloMainframe;
    }

    public String getMensagemErroCobol() {
        return mensagemErroCobol;
    }
}
