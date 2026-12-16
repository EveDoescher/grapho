package br.com.seguradora.endosso.core.service;

import java.math.BigDecimal;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;

public interface PremioCalculatorService {
    BigDecimal recalcularPremioLiquido(EndossoCalculoRequestDTO request);
}
