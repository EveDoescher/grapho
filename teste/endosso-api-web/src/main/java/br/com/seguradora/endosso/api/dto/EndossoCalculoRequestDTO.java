package br.com.seguradora.endosso.api.dto;

import java.math.BigDecimal;
import java.util.List;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class EndossoCalculoRequestDTO {

    @NotNull
    @Size(max = 20)
    private String numeroApolice;

    @NotNull
    @Size(max = 2)
    private String codigoRamo;

    @NotNull
    @Size(max = 25)
    private String tipoEndosso;

    @NotNull
    @Size(max = 1)
    private String tipoPessoa;

    @NotNull
    @Size(max = 14)
    private String cpfCnpjSegurado;

    @NotNull
    @Size(max = 30)
    private String nomeSegurado;

    @Size(max = 7)
    private String placaVeiculo;

    @Size(max = 17)
    private String chassiVeiculo;

    @NotNull
    @Size(max = 10)
    private String dataInicioVigencia;

    @NotNull
    private BigDecimal valorImportanciaSegurada;

    private BigDecimal valorFranquiaCascoAnterior;

    private Integer quantidadeParcelas;

    private Integer diasProrrataRestantes;

    @Size(max = 12)
    private String codigoCorretorSusep;

    // Flags legadas herdadas da integracao AS400/CICS (S/N/X/9)
    @Size(max = 1)
    private String flgBypassValidacaoBonus, flgIsentoIof, flgAlcadaGerencial;

    private List<RateioComissaoSusepVO> gradeRateioCorretores;

    public String getNumeroApolice() { return numeroApolice; }
    public void setNumeroApolice(String numeroApolice) { this.numeroApolice = numeroApolice; }
    public String getCodigoRamo() { return codigoRamo; }
    public void setCodigoRamo(String codigoRamo) { this.codigoRamo = codigoRamo; }
    public String getTipoEndosso() { return tipoEndosso; }
    public void setTipoEndosso(String tipoEndosso) { this.tipoEndosso = tipoEndosso; }
    public String getTipoPessoa() { return tipoPessoa; }
    public String getCpfCnpjSegurado() { return cpfCnpjSegurado; }
    public void setCpfCnpjSegurado(String cpfCnpjSegurado) { this.cpfCnpjSegurado = cpfCnpjSegurado; }
    public String getNomeSegurado() { return nomeSegurado; }
    public String getChassiVeiculo() { return chassiVeiculo; }
    public BigDecimal getValorImportanciaSegurada() { return valorImportanciaSegurada; }
    public void setValorImportanciaSegurada(BigDecimal v) { this.valorImportanciaSegurada = v; }
    public Integer getQuantidadeParcelas() { return quantidadeParcelas; }
    public Integer getDiasProrrataRestantes() { return diasProrrataRestantes; }
    public String getCodigoCorretorSusep() { return codigoCorretorSusep; }
    public String getFlgBypassValidacaoBonus() { return flgBypassValidacaoBonus; }
    public String getFlgIsentoIof() { return flgIsentoIof; }
    public String getFlgAlcadaGerencial() { return flgAlcadaGerencial; }
}
