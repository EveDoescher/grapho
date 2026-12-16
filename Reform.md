# Evolução da experiência visual, exploração e UX do Grapho

## Objetivo principal

O principal objetivo desta etapa é evoluir significativamente a experiência visual e interativa do Grapho, transformando-o em uma ferramenta capaz de explicar visualmente projetos de software complexos.

Não quero apenas uma interface mais bonita ou mais diagramas. Quero que o Grapho consiga transformar a estrutura, a arquitetura, as dependências, os dados e o funcionamento de um sistema em representações visuais intuitivas, informativas e interativas.

A proposta é permitir que até mesmo um desenvolvedor que nunca teve contato com determinado projeto consiga explorá-lo e compreender como ele funciona, desde sua organização geral até a implementação de funcionalidades específicas.

O Grapho deve transmitir a sensação de um software desktop profissional e completo, e não de um dashboard ou site genérico.

**Princípio fundamental: cada tipo de informação deve ser apresentado da maneira visual mais adequada para explicá-lo.**

Não quero que todas as informações sejam transformadas em grafos, fluxogramas ou cards. Cada canvas deve ter sua própria proposta, identidade visual, organização e interações, de acordo com a natureza daquilo que está representando.

Antes de implementar, analise a interface atual, identifique oportunidades de melhoria e aproveite os componentes e funcionalidades que já estão funcionando. Não faça uma reconstrução desnecessária nem remova funcionalidades existentes.

---

## 1. Identidade visual e experiência de software

Quero uma interface visualmente mais rica, com personalidade, hierarquia e melhor aproveitamento do espaço disponível.

- **Iconografia representativa:** utilizar símbolos reais e reconhecíveis das tecnologias identificadas no projeto. Java deve utilizar sua identidade visual, assim como Spring, PostgreSQL, Docker, Maven e outras tecnologias.
- Priorizar SVGs e ícones oficiais quando disponíveis.
- Não ter receio de utilizar elementos maiores, cards elaborados, ilustrações técnicas e representações visuais mais expressivas quando contribuírem para o entendimento.
- Melhorar tipografia, hierarquia visual, contraste, espaçamento, cores e agrupamento de informações.
- Aumentar a densidade informativa onde necessário, sem prejudicar a legibilidade.
- Não esconder informações importantes em nome de um minimalismo excessivo.
- Aprimorar a visualização de código, com syntax highlighting completo e aparência próxima ao IntelliJ IDEA, diferenciando classes, métodos, tipos, anotações, parâmetros, strings e comentários.
- Manter uma identidade profissional de ferramenta de engenharia, com referências visuais de IntelliJ IDEA, Linear, Raycast e Obsidian.

Não utilizar emojis na interface. A iconografia deve ser baseada em ícones vetoriais e símbolos reais das tecnologias.

---

## 2. Organização da navegação e exploração

A interface atual já possui uma boa estrutura inicial, com navegação superior, catálogo lateral, canvas central e inspetor à direita.

Quero preservar essa organização sempre que fizer sentido, mas melhorar a responsabilidade de cada área.

### Catálogo lateral

Deve funcionar como ponto de partida para explorar o projeto.

Organizar melhor:
- Workspaces e projetos.
- Módulos e pacotes.
- Classes e interfaces.
- Endpoints e portas de entrada.
- Services e componentes internos.
- Integrações externas.
- Recursos de banco de dados.
- Fluxos e funcionalidades identificadas.

Os elementos precisam ser agrupados de acordo com sua natureza, evitando misturar informações diferentes em uma mesma listagem.

Facilitar a identificação das entradas do sistema, dos componentes internos e das fronteiras externas.

### Canvas central

É o principal espaço de exploração do Grapho.

Não deve ser apenas uma área onde os elementos encontrados no código são desenhados. Deve funcionar como um ambiente interativo de compreensão, com representações adaptadas a cada tipo de informação.

### Inspetor lateral

Deve explicar o elemento selecionado, oferecendo informações técnicas e contextuais, além de permitir acessar código, estruturas, relacionamentos e outros detalhes.

A navegação precisa preservar o contexto. O usuário deve conseguir aprofundar uma informação e retornar facilmente à representação anterior.

---

## 3. Visualizações especializadas: o conceito mais importante

Esta é a parte mais importante da evolução.

**Não quero que o Grapho tenha um único padrão de visualização para representar todo o sistema.**

