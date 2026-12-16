# Grapho — Plano de Produto, UX e Arquitetura Técnica

> **Conceito em uma frase:** Um aplicativo Desktop 100% local (estilo Obsidian, construído com **Rust + Tauri**) que lê repositórios de projetos legados (foco inicial em **Backend Java 7+: REST, SOAP, CICS/COBOL e Banco de Dados**) sem precisar compilá-los e transforma o código em **mapas de sistemas, fluxogramas ilustrados ponta a ponta e um estúdio offline para gerar e validar massas/payloads gigantes (JSON e XML)**.

---

## 1. Princípios Inegociáveis

1. **100% Local, Offline e Somente-Leitura no Código:**
   * O código-fonte dos projetos nunca sai da máquina (zero risco com compliance/segurança corporativa).
   * O app **nunca modifica nem cria arquivos** dentro das pastas Git/SVN dos projetos da empresa. Todo índice, cache, regra e nota fica salvo num cofre (*Workspace*) próprio do Grapho no computador do usuário.
2. **Não Exige que o Projeto Compile:**
   * Projetos legados Java 7 frequentemente têm dependências quebradas, repositórios Maven inacessíveis ou exigem servidores antigos (WebSphere, JBoss, Tomcat). O motor analisa estaticamente os arquivos `.java`, `.xml`, `.wsdl`, `.xsd` e `.properties`, funcionando mesmo em projetos que não buildam na máquina.
3. **Zero "Teia de Aranha" Ilegível:**
   * Nunca despejar milhares de nós de uma vez na tela. A navegação funciona como o **Google Maps** (Zoom Semântico em 3 níveis), exibindo poucos cartões ricos por tela e expandindo sob demanda.
4. **Ilustrativo para Técnicos e Não-Técnicos (Sem Esconder os Nomes Reais):**
   * Mantém os nomes reais que o time usa no dia a dia (ex: `EndossoServiceImpl`, `calcularEndosso`), mas organiza visualmente **quem chama quem, o que entra (payload/book), onde bate (CICS/SOAP/Banco), o que retorna no sucesso e quais erros podem acontecer**.
5. **100% Determinístico no Core (Sem IA nesta etapa):**
   * Todas as setas, payloads e fluxos vêm diretamente da estrutura real do código — zero alucinação.
6. **Zero Emojis na Interface (Regra Estrita de Design / Anti-Cara de IA):**
   * **É proibido usar emojis em qualquer tela, botão, card, badge, aba, menu, placeholder ou mensagem da aplicação.**
   * Toda iconografia visual deve usar exclusivamente **ícones vetoriais sóbrios e consistentes (SVG / Lucide Icons)**, badges tipográficos limpos (`REST`, `SOAP`, `CICS`, `DB`) e indicadores geométricos/cores discretas, mantendo estética profissional de ferramenta de engenharia (estilo Linear, Raycast, Obsidian, IntelliJ). *(Os emojis presentes neste documento `.md` servem apenas para leitura rápida do plano, nunca devem ir para o código de UI).*

---

## 2. Experiência Visual & Funcionalidades (UI/UX)

### 2.1 Layout Geral da Tela

```mermaid
flowchart LR
    subgraph Left["🗂️ Barra Lateral Esquerda (Catálogo)"]
        WS["Seletor de Workspace & Projetos"]
        Search["🔍 Busca Global (Ctrl+K)"]
        Tabs["Abas:\n• 🚪 Entradas (REST/SOAP)\n• 📦 Classes & Services\n• 🌐 CICS / Externos / DB\n• 📝 Notas & Favoritos"]
    end

    subgraph Center["🗺️ Canvas Central Interativo (XYFlow)"]
        ModeSwitch["Seletor de Visão:\n[1. Mapa de Sistemas] [2. Fluxo Ponta a Ponta] [3. Vizinhança da Classe]"]
        Player["⏯️ Barra do Modo Passo a Passo + Filtros de Ruído"]
        Diagram["Cartões Ilustrados + Setas com Etiquetas de Dados + Post-its"]
    end

    subgraph Right["🔬 Gaveta Direita (Inspetor & Estúdio de Massas)"]
        PayloadTab["📋 Estrutura do Contrato (DTO / XML / Book CICS)"]
        ValidatorTab["🧪 Gerador & Validador de Massa (JSON / XML)"]
        CodeTab["💻 Código Java Original (Read-Only)"]
        NoteTab["📌 Post-its & Notas Markdown"]
    end

    Left --> Center --> Right
```

