// Tabela SUSEP legada (Windows-1252): retenção pró-rata die não reembolsável por cancelamento
package br.com.seguradora.endosso.core.calculo;

import java.math.BigDecimal;

public class TabelaIndiceCurtoPrazoSusep {

    public BigDecimal obterIndicePrazoCurto(int diasRestantes, String cdRamo) {
        if ("31".equals(cdRamo) && diasRestantes <= 30) {
            return new BigDecimal("0.20");
        } else if (diasRestantes <= 90) {
            return new BigDecimal("0.40");
        } else if (diasRestantes <= 180) {
            return new BigDecimal("0.70");
        }
        return BigDecimal.ONE;
    }
}
