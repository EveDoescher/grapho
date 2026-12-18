# Evolução do motor de compreensão de código do Grapho

Plano de evolução incremental de um motor para sistemas corporativos em **Java 6 a 25** e **COBOL**, inclusive sistemas que combinam os dois. Isso inclui Java 8 e todas as versões intermediárias. O motor deve compreender também os recursos de ambiente e integração necessários a esses sistemas, como Maven, Eclipse, Spring, arquivos WAR/JAR, jQuery e estruturas de dados. A implementação Java existente é o ponto de partida. Suporte profundo a outras linguagens fica para uma evolução futura.

## 1. Objetivo e limites

Ao abrir um projeto, a pessoa deve conseguir localizar uma estrutura, descobrir quem a utiliza, acompanhar chamadas entre classes, consultar configurações e integrações relacionadas e conferir a origem de cada conclusão no código.

O cenário principal é um sistema corporativo muito grande e heterogêneo: diversos repositórios e módulos, décadas de alterações, padrões misturados, arquivos extensos, dependências internas indisponíveis e configurações espalhadas. Nem toda linguagem possui classes: o modelo precisa representar também programas, seções, parágrafos, funções, módulos e estruturas de dados. A qualidade de leitura nesses projetos é requisito central desde a primeira fase. O tamanho do projeto não deve, por si só, levar o motor a descartar estruturas ou conexões silenciosamente.

O motor realiza análise estática: seus resultados representam declarações, chamadas e caminhos **possíveis**, não uma execução observada. Reflection, carregamento dinâmico, código gerado, dependências ausentes, configurações externas e escolhas feitas em runtime podem impedir a identificação de todas as conexões. O Grapho deve explicitar essas limitações, não inventar destinos nem tratar ausência de resultado como prova de inexistência.

Princípios:

- Análise e persistência locais; nenhuma transmissão de código, execução de scripts do projeto ou necessidade de compilação.
- O código e os arquivos de configuração analisados são a fonte de evidência; o índice é reconstruível.
- Cada relação deve ser rastreável; fatos sintáticos e hipóteses semânticas devem ser diferenciados.
- Não presumir arquitetura, qualidade do projeto, convenções de nomes ou documentação.
- As visões devem compartilhar o mesmo conhecimento semântico, preservando a navegação e os recursos já existentes.
- Resultados incompletos, desatualizados ou limitados por erros devem ser identificados na interface.

## 2. Ponto de partida

O motor atual já dispõe das seguintes bases. Elas devem ser mantidas e evoluídas, não recriadas como tarefas iniciais:

- `scanner`: descoberta de arquivos com `walkdir`, exclusões, identificação de metadados e tecnologias e impressão digital do conteúdo relevante do projeto.
- `parser`: Tree-sitter Java e parsing paralelo com Rayon; extração inicial de classes, interfaces, enums, campos, métodos, imports, chamadas, condições, exceções, rotas e referências SQL.
- `linker`: relações iniciais entre interfaces e implementações, dependências por campos, chamadas e exceções.
- `storage`: SQLite local para ambientes, projetos, símbolos e relações; atualização de projetos e exclusão de registros associados.
- Interface: navegação, visualização de entradas e fluxos, inspeção de código e apresentação de algumas possibilidades e limites da análise.

Essas bases são parciais. O fingerprint atual identifica mudanças no projeto, mas não é uma indexação incremental por arquivo; o XML de build já contribui para metadados, mas não resolve beans; as relações existentes ainda não possuem evidência e estado completos. A resolução também é parcialmente repetida em `src/lib/flowModel.ts`. Manter os caminhos existentes enquanto o novo contrato é integrado.

## 3. Problemas prioritários

1. Declarações internas e construtores não recebem a mesma cobertura que declarações principais; há estruturas e erros de parsing que podem ser omitidos sem diagnóstico visível.
2. A identidade atual de método é baseada em proprietário e nome: sobrecargas precisam ser distinguidas por assinatura. Identidades de símbolos também devem considerar projeto, módulo e tipo aninhado.
3. A resolução atual usa principalmente tipos de atributos e nomes. Escopos de variáveis locais e parâmetros, imports curinga, herança, chamadas estáticas, construtores e expressões encadeadas precisam ser tratados com contexto.
4. Relações atuais agregam chamadas e não preservam identidade e evidência suficientes para distinguir cada ocorrência; chamadas recursivas, não resolvidas ou ambíguas não devem desaparecer.
5. Implementações candidatas para interfaces não demonstram, por si só, qual implementação será usada em execução. Configurações XML, anotações, factories e possíveis condições precisam contribuir como evidências separadas.
6. Parte da interpretação vive no frontend, abrindo espaço para divergências entre visualizações e entre regras de Rust e TypeScript.

## 4. Modelo semântico e evidências

