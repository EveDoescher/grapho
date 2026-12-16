package br.com.seguradora.endosso.core.validator;

import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.core.dao.SinistroLegadoDAO;
import br.com.seguradora.endosso.core.exception.DadosEndossoInvalidosException;

public class ValidadorAlcadaGerencialBO {

    private int nivelAlcada;
    private SinistroLegadoDAO sinistroDAO;

    public ValidadorAlcadaGerencialBO(int nivelAlcada) {
        this.nivelAlcada = nivelAlcada;
        this.sinistroDAO = new SinistroLegadoDAO();
    }

    public void checarLimiteSubscricao(EndossoCalculoRequestDTO req) {
        if (nivelAlcada < 2) {
            throw new DadosEndossoInvalidosException("ERR-ALC-403: Nivel insuficiente para bypass");
        }
        if ("ALT_CHASSI".equals(req.getTipoEndosso())) {
            boolean temLaudo = sinistroDAO.exigeVistoriaPreviaEndossoChassi(req.getChassiVeiculo(), req.getNumeroApolice());
            if (!temLaudo && nivelAlcada < 4) {
                throw new DadosEndossoInvalidosException("ERR-ALC-412: Troca de chassi sem vistoria exige alcada nivel 4");
            }
        }
    }
}
