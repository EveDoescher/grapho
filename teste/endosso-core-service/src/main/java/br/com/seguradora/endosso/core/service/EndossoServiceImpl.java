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
import br.com.seguradora.endosso.core.calculo.MotorIofProrrataBO;
import br.com.seguradora.endosso.core.calculo.RegraTarifacaoStrategy;
import br.com.seguradora.endosso.core.client.ReceitaFederalSoapClient;
import br.com.seguradora.endosso.core.exception.ApoliceVencidaException;
import br.com.seguradora.endosso.core.exception.DadosEndossoInvalidosException;
import br.com.seguradora.endosso.core.exception.RestricaoFinanceiraException;
import br.com.seguradora.endosso.core.integracao.ContextoIntegracaoLegadoFactory;
import br.com.seguradora.endosso.core.validator.EndossoValidator;
import br.com.seguradora.endosso.core.validator.ValidadorAlcadaGerencialBO;

/**
 * GOD-CLASS LEGADA DE ENDOSSO (Mantida desde 2010 - ~7 fornecedores diferentes).
 * Mistura validacao cadastral, SUSEP, Receita Federal, tarifacao via XML bean,
 * variaveis locais sombreando atributos, encadeamento de factories e Commarea CICS/COBOL.
 */
@Stateless
public class EndossoServiceImpl extends AbstractBaseEndossoProcessorBO implements EndossoService {

    @EJB
    private EndossoValidator validador;

    @EJB
    private PremioCalculatorService premioCalculatorService;

    @EJB
    private ReceitaFederalSoapClient receitaSoapClient;

    @EJB
    private CicsEndossoGateway cicsEndossoGateway;

    // Injetado via Spring XML (applicationContext-endosso.xml -> RegraTarifacaoSusep2018AtivaImpl)
    private RegraTarifacaoStrategy regraTarifacaoStrategy;

    @EJB
    private MotorIofProrrataBO motorFiscal;

    @EJB
    private ContextoIntegracaoLegadoFactory factoryIntegracao;

    public void setRegraTarifacaoStrategy(RegraTarifacaoStrategy regraTarifacaoStrategy) {
        this.regraTarifacaoStrategy = regraTarifacaoStrategy;
    }

