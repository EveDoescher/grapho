# Referência inicial do motor

Esta referência é um teste **sintético**, não representa por si só um projeto corporativo real e não mede fluidez da interface, consumo de memória, transferência ao WebView ou indexação incremental. Os tempos variam conforme máquina e carga.

Executar na raiz de `src-tauri`:

```powershell
cargo test --lib benchmark_synthetic_java_100k_lines -- --ignored --nocapture
```

O teste cria arquivos em um diretório temporário, analisa-os e os remove ao concluir com sucesso. A escala padrão usa 250 classes Java, 101.000 linhas, 20.000 métodos e 20.000 chamadas entre classes. Há um ciclo entre as classes e uma operação com duas rotas no último arquivo gerado. O teste confere as contagens e mede a busca da rota alternativa com o verbo HTTP. Não substitui um gabarito de precisão nem cobre COBOL, configurações corporativas ou cenários de I/O lento.

Use `GRAPHO_BENCH_JAVA_SCALE=500k` para 505.000 linhas (1.250 classes) ou `GRAPHO_BENCH_JAVA_SCALE=1m` para 1.010.000 linhas (2.500 classes). Em PowerShell, defina a escala na sessão antes de usar o mesmo comando. Essas escalas também exercitam a leitura e a serialização do grafo completo, com exigências maiores de disco e memória.

```powershell
$env:GRAPHO_BENCH_JAVA_SCALE = '500k'
cargo test --lib benchmark_synthetic_java_100k_lines -- --ignored --nocapture
```

Medição inicial nesta máquina em 16/12/2026, perfil de teste Rust sem otimização, Windows, processador identificado pelo ambiente como `Intel64 Family 6 Model 58 Stepping 9`: descoberta 70 ms; parsing e extração 2.547 ms; resolução de relações 1.630 ms; 20.250 arestas e 20.000 ocorrências; tempo do teste 4,63 s. Foi uma única execução, sem controle da carga da máquina. A criação dos arquivos e a compilação não estão incluídas nos tempos por etapa.

Próximas medições: repetir execuções e registrar dispersão; medir memória máxima, gravação SQLite, construção e transferência do snapshot, renderização e responsividade no aplicativo; usar corpus real autorizado e versões sintéticas de tamanhos maiores. Comparar o mesmo corpus e perfil antes e depois de otimizações.

## Pipeline persistido

Em outra execução do mesmo teste sintético e perfil, em 16/12/2026, o percurso completo registrou: indexação e gravação inicial **6.952 ms**; resolução e gravação de relações **8.761 ms**; leitura e construção do snapshot **2.538 ms**; serialização JSON **3.506 ms**. O JSON gerado tinha **49.966.330 bytes** (aproximadamente 47,7 MiB). A execução inteira durou 27,06 s e também incluiu as medições isoladas e criação/limpeza do corpus.

A indexação inicial inclui novamente descoberta, parsing e fingerprints; a etapa de relações inclui leitura, resolução e escrita no SQLite. A medição de serialização é local no teste, não mede a transferência ao WebView ou o custo de renderização. Uma única execução indica que persistência, construção e tamanho do snapshot merecem investigação, mas não identifica sozinha a causa de um travamento real. Repetir medições e separar essas subetapas antes de concluir qual é o maior gargalo.

Em uma execução adicional, os tamanhos JSON das coleções foram: símbolos 17.614.651 bytes, arestas 14.528.011 bytes e ocorrências 17.822.295 bytes; diagnósticos e configurações eram vazios neste corpus. Os três primeiros conjuntos respondem por praticamente todo o snapshot de 49.966.330 bytes. As ocorrências alimentam a resolução dos fluxos e o inspetor; as arestas e os símbolos alimentam múltiplas visões. Não é seguro removê-los sem substituir seus consumidores por consultas equivalentes. O próximo passo é separar projeções compactas de detalhes carregados sob demanda e comparar resultados e tamanhos com este mesmo teste.

Após separar as evidências detalhadas das ocorrências para consulta por símbolo, o snapshot serializado do mesmo corpus passou de **49.966.330 para 44.031.430 bytes**, redução de aproximadamente 11,9%. Candidatos e estados continuam no snapshot; o inspetor busca as evidências completas no SQLite. Essa comparação mede tamanho serializado, não tempo de carregamento no aplicativo nem memória, e o grafo completo ainda é transferido. É uma melhoria parcial, não a conclusão do trabalho de projeções sob demanda.

Em medições posteriores do corpus de 101 mil linhas, após outras mudanças no modelo, o snapshot compacto com evidências das arestas passou de **49.496.400 para 43.485.220 bytes** ao carregar essas evidências sob demanda por símbolo: redução de aproximadamente 12,1%. Os dois tamanhos correspondem ao mesmo corpus e à mesma estrutura de dados, em execuções individuais; o snapshot completo nessas medições tinha 55.431.300 bytes. A medição é do JSON serializado, não da memória máxima, da transferência real ou do tempo de renderização. O grafo e as ocorrências continuam sendo transferidos.

