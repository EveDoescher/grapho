# Grapho — Direção visual, identidade e experiência desktop

## 1. Objetivo da reformulação

Quero estabelecer uma identidade visual sólida, consistente e própria para o Grapho, transformando sua interface em uma experiência de software desktop profissional, especializada na exploração e compreensão visual de sistemas.

O Grapho deve transmitir a sensação de uma IDE, mas não deve simplesmente reproduzir a aparência de uma IDE tradicional. Enquanto ferramentas como IntelliJ IDEA e Visual Studio Code são voltadas principalmente à escrita e manutenção de código, o Grapho tem como objetivo facilitar a compreensão de sistemas, suas estruturas, comportamentos, arquiteturas e relacionamentos.

Essa diferença precisa estar presente em toda a experiência visual.

Quero uma interface mais expressiva, colorida, ilustrativa e informativa, sem perder a maturidade, a precisão técnica e a organização esperadas de uma ferramenta profissional de engenharia de software.

O aplicativo deve possuir personalidade própria. Não quero uma interface genérica de dashboard, uma aplicação web disfarçada de software desktop ou uma estética facilmente reconhecível como produzida por inteligência artificial.

A reformulação deve considerar o aplicativo inteiro, incluindo suas telas, componentes, ferramentas, canvas, painéis, menus, estados, interações e temas.

Não se trata apenas de alterar cores, bordas e fontes. É necessário estabelecer uma direção visual que oriente a evolução de todo o produto.

---

## 2. Filosofia de design

A identidade do Grapho deve ser construída sobre os seguintes princípios:

- Técnico, mas não frio.
- Colorido, mas não infantil.
- Informativo, mas não sufocante.
- Moderno, mas não genérico.
- Ilustrativo, mas não decorativo.
- Consistente, mas não repetitivo.
- Compacto onde necessário e espaçoso onde possível.
- Profissional, sem depender de uma aparência excessivamente corporativa.
- Expressivo, sem comprometer a precisão das informações.

Não confundir profissionalismo com ausência de cores, minimalismo excessivo ou interfaces monocromáticas.

O Grapho trabalha com informações naturalmente complexas. Cores, formas, símbolos, agrupamentos e representações gráficas são ferramentas importantes para tornar essa complexidade mais compreensível.

Também não confundir simplicidade de uso com simplificação das informações. O aplicativo deve continuar apresentando detalhes técnicos completos sempre que forem relevantes.

A complexidade deve ser organizada e apresentada progressivamente, não eliminada.

---

## 3. Referências visuais e funcionais

Utilizar diferentes softwares profissionais como referências, observando especificamente os aspectos que cada um resolve bem.

### IntelliJ IDEA e outras IDEs da JetBrains

Observar:

- Organização dos painéis.
- Estrutura de navegação.
- Iconografia de elementos de código.
- Árvores de arquivos e símbolos.
- Abas de trabalho.
- Menus contextuais.
- Apresentação de código-fonte.
- Densidade informativa.
- Integração entre ferramentas e áreas de trabalho.

### Figma

Observar:

- Experiência de navegação em canvas.
- Seleção e inspeção de elementos.
- Controles contextuais.
- Zoom e movimentação.
- Organização de painéis.
- Relação entre o elemento visual e suas propriedades.

### Unreal Engine Blueprint Editor

Observar:

- Uso de cores para distinguir elementos técnicos.
- Representações visuais de operações.
- Diferenciação de conexões e tipos de dados.
- Organização de fluxos complexos.
- Identidade visual dos componentes.

### Blender e DaVinci Resolve

Observar:

- Segmentação do aplicativo em ambientes especializados.
- Adaptação da interface conforme a atividade realizada.
- Ferramentas específicas para cada contexto.
- Consistência visual entre áreas com propostas diferentes.

### DBeaver

Observar:

- Apresentação de informações técnicas complexas.
- Estruturas hierárquicas.
- Tabelas e relacionamentos.
- Diagramas de banco de dados.
- Organização de propriedades e detalhes.

### Obsidian

Observar:

- Exploração de informações conectadas.
- Navegação contextual.
- Flexibilidade dos painéis.
- Relação entre representações visuais e informações textuais.

### Tableau

Observar:

- Uso de cores como instrumento de compreensão.
- Organização visual de informações complexas.
- Hierarquia entre dados, categorias e relações.

Essas referências não devem ser copiadas integralmente. O objetivo é compreender suas soluções de design e adaptá-las à identidade e às necessidades específicas do Grapho.

---

## 4. Estrutura geral do aplicativo

O Grapho deve possuir uma estrutura reconhecível como software desktop profissional.

A interface deve ser construída a partir de regiões funcionais bem definidas, evitando uma composição baseada exclusivamente em páginas, cards e containers típicos de aplicações web.

### 4.1 Barra de título e menus

A parte superior do aplicativo deve transmitir a sensação de uma ferramenta desktop.

Considerar:

- Identidade do Grapho.
- Workspace e projeto atualmente abertos.
- Menus de arquivo, edição, visualização, navegação, ferramentas e ajuda, conforme as funcionalidades existentes.
- Controles de janela integrados ao sistema operacional.
- Acesso a ações gerais.
- Identificação do contexto atual.

Evitar transformar a barra superior em um cabeçalho de website.

Não utilizar grandes logotipos, slogans, textos promocionais ou elementos que ocupem espaço desnecessariamente.

### 4.2 Navegação principal

As principais áreas do Grapho devem possuir uma navegação clara, permitindo alternar entre diferentes perspectivas do sistema.

A organização pode considerar áreas como:

- Visão geral.
- Arquitetura.
- Fluxos de execução.
- Endpoints.
- Classes e relacionamentos.
- Dependências.
- Dados e banco de dados.
- Integrações.
- Código-fonte.

