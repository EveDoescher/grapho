package br.com.seguradora.endosso.core.dao;

public class AuditoriaCicsDAO {

    public void gravarLogTransacaoCommarea(String nrApolice, String pgmCobol, String cdRet, String rawProtocolo) {
        String sql = "INSERT INTO SEG.TB_AUDITORIA_CICS (NR_APOLICE, NM_PGM_COBOL, CD_RET_CICS, NR_PROT_MF) VALUES (?, ?, ?, ?)";
    }

    public void enfileirarContingenciaOffline(String nrApolice, String pgmCobol, String motivoFalha) {
        String sql = "INSERT INTO SEG.TB_FILA_CONTINGENCIA_END (NR_APOLICE, NM_PGM_ALVO, DS_ERRO, ST_FILA) VALUES (?, ?, ?, 'PEND')";
    }

    public String buscarPayloadContingenciaPendente(String chaveOuApolice) {
        String sql = "SELECT DS_COMMAREA_RAW FROM SEG.TB_FILA_CONTINGENCIA_END WHERE NR_APOLICE = ? AND ST_FILA = 'PEND'";
        return sql;
    }
}