Evoluir `SymbolRecord`, `MethodSummary` e `EdgeRecord` para um modelo intermediário compartilhado, chamado provisoriamente GIR. Projetar e testar o contrato desde o início com Java e COBOL: programa e parágrafo COBOL, classe e método Java e estruturas de dados devem poder ser representados sem apagar suas particularidades. O adaptador Java existente é o primeiro caminho de migração, em paralelo a provas de conceito COBOL; manter o modelo extensível para outras linguagens. Não criar módulos ou tipos vazios para reproduzir um diagrama.

### Identidades e entidades

- Identificar projeto, módulo, arquivo, namespace, tipo, programa, callable, seção, parágrafo, campo, parâmetro, variável e chamada quando aplicáveis. Preservar caminho, intervalo de linhas e colunas, linguagem, nome qualificado, assinatura e relações de inclusão ou expansão de fonte.
- Distinguir sobrecargas por assinatura normalizada, incluindo construtores, sem assumir que o nome basta. Preservar projeto e contexto de tipos aninhados para evitar colisões entre módulos.
- Definir regras explícitas para estabilidade da identidade em pequenas edições e para invalidação em mudanças estruturais; não prometer estabilidade absoluta.
- Registrar versões do esquema, do analisador e da gramática quando influírem no resultado. Migrar dados existentes ou reconstruí-los com segurança, sem perda dos ambientes e configurações do usuário.

### Relações e resolução

Cada ocorrência de chamada ou referência deve ter identidade, origem, localização, expressão, tipo, contexto, regra e evidências utilizadas. Uma relação pode ter zero, um ou vários candidatos; manter referências externas e não resolvidas mesmo sem destino interno. Preservar ocorrências repetidas em linhas diferentes e recursividade.

Separar **resolução** de **natureza da evidência**:

- Resolução: resolvida estaticamente, candidatos múltiplos, não resolvida ou externa ao conjunto analisado.
- Evidência: declaração explícita, dedução estática ou configuração identificada; registrar também se depende de runtime e o motivo.
- Uma chamada resolvida estaticamente não comprova que foi executada nem que o despacho dinâmico terá um único destino. Não apresentar percentuais de confiança sem método validado.

Inicialmente cobrir declarações, chamadas, referências, importações, herança, implementação, dependências, instanciações, exceções, configurações, endpoints e consultas. Expandir relações como leitura, escrita, publicação e consumo conforme houver extratores e testes que as sustentem.

## 5. Pipeline e responsabilidades

Evoluir o fluxo já existente, mantendo contratos claros entre descoberta, parsing, extração, resolução, detectores, persistência e projeções. Um adaptador de linguagem transforma sintaxe em fatos; resolução e detectores interpretam esses fatos; as visões consomem resultados e evidências, sem reconstruir semântica independente.

O Rust deve ser a referência para índices, candidatos e relações. Durante a migração, comparar os resultados do resolvedor novo com o comportamento atual; transferir uma consulta de cada vez e retirar a lógica duplicada somente quando a substituição estiver coberta. Manter compatibilidade das projeções e do banco, com reindexação explícita quando necessária.

O parser deve registrar diagnósticos de arquivo ilegível, árvore parcial e erro sintático. Recuperar o que for possível de arquivos incompletos e informar cobertura parcial, sem atribuir sucesso silencioso a um arquivo ignorado.

### Descoberta resiliente em projetos corporativos

- Identificar raízes, subprojetos e módulos mesmo quando coexistirem Maven, Gradle, Ant, projetos Eclipse e pastas sem manifesto. Detectar versões e configurações por módulo quando possível; não inferir que todo o repositório pertence a um único projeto ou usa a mesma versão Java.
- Inventariar arquivos encontrados, analisados, parcialmente analisados, ignorados e inacessíveis, com motivo. Não tratar diretórios de saída, código gerado ou arquivos incomuns como irrelevantes apenas pelo nome: oferecer política padrão explicável e inclusão ou exclusão configurável por caminho, preservando as escolhas do usuário.
- Tolerar arquivos com codificações diferentes, classes muito grandes, nomes duplicados, referências quebradas, fontes geradas e falhas isoladas. Quando não for possível ler um arquivo, seguir com os demais e indicar o impacto na cobertura.
- Identificar dependências declaradas e indisponíveis e preservar suas referências como externas ou não resolvidas. Avaliar leitura local opcional de artefatos e fontes disponíveis, sem downloads, execução de build ou alteração do projeto. Registrar versão e origem utilizadas; não exigir que as dependências estejam presentes para produzir resultados parciais.
- Permitir analisar múltiplas raízes relacionadas e localizar referências entre módulos e projetos com contexto de dependências. Bibliotecas duplicadas, versões diferentes e homônimos não devem ser unidos apenas pelo nome.

## 6. Java: extração e resolução

### Extração

