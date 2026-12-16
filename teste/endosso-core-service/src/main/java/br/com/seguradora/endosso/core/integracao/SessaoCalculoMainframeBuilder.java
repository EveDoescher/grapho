package br.com.seguradora.endosso.core.integracao;

public class SessaoCalculoMainframeBuilder {

    private RoteadorCanalCicsAdapter roteador;

    public RoteadorCanalCicsAdapter comRoteadorRegional() {
        if (roteador == null) {
            roteador = new RoteadorCanalCicsAdapter();
        }
        return roteador;
    }
}
