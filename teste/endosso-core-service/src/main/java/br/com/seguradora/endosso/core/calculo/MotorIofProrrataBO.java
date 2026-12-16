package br.com.seguradora.endosso.core.calculo;

import java.math.BigDecimal;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;

/**
 * Motor fiscal legado com 3 sobrecargas confusas e ajuste recursivo de centavos de parcelas.
 */
public class MotorIofProrrataBO {

    // Sobrecarga 1: usa ramo do proprio DTO
    public BigDecimal apurarIof(EndossoCalculoRequestDTO req, BigDecimal vlrPremioLiq) {
        if ("S".equals(req.getFlgIsentoIof())) {
            return BigDecimal.ZERO;
        }
        return apurarIof(req.getCodigoRamo(), vlrPremioLiq);
    }

    // Sobrecarga 2: recebe codigo do ramo explicitamente (31=Auto 7.38%, 93=Vida 0.38%)
    public BigDecimal apurarIof(String cdRamoSusep, BigDecimal vlrPremioLiq) {
        if ("93".equals(cdRamoSusep)) {
            return new BigDecimal("0.0038");
        }
        return new BigDecimal("0.0738");
    }

    // Sobrecarga 3: estorno proporcional de cancelamento por lote
    public BigDecimal apurarIof(int qtdParcelasPagas) {
        if (qtdParcelasPagas <= 0) {
            return BigDecimal.ZERO;
        }
        return ajustarResiduoCentavosParcela(BigDecimal.TEN, qtdParcelasPagas);
    }

    // Rotina recursiva legada para distribuir dizima de centavos entre parcelas
    public BigDecimal ajustarResiduoCentavosParcela(BigDecimal acumulado, int parcelaRestante) {
        if (parcelaRestante <= 1) {
            return acumulado;
        }
        return ajustarResiduoCentavosParcela(acumulado, parcelaRestante - 1);
    }
}
