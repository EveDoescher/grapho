package br.com.seguradora.endosso.api.dto;

import java.math.BigDecimal;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class RateioComissaoSusepVO {

    @NotNull
    @Size(max = 12)
    private String codigoCorretorLiderSusep;

    @Size(max = 12)
    private String codigoCorretorCosseguroSusep;

    @NotNull
    private BigDecimal percentualComissaoBruta;

    private BigDecimal percentualAgenciamentoLegado;

    @Size(max = 1)
    private String flagRetencaoIss;

    public String getCodigoCorretorLiderSusep() {
        return codigoCorretorLiderSusep;
    }

    public BigDecimal getPercentualComissaoBruta() {
        return percentualComissaoBruta;
    }

    public String getFlagRetencaoIss() {
        return flagRetencaoIss;
    }
}