Utilizar as áreas efetivamente disponíveis na implementação atual. Não criar telas vazias ou funcionalidades fictícias apenas para completar essa estrutura.

Cada área deve possuir uma identidade reconhecível, utilizando ícones, nomes e elementos visuais adequados.

A navegação precisa deixar claro onde o usuário está, qual projeto está explorando e qual perspectiva está utilizando.

### 4.3 Barra lateral de ferramentas

Avaliar uma barra lateral compacta para acesso a ferramentas globais, semelhante às barras de ferramentas de IDEs.

Ela pode oferecer acesso a projetos, pesquisa, exploradores, configurações e outras ferramentas disponíveis.

Os ícones devem ser claros, possuir tooltips e indicar visualmente qual ferramenta está ativa.

Evitar duplicar ações que já estão disponíveis em outras regiões sem uma justificativa funcional.

### 4.4 Explorador contextual

O painel lateral de exploração deve adaptar seu conteúdo à área atualmente selecionada.

Por exemplo:

- Na arquitetura, apresentar projetos, módulos, pacotes e componentes.
- Nos fluxos de execução, apresentar pontos de entrada e operações disponíveis.
- Na área de classes, apresentar classes, interfaces e símbolos.
- Na área de banco de dados, apresentar tabelas, entidades e consultas.
- Nas integrações, apresentar serviços, contratos e destinos identificados.

Não utilizar exatamente a mesma listagem para todas as áreas.

O explorador pode combinar árvores hierárquicas, listas, agrupamentos, filtros e pesquisa contextual.

Deve ser compacto, mas legível, permitindo explorar grandes quantidades de elementos sem ocupar desnecessariamente a área principal.

### 4.5 Área central de trabalho

A área central deve ser o principal espaço de exploração do Grapho.

Ela deve receber a maior parte da atenção visual e do espaço disponível.

Dependendo do contexto, poderá apresentar:

- Canvas interativos.
- Mapas arquiteturais.
- Fluxogramas.
- Diagramas estruturais.
- Árvores de informações.
- Tabelas.
- Contratos.
- Código-fonte.
- Composições que combinem diferentes representações.

Não obrigar todas as áreas a utilizar o mesmo layout ou o mesmo conjunto de componentes.

### 4.6 Inspetor contextual

O inspetor deve funcionar como uma ferramenta de compreensão e aprofundamento.

Ele deve apresentar informações sobre o elemento selecionado, adaptando sua composição à natureza desse elemento.

Não deve ser apenas um painel genérico de propriedades.

Pode utilizar textos explicativos, estruturas hierárquicas, listas, tabelas, trechos de código, representações menores e ações contextuais.

### 4.7 Barra de status

Utilizar uma barra de status discreta e funcional para informações como:

- Estado da análise.
- Sincronização com os arquivos locais.
- Branch atual.
- Commit atual, quando disponível.
- Alterações pendentes de análise.
- Progresso de processamento.
- Nível de zoom.
- Estado do projeto.

Não utilizar grandes banners ou cards para informações que podem ser apresentadas de maneira compacta nessa região.

### 4.8 Flexibilidade dos painéis

Os painéis devem, sempre que aplicável, ser:

- Redimensionáveis.
- Recolhíveis.
- Expansíveis.
- Independentes em sua rolagem.
- Adaptáveis ao tamanho da janela.

O usuário deve conseguir dedicar praticamente toda a janela a um canvas quando precisar investigar uma estrutura complexa.

Considerar abas de exploração, histórico de navegação e divisão de áreas quando essas soluções forem adequadas à implementação existente.

---

## 5. Sistema de cores

A cor deve ser um dos principais instrumentos de compreensão do Grapho.

Não quero uma interface predominantemente cinza com uma única cor de destaque aplicada a todos os componentes.

Também não quero uma coleção de cores utilizadas aleatoriamente apenas para tornar a interface mais chamativa.

A identidade cromática deve ser construída de maneira intencional, equilibrando superfícies neutras com elementos técnicos expressivos.

### 5.1 Cores estruturais

As cores estruturais devem organizar o aplicativo e estabelecer diferenças entre:

- Fundo principal.
- Canvas.
- Painéis laterais.
- Barras de ferramentas.
- Menus.
- Campos de entrada.
- Superfícies elevadas.
- Divisórias.
- Elementos selecionados.
- Elementos desabilitados.

Essas superfícies devem permitir que as informações técnicas e as visualizações se destaquem naturalmente.

Não é necessário utilizar cinza puro em toda a estrutura. Podem ser explorados tons neutros levemente azulados, quentes ou frios, desde que mantenham conforto visual e contraste adequado.

### 5.2 Cores semânticas

Criar uma linguagem cromática que ajude a identificar a natureza das informações.

Explorar diferenciações para:

- Endpoints e portas de entrada.
- Controllers.
- Services.
- Classes.
- Interfaces.
- Métodos.
- Entidades.
- Repositórios.
- Bancos de dados.
- Integrações externas.
- Mensageria.
- Configurações.
- Condições e decisões.
- Caminhos de sucesso.
- Caminhos de erro.
- Exceções.
- Relações não resolvidas.

Não é necessário atribuir uma cor completamente diferente a cada tipo de elemento. Utilizar famílias cromáticas, variações tonais, formas e ícones para evitar uma paleta excessivamente fragmentada.

A linguagem semântica deve permanecer reconhecível entre as diferentes áreas do aplicativo.

Um elemento identificado visualmente em uma representação deve continuar familiar quando encontrado em outra.

### 5.3 Cores de estado e interação

Separar as cores semânticas das cores utilizadas para representar estados de interface.

Diferenciar claramente:

- Seleção.
- Hover.
- Foco.
- Sucesso.
- Aviso.
- Erro.
- Processamento.
- Informação.
- Elemento indisponível.
- Informação desatualizada.
- Relação incerta.