---

### 2.2 Os 3 Níveis de Visão do Canvas (Anti-Bagunça)

#### Nível 1 — Mapa Macro de Sistemas (Fronteiras)
Ao abrir o Workspace com 1 ou mais projetos locais carregados, o usuário vê o panorama arquitetural:
* Cada **Projeto carregado** é um grande bloco colorido.
* Ao redor aparecem todas as **conexões descobertas**:
  * Se o `Projeto A` depende do `.jar` ou chama uma rota REST/SOAP do `Projeto B` (também aberto no Workspace), a seta liga diretamente os dois projetos.
  * Programas **COBOL / CICS**, **WebServices SOAP externos**, **APIs REST externas** e **Tabelas/Bancos de Dados** aparecem agrupados por fronteira.

#### Nível 2 — Fluxograma Ilustrado Ponta a Ponta (A Visão Principal)
Acionado ao clicar em qualquer **Endpoint REST** ou **Operação SOAP**:

```mermaid
flowchart LR
    In["📥 <b>Entrada: SOAP emitirEndosso</b><br/>Recebe: EndossoRequest"]
    
    subgraph Svc1["⚙️ EndossoServiceImpl"]
        M1["⚡ <b>calcularEndosso()</b><br/>• Valida vigência da apólice<br/>• Orquestra cálculo e gravação"]
    end

    subgraph Svc2["⚙️ PremioCalculatorImpl"]
        M2["⚡ <b>recalcularParcelas()</b>"]
    end

    Cics["🖥️ <b>CICS / COBOL: ENDP0042</b><br/>Envia: BookEntradaEndosso<br/>Retorna: BookRetornoCalculo"]
    DB[("🗄️ <b>Banco: TB_ENDOSSO</b><br/>Operação: INSERT / UPDATE")]

    Ok["🟢 <b>Sucesso (200 / Response)</b><br/>Retorna: EndossoResponse"]
    Err1["🟡 <b>Erro Negócio (400 / Fault)</b><br/><i>Quando apólice vencida</i><br/>ApoliceInvalidaException"]
    Err2["🔴 <b>Erro Integração (502 / Fault)</b><br/><i>Quando CICS retorna código != 00</i><br/>CicsTimeoutException"]

    In -->|"EndossoRequest"| M1
    M1 -->|"1. Calcula"| M2
    M1 -->|"2. Executa transação"| Cics
    M1 -->|"3. Persiste"| DB
    M1 -->|"Fluxo OK"| Ok
    M1 -.->|"if (!vigente)"| Err1
    Cics -.->|"Falha / Retorno erro"| Err2
```

* **Travessia automática `Interface ➔ Impl`:** Quando o Controller chama `endossoService.calcularEndosso()`, o fluxo já mostra `EndossoServiceImpl` (e exibe um pequeno botão *"2 implementações encontradas"* caso exista polimorfismo, permitindo alternar o caminho).
* **Modo Player ("Passo a Passo"):** Botões `⏮️ Anterior` | `▶️ Próximo Passo`. O canvas dá zoom suave no bloco atual, ilumina a seta com animação mostrando qual objeto de dados está trafegando ali e abre os campos desse objeto na gaveta lateral. Ideal para entender fluxos longos ou explicar o sistema em reuniões.
* **Filtro Automático de Ruído:** Oculta por padrão chamadas irrelevantes (`getters/setters`, `toString`, `Logger`, conversores básicos), mantendo um botão *"Mostrar métodos auxiliares"* para quando o dev quiser ver cada detalhe.