- Cobrir tipos aninhados, enums, interfaces, classes abstratas, construtores, métodos, campos, parâmetros, variáveis e escopos; preservar modificadores, anotações e generics relevantes.
- Registrar chamadas comuns, estáticas, `this`, `super`, instanciações, referências a métodos e cada parte de expressões encadeadas, incluindo argumentos e localização.
- Distinguir declaração, chamada e uso de tipo. Não descartar chamadas apenas por nomes como `log` sem uma regra explícita e configurável; nenhuma omissão deve alterar o grafo silenciosamente.
- Testar código Java 6 a 25, incluindo as construções relevantes de cada versão e seus contextos de projeto. A versão declarada do projeto não é a versão da gramática; verificar cobertura antes de afirmar suporte a uma versão específica.

### Resolução

- Criar índices por projeto/módulo, nome qualificado, pacote, assinatura, hierarquia, chamadas e referências reversas.
- Resolver tipos e nomes por escopo, contexto do projeto e dependências conhecidas, pacote e imports explícitos ou curinga. Preservar ambiguidades e dependências indisponíveis; não escolher um símbolo global apenas por coincidência de nome.
- Relacionar chamadas a candidatos por receptor, aridade, tipos de argumentos quando conhecidos, assinatura, herança e acessibilidade. Tratar sobrecarga, variáveis locais e parâmetros, retornos, factories e cadeias como `factory.getExecutor().executar(cliente)` progressivamente.
- Construir hierarquia de classes e interfaces e calcular candidatos de despacho. Avaliar CHA e, quando houver evidência suficiente de instanciações, RTA; registrar pressupostos e possíveis implementações ausentes. Configurações condicionais não devem ser transformadas em certeza.
- Criar grafo de chamadas e índice reverso por ocorrência. Preservar ciclos e recursividade, com limites explícitos na expansão e sem enumerar antecipadamente todos os caminhos.

## 7. Configurações, frameworks e integrações

Separar detecção de framework da sintaxe Java. Cada detector informa regra, versão, localizações e limites; nomes e convenções isolados não comprovam comportamento.

Priorizar casos reais de projetos Java analisados: XML de beans e propriedades, injeção por anotações e configuração, Spring tradicional e Boot, servlets, JAX-RS, JAX-WS/SOAP, EJB, JDBC/JPA/Hibernate, JMS e CICS. Conectar uma configuração ao símbolo correspondente apenas quando o contexto sustentar a relação; manter alternativas quando perfis ou condições não forem conhecidos.

Evoluir a análise de SQL para relacionar operação e tabela com evidência; avaliar `sqlparser` e outros parsers conforme os dialetos encontrados. Incluir WSDL/XSD e contratos REST/OpenAPI conforme os exemplos prioritários. Analisar YAML, JSON, TOML, properties, Dockerfile, mensageria e clientes HTTP conforme sua utilidade concreta; não confundir declaração de dependência com uso observado.

## 8. Comportamento e arquitetura

Após o grafo de chamadas confiável, introduzir CFG compacto para condições, loops, retornos e exceções, preservando ordem e origem no código. Expandir caminhos sob demanda e identificar ciclos sem induzir que um caminho está garantido.

Em seguida, explorar fluxo de dados entre variáveis, parâmetros, retornos, consultas e integrações, com limites e resumo interprocedural explícitos. Program slicing é uma etapa posterior, apoiada em dados e controle já verificáveis. Não apresentar condições ou sequências sintáticas como um CFG/DFG completo.

Para arquitetura, distinguir organização declarada de relações observadas estaticamente. Agrupar módulos, dependências, fronteiras e ciclos; reconhecer padrões arquiteturais apenas como hipóteses apoiadas por evidências, sem classificá-los pela presença de nomes de pastas.

## 9. Persistência, atualização e desempenho

Evoluir o SQLite existente para guardar fatos, relações, evidências, diagnósticos e metadados versionados. Permitir reconstrução e exclusão dos dados derivados, incluindo arquivos auxiliares e caches criados pelo app, sem modificar os projetos originais. Verificar o comportamento de WAL, backups e caminhos fora do escopo. Respeitar as configurações de exclusão já existentes.

O processamento incremental deverá rastrear entradas e dependências de cada resultado: uma alteração em assinatura, implementação ou XML pode invalidar resoluções em outros arquivos. Detectar arquivos criados, alterados, removidos e renomeados; tratar exclusões, mudanças de versão e configurações. Um resultado incremental deve ser equivalente a uma reindexação limpa para as mesmas entradas. Agrupar eventos de alterações e permitir cancelamento de trabalho obsoleto.

### Operação em grande escala

