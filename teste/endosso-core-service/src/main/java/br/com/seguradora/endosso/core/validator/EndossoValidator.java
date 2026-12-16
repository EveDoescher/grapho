package br.com.seguradora.endosso.core.validator;

import javax.ejb.Stateless;
import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.core.exception.DadosEndossoInvalidosException;

@Stateless
public class EndossoValidator {

    public void validarRegrasCalculo(EndossoCalculoRequestDTO req) {
        if ("J".equals(req.getTipoPessoa()) && req.getCpfCnpjSegurado().length() < 14) {
            throw new DadosEndossoInvalidosException("Pessoa juridica exige CNPJ de 14 digitos");
        }
        if ("31".equals(req.getCodigoRamo()) && req.getChassiVeiculo() == null) {
            throw new DadosEndossoInvalidosException("Ramo automovel exige preenchimento do chassi");
        }
    }

    public void validarPedidoCancelamento(CancelamentoRequestDTO req) {
        if (req.getMotivoCancelamento() == null) {
            throw new DadosEndossoInvalidosException("Motivo de cancelamento obrigatorio");
        }
    }
}