#### Nível 3 — Visão de Vizinhança de Classe
Acionado ao clicar diretamente numa classe (ex: `EndossoServiceImpl`) no catálogo:
* Coloca a classe escolhida no **centro**, listando todos os seus atributos e métodos.
* À **esquerda**: quem chama essa classe (1 grau de distância, com botão `+` para expandir para trás).
* À **direita**: quem essa classe chama (com botão `+` para expandir para frente).

---

### 2.3 Anatomia Visual dos Cards & Inspeção de Payloads

Cada bloco no canvas possui identidade visual imediata (ícone + cor de cabeçalho + badges):

| Tipo de Bloco | Identidade Visual | O que exibe no Card | O que abre na Gaveta Direita ao clicar |
| :--- | :--- | :--- | :--- |
| **Entrada REST** | 🚪 Verde / Badge `GET` `POST` `PUT` | Rota completa (`/api/v1/endossos`), classe Controller e tipo do Body/Params | Tabela com todos os campos do JSON/DTO (tipos, aninhamentos, `@NotNull`) |
| **Entrada/Saída SOAP** | 🌐 Azul / Badge `SOAP` | Nome do Service/Operation (`emitirEndosso`), WSDL de origem | Árvore dos elementos XML (`@XmlElement` / XSD) de Request, Response e Faults |
| **Classe / Service** | ⚙️ Roxo ou Neutro (cor por projeto) | Nome da Classe, projeto a que pertence, post-it (se houver) e lista dos métodos ativos no fluxo | Código-fonte Java do método destacado + lista completa de métodos da classe |
| **Conector CICS / COBOL** | 🖥️ Âmbar / Badge `CICS` | Nome do Programa COBOL (ex: `ENDP0042`) ou transação identificada | Estrutura do **Copybook / Book Java** (campos, tipos, posições/tamanhos fixos de string) |
| **Banco de Dados** | 🗄️ Ciano / Cilindro | Nome da Tabela (`TB_ENDOSSO`) ou Procedure + badge `SELECT` / `INSERT` / `UPDATE` | Entidade JPA ou query SQL bruta encontrada no DAO |
| **Respostas & Erros** | 🟢 Sucesso / 🟡 Validação / 🔴 Falha | Status HTTP ou SOAP Fault + condição resumida que dispara aquele caminho | Estrutura do payload de retorno/erro + linha exata do `throw` e do `ExceptionHandler` |

---

### 2.4 Estúdio de Massas & Validador Offline de Payloads (JSON e XML Gigantes)

Focado na dor real de lidar com payloads REST e envelopes SOAP com **60 a 500+ linhas** sem precisar enviar requisição nem conectar em banco (100% offline — é criar, validar e copiar para o Postman/SoapUI):

1. **Explorador Estrutural de Contratos Gigantes:**
   * Árvore expansível/colapsável com **busca instantânea por nome de campo** (encontra um campo enterrado no 6º nível de um XML ou DTO em milissegundos).
   * Exibe em cada campo: **Obrigatoriedade** (`@NotNull`, XSD `minOccurs`), **Tipo**, **Formato esperado** (ex: datas `dd/MM/yyyy`), **Valores permitidos** (lidos direto dos `Enum`s Java), **Ordem obrigatória das tags** (`propOrder` do JAXB/XSD) e **Limite real de tamanho** (cruzando `@Size`, XSD `maxLength`, `@Column` e o tamanho fixo lá no **Book do CICS/COBOL**!).
2. **Gerador de Massa Válida em 1 Clique:**
   * **Payload Mínimo Obrigatório:** Gera o JSON ou Envelope SOAP enxuto apenas com os campos exigidos para não poluir o teste.
   * **Payload Completo:** Gera toda a estrutura populada com exemplos válidos respeitando tipos, `Enum`s reais do código, tamanhos máximos e máscaras comuns (CPF/CNPJ válidos, datas, decimais).