- Tratar o processamento em lotes, índices persistidos, consultas paginadas e limites de memória como parte da arquitetura desde a fase inicial, evitando carregar o grafo completo no frontend ou duplicá-lo sem necessidade.
- Exibir progresso por etapa e módulo, quantidades analisadas e pendentes e resultados parciais identificados como tais. Permitir cancelar, retomar e recuperar uma análise interrompida; somente publicar uma versão consistente do índice após atualização bem-sucedida.
- Aplicar paralelismo com limites configuráveis e pressão sobre memória e disco, sem pressupor que todos os arquivos ou relações caibam simultaneamente em RAM. Em caso de recurso insuficiente, informar o problema e preservar resultados consistentes; não apresentar uma análise truncada como completa.
- Fazer consultas e expansão de grafos sob demanda, com paginação, agrupamento e limites explícitos de profundidade e quantidade. Um limite de visualização não deve eliminar relações do índice nem ocultar que existem resultados adicionais.
- Testar projetos de escala crescente, incluindo alvos iniciais de 100 mil, 500 mil e 1 milhão de linhas e um caso maior disponível, com quantidade de arquivos, módulos, relações e hardware documentados. São cenários de teste, não garantia de capacidade ilimitada. Definir metas mensuráveis de tempo e memória após medir a linha de base e validar também reabertura, atualizações pequenas e interrupções.

Avaliar hashes por conteúdo, `notify`, Salsa e outras bibliotecas somente após medir necessidade, compatibilidade, licenças e funcionamento offline. O fingerprint atual serve à verificação de alterações do projeto e não substitui a invalidação semântica. Rayon e SQLite já estão incorporados; não adicioná-los novamente. Benchmarks devem medir tempo por fase, memória, tamanho do índice, reabertura e atualização, com hardware, corpus e condições registrados. As metas anteriores são hipóteses de engenharia, não resultados comprovados.

## 10. Projeções e experiência

Manter as visões atuais funcionais durante a migração. Oferecer consultas de detalhes, classes, entradas, chamadas, dependências, integrações e fluxos, com origem e limitações. Adotar consultas direcionadas ou paginação quando o tamanho dos projetos justificar; evitar exigir uma reescrita de todas as telas antes de validar o modelo.

Indicar carregamento, falhas e dados desatualizados. Possibilitar expansão contextual, inspeção da evidência e navegação até o código. Para grafos grandes, usar limites explícitos, cancelamento, renderização seletiva e avaliar processamento de layout em worker após medição.

## 11. Linguagens e ecossistemas

Construir uma interface de adaptadores comum, com extração e resolução específicas para Java e COBOL. Validar o contrato com ambos desde a fundação, seguidos de incrementos verticais que cheguem às visualizações. O avanço de COBOL não deve depender de uma conclusão indefinida de Java. Reutilizar gramáticas e parsers existentes quando adequados, mantendo versões e testes por linguagem. A arquitetura deve permitir novos adaptadores no futuro, sem incluir agora Python, JavaScript ou TypeScript como linguagens de análise profunda.

### COBOL e mainframe

- Identificar programas, divisões, seções, parágrafos, estruturas de dados, arquivos, chamadas `CALL` e transferências `PERFORM`, preservando a estrutura e o formato do código de origem. Tratar chamadas dinâmicas como possíveis destinos quando o valor não puder ser determinado.
- Resolver `COPY` e copybooks disponíveis, com contexto de inclusão e substituições quando suportadas; informar copybooks ausentes e manter rastreabilidade até o original e o local de inclusão. Contemplar formatos fixo e livre e dialetos efetivamente encontrados nos projetos de referência.
- Investigar JCL, CICS, Db2/SQL embutido e arquivos de configuração como fontes de conexões entre programas, transações, jobs e dados. Integrar gradualmente com as relações Java/Mainframe já detectadas; não afirmar equivalência entre nomes ou contratos sem evidência.
- Avaliar parsers e gramáticas COBOL por cobertura de dialetos, pré-processamento, licença, manutenção, robustez e uso local. Tree-sitter pode ser uma opção, mas o plano não pressupõe que uma gramática cubra todos os dialetos ou substitua a interpretação de copybooks.

### Ecossistema corporativo e estruturas de dados

- Analisar Maven (`pom.xml`, módulos, dependências, perfis e configurações disponíveis), projetos Eclipse (`.project`, `.classpath` e configurações relevantes), Gradle e Ant quando encontrados. Diferenciar dependências declaradas das efetivamente disponíveis; resolver variáveis e perfis apenas quando houver evidência suficiente, sem executar builds.
- Identificar configurações e conexões de aplicações Spring, Spring MVC/Boot, Java EE/Jakarta EE, servlets, EJB, JAX-RS, JAX-WS, Struts, Hibernate/JPA, JDBC e JMS, conforme presença e cobertura testada. Incluir descritores como `web.xml`, beans XML, `persistence.xml`, propriedades e configuração de deploy.
- Inventariar e analisar artefatos locais WAR, JAR e EAR quando relevantes: estrutura, descritores, bibliotecas e metadados, código-fonte incluído e classes compiladas como evidência complementar. Avaliar leitura de bytecode e fontes sem exigir compilação, sem executar o conteúdo e sem pressupor que o artefato corresponde ao código atual. Limitar extração, caminhos e recursos; informar arquivos inacessíveis, versões conflitantes e cobertura parcial. Não descarregar dependências.
- Identificar páginas e recursos web associados, incluindo JSP, HTML e chamadas jQuery/AJAX para endpoints, quando houver evidências estáticas. Capturar URL, método, arquivo e linha e apresentar ligação candidata quando rotas, variáveis ou configuração impedirem confirmação. Isso é suporte direcionado à integração web, não uma promessa de compreensão geral de JavaScript.
- Representar estruturas de dados encontradas no escopo analisado: classes e DTOs Java, registros e grupos COBOL/copybooks e estruturas mencionadas em contratos ou integrações. Se um projeto usar `struct` de outra linguagem, preservar sua existência e relação quando a origem puder ser identificada; um parser e resolvedor completos dessa linguagem ficam fora do escopo até definição posterior. Não inferir layout binário ou equivalência de tipos sem evidência.
- Identificar contratos e ligações entre Java e COBOL por CICS, filas, arquivos, chamadas e serviços, com nomes, configurações e mapeamentos reais como evidência. Tratar links incompletos ou dinâmicos como candidatos.

