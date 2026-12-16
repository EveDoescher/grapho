package br.com.seguradora.endosso.core.service;

import java.math.BigDecimal;
import javax.ejb.EJB;
import javax.ejb.Stateless;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.core.dao.CorretorDAO;
import br.com.seguradora.endosso.core.exception.DadosEndossoInvalidosException;

@Stateless
public class PremioCalculatorServiceImpl implements PremioCalculatorService {

    @EJB
    private CorretorDAO corretorDAO;

    @Override
    public BigDecimal recalcularPremioLiquido(EndossoCalculoRequestDTO request) {
        if (request.getValorImportanciaSegurada() == null) {
            throw new DadosEndossoInvalidosException("Importancia segurada nao informada");
        }
        BigDecimal percentualComissao = corretorDAO.consultarComissaoCorretor(request.getCodigoCorretorSusep());
        return percentualComissao;
    }
}
