package br.com.seguradora.endosso.core.service;

import java.math.BigDecimal;
import javax.ejb.EJB;
import javax.ejb.Stateless;
import br.com.seguradora.endosso.api.dto.CancelamentoRequestDTO;
import br.com.seguradora.endosso.api.dto.EmitirEndossoXmlRequest;
import br.com.seguradora.endosso.api.dto.EndossoCalculoRequestDTO;
import br.com.seguradora.endosso.api.dto.EndossoCalculoResponseDTO;
import br.com.seguradora.endosso.cics.BookEntradaCalculoEndosso;
import br.com.seguradora.endosso.cics.BookRetornoCalculoEndosso;
import br.com.seguradora.endosso.cics.CicsEndossoGateway;
import br.com.seguradora.endosso.core.client.ReceitaFederalSoapClient;
import br.com.seguradora.endosso.core.dao.EndossoDAO;
import br.com.seguradora.endosso.core.exception.ApoliceVencidaException;
import br.com.seguradora.endosso.core.exception.RestricaoFinanceiraException;
import br.com.seguradora.endosso.core.validator.EndossoValidator;

@Stateless
public class EndossoServiceImpl implements EndossoService {

    @EJB
    private EndossoValidator endossoValidator;

    @EJB
    private PremioCalculatorService premioCalculatorService;

    @EJB
    private ReceitaFederalSoapClient receitaSoapClient;

    @EJB
    private CicsEndossoGateway cicsEndossoGateway;

    @EJB
    private EndossoDAO endossoDAO;

    @Override
    public EndossoCalculoResponseDTO processarCalculoEndosso(EndossoCalculoRequestDTO request) {
        endossoValidator.validarRegrasCalculo(request);

        boolean situacaoRegular = receitaSoapClient.consultarSituacaoDocumento(request.getCpfCnpjSegurado());
        if (!situacaoRegular) {
            throw new RestricaoFinanceiraException("Documento com pendencia cadastral na Receita");
        }

        boolean apoliceAtiva = endossoDAO.verificarApoliceVigente(request.getNumeroApolice());
        if (!apoliceAtiva) {
            throw new ApoliceVencidaException("Apolice fora de vigencia para calculo de endosso");
        }

        BigDecimal novoPremio = premioCalculatorService.recalcularPremioLiquido(request);
        BookEntradaCalculoEndosso book = new BookEntradaCalculoEndosso();
        BookRetornoCalculoEndosso retornoCobol = cicsEndossoGateway.executarCalculoCobol("ENDP0042", book);

        endossoDAO.gravarHistoricoEndosso(request.getNumeroApolice(), retornoCobol.getProtocoloMainframe(), novoPremio);
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO cancelarApolicePorEndosso(CancelamentoRequestDTO request) {
        endossoValidator.validarPedidoCancelamento(request);
        BookRetornoCalculoEndosso retornoCobol = cicsEndossoGateway.executarCancelamentoCobol("ENDP0099", request.getNumeroApolice());
        endossoDAO.atualizarParcelasCanceladas(request.getNumeroApolice(), retornoCobol.getProtocoloMainframe());
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO consultarUltimoEndosso(String numeroApolice) {
        endossoDAO.buscarUltimoEndossoPorApolice(numeroApolice);
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO emitirEndossoOficialSoap(EmitirEndossoXmlRequest xmlRequest) {
        BookEntradaCalculoEndosso book = new BookEntradaCalculoEndosso();
        BookRetornoCalculoEndosso retornoCobol = cicsEndossoGateway.executarCalculoCobol("ENDP0042", book);
        endossoDAO.gravarHistoricoEndosso(xmlRequest.getNumeroApolice(), retornoCobol.getProtocoloMainframe(), BigDecimal.TEN);
        return new EndossoCalculoResponseDTO();
    }
}