Cada canvas deve seguir sua própria direção visual e funcional, sendo projetado especificamente para explicar determinado aspecto do software.

A escolha da representação não deve ser determinada apenas pelo tipo de elemento encontrado, mas principalmente pela pergunta que aquela visualização precisa responder.

Por exemplo:

- Para entender a arquitetura, um mapa de componentes e fronteiras pode ser mais adequado.
- Para entender uma execução, um fluxograma interativo pode ser melhor.
- Para entender comunicação entre serviços, um diagrama de sequência pode ser mais intuitivo.
- Para entender estruturas e relacionamentos, um diagrama de classes pode ser mais apropriado.
- Para entender a movimentação de informações, uma representação de fluxo de dados pode ser mais clara.

Essas visualizações não precisam compartilhar o mesmo estilo de organização, os mesmos cards ou as mesmas interações.

Cada uma deve explorar as possibilidades visuais mais adequadas à sua finalidade.

### 3.1 Canvas de arquitetura

O objetivo é permitir que o desenvolvedor compreenda a organização geral do sistema.

A visualização deve apresentar os principais módulos, componentes, responsabilidades, camadas e integrações.

Considerar:
- Agrupamentos de componentes relacionados.
- Fronteiras entre módulos e projetos.
- Separação entre componentes internos e sistemas externos.
- Dependências entre grandes componentes.
- Tecnologias utilizadas.
- Relações entre camadas e responsabilidades.
- Identificação de pontos de entrada e saída.

Não expor todas as classes individualmente na visão geral. A intenção é permitir que alguém compreenda a estrutura do projeto sem precisar analisar centenas de elementos.

A representação pode utilizar blocos arquiteturais, agrupamentos, conexões, regiões, camadas e outros elementos visuais adequados.

O usuário deve conseguir selecionar um módulo ou componente e aprofundar sua estrutura.

### 3.2 Canvas de fluxo de execução

Esta deve ser uma das experiências mais importantes do Grapho.

O objetivo é explicar como determinada funcionalidade ou operação realmente acontece dentro do sistema.

Aqui, os fluxogramas interativos fazem sentido.

Uma operação deve conseguir apresentar:
- Ponto de entrada.
- Controller ou Endpoint responsável.
- Services e métodos envolvidos.
- Chamadas entre classes.
- Transformações e movimentações de dados.
- Integrações REST, SOAP e CICS.
- Consultas e operações de banco de dados.
- Condições e ramificações de negócio.
- Respostas de sucesso.
- Exceções e possíveis caminhos de erro.

Cada etapa precisa possuir uma representação visual adequada à sua função.

**Exploração interativa:**

O usuário deve conseguir selecionar uma etapa, expandi-la e entender o que acontece dentro dela.

Por exemplo, selecionar uma chamada de Service pode revelar os métodos envolvidos, suas condições internas, outras chamadas realizadas e os resultados produzidos.

O aprofundamento não deve simplesmente adicionar dezenas de nós ao fluxo original. A visualização deve reorganizar seu espaço, preservar o contexto e permitir expandir ou recolher informações.

Também é importante permitir navegar do fluxo diretamente para a implementação correspondente no código.

**Legibilidade:**

Melhorar significativamente:
- Distanciamento entre elementos.
- Organização automática dos componentes.
- Posicionamento das conexões e etiquetas.
- Separação entre caminhos de sucesso e erro.
- Identificação visual de ramificações.
- Leitura dos dados transportados entre etapas.

As conexões nunca devem encobrir textos ou informações importantes.

Não tentar compactar tudo para caber na tela. É preferível utilizar mais espaço, permitir rolagem e organizar o fluxo em etapas do que produzir uma representação apertada e ilegível.

### 3.3 Canvas de classes e relacionamentos

O objetivo é compreender como as estruturas do código se relacionam.

Pode utilizar diagramas de classes e outras representações estruturais adequadas.

Apresentar:
- Classes e interfaces.
- Heranças e implementações.
- Composição e dependências.
- Atributos e métodos.
- Relações entre componentes.
- Classes que utilizam determinado componente.
- Responsabilidades identificadas.

Permitir selecionar uma classe e explorar sua anatomia, visualizar seus métodos e aprofundar os relacionamentos.

Evitar transformar essa visualização em uma enorme teia de conexões. Priorizar a organização, os agrupamentos e a leitura dos relacionamentos relevantes para o contexto selecionado.

### 3.4 Outras representações especializadas

