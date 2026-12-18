# Mapa da interface com projeto aberto

Este mapa registra a navegação e a evidência disponível após a indexação local. Os exemplos em `exemplos-java-legado` cobrem REST, SOAP, serviços, persistência e CICS; projetos vazios ou sem entradas cobrem os estados sem resultados.

| Visão | Área central e ações | Explorador contextual | Dados disponíveis |
| --- | --- | --- | --- |
| Projetos | Adicionar, abrir, atualizar e remover projetos; estado dos arquivos | Projetos, pacotes e classes indexadas | Caminho, linguagem, tecnologias e contagens da indexação |
| Arquitetura | Projetos, relações e recursos externos; filtro de projeto | Projetos, integrações e recursos de dados | Referências e relações estáticas; não comprova conexões em execução |
| Entradas | Catálogo REST/SOAP, contrato e dados de teste | Entradas agrupadas por protocolo | Método, rota/operação e tipos mapeados quando identificados |
| Fluxos | Fluxograma com expansão de chamadas e navegação por etapas | Entradas e métodos | Chamadas extraídas e possíveis destinos da análise estática |
| Classes | Diagrama estrutural e código | Classes e interfaces agrupadas por natureza | Campos, métodos, herança e relações identificadas |
| Camadas | Elementos por camada e conexões | Elementos nas mesmas camadas da visão | Classificação por padrões, não arquitetura de negócio confirmada |

A leitura de código ocupa a área de trabalho e abre a partir da seleção, de uma etapa do fluxo ou de uma evidência. É possível consultar o método, a declaração ou o arquivo completo e voltar à visão anterior. Em Fluxos, os valores dos enums aparecem ao lado do cartão associado. Os dados de teste ficam em Contratos. O filtro de projeto fica na barra do ambiente, e o filtro do explorador restringe os itens da lista. O explorador acompanha a visão ativa. As relações são estáticas e devem ser apresentadas com sua origem ou incerteza.

Pontos a validar: navegação entre entrada, fluxo, classe e código; filtro e estados vazios; geração e verificação de dados sem perder edições; dicas por mouse e teclado; temas e tamanhos de janela. Nenhuma análise exige serviço remoto.