Por exemplo, um componente representado em verde por pertencer a determinada categoria não deve parecer automaticamente validado ou sincronizado.

### 5.4 Expressividade visual

Permitir o uso de cores em:

- Ícones.
- Cabeçalhos de componentes.
- Bordas.
- Fundos suavemente tonalizados.
- Conexões.
- Portas de entrada e saída.
- Agrupamentos.
- Destaques de código.
- Diagramas.
- Legendas.
- Indicadores.
- Representações de tecnologias.

Não restringir a cor apenas a pequenos detalhes ou botões.

Ao mesmo tempo, evitar que todas as superfícies tenham a mesma intensidade visual. Utilizar saturação, contraste e proporção para estabelecer hierarquia.

### 5.5 Acessibilidade

Não depender exclusivamente de cores para transmitir informações.

Combinar cores com:

- Formas.
- Ícones.
- Textos.
- Padrões de conexão.
- Rótulos.
- Indicadores estruturais.

Garantir contraste adequado nos dois temas, inclusive em textos secundários, elementos selecionados e componentes pequenos.

---

## 6. Temas claro e escuro

O Grapho deve possuir temas claro e escuro completos, tratados com o mesmo nível de atenção.

O tema claro não deve ser uma simples inversão do escuro, assim como o tema escuro não deve ser apenas uma substituição de branco por preto.

Cada tema deve possuir uma paleta cuidadosamente adaptada.

### Tema claro

Buscar uma aparência leve, limpa e confortável, sem deixar o aplicativo excessivamente branco ou sem profundidade.

Explorar:

- Superfícies claras com diferenças tonais sutis.
- Painéis bem delimitados.
- Canvas com fundos confortáveis.
- Cores semânticas suficientemente contrastantes.
- Fundos coloridos suaves.
- Textos escuros com hierarquia clara.

Evitar grandes áreas de branco puro quando isso prejudicar o conforto visual.

### Tema escuro

Buscar uma aparência técnica e confortável para uso prolongado.

Explorar:

- Superfícies escuras com diferentes níveis de profundidade.
- Contraste suficiente entre painéis e canvas.
- Cores semânticas mais luminosas, sem recorrer a neon excessivo.
- Textos claros com hierarquia.
- Conexões e diagramas facilmente distinguíveis.

Evitar fundos completamente pretos, brilhos artificiais e uma estética futurista exagerada.

### Consistência entre temas

Os dois temas devem preservar:

- Identidade visual.
- Hierarquia das informações.
- Significado das cores.
- Iconografia.
- Organização dos componentes.
- Legibilidade dos diagramas.
- Estados de interação.

A alteração de tema não deve modificar a estrutura das telas.

Disponibilizar a opção de seguir o tema do sistema operacional, além da seleção manual de tema claro e escuro.

---

## 7. Iconografia

A iconografia deve receber atenção especial, pois é uma parte importante da identidade do Grapho.

Não quero uma interface composta exclusivamente por ícones genéricos de uma única biblioteca.

Criar uma linguagem visual que combine diferentes famílias de ícones de maneira coerente.

### 7.1 Ícones de tecnologias

Utilizar identidades visuais reais e reconhecíveis para tecnologias identificadas no projeto.

Por exemplo:

- Java.
- Spring.
- Maven.
- Gradle.
- PostgreSQL.
- Oracle Database.
- MySQL.
- Docker.
- Git.
- JavaScript.
- TypeScript.
- Python.
- XML.
- JSON.

Quando houver um símbolo oficial adequado, utilizá-lo em vez de criar uma representação genérica.

Java não deve ser representado apenas por um ícone genérico de xícara de café, por exemplo.

Utilizar recursos vetoriais de boa qualidade, respeitando as licenças e diretrizes de utilização das respectivas marcas.

Todos os recursos devem estar disponíveis localmente no aplicativo.

### 7.2 Ícones de elementos técnicos

Desenvolver uma linguagem visual específica para elementos encontrados no código.

Considerar:

- Classes.
- Interfaces.
- Classes abstratas.
- Enums.
- Métodos.
- Construtores.
- Atributos.
- Constantes.
- Anotações.
- Pacotes.
- Módulos.
- Endpoints.
- Serviços.
- Entidades.
- Tabelas.
- Consultas.
- Exceções.
- Contratos.
- Filas.
- Arquivos de configuração.

Observar como IDEs profissionais utilizam pequenos símbolos, letras, formas e cores para distinguir elementos de código.

Esses ícones podem possuir preenchimentos, detalhes internos e cores próprias. Não precisam ser limitados a desenhos monocromáticos de contorno.

### 7.3 Ícones de ações

Para ações comuns da interface, utilizar uma biblioteca consistente, como Lucide, quando adequada.

Exemplos:

- Pesquisar.
- Filtrar.
- Atualizar.
- Expandir.
- Recolher.
- Abrir.
- Voltar.
- Avançar.
- Configurar.
- Copiar.
- Ajustar zoom.

Os ícones de ações devem ser mais discretos do que os ícones técnicos e não competir com o conteúdo principal.

### 7.4 Ilustrações técnicas

Não ter receio de desenvolver representações visuais mais elaboradas quando elas ajudarem a explicar uma informação.

Bancos de dados, sistemas externos, módulos, contratos, filas, serviços e outros elementos podem receber símbolos próprios e pequenas ilustrações técnicas.

Esses recursos devem ser funcionais, reconhecíveis e coerentes com a identidade do aplicativo.

Não utilizar ilustrações decorativas genéricas, mascotes aleatórios ou imagens sem relação com o conteúdo.

### 7.5 Restrições

- Não utilizar emojis na interface.
- Não utilizar ícones apenas para preencher espaço.
- Não misturar estilos incompatíveis.
- Não depender de recursos carregados pela internet.
- Não substituir rótulos importantes por ícones ambíguos.

---

## 8. Tipografia e hierarquia textual

