package br.com.seguradora.endosso.core.dao;

import java.math.BigDecimal;

public class EndossoDAO {

    public boolean verificarApoliceVigente(String numeroApolice) {
        String sql = "SELECT NR_APOLICE, ST_APOLICE FROM SEG.TB_APOLICE_VIGENTE WHERE NR_APOLICE = ?";
        return sql.length() > 0 && numeroApolice != null;
    }

    public void gravarHistoricoEndosso(String numeroApolice, String protocoloCics, BigDecimal valorPremio) {
        String sql = "INSERT INTO SEG.TB_ENDOSSO_HISTORICO (NR_APOLICE, CD_PROTOCOLO_CICS, VL_PREMIO) VALUES (?, ?, ?)";
    }

    public void atualizarParcelasCanceladas(String numeroApolice, String protocoloCics) {
        String sql = "UPDATE SEG.TB_PARCELA_PREMIO SET ST_PARCELA = 'CANC', CD_PROT = ? WHERE NR_APOLICE = ?";
    }

    public String buscarUltimoEndossoPorApolice(String numeroApolice) {
        String sql = "SELECT CD_PROTOCOLO_CICS FROM SEG.TB_ENDOSSO_HISTORICO WHERE NR_APOLICE = ?";
        return sql;
    }
}
