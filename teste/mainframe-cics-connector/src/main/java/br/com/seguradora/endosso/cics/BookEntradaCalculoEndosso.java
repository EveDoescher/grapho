package br.com.seguradora.endosso.cics;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;

public class BookEntradaCalculoEndosso {

    @NotNull
    @Size(max = 8)
    private String codigoTransacaoCics;

    @NotNull
    @Size(max = 20)
    private String commareaNumeroApolice;

    @NotNull
    @Size(max = 14)
    private String commareaCpfCnpj;

    @NotNull
    @Size(max = 30)
    private String commareaNomeSegurado;

    @Size(max = 17)
    private String commareaChassiVeiculo;

    @NotNull
    @Size(max = 15)
    private String commareaValorImportanciaPic9;
}