A tipografia deve transmitir a sensação de uma ferramenta profissional de engenharia, mantendo boa legibilidade durante períodos prolongados de uso.

Utilizar uma fonte de interface adequada a softwares desktop, considerando opções como Inter, Segoe UI ou outras famílias com características semelhantes.

Para código-fonte e identificadores técnicos, considerar fontes monoespaçadas como JetBrains Mono.

Essas referências são pontos de partida, não uma obrigação de utilizar determinada família tipográfica.

### Hierarquia

Estabelecer níveis claros para:

- Títulos de áreas.
- Títulos de painéis.
- Nomes de componentes.
- Textos explicativos.
- Identificadores técnicos.
- Informações secundárias.
- Metadados.
- Rótulos.
- Código-fonte.

Evitar títulos exageradamente grandes, especialmente em áreas operacionais.

A interface não deve parecer uma landing page ou uma apresentação comercial.

Também não reduzir todos os textos a tamanhos excessivamente pequenos apenas para aumentar a densidade.

Utilizar pesos, tamanhos, espaçamento e cores para estabelecer hierarquia sem depender de caixas ou divisórias em excesso.

---

## 9. Densidade visual, espaçamento e equilíbrio

Não aplicar uma única regra de densidade a todo o aplicativo.

O Grapho deve equilibrar áreas compactas com áreas que possuem mais espaço para leitura e exploração.

### Áreas naturalmente compactas

- Menus.
- Barras de ferramentas.
- Árvores de arquivos.
- Listas de símbolos.
- Abas.
- Código-fonte.
- Barra de status.
- Controles contextuais.

### Áreas que precisam de mais respiro

- Canvas de arquitetura.
- Fluxos de execução.
- Diagramas complexos.
- Explicações técnicas.
- Inspetores com informações extensas.
- Visões gerais.
- Telas de configuração.
- Apresentação de contratos complexos.

Não comprimir informações importantes para encaixá-las em um espaço arbitrário.

Quando necessário, permitir rolagem, expansão de painéis, abertura de detalhes e reorganização da área de trabalho.

O aplicativo deve conseguir apresentar grandes quantidades de informações sem transmitir uma sensação constante de poluição visual.

Utilizar espaço negativo de maneira intencional, separando grupos de informações e permitindo que o olhar identifique naturalmente os elementos mais importantes.

Não confundir respiro visual com desperdício de espaço.

---

## 10. Textos explicativos e apresentação de informações

Não evitar textos longos quando eles forem necessários para explicar uma informação.

O Grapho é uma ferramenta de compreensão. Sua interface não deve sacrificar informações relevantes apenas para parecer minimalista.

Em determinados contextos, um parágrafo explicativo pode ser mais útil do que uma coleção de badges, ícones ou propriedades isoladas.

Permitir diferentes formas de apresentação:

- Parágrafos explicativos.
- Listas de operações.
- Tabelas técnicas.
- Estruturas hierárquicas.
- Descrições de relacionamentos.
- Trechos de código.
- Informações complementares.
- Seções expansíveis.
- Representações visuais menores.

A escolha deve depender da natureza do conteúdo.

Não transformar todos os textos em pequenas legendas cinzas.

Informações importantes precisam possuir contraste, tamanho e espaçamento adequados.

Também não adicionar textos genéricos que apenas repetem o título de uma seção ou descrevem superficialmente uma funcionalidade.

Cada informação deve contribuir para o entendimento do sistema.

As descrições apresentadas pelo Grapho precisam ser fundamentadas em informações realmente extraídas do código, documentação local ou configurações analisadas.

Não inventar responsabilidades, regras de negócio ou comportamentos que não puderam ser identificados.

Quando uma descrição for derivada de uma inferência, deixar isso claro.

---

## 11. Identidade própria de cada canvas

Este é um dos princípios mais importantes do Grapho.

Cada canvas deve ser desenvolvido de acordo com aquilo que precisa explicar.

Não quero que todas as visualizações sejam variações de um mesmo grafo, fluxograma ou conjunto de cards conectados.

A estrutura geral do aplicativo deve ser consistente, mas cada ambiente de exploração deve possuir liberdade para utilizar a representação mais adequada à sua finalidade.

### 11.1 Arquitetura

O canvas de arquitetura deve transmitir uma visão espacial e estrutural do sistema.

Explorar:

- Regiões.
- Agrupamentos.
- Fronteiras.
- Módulos.
- Camadas.
- Componentes.
- Sistemas externos.
- Tecnologias.
- Dependências.

Utilizar diferenças de escala, formas, cores e organização espacial para comunicar a hierarquia arquitetural.

Os componentes podem possuir representações visuais mais elaboradas do que simples caixas com texto.

Um banco de dados, uma API e um sistema externo não precisam possuir exatamente a mesma forma.

Evitar apresentar todas as classes simultaneamente na visão macro.

### 11.2 Fluxos de execução

O canvas de execução deve priorizar a compreensão do comportamento do sistema.

Fluxogramas interativos, representações sequenciais e outras estruturas de execução podem ser utilizadas conforme o contexto.

Diferenciar visualmente:

- Pontos de entrada.
- Chamadas de métodos.
- Operações internas.
- Condições.
- Ramificações.
- Transformações.
- Consultas.
- Integrações.
- Retornos.
- Exceções.

As conexões devem possuir direção clara e, quando necessário, informações sobre o que está sendo transportado ou executado.

Permitir expandir elementos para compreender detalhes internos sem transformar o canvas em uma representação ilegível.

### 11.3 Classes e relacionamentos

Priorizar representações estruturais adequadas à compreensão do código.

Explorar:

- Diagramas de classes.
- Anatomia de componentes.
- Estruturas hierárquicas.
- Herança.
- Implementações.
- Composição.
- Dependências.
- Métodos e atributos.

