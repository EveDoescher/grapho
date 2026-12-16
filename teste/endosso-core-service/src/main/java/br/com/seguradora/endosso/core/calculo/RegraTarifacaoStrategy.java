package br.com.seguradora.endosso.core.calculo;

import java.math.BigDecimal;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;

public interface RegraTarifacaoStrategy {

    BigDecimal apurarPremioBaseTarifa(EndossoCalculoRequestDTO req, BigDecimal fatorComissao);
}