Avaliar e implementar outras experiências visuais conforme as informações que o Grapho conseguir extrair.

Algumas possibilidades:

- **Árvores de decisão:** para visualizar condições, validações e ramificações de negócio.
- **Diagramas de sequência:** para compreender interações entre componentes ao longo de uma execução.
- **Mapas de dependências:** para investigar quem utiliza determinado componente e quais são suas dependências.
- **Fluxos de dados:** para acompanhar a origem, as transformações e o destino das informações.
- **Anatomia de classes:** para explorar métodos, atributos, responsabilidades e implementações.
- **Visualização de contratos:** para compreender estruturas de requisições, respostas e integrações.

Essas são possibilidades, não uma obrigação de criar uma tela para cada item. Avaliar quais representações realmente agregam valor e quais podem ser integradas a experiências existentes.

### 3.5 Cada canvas deve ter sua própria identidade

Não reutilizar automaticamente o mesmo modelo visual para todas as representações.

Cada canvas deve possuir:
- Organização espacial própria.
- Hierarquia visual adequada.
- Elementos gráficos específicos.
- Interações coerentes com sua finalidade.
- Estratégias próprias de expansão e detalhamento.
- Controles e ferramentas adequados ao tipo de exploração.

O objetivo é que cada visualização pareça uma ferramenta especializada dentro do Grapho, e não apenas uma variação de um mesmo diagrama.

---

## 4. Integração entre os canvas e exploração progressiva

Embora cada visualização tenha sua própria identidade, todas devem utilizar o mesmo modelo de informações extraído do projeto.

Não quero representações independentes que duplicam informações ou não sabem se comunicar.

O usuário deve conseguir transitar entre diferentes perspectivas do mesmo elemento.

Por exemplo:

1. O usuário identifica um módulo no mapa de arquitetura.
2. Abre sua estrutura de classes.
3. Seleciona um Service.
4. Visualiza os endpoints que utilizam esse componente.
5. Abre o fluxo de execução de uma operação.
6. Expande uma chamada para entender sua implementação.
7. Acessa diretamente o trecho correspondente no código.

Essa navegação deve ser natural e preservar o contexto da exploração.

### Aprofundamento progressivo

O usuário deve conseguir começar com uma visão simplificada e aprofundar gradualmente:

1. Entender o sistema e seus principais módulos.
2. Investigar um módulo ou funcionalidade.
3. Compreender os componentes envolvidos.
4. Explorar classes e métodos.
5. Entender condições, chamadas e movimentações de dados.
6. Consultar a implementação real.

O aprofundamento não deve significar simplesmente aumentar a quantidade de elementos exibidos.

A representação visual pode mudar completamente conforme o nível de detalhe e a pergunta que o usuário deseja responder.

Preservar o histórico e o contexto da navegação, permitindo retornar facilmente às visualizações anteriores.

---

## 5. Evoluir significativamente o inspetor lateral

O inspetor atual possui uma boa apresentação do código-fonte, mas as demais informações ainda podem ser muito mais explicativas.

Quero que ele se torne uma ferramenta de compreensão do elemento selecionado, e não apenas um painel de propriedades técnicas.

O conteúdo deve mudar conforme o tipo de elemento selecionado.

### Para classes e Services

- Responsabilidade identificada.
- Métodos disponíveis e suas funções.
- Interfaces implementadas.
- Classes que utilizam esse componente.
- Dependências utilizadas.
- Endpoints e fluxos relacionados.
- Principais chamadas realizadas.

### Para métodos

- Assinatura completa.
- Parâmetros e tipos.
- Retorno.
- Classes e métodos chamados.
- Condições e exceções identificadas.
- Localização exata no código.
- Relação com outros fluxos.

### Para endpoints

- Método HTTP ou operação SOAP.
- Rota e configurações.
- Controller responsável.
- Request e Response.
- Estrutura dos DTOs.
- Validações e possíveis erros.
- Caminho de execução identificado.

### Para integrações externas

- Tecnologia e sistema de destino.
- Operação executada.
- Dados enviados e recebidos.
- Estrutura do contrato.
- Localização da chamada no código.

### Para banco de dados

- Tabelas e entidades relacionadas.
- Operações identificadas.
- Queries encontradas.
- Classes responsáveis pelo acesso.

Utilizar abas, seções expansíveis, tabelas, árvores estruturais e indicadores conforme a natureza da informação.