Utilizar iconografia semelhante à encontrada em IDEs, combinada com elementos visuais próprios do Grapho.

Evitar transformar toda a estrutura em uma teia de relacionamentos sem hierarquia.

### 11.4 Endpoints e contratos

Utilizar uma composição adequada à exploração de operações.

Considerar catálogos, árvores de contratos, estruturas de requisição e resposta, detalhes técnicos e acesso aos fluxos relacionados.

Diferenciar visualmente métodos HTTP, tipos de operações e formatos de dados.

Não obrigar a apresentação de endpoints a utilizar um canvas de nós quando uma lista estruturada ou uma composição híbrida for mais eficiente.

### 11.5 Banco de dados

Utilizar representações inspiradas em ferramentas especializadas de banco de dados.

Considerar:

- Diagramas de entidades e relacionamentos.
- Estruturas de tabelas.
- Colunas.
- Tipos de dados.
- Chaves.
- Consultas.
- Operações identificadas.
- Relacionamentos com classes do projeto.

Preservar a riqueza técnica dessas informações.

### 11.6 Integrações

Explorar representações que facilitem a compreensão da comunicação entre componentes.

Dependendo da informação disponível, utilizar mapas de comunicação, diagramas de sequência, contratos e fluxos de dados.

Diferenciar tecnologias, destinos, operações e sentidos de comunicação.

### 11.7 Liberdade de composição

Cada visualização deve poder possuir:

- Ferramentas próprias.
- Controles específicos.
- Organização espacial particular.
- Elementos gráficos exclusivos.
- Interações adequadas.
- Níveis de detalhamento próprios.
- Diferentes formas de seleção e exploração.

O design system deve oferecer uma linguagem comum, não limitar a criatividade das representações.

Não implementar novos mecanismos de análise apenas para preencher essas visualizações. Trabalhar com as capacidades reais disponíveis no projeto e preparar a identidade visual para sua evolução futura.

---

## 12. Qualidade gráfica dos canvas

Os canvas devem possuir qualidade visual compatível com ferramentas profissionais de modelagem e exploração.

Prestar atenção especial a:

- Alinhamento dos elementos.
- Distribuição espacial.
- Distância entre componentes.
- Organização de agrupamentos.
- Direção das conexões.
- Cruzamentos de linhas.
- Posicionamento de etiquetas.
- Legibilidade em diferentes níveis de zoom.
- Diferenciação entre elementos selecionados e não selecionados.
- Hierarquia entre informações principais e complementares.

As conexões não devem passar sobre textos ou encobrir informações importantes.

Não tentar encaixar todos os elementos na janela simultaneamente.

Um canvas maior, organizado e navegável é preferível a uma representação pequena e comprimida.

### Elementos visuais

Não utilizar o mesmo formato de nó para todos os componentes.

Explorar:

- Formas específicas.
- Cabeçalhos técnicos.
- Ícones de tecnologia.
- Portas de conexão.
- Agrupamentos.
- Divisões internas.
- Indicadores.
- Representações compactas e expandidas.

Essas diferenças devem comunicar informações reais sobre o elemento.

### Conexões

As conexões podem utilizar diferentes estilos para representar relações distintas, como chamadas, dependências, implementações, comunicação externa e relações não resolvidas.

Não depender apenas da cor.

Utilizar direção, espessura, padrões de linha, símbolos e rótulos quando apropriado.

### Fundo do canvas

O fundo deve ser discreto e confortável.

Pode utilizar uma grade ou padrão de pontos sutil quando isso contribuir para a orientação espacial.

Não utilizar fundos decorativos, gradientes exagerados ou texturas que disputem atenção com os elementos técnicos.

---

## 13. Exploração progressiva e interatividade

A experiência visual deve incentivar a exploração.

O usuário deve conseguir começar com uma visão geral e aprofundar as informações conforme sua necessidade.

O detalhamento progressivo não deve significar apenas adicionar mais elementos ao mesmo canvas.

Dependendo do contexto, pode envolver:

- Expansão de um componente.
- Exibição de informações internas.
- Abertura de uma representação especializada.
- Alteração da escala visual.
- Navegação para outra perspectiva.
- Abertura de um inspetor mais detalhado.
- Consulta direta ao código.

Preservar o contexto durante essas transições.

Sempre que possível, permitir retornar à posição, seleção e nível de zoom anteriores.

### Interações

Considerar:

- Seleção de elementos.
- Expansão e recolhimento.
- Navegação contextual.
- Zoom.
- Movimentação do canvas.
- Ajuste automático da visualização.
- Destaque de relacionamentos.
- Filtros.
- Pesquisa.
- Menus contextuais.
- Tooltips.
- Navegação por teclado.

As interações devem possuir respostas visuais claras.

O usuário precisa perceber quando um elemento pode ser selecionado, expandido ou explorado.

Não adicionar controles que aparentem funcionar, mas não possuem uma ação implementada.

---

## 14. Inspetor contextual e experiência de leitura

O inspetor deve ser uma das áreas mais informativas do Grapho.

Ele precisa ajudar o usuário a entender o elemento selecionado e sua participação no sistema.

A composição deve variar conforme o conteúdo.

### Cabeçalho do elemento

Pode apresentar:

- Ícone representativo.
- Nome.
- Tipo.
- Tecnologia.
- Localização.
- Projeto de origem.
- Informações contextuais relevantes.

Utilizar uma hierarquia mais expressiva do que a de uma simples linha de propriedades.

### Corpo do inspetor

Organizar as informações conforme sua natureza.

Para uma classe, por exemplo, pode fazer sentido apresentar sua estrutura, métodos, dependências e relacionamentos.

Para um endpoint, pode ser mais adequado apresentar rota, operação, contratos, implementação e fluxo relacionado.

Para uma integração, apresentar tecnologia, destino, operação e informações de comunicação identificadas.

Não forçar todos os elementos a utilizar exatamente as mesmas abas ou seções.

