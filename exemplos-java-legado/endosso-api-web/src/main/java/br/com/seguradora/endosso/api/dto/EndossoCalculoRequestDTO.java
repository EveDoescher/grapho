package br.com.seguradora.endosso.api.dto;

import java.math.BigDecimal;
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

    private Integer quantidadeParcelas;

    @Size(max = 12)
    private String codigoCorretorSusep;
}
