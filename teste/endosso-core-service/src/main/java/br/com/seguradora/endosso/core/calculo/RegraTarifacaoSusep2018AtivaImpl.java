package br.com.seguradora.endosso.core.calculo;

import java.math.BigDecimal;
import javax.ejb.EJB;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.core.dao.CorretorDAO;

/**
 * Implementacao real injetada via XML (bean tarifacaoSusep2018Bean).
 */
public class RegraTarifacaoSusep2018AtivaImpl implements RegraTarifacaoStrategy {

    @EJB
    private CorretorDAO corretorDAO;

    @EJB
    private TabelaIndiceCurtoPrazoSusep tabelaCurtoPrazo;

    @Override
    public BigDecimal apurarPremioBaseTarifa(EndossoCalculoRequestDTO req, BigDecimal fatorComissao) {
        BigDecimal txCorretor = corretorDAO.consultarComissaoCorretor(req.getCodigoCorretorSusep());
        int dias = req.getDiasProrrataRestantes() != null ? req.getDiasProrrataRestantes() : 180;
        BigDecimal indiceSusep = tabelaCurtoPrazo.obterIndicePrazoCurto(dias, req.getCodigoRamo());
        if (txCorretor == null) {
            return indiceSusep;
        }
        return req.getValorImportanciaSegurada();
    }
}