3. **Validador Estático Linha a Linha ("O que funciona e o que quebra"):**
   * Editor com numeração de linhas e *code folding* (dobramento de blocos JSON/XML) onde o usuário cola sua massa gigante.
   * O motor em Rust analisa o texto colado e marca exatamente **em qual linha/campo está o problema e por quê**:
     * ❌ **Estrutura & Contrato:** Erro de sintaxe JSON/XML, campo/tag com nome digitado errado (sugerindo o nome correto da classe/XSD), tag XML fora da sequência exigida pelo `propOrder`/XSD ou namespace divergente.
     * ❌ **Tipagem & Domínio:** Campo obrigatório ausente, tipo incorreto (texto em campo numérico), formato de data incompatível ou valor inexistente no `Enum` Java.
     * ⚠️ **Regras Condicionais & Estouro Profundo:** Cruza os valores da massa com os `if (...) throw` mapeados no fluxo (ex: *"Linha 48: quando `tipoPessoa = 'J'`, o campo `cnpj` não pode ser vazio — regra em `EndossoValidator.java:92`"*) e alerta se um texto ultrapassa o tamanho suportado pelo **Book CICS** ou coluna de banco passos à frente.
4. **Biblioteca Local de Massas Salvas:**
   * Permite salvar no Workspace massas nomeadas e já validadas por endpoint (ex: *"Endosso Auto - Cancelamento Válido"*), evitando perder payloads grandes montados pelo usuário.

---

### 2.5 Camada "Obsidian" (Notas, Post-its e Regras da Empresa)

1. **Post-its Colados nos Blocos:**
   * Qualquer classe, método ou seta pode receber um Post-it rápido (ex: *"⚠️ Atenção: o campo `vlrPremio` vai multiplicado por 100 sem vírgula pro COBOL"*).
   * **Ancoragem Resiliente:** A nota é vinculada ao identificador semântico (`pacote.Classe#metodo(tipos)`), não ao número da linha.
   * **Detector de Mudança:** O app guarda um hash da estrutura do método. Se após um `git pull` a lógica daquele método mudar, o post-it ganha um ícone *"🔄 O código deste método mudou desde que esta nota foi escrita"*.
2. **Descrições / Legendas Humanas:**
   * Permite escrever um resumo curto em português em qualquer classe ou método. Esse resumo passa a aparecer embaixo do nome técnico em **todos** os fluxogramas onde aquela classe aparecer.
3. **Caderno de Notas Markdown + Fluxos Favoritos:**
   * Espaço para criar notas gerais do sistema usando Markdown com links clicáveis `[[EndossoServiceImpl#calcularEndosso]]` que abrem direto o canvas naquele ponto, além de salvar "Snapshots/Favoritos" de fluxos importantes.
4. **Tela "Regras da Minha Empresa" (Detectores Customizados):**
   * Interface visual simples para cadastrar bibliotecas internas legadas sem precisar mexer no código do Grapho:
     * *Exemplo:* "Qualquer chamada a métodos da classe `br.com.seguradora.infra.CicsClient` (ou subclasses de `AbstractCicsDAO`) deve ser desenhada como um bloco **🖥️ CICS/COBOL**, onde o argumento `0` é o nome do programa e o argumento `1` é o Book de entrada."

---

## 3. Arquitetura Técnica (Rust + Tauri v2 + React)

### 3.1 Stack Escolhida

* **Shell Desktop:** **Tauri v2** (gera executável nativo leve no Windows usando WebView2, comunicação rápida e tipada entre Rust e Frontend).
* **Motor Backend (Rust):**
  * `walkdir` / `ignore` + `rayon`: varredura e leitura de milhares de arquivos paralelizada em todos os núcleos da CPU.
  * `tree-sitter` + `tree-sitter-java`: geração de AST (Árvore Sintática) ultra-rápida e tolerante a código incompleto, sem depender de JDK instalado.
  * `quick-xml` + `roxmltree`: leitura de alta performance para `pom.xml`, `web.xml`, `.wsdl`, `.xsd` e validação DOM de envelopes XML SOAP com rastreamento exato de linha e coluna.
  * `rusqlite`: banco de dados **SQLite** embarcado (um arquivo `.grapho.db` local por Workspace) para consultas instantâneas de grafos, schemas de payloads e persistência das notas/massas.
  * `serde` + `serde_json`: serialização entre Rust e TypeScript + geração e validação estrutural de massas JSON gigantes.