Reconhecer declarações não basta para declarar suporte semântico: Java e COBOL precisam de resolução contextual, evidências, testes de relações e projeções úteis. Ferramentas externas como JDT e JavaParser podem servir de comparação ou integração opcional, sujeitas a licença, recursos disponíveis, uso offline e compatibilidade com projetos sem build. Não tornar compilação ou serviço externo obrigatórios.

Relacionar projetos por contratos, clientes HTTP, mensageria, configurações compartilhadas e integrações de mainframe; preservar linguagem, projeto, identidade e evidência em cada ligação. Chamadas entre sistemas são candidatas quando a configuração não determinar o destino. Incluir cedo um exemplo que atravesse linguagens para validar o contrato compartilhado, aprofundando as regras conforme houver evidências e testes.

## 12. Plano de entrega

Cada fase deve produzir capacidade utilizável, testes automatizados e diagnóstico de limitações, sem interromper os fluxos existentes.

**Ordem de prioridade:** antes de ampliar linguagens e visualizações, tratar como P0 os travamentos em projetos grandes, a dificuldade de localizar informações e a suspeita de cobertura incompleta. Investigar o percurso inteiro — descoberta, parsing, extração, resolução, indexação, pesquisa, projeção e interface — sem presumir onde está o defeito. O endpoint que não foi encontrado é um relato real; sua causa ainda não foi estabelecida. Em paralelo, preservar o objetivo de Java 6–25 e COBOL definido neste plano.

Na próxima sessão de implementação, começar por auditoria do que já existe e do que realmente funciona em projetos grandes. Reproduzir os problemas com um projeto representativo, instrumentar e registrar referências antes de alterar a arquitetura; medir novamente após cada correção. Testes pequenos e a mera existência de uma funcionalidade não comprovam seu funcionamento no cenário corporativo.

### P0 — Estabilidade, cobertura e localização

- **Travamento:** investigar bloqueio da interface, operações síncronas, memória, reprocessamento, resolução repetida, ciclos, expansão de grafos, transferência Rust–React, renderização, cálculo de layout e armazenamento. Medir duração por etapa, responsividade, memória e tamanho das transferências. Usar os resultados para orientar processamento progressivo, paralelo e assíncrono, limites de recursos, consultas sob demanda, cache local e atualização incremental.
- **Aceite de estabilidade:** em projeto corporativo grande, a interface continua responsiva e navegável durante a análise, apresenta progresso real e permite usar resultados parciais identificados como tais. Operações pesadas são canceláveis; pausa e retomada são oferecidas quando aplicáveis. Não há congelamento prolongado ou encerramento inesperado na carga validada; registrar memória e métricas antes e depois, com hardware e corpus.
- **Cobertura:** auditar a descoberta de todos os arquivos relevantes, exclusões, falhas silenciosas, estruturas e endpoints não reconhecidos, perdas de informação na indexação e omissões nas projeções. Comparar com fontes e ferramentas independentes quando possível e criar regressão para cada elemento perdido confirmado.
- **Diagnóstico da análise:** informar arquivos descobertos, analisados, parciais, ignorados e suas razões, falhas de parsing, símbolos, referências resolvidas e não resolvidas, rotas candidatas ou parcialmente resolvidas, contratos, tecnologias, limites dos detectores e etapas pendentes. Fim do processamento não significa cobertura completa; a proporção de referências resolvidas não é a cobertura de todos os elementos existentes.
- **Busca e navegação:** revisar a arquitetura de informação a partir das perguntas do desenvolvedor, sem depender de grafos nem adicionar telas ou menus sem necessidade. Auditar e aperfeiçoar busca global, histórico, breadcrumbs, navegação contextual e abertura na IDE já existentes; incluir abas independentes quando fizerem sentido. Preservar o contexto e distinguir resultados semelhantes por projeto, módulo, caminho, tipo e assinatura.
- **Três buscas complementares:** oferecer pesquisa textual direta nos arquivos, pesquisa estrutural sobre os elementos extraídos e pesquisa semântica sobre relações resolvidas, identificando a origem de cada resultado. A busca textual deve funcionar mesmo quando o parser ou resolvedor não reconhecer o elemento; deve respeitar escopo e exclusões explícitos e indicar arquivos inacessíveis ou ainda não pesquisados.
- **Escopo da pesquisa:** nomes completos, parciais e aproximados, rotas e métodos HTTP; filtros por categoria para endpoints, controllers, classes, interfaces, métodos, DTOs, enums e valores, constantes, campos, parâmetros, arquivos, configurações, SQL, tabelas, integrações, referências e implementações. Disponibilizar pesquisa textual no código-fonte sem exigir conhecimento prévio da estrutura.
- **Aceite de localização:** encontrar em poucos segundos, nas condições do benchmark documentado, um endpoint conhecido por rota completa ou trecho sem saber o controller; localizar enum por nome ou valor; navegar até DTOs, enums, validações e métodos relacionados e voltar ao contexto anterior. Texto presente em arquivo acessível deve ser encontrável mesmo sem reconhecimento semântico.