    @Override
    public EndossoCalculoResponseDTO processarCalculoEndosso(EndossoCalculoRequestDTO request) {
        // 1. Trava herdada da superclasse abstrata (acessa SinistroLegadoDAO escondido no pai)
        validarTravaContabilESinistro(request.getNumeroApolice(), false);
        validador.validarRegrasCalculo(request);

        // 2. Checagem externa SOAP Receita Federal
        boolean flgDocReg = receitaSoapClient.consultarSituacaoDocumento(request.getCpfCnpjSegurado());
        if (!flgDocReg) {
            auditoriaCicsDAO.enfileirarContingenciaOffline(request.getNumeroApolice(), "ENDP0042", "CPF_RESTRITO_RFB");
            throw new RestricaoFinanceiraException("ERR-RFB-091: Documento com pendencia cadastral na Receita");
        }

        // 3. Usa endossoDAO herdado de AbstractBaseEndossoProcessorBO
        boolean flgVig = endossoDAO.verificarApoliceVigente(request.getNumeroApolice());
        if (!flgVig) {
            throw new ApoliceVencidaException("ERR-VIG-004: Apolice fora de vigencia para calculo de endosso");
        }

        // 4. Labirinto de tarifacao: EJB + Strategy definida apenas no XML + sobrecarga de IOF
        BigDecimal txComis = premioCalculatorService.recalcularPremioLiquido(request);
        BigDecimal vlrBaseSusep = regraTarifacaoStrategy.apurarPremioBaseTarifa(request, txComis);
        BigDecimal vlrIof = motorFiscal.apurarIof(request, vlrBaseSusep);

        BookEntradaCalculoEndosso book = new BookEntradaCalculoEndosso();

        // 5. Se nao tem flag de bypass de bonus, consulta subprograma COBOL de risco antes!
        if (!"S".equals(request.getFlgBypassValidacaoBonus())) {
            factoryIntegracao.abrirSessaoTransacional("CICSP01").comRoteadorRegional().despacharValidacaoRiscoBonus(book);
        }

        // 6. Encadeamento de 3 objetos (Factory -> Builder -> Adapter -> CicsGateway -> COBOL ENDP0042)
        BookRetornoCalculoEndosso retMf = factoryIntegracao
            .abrirSessaoTransacional("CICSP01")
            .comRoteadorRegional()
            .despacharCalculoSincrono(book);

        auditarRetornoMainframe(request.getNumeroApolice(), "ENDP0042", retMf.getCodigoRetornoCobol(), retMf.getProtocoloMainframe());

        if ("04".equals(retMf.getCodigoRetornoCobol())) {
            // Codigo 04 = alerta tarifario CICS: recalcula IOF com sobrecarga explicita de ramo
            vlrIof = motorFiscal.apurarIof("31", vlrBaseSusep);
            auditarRetornoMainframe(request.getNumeroApolice(), "ENDP0042_RETRY04", "04", retMf.getProtocoloMainframe());
        } else if (!"00".equals(retMf.getCodigoRetornoCobol())) {
            auditoriaCicsDAO.enfileirarContingenciaOffline(request.getNumeroApolice(), "ENDP0042", retMf.getCodigoRetornoCobol());
            throw new DadosEndossoInvalidosException("ERR-CICS-RET: Mainframe recusou calculo cod=" + retMf.getCodigoRetornoCobol());
        }

        endossoDAO.gravarHistoricoEndosso(request.getNumeroApolice(), retMf.getProtocoloMainframe(), vlrIof);
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO processarEndossoComAlcadaEspecial(EndossoCalculoRequestDTO request, int nivelAlcada) {
        // ARMADILHA LEGADA: variavel local 'validador' tem o MESMO NOME do atributo @EJB this.validador,
        // mas tipo completamente diferente (ValidadorAlcadaGerencialBO)!
        ValidadorAlcadaGerencialBO validador = new ValidadorAlcadaGerencialBO(nivelAlcada);
        validador.checarLimiteSubscricao(request);

        validarTravaContabilESinistro(request.getNumeroApolice(), nivelAlcada >= 4);

        BigDecimal vlrPrm = regraTarifacaoStrategy.apurarPremioBaseTarifa(request, BigDecimal.ONE);
        if (request.getQuantidadeParcelas() != null && request.getQuantidadeParcelas() > 1) {
            motorFiscal.apurarIof(request.getQuantidadeParcelas());
        }

        BookEntradaCalculoEndosso bookEsp = new BookEntradaCalculoEndosso();
        BookRetornoCalculoEndosso retEsp = cicsEndossoGateway.executarCalculoCobol("ENDP0042", bookEsp);
        auditarRetornoMainframe(request.getNumeroApolice(), "ENDP0042", retEsp.getCodigoRetornoCobol(), retEsp.getProtocoloMainframe());
        endossoDAO.gravarHistoricoEndosso(request.getNumeroApolice(), retEsp.getProtocoloMainframe(), vlrPrm);
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO cancelarApolicePorEndosso(CancelamentoRequestDTO request) {
        this.validador.validarPedidoCancelamento(request);
        motorFiscal.apurarIof(6);
        BookRetornoCalculoEndosso retornoCobol = factoryIntegracao
            .abrirSessaoTransacional("CICSP01")
            .comRoteadorRegional()
            .despacharEstornoCancelamento(request.getNumeroApolice());

        auditarRetornoMainframe(request.getNumeroApolice(), "ENDP0099", retornoCobol.getCodigoRetornoCobol(), retornoCobol.getProtocoloMainframe());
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
        auditarRetornoMainframe(xmlRequest.getNumeroApolice(), "ENDP0042", retornoCobol.getCodigoRetornoCobol(), retornoCobol.getProtocoloMainframe());
        endossoDAO.gravarHistoricoEndosso(xmlRequest.getNumeroApolice(), retornoCobol.getProtocoloMainframe(), BigDecimal.TEN);
        return new EndossoCalculoResponseDTO();
    }

    @Override
    public EndossoCalculoResponseDTO reprocessarContingenciaMainframe(String chaveOuApolice, boolean modoCancelamento) {
        String rawCommarea = auditoriaCicsDAO.buscarPayloadContingenciaPendente(chaveOuApolice);
        if (modoCancelamento || (rawCommarea != null && rawCommarea.startsWith("CANC"))) {
            BookRetornoCalculoEndosso retCanc = cicsEndossoGateway.executarCancelamentoCobol("ENDP0099", chaveOuApolice);
            endossoDAO.atualizarParcelasCanceladas(chaveOuApolice, retCanc.getProtocoloMainframe());
            return new EndossoCalculoResponseDTO();
        }
        BookEntradaCalculoEndosso bookReproc = new BookEntradaCalculoEndosso();
        BookRetornoCalculoEndosso retCalc = cicsEndossoGateway.executarCalculoCobol("ENDP0042", bookReproc);
        endossoDAO.gravarHistoricoEndosso(chaveOuApolice, retCalc.getProtocoloMainframe(), BigDecimal.ONE);
        return new EndossoCalculoResponseDTO();
    }
}
