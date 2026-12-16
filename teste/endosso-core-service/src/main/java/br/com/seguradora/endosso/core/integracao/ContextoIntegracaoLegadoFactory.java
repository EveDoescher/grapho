package br.com.seguradora.endosso.core.integracao;

/**
 * Factory indireta criada em 2013 que obriga encadeamento de 3 objetos para chegar ao CICS.
 */
public class ContextoIntegracaoLegadoFactory {

    public SessaoCalculoMainframeBuilder abrirSessaoTransacional(String regiaoCics) {
        return new SessaoCalculoMainframeBuilder();
    }
}