### P1 — Endpoints, contratos e enums

- Auditar os detectores e reconstruir endpoints Spring MVC moderno e legado, `RequestMapping`, JAX-RS, servlets, Struts, SOAP/WSDL e XML. Testar prefixos, context paths, concatenação e constantes, anotações customizadas, herança de interfaces e superclasses, registros programáticos e frameworks proprietários identificáveis. Preservar métodos HTTP, parâmetros de caminho, conflitos, rotas candidatas e parcialmente resolvidas, com evidências e busca por segmentos.
- Consolidar em um explorador de endpoints, aproveitando a visão existente, rota e método HTTP, controller e operação, parâmetros de caminho e consulta, headers, cookies, content types, corpo, respostas, exceções e autenticação identificável. Expandir DTOs e objetos aninhados, coleções, tipos, campos obrigatórios ou opcionais, defaults, formatos e validações sem perder o contexto. Permitir gerar exemplos e abrir as evidências no código.
- Resolver enums em parâmetros, DTOs, objetos aninhados, herança e coleções. Investigar conversões de string ou número, métodos personalizados e validações posteriores, distinguindo enum apenas usado no fluxo de enum que restringe efetivamente a entrada. Separar nomes internos de valores serializados e de subconjuntos aceitos por operação; apontar declarações, regras e incertezas. Não afirmar que todos os valores possíveis foram identificados quando a conclusão depender de runtime ou informação ausente.
- **Aceite:** a partir de um endpoint conhecido, localizar seus campos, enums, valores e restrições suportados pelas evidências, inclusive em objetos aninhados; indicar o que ainda é desconhecido e navegar para o local de cada declaração ou validação.

### P2 — Contratos e investigação de requisições

- Evoluir um modelo de contratos compartilhado pelas visões e dados de teste, consolidando DTOs, enums, anotações, serializadores e configurações, validadores, OpenAPI, WSDL/XSD e regras estáticas identificáveis. Considerar Jackson, Gson, JAXB e Bean Validation, com limitações explícitas para serializadores e validadores personalizados. Evitar modelos paralelos inconsistentes entre telas.
- Permitir colar um comando cURL como **texto**, sem executá-lo: interpretar método, URL, headers, parâmetros e corpo; localizar candidatos, comparar com o contrato, navegar ao código e ao fluxo. Diferenciar endpoint não identificado, candidatos múltiplos, compatibilidade estrutural, incompatibilidade, validação parcial e dependência de runtime.
- Validar, quando houver evidência suficiente, sintaxe JSON/XML, tipos, campos obrigatórios ou desconhecidos segundo o serializador, enums, tamanhos, formatos, objetos e coleções, parâmetros, headers, content type e regras identificáveis. Compatibilidade estrutural não garante aceitação pelo servidor. Não executar comandos, fazer requisições ou conexões externas; não persistir tokens, cookies ou senhas por padrão.
- Evoluir a área atual de dados de teste para edição JSON/XML com destaque de sintaxe e erros, autocompletar, sugestões de enum, exemplos mínimo e completo, validação em tempo real, estrutura hierárquica, navegação às evidências e geração de cURL. Preservar as proteções contra perda de edições já existentes e expor restrições conhecidas e desconhecidas.

### Trilha transversal — Rastreabilidade de dados em sistemas legados

Usar a evolução dos enums como referência para descobrir o significado de um dado através de tipos, chamadas e configurações. Hoje o Grapho associa enums pelo tipo declarado e, para códigos `Integer` ou `String`, por usos como `obterPorId(req.getTipo())` ou por semelhança de nomes. Parte dessa resolução fica no frontend e é agrupada por classe e campo. Um DTO compartilhado exige que a associação também preserve a operação, o caminho completo do campo e o atributo consultado no enum.