* **Interface Visual (Frontend TypeScript):**
  * `React` + `TypeScript` + `Vite`
  * `Tailwind CSS` + `shadcn/ui` (interface limpa, tema escuro/claro estilo Obsidian)
  * `@xyflow/react` (React Flow): renderização dos cartões ricos interativos, agrupamentos (métodos dentro de classes) e setas animadas.
  * `elkjs`: motor de auto-layout de grafos hierárquicos (alinha os fluxogramas da esquerda para a direita sem cruzar setas automaticamente).
  * `CodeMirror 6` (leve): editor embutido com *code folding*, busca e grifo de erros linha a linha para JSONs e XMLs de centenas de linhas no Estúdio de Massas.
  * `zustand`: gerenciamento leve do estado do canvas, filtros e modo Player Passo a Passo.

---

### 3.2 Pipeline do Indexador em Rust (4 Estágios)

```mermaid
flowchart LR
    S1["<b>1. Scanner</b><br/>Descobre projetos,<br/>pom.xml, .properties,<br/>.java, .wsdl, .xml"]
    S2["<b>2. AST & XML Parser</b><br/>Extrai classes, campos,<br/>métodos, chamadas,<br/>ifs/throws e SQLs"]
    S3["<b>3. Linker Semântico</b><br/>Resolve imports,<br/>Interface ➔ Impl e<br/>costura Multi-Projetos"]
    S4["<b>4. Detectores</b><br/>Classifica REST, SOAP,<br/>CICS/Books, DB e aplica<br/>Regras Customizadas"]

    S1 --> S2 --> S3 --> S4
```

1. **Estágio 1 — Descoberta (`scanner`):**
   Identifica módulos Maven/Ant, mapeia `groupId:artifactId` de cada projeto aberto no Workspace e carrega chaves de arquivos `.properties` (útil para resolver URLs de endpoints configuradas via `${url.servico.endosso}`).
2. **Estágio 2 — Extração Paralela (`parser`):**
   Em paralelo com `rayon`, analisa cada `.java` com `tree-sitter-java` extraindo:
   * Declaração do tipo (`Class`, `Interface`, `Enum`), pacote, superclasses, interfaces implementadas e anotações.
   * Atributos/campos (para montar a árvore de DTOs, entidades XML JAXB e Books posicionais do CICS).
   * Métodos: parâmetros, tipo de retorno, chamadas internas (`obj.metodo()`), condições de exceção (`if (...) { throw new X() }`), blocos `try/catch` e literais de query SQL (`SELECT/INSERT/UPDATE/DELETE` / chamadas de procedure).
   * Analisa `.wsdl`, `.xsd` e `web.xml` com `quick-xml` para mapear contratos SOAP e Servlets legados (inclusive configurações sem anotação, via XML, muito comuns em Java 7).
3. **Estágio 3 — Costura (`linker`):**
   * Resolve tipos dos atributos injetados (`@Autowired`, `@Inject`, `@EJB`, construtores ou setters XML do Spring).
   * Cria arestas `IMPLEMENTS` ligando chamadas feitas na Interface diretamente às classes `*Impl` concretas.
   * Liga chamadas entre projetos distintos abertos no mesmo Workspace (via pacote Java importado ou cruzando URL/operação de cliente HTTP/SOAP com endpoint exposto por outro projeto).
   * Liga exceções lançadas na pilha de chamadas aos tratadores globais (`@ExceptionHandler`, `ExceptionMapper`, `<error-page>` ou `Fault` declarada no método SOAP).