O aplicativo agora consulta a projeção compacta diretamente no SQLite, sem desserializar as evidências completas das arestas e ocorrências no carregamento inicial. Uma execução sintética registrou **2.637 ms** para ler a versão completa e **2.303 ms** para ler diretamente a compacta, com o mesmo JSON compacto de 43.485.220 bytes. A versão compacta foi lida depois da completa e pode ter se beneficiado do cache; uma execução não comprova ganho de tempo. Ainda é necessário medir memória máxima e desempenho no desktop com corpus real.

A abertura de um ambiente existente agora consulta primeiro apenas os metadados dos projetos e a revisão do índice. A tela de projetos, inventário e busca podem ser usados nessa etapa; a projeção completa só é carregada ao abrir uma visão que depende do grafo. A interface identifica os dados ainda indisponíveis e preserva a navegação enquanto carrega. Isso evita transferir o grafo para quem consulta apenas projetos ou pesquisa, mas as visões existentes ainda recebem a projeção compacta completa quando solicitadas. Falta medir o tempo de abertura e a memória no desktop, inclusive durante essa transferência posterior.

A visão inicial de entradas também consulta rotas e operações no SQLite, com busca, filtro por projeto e páginas de 40 itens. A inspeção inicial consulta o cabeçalho do método e páginas de até 50 ocorrências, com estados e evidências. Quando há um único símbolo e método candidato, é possível inspecionar o próximo método e voltar sem carregar todo o grafo; ambiguidades continuam identificadas como candidatos. Abrir o contrato completo ainda carrega a projeção completa. A listagem não comprova que todos os endpoints do código foram reconhecidos; a busca textual permanece disponível para localizar referências não extraídas. Ainda falta medir o desempenho dessa inspeção no desktop e com métodos muito grandes.

## Busca estrutural cooperativa

`node scripts/test-structural-search.mjs` verifica a busca de compatibilidade em memória com 250 classes e 20.000 métodos, incluindo endpoint no fim da lista, valor de enum, limite de resultados e cancelamento. Essa verificação confirma que a varredura cede ao laço de eventos, mas **não mede** latência nem responsividade visual no WebView. Ela continua como alternativa quando uma revisão do índice não está disponível.

No desktop, a busca de projetos, entradas, símbolos, campos e métodos consulta o SQLite em segundo plano e oferece páginas adicionais; integrações externas ainda são pesquisadas na projeção carregada. Antes da paginação, em uma execução sintética no mesmo corpus de 101 mil linhas, a consulta por `method79` levou 878 ms até os primeiros 28 resultados e a busca por uma rota ausente levou 1.776 ms. O teste ocorreu em perfil de desenvolvimento, com outras atividades em andamento, e não mede o WebView nem demonstra desempenho em um projeto real. A paginação recomeça a varredura para cada página e ainda precisa de medição. A busca não possui índice textual específico e não elimina o carregamento inicial do grafo.

## Limites dos lotes de análise Java

Na mesma máquina e corpus sintético de 101 mil linhas, uma execução antes e uma depois do processamento em lotes registraram, respectivamente, parsing de **2.094 ms** e **1.988 ms**, com 20.250 arestas e 20.000 ocorrências em ambas. São medições isoladas, sujeitas à carga da máquina; não demonstram ganho estatístico nem medem memória máxima ou arquivos grandes individuais. O orçamento padrão limita cada lote a até quatro arquivos e 64 MiB de tamanho declarado de entrada; um arquivo maior é analisado sozinho. Isso não é um limite de memória total: decodificação, árvores sintáticas, símbolos, relações e snapshots podem consumir mais. O limite ainda não é configurável pela interface.

Na implementação atual, a indexação já inclui a reconstrução transacional das relações; o benchmark também faz uma reconstrução explícita posterior. Portanto, os tempos atuais de `index_ms` e `relink_persist_ms` não devem ser somados ou comparados diretamente com a etapa de indexação anterior à mudança transacional.

## Busca por verbo e rota alternativa

Uma execução em 17/12/2026, com 101.000 linhas e os demais testes Rust concorrendo pelo mesmo hardware, encontrou a operação por `GET /benchmark/last-endpoint` em **661 ms** no SQLite. A busca estrutural por `method79` levou **1.667 ms** e a busca ampla por uma rota ausente levou **1.818 ms**. A indexação transacional levou **14.545 ms** e a leitura direta da projeção compacta, de **43.383.240 bytes** serializados, levou **2.418 ms**. São tempos do processo Rust em perfil de teste, sem transferência ou renderização no desktop.
