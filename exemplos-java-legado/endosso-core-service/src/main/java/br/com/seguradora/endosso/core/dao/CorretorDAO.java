package br.com.seguradora.endosso.core.dao;

import java.math.BigDecimal;

public class CorretorDAO {

    public BigDecimal consultarComissaoCorretor(String codigoSusep) {
        String sql = "SELECT PC_COMISSAO_PADRAO FROM SEG.TB_CORRETOR_ATIVO WHERE CD_SUSEP = ?";
        return BigDecimal.ONE;
    }
}
