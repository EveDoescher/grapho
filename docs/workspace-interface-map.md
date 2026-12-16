# Mapa da interface com projeto aberto

Este mapa registra a navegação e a evidência disponível após a indexação local. Os exemplos em `exemplos-java-legado` cobrem REST, SOAP, serviços, persistência e CICS; projetos vazios ou sem entradas cobrem os estados sem resultados.

| Visão | Área central e ações | Explorador contextual | Dados disponíveis |
| --- | --- | --- | --- |
| Projetos | Adicionar, abrir, atualizar e remover projetos; estado dos arquivos | Projetos, pacotes e classes indexadas | Caminho, linguagem, tecnologias e contagens da indexação |
| Arquitetura | Projetos, relações e recursos externos; filtro de projeto | Projetos, integrações e recursos de dados | Referências e relações estáticas; não comprova conexões em execução |
| Entradas | Catálogo REST/SOAP, contrato e dados de teste | Entradas agrupadas por protocolo | Método, rota/operação e tipos mapeados quando identificados |
| Fluxos | Fluxograma, sequência e navegação por passos | Entradas e métodos | Chamadas extraídas e possíveis destinos; o fluxo não é rastreamento de execução |
| Classes | Diagrama estrutural e código | Classes e interfaces agrupadas por natureza | Campos, métodos, herança e relações identificadas |
| Camadas | Elementos por camada e conexões | Elementos nas mesmas camadas da visão | Classificação por padrões, não arquitetura de negócio confirmada |

O inspetor mostra explicação, dados de teste e código do elemento selecionado. O filtro da lateral aplica-se à lista e, quando disponível, ao projeto selecionado. A navegação anterior duplicava as abas superiores com uma segunda barra de ícones; o explorador agora acompanha a visão ativa. As relações são estáticas e devem ser apresentadas com sua origem ou incerteza; ausência de resultado não prova ausência no sistema.

Pontos a validar: navegação entre entrada, fluxo, classe e código; filtro e estados vazios; geração e verificação de dados sem perder edições; dicas por mouse e teclado; temas e tamanhos de janela. Nenhuma análise exige serviço remoto.