Evitar transformar tudo em uma lista de propriedades. O desenvolvedor precisa conseguir compreender o que aquele componente faz e como participa do funcionamento do sistema.

Manter e aprimorar a visualização do código-fonte, que já é um dos pontos positivos da implementação atual.

---

## 6. Evoluir a experiência de software desktop

A tela inicial precisa transmitir melhor a ideia de um aplicativo desktop completo.

Considerar funcionalidades comuns de um software profissional:

- Criação de novos Workspaces.
- Acesso aos ambientes recentes.
- Adicionar e remover projetos de um Workspace.
- Histórico de projetos abertos.
- Menu de configurações.
- Preferências de aparência.
- Configurações de indexação e análise.
- Gerenciamento de cache e armazenamento local.
- Informações sobre a versão do Grapho.

Criar uma tela de configurações própria, organizada por categorias, com controles e explicações adequadas.

A navegação geral deve parecer natural para um aplicativo desktop, aproveitando recursos como atalhos de teclado, menus, diálogos, estados vazios e ações contextuais.

Não quero que a tela inicial seja apenas um dashboard com cartões genéricos. Ela deve funcionar como uma central de gerenciamento dos Workspaces e projetos locais.

---

## 7. Integridade e confiabilidade das informações

Todas as melhorias visuais devem respeitar os princípios originais do Grapho:

- Funcionamento 100% local.
- Código-fonte somente para leitura.
- Não exigir que os projetos sejam compilados.
- Não modificar os repositórios analisados.
- Informações e conexões fundamentadas na análise real do código.
- Não inventar responsabilidades, chamadas ou regras de negócio.
- Diferenciar informações identificadas diretamente no código de inferências e relacionamentos não confirmados.

A apresentação pode ser mais amigável, visual e explicativa, mas não deve sacrificar a precisão técnica.

Quando uma relação não puder ser confirmada estaticamente, deixar isso claro na visualização e no inspetor.

Não apresentar inferências como se fossem fatos comprovados.

---

## 8. Diretrizes de implementação

Priorizar a qualidade da experiência visual acima da quantidade de funcionalidades adicionadas.

Não quero simplesmente mais telas, cards ou diagramas. Quero que cada representação resolva um problema real de compreensão.

Antes de implementar uma melhoria, avaliar:

- Essa alteração facilita a compreensão do projeto?
- A informação está sendo apresentada da maneira mais intuitiva possível?
- Essa visualização é adequada à natureza do conteúdo?
- O canvas possui uma identidade própria ou está apenas repetindo outro padrão?
- A quantidade de elementos prejudica a leitura?
- O usuário consegue entender o que está vendo sem conhecer previamente a arquitetura?
- É possível aprofundar a exploração sem perder o contexto?
- A informação está fundamentada na análise real do código?

### Processo de trabalho

1. Analisar a implementação atual e identificar como cada funcionalidade está estruturada.
2. Avaliar a experiência atual de cada visualização.
3. Identificar problemas de hierarquia, organização, legibilidade e interação.
4. Propor melhorias específicas para cada canvas, respeitando sua finalidade.
5. Reaproveitar os componentes e funcionalidades existentes sempre que possível.
6. Implementar de maneira incremental, preservando o funcionamento atual.
7. Validar as interações e a consistência das informações apresentadas.

Não realizar uma reconstrução geral antes de compreender o que já funciona.

Não sacrificar funcionalidades existentes para produzir uma interface visualmente diferente.

---

## 9. Resultado esperado

O resultado deve ser um aplicativo visualmente rico, profissional, informativo e interativo, capaz de apresentar sistemas complexos de maneira organizada e compreensível.

O Grapho deve oferecer diferentes maneiras de compreender um mesmo sistema, cada uma otimizada para explicar determinado aspecto.

A arquitetura deve ser explorada como arquitetura. A execução deve ser explorada como execução. As classes devem ser compreendidas por meio de suas estruturas e relacionamentos. Os dados devem ser acompanhados por suas transformações e movimentações.

Todas essas experiências devem estar conectadas e compartilhar as informações extraídas do código.

**O Grapho não deve adaptar o sistema a uma visualização. Deve adaptar cada visualização ao sistema e à informação que precisa explicar.**

O objetivo final é permitir que qualquer desenvolvedor, mesmo sem conhecimento prévio de um projeto, consiga explorar sua estrutura, compreender seu funcionamento e chegar à implementação real de maneira visual, intuitiva e completa.