4. **Estágio 4 — Detectores de Fronteira (`detectors`):**
   Carimba os nós com seus papéis visuais usando detectores nativos + as **Regras Customizadas** salvas pelo usuário:
   * **REST:** JAX-RS (`@Path`, `@GET`, `@POST`...), Spring MVC (`@RequestMapping`), Servlets (`HttpServlet`), clientes (`HttpClient`, `RestTemplate`, Jersey Client).
   * **SOAP:** JAX-WS (`@WebService`, `@WebMethod`, `@WebServiceClient`), Axis/CXF stubs e arquivos `.wsdl`.
   * **CICS / COBOL:** IBM CICS CTG (`ECIRequest`, `JavaGateway`, `Commarea`), JCA (`Interaction`), classes de Copybook posicional e wrappers customizados cadastrados pelo usuário.
   * **Banco de Dados:** JPA/Hibernate (`@Entity`, `@Table`, `orm.xml`, `.hbm.xml`), JDBC (`PreparedStatement`, `CallableStatement` para procedures) e DAOs.

---

### 3.3 Modelo de Dados Simplificado (Rust & SQLite)

Principais estruturas no Rust e tabelas correspondentes no SQLite do Workspace:

* **`workspaces` & `projects`**: Nome do workspace, lista de caminhos locais (`C:\Projetos\...`), data da última indexação.
* **`symbols`**: Todos os tipos e métodos indexados.
  * `id` (ex: `projA::br.com.emp.EndossoServiceImpl#calcularEndosso(EndossoReq)`)
  * `kind` (`Class`, `Interface`, `Dto`, `Book`, `Method`, `Exception`)
  * `stereotype` (`RestController`, `SoapEndpoint`, `Service`, `Dao`, `CicsClient`, `SoapClient`, `RestClient`)
  * `file_path`, `start_line`, `end_line`, `ast_hash` (para saber se o método mudou)
* **`type_fields`**: Campos de DTOs, XMLs e Books CICS (`owner_symbol_id`, `name`, `field_type`, `is_required`, `max_length`, `date_format`, `enum_values_json`, `xml_order`, `offset_pos`, `byte_length`, `annotations_json`).
* **`edges`**: Todas as conexões do grafo.
  * `source_id` ➔ `target_id`
  * `edge_kind` (`Calls`, `Implements`, `AcceptsPayload`, `ReturnsPayload`, `ThrowsError`, `CallsExternalCics`, `CallsExternalSoap`, `CallsExternalRest`, `ReadsTable`, `WritesTable`)
  * `condition_label` (ex: `"if (!apolice.isVigente())"` nas arestas de erro ou ramificação)
* **`entrypoints`**: Catálogo rápido das portas de entrada (`protocol`: `REST` | `SOAP` | `SERVLET` | `JOB`, `method_or_op`, `path_or_service`, `handler_symbol_id`).
* **`external_targets`**: Programas COBOL/CICS, Tabelas de Banco, Filas e Serviços Externos detectados.
* **`custom_rules`**: Regras criadas pelo usuário na UI para mapear frameworks internos da empresa.
* **`saved_payloads`**: Biblioteca local de massas JSON/XML salvas e validadas pelo usuário por endpoint.
* **`annotations_notes`**: Post-its, apelidos/resumos humanos ancorados em `symbol_id` ou `edge_id`, e notas livres em Markdown.

---

### 3.4 Organização de Pastas Prevista para o Código do Grapho