| Ordem | Incremento | Cenário de aceite |
|---|---|---|
| 1. Campos e conversões — P1 | Seguir getters, setters, atribuições, argumentos e retornos até o conversor, preservando caminhos como `pedido.cliente.tipo`. Começar por conversões de `Integer` e `String` em DTOs aninhados. | Duas operações reutilizam o mesmo campo `status` e aplicam conversões diferentes. Cada contrato aponta para o conversor, o enum e o atributo usados naquela operação. |
| 2. Restrições e representação externa — P1/P2 | Cruzar anotações, serializadores, validadores e condições locais. Registrar separadamente as constantes declaradas, a representação em JSON/XML e o subconjunto aceito por operação quando a regra for identificável. | O enum declara seis constantes, o JSON usa códigos numéricos e a operação de cancelamento aceita apenas dois estados. As três informações têm evidência própria. |
| 3. Configuração e despacho — P1 | Aproveitar a resolução de rotas CXF para cruzar Java com XML, propriedades e descritores. Estender a análise a aliases, beans, factories e implementações condicionais. | Uma interface tem duas implementações e um perfil XML seleciona uma delas. Com o perfil ativo desconhecido, o Grapho mostra a condição e os candidatos aplicáveis. |
| 4. Destino dos dados nas integrações | Seguir campos e argumentos até tabelas, colunas, procedures, mensagens e campos de copybooks. Priorizar casos do corpus Java e COBOL existente. | Um código passa por um mapper e chega a um parâmetro de procedure. A ligação permite navegar do campo no contrato até a chamada SQL e suas evidências. |

- **Resolução compartilhada.** Evoluir o modelo de evidências do motor em Rust e usar o resultado em Contratos, Fluxos e busca. Registrar origem, destino ou candidatos, operação, caminho do campo, arquivo, linha e regra aplicada. Classificar associações por nome como sugestões e preservar evidências conflitantes como ambiguidades.
- **Limites visíveis.** Expandir os caminhos sob demanda, com limites medidos em projetos grandes. Informar onde e por que o rastreamento parou, como dependência ausente, configuração dinâmica, fonte gerada indisponível, ciclo ou limite de expansão.
- **Regressão por caso real.** Registrar no corpus a ligação esperada, sua evidência e um caso semelhante que poderia gerar um falso positivo. Medir separadamente a precisão das associações afirmadas e a cobertura das associações esperadas.

**Primeira entrega da trilha:** fechar o percurso rota → campo aninhado → conversor → enum → restrição da operação em um endpoint legado. O teste decisivo é um segundo endpoint com o mesmo DTO e outra regra. O incremento fica pronto quando cada operação apresenta suas próprias evidências, conflitos aparecem como ambiguidades e as visões consultam o mesmo resultado. A trilha mantém a prioridade P0 de estabilidade e cobertura estabelecida neste plano.

### Percurso obrigatório de validação

Em um projeto Java corporativo grande, preferencialmente legado: abrir o projeto e continuar navegando durante a análise; localizar um endpoint por sua rota sem saber o controller; identificar parâmetros, DTO, objetos aninhados, enums, valores aceitos e validações; colar um cURL e verificar a compatibilidade de seu payload; navegar às regras de negócio e abrir os arquivos na IDE; voltar ao ponto anterior sem perder o contexto. Validar tudo offline e registrar o desempenho e eventuais lacunas. O percurso completo depende das etapas P0, P1 e P2; não declará-lo concluído enquanto alguma etapa estiver ausente.