### Informações extensas

Permitir que informações mais completas sejam apresentadas com espaço suficiente.

Quando necessário:

- Utilizar seções expansíveis.
- Permitir redimensionar o painel.
- Abrir detalhes em uma aba própria.
- Utilizar tabelas ou árvores.
- Apresentar código com rolagem adequada.

Não limitar descrições importantes a uma ou duas linhas.

---

## 15. Visualização de código-fonte

Preservar e aprimorar a experiência de visualização de código já existente.

A aparência deve se aproximar da qualidade encontrada em IDEs profissionais.

Considerar:

- Syntax highlighting.
- Numeração de linhas.
- Identação.
- Diferenciação de classes, métodos, tipos, anotações e parâmetros.
- Destaque de strings, comentários e constantes.
- Seleção de texto.
- Pesquisa dentro do arquivo.
- Navegação para a posição relacionada ao elemento selecionado.
- Destaque contextual de trechos relevantes.
- Identificação do caminho do arquivo.

A visualização de código deve possuir uma identidade adequada aos temas claro e escuro.

Não substituir um editor de código funcional por uma representação superficial baseada em texto estilizado.

O Grapho continua sendo uma ferramenta de leitura e compreensão. Não transformar essa área em um editor responsável por modificar o projeto analisado.

### Integração com editores externos

Incorporar visualmente a funcionalidade de abertura de arquivos em editores configurados pelo usuário.

Disponibilizar ações como:

- Abrir no IntelliJ IDEA.
- Abrir no Visual Studio Code.
- Abrir em outro editor configurado.
- Selecionar editor alternativo.

A ação deve direcionar o editor ao arquivo e, quando suportado, à linha e coluna correspondentes.

Utilizar a identidade visual do editor configurado quando disponível.

Integrar essa ação naturalmente aos inspetores, menus contextuais e elementos relacionados ao código.

---

## 16. Tela inicial e gerenciamento de Workspaces

A tela inicial deve parecer o ambiente de entrada de um software desktop profissional.

Não deve ser um dashboard genérico com grandes cards de estatísticas.

Sua finalidade é permitir que o usuário organize e acesse seus ambientes locais de exploração.

Considerar:

- Abertura de projetos.
- Criação de Workspaces.
- Seleção de pastas locais.
- Gerenciamento de projetos abertos.
- Acesso às configurações.
- Identificação das tecnologias encontradas.
- Estados de carregamento e análise.
- Orientações iniciais quando nenhum projeto estiver aberto.

A apresentação pode possuir mais personalidade e respiro do que as áreas operacionais.

Entretanto, evitar grandes textos promocionais, slogans, banners e elementos típicos de páginas comerciais.

Respeitar as restrições de privacidade do Grapho. Não criar mecanismos de histórico ou persistência de informações dos projetos apenas para preencher essa tela.

---

## 17. Configurações

Criar uma experiência de configurações semelhante à encontrada em aplicativos desktop profissionais.

Utilizar uma navegação por categorias e uma área principal dedicada às opções da categoria selecionada.

Considerar categorias como:

- Aparência.
- Interface.
- Canvas e visualizações.
- Editores externos.
- Análise e monitoramento.
- Atalhos.
- Preferências gerais.
- Sobre o Grapho.

### Aparência

Permitir configurar:

- Tema claro.
- Tema escuro.
- Tema do sistema.
- Preferências de densidade, quando disponíveis.
- Tamanho de texto e outras opções relevantes de acessibilidade.

### Editores externos

Permitir visualizar, adicionar, remover e configurar editores locais.

Apresentar claramente:

- Nome.
- Ícone.
- Executável configurado.
- Editor padrão.
- Estado da configuração.
- Opção de teste.

### Monitoramento

Apresentar as opções relacionadas à detecção de alterações nos arquivos locais e à atualização das representações.

As configurações devem possuir explicações suficientes para que o usuário compreenda o comportamento de cada opção.

Não transformar a tela em uma coleção de switches sem contexto.

---

## 18. Estados de interface e feedback

Desenvolver cuidadosamente os diferentes estados do aplicativo.

Considerar:

- Nenhum projeto aberto.
- Projeto em análise.
- Análise concluída.
- Arquivos modificados.
- Atualização em andamento.
- Visualização desatualizada.
- Nenhum resultado encontrado.
- Elemento não resolvido.
- Informação indisponível.
- Erro de leitura.
- Editor externo não configurado.
- Projeto removido ou movido.

Esses estados devem ser apresentados de maneira contextual, evitando interromper desnecessariamente a exploração.

Utilizar mensagens claras e específicas.

Não apresentar uma falha de resolução como se fosse ausência definitiva de relacionamento.

### Monitoramento de alterações

A interface deve comunicar claramente quando o conteúdo visualizado corresponde ao estado atual dos arquivos locais.

Quando houver mudanças decorrentes de edição, troca de branch, merge ou git pull, apresentar o estado da atualização de maneira discreta e compreensível.

Não transformar o Grapho em um cliente Git.

O Git deve funcionar apenas como uma fonte complementar de contexto sobre o estado local do projeto.

---

## 19. Comportamento de aplicativo desktop

A qualidade da experiência não depende apenas da aparência.

Sempre que adequado, incorporar comportamentos familiares de softwares profissionais:

- Menus contextuais com botão direito.
- Atalhos de teclado.
- Tooltips.
- Navegação de voltar e avançar.
- Abas de trabalho.
- Painéis redimensionáveis.
- Pesquisa rápida.
- Seleção de elementos.
- Diálogos apropriados.
- Estados de foco.
- Controles de zoom.
- Ações contextuais.
- Confirmações para operações relevantes.

Considerar uma paleta de comandos caso seja adequada ao conjunto de funcionalidades disponíveis.

