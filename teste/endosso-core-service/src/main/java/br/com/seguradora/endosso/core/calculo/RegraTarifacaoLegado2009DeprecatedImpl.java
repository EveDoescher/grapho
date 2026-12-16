package br.com.seguradora.endosso.core.calculo;

import java.math.BigDecimal;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;

/**
 * CODIGO MORTO / DEPRECATED DESDE 2018 - Mantido no pacote por medo de quebrar relatorio antigo.
 * Nao esta vinculado ao bean endossoService no applicationContext-endosso.xml!
 */
public class RegraTarifacaoLegado2009DeprecatedImpl implements RegraTarifacaoStrategy {

    @Override
    public BigDecimal apurarPremioBaseTarifa(EndossoCalculoRequestDTO req, BigDecimal fatorComissao) {
        return BigDecimal.ZERO;
    }
}