| Fase | Trabalho e resultado | Critério de aceite |
|---|---|---|
| 0. Diagnóstico e referência — P0 | Reproduzir travamentos e investigar o endpoint não encontrado; mapear código, pesquisa, projeções, corpus e métricas em projeto corporativo grande e exemplos menores. | Registrar causas identificadas ou pendências com evidência; estabelecer linha de base de responsividade, memória, cobertura e pesquisa, sem supor precisão atual. |
| 0a. Estabilidade e descoberta — P0 | Corrigir gargalos medidos; tornar a análise progressiva e cancelável, melhorar localização e pesquisa textual independente e expor diagnósticos de cobertura. | Interface utilizável durante a análise; pesquisa por rota e texto mesmo com semântica incompleta; limites e arquivos não analisados visíveis; medições antes/depois. |
| 1. Fatos e identidade | Projetar o contrato comum para Java e COBOL; ampliar o Java existente com escopos, diagnósticos e assinaturas. | Representar programa/parágrafo COBOL e estruturas Java; testar sobrecargas, tipos internos, arquivo inválido e ocorrências repetidas sem colisões. |
| 2. Evidências e migração | Versionar modelo e banco; registrar ocorrências, candidatos, estados e evidências; manter a interface existente. | Reabertura e reindexação preservam ambientes; dados antigos são migrados ou reconstruídos; rastreabilidade até arquivo e posição. |
| 3. Resolução Java | Índices, escopo, imports, tipos, sobrecargas, herança e chamadas em cadeia, com ambiguidades. | Comparar com gabaritos: medir precisão e cobertura; não criar relações falsas em casos ambíguos ou com dependências ausentes. |
| 4. Configuração, endpoints e frameworks — P1 | XML/beans, injeção, detectores Java, reconstrução de rotas e associação a DTOs, enums e validações. | Testes com implementação declarada em XML, múltiplos candidatos, configuração condicional e percurso endpoint→DTO→enum; evidências e incertezas acessíveis. |
| 5. Grafo e projeções | Centralizar chamadas e consultas reversas em Rust; migrar visões gradualmente. | A mesma relação e seu estado aparecem de forma coerente em fluxo, classe e inspetor; ciclos e chamadas não resolvidas permanecem visíveis. |
| 5a. Incrementos COBOL e integração | Entregar análise COBOL em incrementos verticais, com extração, resolução, evidências e visualização; analisar integração Java/COBOL e chamadas web com jQuery. | Conferir copybook, `PERFORM`, `CALL`, falhas e candidatos, além de ao menos uma ligação Java/COBOL e uma requisição web com suas evidências. O trabalho pode avançar junto às fases 3–5, sem aguardar a conclusão de toda a análise Java. |
| 6. Comportamento | CFG compacto e, depois, DFG e análise interprocedural progressiva. | Exemplos com alternativas, loops, recursão e propagação de parâmetros identificam limites e não afirmam execução. |
| 7. Incremental | Índices e caches versionados, invalidação por dependência, monitoramento e exclusão de dados derivados. | Alterações, exclusões, renomeações e mudanças de configuração produzem resultado equivalente à reconstrução limpa; dados podem ser removidos integralmente. |
| 8. Arquitetura e expansão | Agrupamentos, integrações adicionais e adaptadores de outras linguagens conforme necessidade. | Cada nova capacidade possui corpus, evidências, testes e cobertura de resolução; padrões arquiteturais são hipóteses rastreáveis. |

As fases compartilham infraestrutura e podem ter trabalho paralelo, mas P0 orienta a próxima entrega. O modelo compartilhado de contratos, a importação de cURL e a evolução dos dados de teste são P2: seu percurso completo só será considerado validado após disponibilizar as dependências de busca, detecção, contratos e evidências. A expansão profunda para linguagens além de Java e COBOL não integra o escopo atual.

## 13. Validação e definição de pronto

O corpus inicial deve incluir versões Java 6 a 25, cobrindo explicitamente 6, 7, 8, 9, 11, 17, 21 e 25 e recursos característicos das versões intermediárias; projetos monolíticos e multimódulos, Maven/Eclipse/Gradle/Ant, Spring/Struts, WAR/JAR/EAR e páginas JSP com jQuery; COBOL com copybooks, `PERFORM`, `CALL`, CICS e SQL embutido; e integração entre Java e COBOL. As versões e dialetos anunciados dependem da cobertura efetivamente demonstrada pela gramática e pelos testes. Incluir código desorganizado, sem documentação ou que não compila, dependências ausentes, erros sintáticos, classes extensas, sobrecargas, imports ambíguos, múltiplas implementações, reflection, recursividade e cadeias longas. Incluir também repositórios corporativos grandes representativos ou, quando indisponíveis, projetos públicos e conjuntos sintéticos identificados como tais, com múltiplos módulos, versões conflitantes, nomes duplicados, código gerado, codificações distintas e arquivos inacessíveis. Não usar somente projetos sintéticos para afirmar qualidade em sistemas reais.

Para cada cenário, manter um gabarito de entidades e ocorrências de relações, localização, candidatos e estado. Medir **precisão** das conexões afirmadas e **cobertura** das conexões esperadas separadamente, incluindo falsos positivos e falsos negativos; definir metas a partir da linha de base e não mascarar casos não resolvidos. Executar testes de regressão, persistência e migração, análise offline, remoção de dados, reindexação, limites de escopo, desempenho e igualdade incremental versus reconstrução limpa.

Em projetos extensos, apresentar também cobertura operacional: arquivos descobertos, analisados por completo, analisados parcialmente, excluídos e com falha; dependências ausentes; chamadas resolvidas, ambíguas e não resolvidas. Esses totais revelam lacunas, mas não substituem a comparação com gabaritos e não representam uma porcentagem de precisão. Avaliar separadamente módulos problemáticos e confirmar que nenhuma área foi omitida por limites de recursos sem aviso.

Uma fase só está pronta quando as funcionalidades anunciadas, seus limites e as evidências aparecem consistentemente nas visões, os testes de referência passam e nenhuma conexão especulativa é apresentada como execução comprovada. O suporte a uma linguagem ou framework deve ser anunciado na medida da cobertura efetivamente testada.