Evitar criar comportamentos que imitem um website, como navegação excessivamente dependente de grandes botões, páginas intermediárias ou rolagem integral da janela.

Cada região deve possuir seu próprio comportamento de navegação e rolagem quando necessário.

---

## 20. Animações e transições

Utilizar animações discretas e funcionais.

Elas devem ajudar a comunicar mudanças de estado, preservar a orientação espacial e tornar a exploração mais natural.

Podem ser úteis em:

- Expansão de componentes.
- Reorganização de canvas.
- Alterações de zoom.
- Abertura de painéis.
- Seleção de elementos.
- Transições entre níveis de detalhe.
- Atualização de representações.

Evitar animações ornamentais, efeitos de entrada exagerados, elementos flutuantes e movimentos que atrasem a utilização do aplicativo.

O Grapho deve continuar responsivo durante a exploração de projetos grandes.

Considerar preferências de redução de movimento do sistema operacional.

---

## 21. Evitar a estética genérica de interfaces geradas por IA

Esta é uma preocupação explícita da reformulação.

Não quero que o resultado apresente os padrões visuais repetitivos encontrados em aplicações geradas automaticamente.

Evitar:

- Cards para absolutamente todas as informações.
- Containers dentro de containers sem necessidade.
- Bordas excessivamente arredondadas.
- Gradientes roxos e azuis utilizados indiscriminadamente.
- Glassmorphism excessivo.
- Sombras em todos os componentes.
- Efeitos de brilho e neon.
- Títulos enormes.
- Textos promocionais.
- Badges decorativas.
- Botões em formato de cápsula para todas as ações.
- Grandes espaços vazios sem propósito.
- Ícones genéricos repetidos.
- Divisórias e bordas em excesso.
- Layouts idênticos para todas as telas.
- Estatísticas apresentadas em cards sem utilidade.
- Ilustrações decorativas sem significado.
- Textos genéricos que apenas ocupam espaço.
- Estética de dashboard administrativo ou SaaS.

Preferir:

- Painéis funcionais.
- Árvores hierárquicas.
- Tabelas técnicas.
- Menus compactos.
- Abas.
- Listas contextualizadas.
- Composições especializadas.
- Superfícies sólidas.
- Bordas discretas.
- Iconografia técnica.
- Cores semânticas.
- Ilustrações funcionais.
- Hierarquia tipográfica.
- Espaçamento intencional.
- Componentes desenvolvidos especificamente para as necessidades do Grapho.

Cards, bordas arredondadas, sombras e gradientes não são proibidos. Devem ser utilizados quando fizerem sentido, e não como solução automática para qualquer problema de interface.

---

## 22. Design system e organização técnica

Estabelecer um design system próprio para o Grapho.

Ele deve garantir consistência sem impedir que cada área possua sua própria composição.

Centralizar definições relacionadas a:

- Cores estruturais.
- Cores semânticas.
- Cores de interação.
- Temas.
- Tipografia.
- Espaçamento.
- Dimensões.
- Bordas.
- Elevação.
- Iconografia.
- Estados.
- Transições.
- Componentes de interface.
- Elementos gráficos dos canvas.

Utilizar tokens semânticos de design, evitando espalhar valores de cores e estilos arbitrários pela implementação.

Por exemplo, separar conceitualmente a cor de fundo de um painel, a cor de seleção, a cor de uma classe e a cor de um estado de sucesso.

Os componentes compartilhados devem incluir, quando necessário:

- Botões.
- Campos de entrada.
- Seletores.
- Abas.
- Menus.
- Tooltips.
- Árvores.
- Tabelas.
- Painéis.
- Diálogos.
- Barras de ferramentas.
- Indicadores.
- Seções expansíveis.
- Componentes de código.
- Controles de canvas.

Não criar abstrações excessivas ou obrigar componentes especializados a se encaixarem em abstrações genéricas inadequadas.

A consistência deve vir da linguagem visual e dos comportamentos, não da repetição obrigatória da mesma composição.

---

## 23. Desempenho e adaptação ao ambiente desktop

A reformulação visual deve considerar que o Grapho pode analisar projetos grandes e sistemas legados com centenas ou milhares de elementos.

Evitar soluções visuais que comprometam a fluidez da interface.

Considerar:

- Renderização eficiente.
- Virtualização de listas extensas.
- Carregamento progressivo de informações.
- Atualização localizada dos componentes.
- Redução de renderizações desnecessárias.
- Controle da quantidade de elementos visíveis.
- Simplificação visual em níveis de zoom distantes.
- Preservação da responsividade durante a análise.

O aplicativo deve funcionar adequadamente em diferentes tamanhos de janela, resoluções e escalas de exibição do sistema operacional.

A adaptação deve seguir uma lógica desktop. Não transformar a interface em um layout mobile ou website responsivo apenas porque a janela foi reduzida.

Quando o espaço for limitado, priorizar o recolhimento e redimensionamento dos painéis.

---

## 24. Privacidade e funcionamento local

Todas as decisões visuais e técnicas devem respeitar a finalidade corporativa do Grapho.

O aplicativo deve funcionar integralmente offline.

Não utilizar:

- APIs externas.
- Serviços de inteligência artificial remotos.
- Telemetria.
- Analytics.
- Fontes carregadas pela internet.
- CDNs.
- Bibliotecas que dependam de serviços externos durante a execução.
- Ícones ou imagens carregados remotamente.
- Serviços de sincronização em nuvem.

Todos os recursos necessários à interface devem ser distribuídos localmente com o aplicativo.

O Grapho deve apenas ler o conteúdo existente nas pastas locais selecionadas.

Não modificar os repositórios analisados, não armazenar cópias do código-fonte e não persistir informações derivadas dos projetos.

Os dados necessários à análise e à exploração devem permanecer temporariamente em memória durante a utilização.

As preferências do próprio aplicativo, como tema, aparência e editores configurados, podem ser armazenadas localmente, desde que não contenham informações dos projetos analisados.