```text
Grapho/
├── PLANO_ARQUITETURA.md          # Este documento guia
├── src/                          # Frontend (React + TypeScript)
│   ├── components/
│   │   ├── canvas/               # XYFlow, Cards customizados (Classe, REST, SOAP, CICS, Banco, Erro)
│   │   ├── sidebar/              # Catálogo de Endpoints, Classes, Busca Global
│   │   ├── inspector/            # Gaveta direita (Árvore do Contrato, Código Java, Post-its)
│   │   ├── payload-studio/       # Editor/Validador linha a linha e Gerador de Massas JSON & XML
│   │   └── rules/                # Modal para cadastrar Regras Customizadas da Empresa (ex: wrappers CICS)
│   ├── stores/                   # Estado do grafo ativo, filtros e Player Passo a Passo (Zustand)
│   └── lib/                      # Auto-layout ELKjs e chamadas IPC para o Tauri
└── src-tauri/                    # Backend Core (Rust)
    └── src/
        ├── main.rs / lib.rs      # Inicialização do Tauri
        ├── commands/             # Endpoints #[tauri::command] consumidos pelo React
        ├── models/               # Structs e Enums do domínio (Symbol, Edge, FlowGraph, PayloadSchema)
        ├── scanner/              # Varredura paralela de pastas locais (walkdir + rayon)
        ├── parser/               # tree-sitter-java (código) + quick-xml (pom, web.xml, wsdl, xsd)
        ├── linker/               # Resolução Interface -> Impl, Exceções e Multi-projetos
        ├── detectors/            # Detectores REST, SOAP, CICS/COBOL, SQL e motor de Regras Customizadas
        ├── payload_engine/       # Gerador de massas (JSON/XML) e Validador estático linha a linha
        └── storage/              # Persistência e queries rápidas em SQLite (rusqlite)
```

---

## 4. Roadmap de Construção (Em Fases Enxutas)

### Fase 1 — Fundação & Leitor Ultra-Rápido em Rust
* Criar esqueleto Tauri v2 (Rust + React + Tailwind).
* Implementar gerenciamento de **Workspace** (adicionar pastas locais de projetos Java sem tocar nelas + banco SQLite local).
* Implementar `scanner` paralelo + `parser` (`tree-sitter-java` + `pom.xml`) extraindo Pacotes, Classes, Interfaces, `Enum`s, Atributos, Métodos e Chamadas, já resolvendo **`Interface ➔ Impl`**.
* Exibir o **Catálogo Lateral** com busca instantânea funcionando sobre projetos reais na máquina.

### Fase 2 — Canvas Ilustrado, Fluxo Ponta a Ponta & Estúdio de Massas JSON (REST)
* Construir o Canvas com `XYFlow` + layout automático `ELKjs`.
* Criar os **Cards Ilustrados** (Entrada, Classe com métodos internos, Banco de Dados, Sucesso e Erros) + filtro automático de ruído (`getters/setters/logs`).
* Implementar detector **REST** (JAX-RS e Spring) + mapeamento de **Exceções/Erros**.
* Implementar o **Estúdio de Massas para JSON**: árvore navegável do contrato com busca de campos, **Gerador de JSON válido** (mínimo/completo), **Validador linha a linha** para JSONs grandes (tipos, obrigatórios, `Enum`s, datas e regras `if/throw`) e visualizador do código Java.

### Fase 3 — Mundo Corporativo Pesado (SOAP/XML, Validação XML/CICS, Banco & Multi-Projetos)
* Implementar detectores **SOAP** (`@WebService`, `.wsdl`, `.xsd`, JAXB XMLs e clientes SOAP).
* Expandir o **Estúdio de Massas para XML SOAP**: geração de envelopes SOAP válidos e validação linha a linha de XMLs gigantes (incluindo ordem de tags `propOrder`/XSD, namespaces e `minOccurs`).
* Implementar detectores **CICS / COBOL** (CTG/`ECIRequest`, Books/Copybooks) + cruzamento de limites de tamanho do Book no validador de massas + **Tela de Regras Customizadas da Empresa**.
* Implementar extração de **Tabelas/Procedures SQL** e habilitar a **Visão 1 (Mapa Macro Multi-Projetos)**.

### Fase 4 — Modo Player Passo a Passo, Biblioteca de Massas & Camada Obsidian
* Implementar o **Player Passo a Passo** (`⏮️ | ▶️`) com foco animado de câmera e destaque de ramificações (`if/else`).
* Implementar a **Biblioteca Local de Massas Salvas** por endpoint.
* Implementar **Post-its nos blocos**, **Resumos/Legendas humanas** editáveis e **Notas Markdown** com links `[[Classe#metodo]]` e alerta de código modificado (`ast_hash`).
