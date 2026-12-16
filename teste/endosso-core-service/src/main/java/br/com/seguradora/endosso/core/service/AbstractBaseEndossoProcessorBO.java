package br.com.seguradora.endosso.core.service;

import javax.ejb.EJB;
import br.com.seguradora.endosso.core.dao.AuditoriaCicsDAO;
import br.com.seguradora.endosso.core.dao.EndossoDAO;
import br.com.seguradora.endosso.core.dao.SinistroLegadoDAO;
import br.com.seguradora.endosso.core.exception.DadosEndossoInvalidosException;

/**
 * Superclasse abstrata herdada da arquitetura corporativa de 2010.
 * Esconde DAOs protegidos que as subclasses usam sem declarar localmente.
 */
public abstract class AbstractBaseEndossoProcessorBO {

    @EJB
    protected EndossoDAO endossoDAO;

    @EJB
    protected SinistroLegadoDAO sinistroLegadoDAO;

    @EJB
    protected AuditoriaCicsDAO auditoriaCicsDAO;

    protected void validarTravaContabilESinistro(String nrApolice, boolean ignorarSinistroComAlcada) {
        if (nrApolice == null || "".equals(nrApolice.trim())) {
            throw new DadosEndossoInvalidosException("ERR-BO-001: Apolice vazia na superclasse");
        }
        int qtdSin = sinistroLegadoDAO.contarSinistrosAbertosNaVigencia(nrApolice);
        if (qtdSin > 0 && !ignorarSinistroComAlcada) {
            throw new DadosEndossoInvalidosException("ERR-BO-019: Apolice possui sinistro em regulacao");
        }
    }

    protected void auditarRetornoMainframe(String nrApolice, String pgm, String cdRet, String prot) {
        auditoriaCicsDAO.gravarLogTransacaoCommarea(nrApolice, pgm, cdRet, prot);
    }
}