A interface deve representar o estado atual do conteúdo existente na máquina.

Não implementar versionamento próprio, armazenamento histórico de projetos ou mecanismos de sincronização remota.

---

## 25. Delimitação do escopo atual

Esta reformulação deve se concentrar na identidade visual, na organização da interface, na qualidade das visualizações e na experiência de software desktop.

Considerar também as funcionalidades definidas para a etapa atual:

- Integração com editores externos.
- Configuração de múltiplos editores.
- Abertura de arquivos em posições específicas.
- Monitoramento de alterações nos arquivos locais.
- Atualização das representações.
- Exibição contextual do estado atual do projeto.

Não antecipar a implementação de funcionalidades avançadas reservadas para o futuro, como:

- Modo Investigação.
- Análise avançada de impacto.
- Inteligência arquitetural avançada.
- Rastreamento completo de fluxos entre múltiplos sistemas.
- Resolução avançada de relacionamentos entre projetos.
- Análise completa de ecossistemas corporativos.

A arquitetura visual pode ser preparada para receber essas funcionalidades posteriormente, mas não criar telas fictícias, dados simulados na interface de produção ou controles sem funcionamento.

---

## 26. Processo de implementação

Antes de realizar alterações, analisar cuidadosamente a implementação atual do Grapho.

Identificar:

- Estrutura das telas.
- Componentes existentes.
- Sistema de estilos.
- Organização da navegação.
- Funcionamento dos canvas.
- Visualização de código.
- Inspetores.
- Dependências utilizadas.
- Funcionalidades já implementadas.
- Problemas de consistência visual.
- Problemas de hierarquia e legibilidade.
- Limitações técnicas relevantes.

Não iniciar uma reconstrução completa sem compreender o que já existe.

### Etapa 1 — Diagnóstico

Avaliar a interface atual e identificar os principais problemas visuais, estruturais e de interação.

### Etapa 2 — Direção visual

Estabelecer a identidade do Grapho, incluindo paletas, temas, tipografia, iconografia, espaçamento e princípios de composição.

### Etapa 3 — Fundação

Implementar ou reorganizar os tokens de design, componentes compartilhados e mecanismos de tema.

### Etapa 4 — Estrutura desktop

Aprimorar a organização da janela, navegação, painéis, menus, barras de ferramentas e barra de status.

### Etapa 5 — Ambientes especializados

Reformular cada visualização individualmente, respeitando sua finalidade e suas necessidades específicas.

### Etapa 6 — Inspetores e informações

Melhorar a apresentação dos detalhes técnicos, textos explicativos, estruturas e ações contextuais.

### Etapa 7 — Estados e interações

Aprimorar feedbacks, carregamentos, estados vazios, seleção, expansão, navegação e comportamentos desktop.

### Etapa 8 — Validação

Testar o resultado nos temas claro e escuro, em diferentes tamanhos de janela e com projetos de diferentes níveis de complexidade.

Verificar a preservação das funcionalidades existentes.

Avaliar o resultado visual real, não apenas a organização do código de interface.

Não considerar a reformulação concluída apenas porque os componentes foram estilizados de maneira consistente.

É necessário verificar se o aplicativo realmente se tornou mais agradável, profissional, expressivo e compreensível.

---

## 27. Critérios de qualidade

Antes de considerar qualquer alteração concluída, avaliar:

- A interface parece um software desktop profissional?
- O Grapho possui personalidade visual própria?
- As cores ajudam a compreender as informações?
- A iconografia representa corretamente os elementos técnicos?
- Os temas claro e escuro possuem a mesma qualidade?
- A informação permanece tecnicamente completa?
- Existe equilíbrio entre densidade e espaço visual?
- Os textos são legíveis e possuem hierarquia adequada?
- Cada canvas utiliza a representação mais apropriada à sua finalidade?
- As visualizações permanecem compreensíveis em projetos complexos?
- O usuário consegue aprofundar informações sem perder o contexto?
- Os componentes possuem comportamentos consistentes?
- A interface evita padrões genéricos de aplicações produzidas por IA?
- As funcionalidades existentes foram preservadas?
- O funcionamento permanece integralmente local e offline?

Se uma solução visual for bonita, mas dificultar a compreensão do sistema, ela não é adequada ao Grapho.

Se uma solução for tecnicamente completa, mas visualmente sufocante e difícil de explorar, ela também precisa ser melhorada.

---

## 28. Resultado esperado

O resultado deve ser uma IDE de exploração visual de software com identidade própria.

Um aplicativo desktop profissional, tecnicamente rico, colorido, confortável e capaz de apresentar informações complexas de maneira organizada.

Quero que a estrutura geral transmita a familiaridade e a maturidade de uma IDE, enquanto as áreas de exploração possuam a liberdade visual encontrada em ferramentas profissionais de design, modelagem e análise.

As cores devem ajudar a distinguir estruturas, tecnologias, operações e relacionamentos.

Os ícones devem comunicar informações técnicas.

Os textos devem explicar aquilo que não pode ser compreendido apenas visualmente.

Os canvas devem possuir identidades próprias, adaptadas ao conteúdo que representam.

As áreas mais densas devem permanecer eficientes, enquanto as áreas de exploração e leitura devem possuir espaço suficiente para que o usuário compreenda o que está vendo.

Não quero um aplicativo minimalista por obrigação, nem uma interface exageradamente elaborada apenas para impressionar.

Quero um produto equilibrado, com decisões visuais intencionais e uma experiência que demonstre cuidado em cada detalhe.

O Grapho não deve parecer um site tentando imitar uma IDE.

Deve parecer uma IDE criada especificamente para compreender software.

**A identidade visual do Grapho deve transformar complexidade técnica em compreensão, sem eliminar a profundidade das informações que tornam um sistema compreensível.**