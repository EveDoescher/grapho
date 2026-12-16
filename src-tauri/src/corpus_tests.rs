use crate::commands::{build_snapshot, index_project_in_env, relink_environment};
use crate::gir::{EvidenceKind, ResolutionState, GIR_SCHEMA_VERSION};
use crate::storage;
use rusqlite::params;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn unique_temp_dir(prefix: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("grapho-{prefix}-{nanos}"));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn baseline_legacy_examples_preserve_cross_project_links_and_contracts() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let examples_root = manifest_dir.parent().unwrap().join("exemplos-java-legado");
    assert!(
        examples_root.is_dir(),
        "Diretório exemplos-java-legado deve existir no repositório"
    );

    let temp = unique_temp_dir("baseline-examples");
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Legado Seguros", "", "violet", "layers", 100).unwrap();

    for folder in [
        "endosso-api-web",
        "endosso-core-service",
        "mainframe-cics-connector",
    ] {
        index_project_in_env(&db, env.id, examples_root.join(folder), &[]).unwrap();
    }
    relink_environment(&db, env.id).unwrap();
    let snap = build_snapshot(&db, env.id).unwrap();

    assert_eq!(snap.schema_version, GIR_SCHEMA_VERSION);
    assert_eq!(snap.projects.len(), 3);
    assert!(snap.symbols.len() >= 18);

    // Maven dependency links between projects
    assert!(snap.project_links.iter().any(|l| l.link_kind == "MAVEN"));

    // Interface -> Implementation (`EndossoService` -> `EndossoServiceImpl`)
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "IMPLEMENTS"
            && e.source_id.ends_with("EndossoService")
            && e.target_id.ends_with("EndossoServiceImpl")
            && e.evidence_kind == EvidenceKind::ExplicitDeclaration
    }));

    // REST Resource -> Service Impl candidate call (`calcularEndossoRest` -> `processarCalculoEndosso`)
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoRestResource")
            && e.target_id.ends_with("EndossoServiceImpl")
            && e.source_method.as_deref() == Some("calcularEndossoRest")
            && e.target_method.as_deref() == Some("processarCalculoEndosso")
            && e.runtime_dependent
    }));

    // Cross-project Service -> CICS Gateway call
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.target_id.ends_with("CicsEndossoGateway")
            && e.target_method.as_deref() == Some("executarCalculoCobol")
    }));

    // Explicit THROWS edge to domain exception
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "THROWS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.target_id.ends_with("RestricaoFinanceiraException")
    }));

    std::fs::remove_dir_all(&temp).unwrap();
}

#[test]
fn gabarito_precision_and_recall_across_java_scopes_overloads_chains_and_homonyms() {
    let temp = unique_temp_dir("gabarito-java");
    let proj = temp.join("core-app");
    let src = proj.join("src/main/java");
    std::fs::create_dir_all(src.join("br/corp/app")).unwrap();
    std::fs::create_dir_all(src.join("br/corp/other1")).unwrap();
    std::fs::create_dir_all(src.join("br/corp/other2")).unwrap();
    std::fs::create_dir_all(src.join("br/corp/unimported")).unwrap();

    // Trap 1: Unimported homonym in a completely different package (must NEVER be linked!)
    std::fs::write(
        src.join("br/corp/unimported/GhostHelper.java"),
        "package br.corp.unimported;\npublic class GhostHelper { public void ping() {} }\n",
    )
    .unwrap();
    std::fs::write(
        src.join("br/corp/unimported/FieldPort.java"),
        "package br.corp.unimported;\npublic class FieldPort { public void run() {} }\n",
    )
    .unwrap();

    // Trap 2: Conflicting wildcard imports (`other1.DupService` vs `other2.DupService`) -> MultipleCandidates, NO false edge!
    std::fs::write(
        src.join("br/corp/other1/DupService.java"),
        "package br.corp.other1;\npublic class DupService { public void exec() {} }\n",
    )
    .unwrap();
    std::fs::write(
        src.join("br/corp/other2/DupService.java"),
        "package br.corp.other2;\npublic class DupService { public void exec() {} }\n",
    )
    .unwrap();

    // Real collaborators in `br.corp.app`
    std::fs::write(
        src.join("br/corp/app/AuditLogger.java"),
        r#"package br.corp.app;
        public class AuditLogger {
            public void record(String msg) {}
            public void record(String msg, int code) {}
            public void record(int numericOnly) {}
        }"#,
    )
    .unwrap();

    std::fs::write(
        src.join("br/corp/app/LocalWorker.java"),
        r#"package br.corp.app;
        public class LocalWorker {
            public LocalWorker(String mode) {}
            public void run() {}
        }"#,
    )
    .unwrap();

    std::fs::write(
        src.join("br/corp/app/StepRunner.java"),
        r#"package br.corp.app;
        public class StepRunner {
            public void finish() {}
        }"#,
    )
    .unwrap();

    std::fs::write(
        src.join("br/corp/app/StepFactory.java"),
        r#"package br.corp.app;
        public class StepFactory {
            public StepBuilder builder() { return new StepBuilder(); }
        }"#,
    )
    .unwrap();

    std::fs::write(
        src.join("br/corp/app/StepBuilder.java"),
        r#"package br.corp.app;
        public class StepBuilder {
            public StepRunner build() { return new StepRunner(); }
        }"#,
    )
    .unwrap();

    std::fs::write(
        src.join("br/corp/app/SpecialHandler.java"),
        r#"package br.corp.app;
        public class SpecialHandler {
            public void handleSpecial() {}
        }"#,
    )
    .unwrap();

    // Orchestrator exercising:
    // 1) local variable `worker` shadowing field `worker` of different type (`FieldPort`)
    // 2) overloaded `audit.record("ok")` vs `audit.record("err", 500)` vs `audit.record(42)`
    // 3) repeated calls on two distinct lines (`audit.record("step1")` and `audit.record("step2")`)
    // 4) 2-hop chained call `factory.builder().build().finish()`
    // 5) Java 16+ `instanceof SpecialHandler sh` pattern variable
    // 6) recursive call `countdown(n - 1)`
    // 7) ambiguous wildcard reference `dup.exec()` + unimported `ghost.ping()`
    std::fs::write(
        src.join("br/corp/app/Orchestrator.java"),
        r#"package br.corp.app;
        import br.corp.other1.*;
        import br.corp.other2.*;

        public class Orchestrator {
            private br.corp.unimported.FieldPort worker;
            private AuditLogger audit;
            private StepFactory factory;
            private DupService dup;
            private GhostHelper ghost;

            public void executeFlow(Object payload, int n) {
                LocalWorker worker = new LocalWorker("fast");
                worker.run();

                audit.record("step1");
                audit.record("step2");
                audit.record("err", 500);
                audit.record(42);

                factory.builder().build().finish();

                if (payload instanceof SpecialHandler sh) {
                    sh.handleSpecial();
                }

                if (n > 0) {
                    executeFlow(payload, n - 1);
                }

                dup.exec();
                ghost.ping();
            }
        }"#,
    )
    .unwrap();

    // Resilient Latin-1 (CP1252) source + partial syntax file in same project
    let latin1_bytes: &[u8] = b"package br.corp.app;\n// Coment\xE1rio legado em ISO-8859-1: opera\xE7\xE3o cr\xEDtica\npublic class LegacyEncodingBean { public void ok() {} }\n";
    std::fs::write(src.join("br/corp/app/LegacyEncodingBean.java"), latin1_bytes).unwrap();
    std::fs::write(
        src.join("br/corp/app/PartialBroken.java"),
        "package br.corp.app;\npublic class PartialBroken {\n  public void recoveredCall(AuditLogger a) { a.record(\"partial\"); }\n  public void broken( {\n",
    )
    .unwrap();

    let db = temp.join("gabarito.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Gabarito", "", "jade", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, proj.clone(), &[]).unwrap();
    relink_environment(&db, env.id).unwrap();
    let snap = build_snapshot(&db, env.id).unwrap();

    // Operational coverage checks
    assert_eq!(snap.coverage.encoding_fallbacks, 1);
    assert_eq!(snap.coverage.analyzed_partial, 1);
    assert!(snap.diagnostics.iter().any(|d| d.code == "SYNTAX_PARTIAL"));
    assert!(snap
        .symbols
        .iter()
        .any(|s| s.name == "LegacyEncodingBean" && s.parse_status == "complete"));
    assert!(snap
        .symbols
        .iter()
        .any(|s| s.name == "PartialBroken" && s.parse_status == "partial"));

    // Extract all statically resolved behavioral callable->callable pairs from `Orchestrator#executeFlow`
    let strip_prefix = |id: &str| -> String {
        id.split_once("::")
            .map(|(_, rest)| rest.to_string())
            .unwrap_or_else(|| id.to_string())
    };

    let asserted_relations: HashSet<(String, String, String)> = snap
        .edges
        .iter()
        .filter(|e| {
            strip_prefix(&e.source_id) == "br.corp.app.Orchestrator"
                && (e.edge_kind == "CALLS" || e.edge_kind == "INSTANTIATES")
        })
        .map(|e| {
            (
                e.edge_kind.clone(),
                strip_prefix(e.source_callable_id.as_deref().unwrap_or("")),
                strip_prefix(
                    e.target_callable_id
                        .as_deref()
                        .unwrap_or(&e.target_id),
                ),
            )
        })
        .collect();

    let expected_gabarito: HashSet<(String, String, String)> = [
        (
            "INSTANTIATES",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.LocalWorker#<init>(String)",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.LocalWorker#run()",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.AuditLogger#record(String)",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.AuditLogger#record(String,int)",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.AuditLogger#record(int)",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.StepFactory#builder()",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.StepBuilder#build()",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.StepRunner#finish()",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.SpecialHandler#handleSpecial()",
        ),
        (
            "CALLS",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
            "br.corp.app.Orchestrator#executeFlow(Object,int)",
        ),
    ]
    .into_iter()
    .map(|(k, s, t)| (k.to_string(), s.to_string(), t.to_string()))
    .collect();

    let true_positives = asserted_relations.intersection(&expected_gabarito).count();
    let precision = true_positives as f64 / asserted_relations.len().max(1) as f64;
    let recall = true_positives as f64 / expected_gabarito.len() as f64;

    assert_eq!(
        precision, 1.0,
        "Precisão deve ser 100% (zero falsos positivos): extraído={asserted_relations:?}"
    );
    assert_eq!(
        recall, 1.0,
        "Cobertura (recall) no gabarito Java deve ser 100%: faltando={:?}",
        expected_gabarito.difference(&asserted_relations)
    );

    // Repeated calls `audit.record("step1")` and `audit.record("step2")` must preserveoccurrence_count == 2 and 2 distinct lines!
    let audit_str_edge = snap
        .edges
        .iter()
        .find(|e| {
            e.target_callable_id
                .as_deref()
                .map(|id| id.ends_with("AuditLogger#record(String)"))
                .unwrap_or(false)
                && e.source_id.ends_with("Orchestrator")
        })
        .expect("Aresta para AuditLogger#record(String) deve existir");
    assert_eq!(audit_str_edge.occurrence_count, 2);

    let audit_str_occs: Vec<_> = snap
        .occurrences
        .iter()
        .filter(|o| {
            o.source_symbol_id.ends_with("Orchestrator")
                && o.candidate_callable_ids
                    .iter()
                    .any(|c| c.ends_with("AuditLogger#record(String)"))
        })
        .collect();
    assert_eq!(audit_str_occs.len(), 2);
    assert_ne!(audit_str_occs[0].line, audit_str_occs[1].line);

    // Verify ambiguous wildcard `dup.exec()` and unimported `ghost.ping()` were explicitly recorded in occurrences without false edges
    assert!(snap.occurrences.iter().any(|o| {
        o.target_name == "exec" && o.resolution_state == ResolutionState::MultipleCandidates
    }));
    assert!(snap.occurrences.iter().any(|o| {
        o.target_name == "ping" && o.resolution_state == ResolutionState::Unresolved
    }));

    std::fs::remove_dir_all(&temp).unwrap();
}

#[test]
fn vertical_slice_integrates_spring_xml_web_jsp_jquery_java_cics_and_cobol_copybooks() {
    let temp = unique_temp_dir("vertical-slice");
    let java_proj = temp.join("portal-endosso-web");
    let cobol_proj = temp.join("mainframe-cobol-batch");

    std::fs::create_dir_all(java_proj.join("src/main/java/br/corp/web")).unwrap();
    std::fs::create_dir_all(java_proj.join("src/main/resources")).unwrap();
    std::fs::create_dir_all(java_proj.join("src/main/webapp/WEB-INF")).unwrap();
    std::fs::create_dir_all(cobol_proj.join("cobol")).unwrap();
    std::fs::create_dir_all(cobol_proj.join("copybooks")).unwrap();

    // 1. Java REST Controller + Classic HttpServlet + Interface with 2 implementations + CICS Gateway
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/PaymentPort.java"),
        "package br.corp.web;\npublic interface PaymentPort { void settle(String id); }\n",
    )
    .unwrap();
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/PixPaymentImpl.java"),
        "package br.corp.web;\npublic class PixPaymentImpl implements PaymentPort { public void settle(String id) {} }\n",
    )
    .unwrap();
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/BoletoPaymentImpl.java"),
        "package br.corp.web;\npublic class BoletoPaymentImpl implements PaymentPort { public void settle(String id) {} }\n",
    )
    .unwrap();
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/CicsBridge.java"),
        r#"package br.corp.web;
        public class CicsBridge {
            // Conector ECIRequest / Commarea CICS
            public void callMainframe(String pgm) {}
        }"#,
    )
    .unwrap();
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/OrderController.java"),
        r#"package br.corp.web;
        import org.springframework.web.bind.annotation.*;
        @RestController
        @RequestMapping("/api/orders")
        public class OrderController {
            private PaymentPort paymentPort;
            private CicsBridge cicsBridge;

            @PostMapping("/settle")
            public void settleOrder(String id) {
                paymentPort.settle(id);
                cicsBridge.callMainframe("ENDP0042");
            }
        }"#,
    )
    .unwrap();
    std::fs::write(
        java_proj.join("src/main/java/br/corp/web/LegacyOrderServlet.java"),
        r#"package br.corp.web;
        public class LegacyOrderServlet {
            public void doPost(String req, String res) {}
        }"#,
    )
    .unwrap();

    // 2. Spring XML `<bean>` wiring `OrderController.paymentPort` -> `PixPaymentImpl`
    std::fs::write(
        java_proj.join("src/main/resources/applicationContext.xml"),
        r#"<?xml version="1.0" encoding="UTF-8"?>
        <beans>
            <bean id="pixBean" class="br.corp.web.PixPaymentImpl"/>
            <bean id="boletoBean" class="br.corp.web.BoletoPaymentImpl"/>
            <bean id="orderController" class="br.corp.web.OrderController">
                <property name="paymentPort" ref="pixBean"/>
            </bean>
        </beans>"#,
    )
    .unwrap();

    // 3. `web.xml` mapping `LegacyOrderServlet` to `/legacy/orders`
    std::fs::write(
        java_proj.join("src/main/webapp/WEB-INF/web.xml"),
        r#"<?xml version="1.0" encoding="UTF-8"?>
        <web-app>
            <servlet>
                <servlet-name>LegacyOrder</servlet-name>
                <servlet-class>br.corp.web.LegacyOrderServlet</servlet-class>
            </servlet>
            <servlet-mapping>
                <servlet-name>LegacyOrder</servlet-name>
                <url-pattern>/legacy/orders</url-pattern>
            </servlet-mapping>
        </web-app>"#,
    )
    .unwrap();

    // 4. JSP page making jQuery `$.ajax` and `$.post` requests to both endpoints
    std::fs::write(
        java_proj.join("src/main/webapp/orders.jsp"),
        r#"<html><script>
            $.ajax({
                url: "${pageContext.request.contextPath}/api/orders/settle",
                type: "POST"
            });
            $.post("/legacy/orders", { id: 123 });
        </script></html>"#,
    )
    .unwrap();

    // 5. COBOL Mainframe program `ENDP0042.cbl`, subprogram `SUBTAX.cbl`, and copybook `ENDOCPY.cpy`
    std::fs::write(
        cobol_proj.join("copybooks/ENDOCPY.cpy"),
        "000100 01  LK-ENDOSSO-AREA.\n000200     05 LK-APOLICE       PIC X(16).\n000300     05 LK-VALOR         PIC 9(09)V99.\n",
    )
    .unwrap();
    std::fs::write(
        cobol_proj.join("cobol/ENDP0042.cbl"),
        concat!(
            "000100 IDENTIFICATION DIVISION.\n",
            "000200 PROGRAM-ID. ENDP0042.\n",
            "000300 DATA DIVISION.\n",
            "000400 WORKING-STORAGE SECTION.\n",
            "000500 01  WS-DYN-PGM          PIC X(08) VALUE 'DYN01'.\n",
            "000600 COPY ENDOCPY.\n",
            "000700 COPY FALTACPY.\n",
            "000800 PROCEDURE DIVISION.\n",
            "000900 0000-MAIN.\n",
            "001000     PERFORM 1000-CALCULAR.\n",
            "001100     CALL 'SUBTAX' USING LK-ENDOSSO-AREA.\n",
            "001200     CALL WS-DYN-PGM USING LK-ENDOSSO-AREA.\n",
            "001300     GOBACK.\n",
            "001400 1000-CALCULAR.\n",
            "001500     EXEC SQL\n",
            "001600       SELECT VL_PREMIO FROM TB_ENDOSSO_COBOL WHERE NR_APOL = :LK-APOLICE\n",
            "001700     END-EXEC.\n",
        ),
    )
    .unwrap();
    std::fs::write(
        cobol_proj.join("cobol/SUBTAX.cbl"),
        concat!(
            "000100 IDENTIFICATION DIVISION.\n",
            "000200 PROGRAM-ID. SUBTAX.\n",
            "000300 PROCEDURE DIVISION.\n",
            "000400 0000-ENTRY.\n",
            "000500     GOBACK.\n",
        ),
    )
    .unwrap();

    let db = temp.join("slice.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Vertical Slice", "", "orange", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, java_proj, &[]).unwrap();
    index_project_in_env(&db, env.id, cobol_proj, &[]).unwrap();
    relink_environment(&db, env.id).unwrap();
    let snap = build_snapshot(&db, env.id).unwrap();

    // A) JSP jQuery AJAX -> Spring @PostMapping("/api/orders/settle") AND web.xml LegacyOrderServlet
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "WEB_REQUESTS"
            && e.source_id.contains("orders.jsp")
            && e.target_id.ends_with("OrderController")
            && e.target_method.as_deref() == Some("settleOrder")
    }));
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "WEB_REQUESTS"
            && e.source_id.contains("orders.jsp")
            && e.target_id.ends_with("LegacyOrderServlet")
            && e.target_method.as_deref() == Some("doPost")
    }));

    // B) Spring XML `<bean>` disambiguates `paymentPort.settle(id)` to ONLY `PixPaymentImpl` (NOT `BoletoPaymentImpl`)!
    let payment_calls: Vec<_> = snap
        .edges
        .iter()
        .filter(|e| {
            e.edge_kind == "CALLS"
                && e.source_id.ends_with("OrderController")
                && e.target_method.as_deref() == Some("settle")
        })
        .collect();
    assert_eq!(payment_calls.len(), 1);
    assert!(payment_calls[0].target_id.ends_with("PixPaymentImpl"));
    assert_eq!(
        payment_calls[0].evidence_kind,
        EvidenceKind::ConfigurationBinding
    );

    // C) Java `cicsBridge.callMainframe("ENDP0042")` links across projects to COBOL `ENDP0042`!
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CICS_LINKS"
            && e.source_id.ends_with("CicsBridge")
            && e.target_id.ends_with("cobol::program::ENDP0042")
    }));

    // D) COBOL `COPY ENDOCPY` resolved + `COPY FALTACPY` missing copybook diagnostic
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "INCLUDES_COPYBOOK"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.target_id.ends_with("cobol::copybook::ENDOCPY")
    }));
    assert_eq!(snap.coverage.missing_copybooks, 1);
    assert!(snap
        .diagnostics
        .iter()
        .any(|d| d.code == "MISSING_COPYBOOK" && d.message.contains("FALTACPY")));

    // E) COBOL intra-program `PERFORM 1000-CALCULAR`, static `CALL 'SUBTAX'`, dynamic `CALL WS-DYN-PGM`, and `EXEC SQL` DB table
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.source_method.as_deref() == Some("0000-MAIN")
            && e.target_method.as_deref() == Some("1000-CALCULAR")
    }));
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.target_id.ends_with("cobol::program::SUBTAX")
    }));
    assert!(snap.occurrences.iter().any(|o| {
        o.target_name == "WS-DYN-PGM"
            && o.resolution_state == ResolutionState::Unresolved
            && o.evidences.iter().any(|ev| ev.runtime_dependent)
    }));
    assert!(snap
        .boundaries
        .iter()
        .any(|b| b.boundary_kind == "DB" && b.name == "TB_ENDOSSO_COBOL"));

    std::fs::remove_dir_all(&temp).unwrap();
}

#[test]
fn sqlite_v1_to_v2_migration_preserves_environments_and_cascades_deletions() {
    let temp = unique_temp_dir("sqlite-migration");
    let db = temp.join("legacy_v1.db");

    // 1. Seed a genuine v1 SQLite database before running `initialize_database`
    {
        let conn = storage::open_connection(&db).unwrap();
        conn.execute_batch(
            "
            CREATE TABLE environments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT 'violet',
                icon TEXT NOT NULL DEFAULT 'layers',
                updated_at_ms INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                environment_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                root_path TEXT NOT NULL,
                primary_language TEXT NOT NULL DEFAULT 'java',
                language_version TEXT,
                build_system TEXT,
                technologies_json TEXT NOT NULL DEFAULT '[]',
                group_id TEXT,
                artifact_id TEXT,
                dependencies_json TEXT NOT NULL DEFAULT '[]',
                java_files_count INTEGER NOT NULL DEFAULT 0,
                xml_files_count INTEGER NOT NULL DEFAULT 0,
                wsdl_files_count INTEGER NOT NULL DEFAULT 0,
                classes_count INTEGER NOT NULL DEFAULT 0,
                methods_count INTEGER NOT NULL DEFAULT 0,
                entrypoints_count INTEGER NOT NULL DEFAULT 0,
                last_indexed_ms INTEGER NOT NULL DEFAULT 0,
                scan_duration_ms INTEGER NOT NULL DEFAULT 0,
                input_fingerprint TEXT,
                UNIQUE(environment_id, root_path),
                FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
            );
            CREATE TABLE symbols (
                id TEXT PRIMARY KEY,
                environment_id INTEGER NOT NULL,
                project_id INTEGER NOT NULL,
                package_name TEXT NOT NULL,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                stereotype TEXT NOT NULL,
                superclass TEXT,
                implements_json TEXT NOT NULL DEFAULT '[]',
                imports_json TEXT NOT NULL DEFAULT '[]',
                file_path TEXT NOT NULL,
                start_line INTEGER NOT NULL,
                end_line INTEGER NOT NULL,
                fields_json TEXT NOT NULL DEFAULT '[]',
                methods_json TEXT NOT NULL DEFAULT '[]',
                FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
            );
            CREATE TABLE edges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                environment_id INTEGER NOT NULL,
                source_id TEXT NOT NULL,
                target_id TEXT NOT NULL,
                source_method TEXT,
                target_method TEXT,
                edge_kind TEXT NOT NULL,
                label TEXT,
                FOREIGN KEY(environment_id) REFERENCES environments(id) ON DELETE CASCADE
            );
            ",
        )
        .unwrap();

        conn.execute(
            "INSERT INTO environments (name, description, color, icon, updated_at_ms)
             VALUES ('Ambiente Corporativo V1', 'Criado antes da migracao', 'sky', 'layers', 12345)",
            [],
        )
        .unwrap();
        let env_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO projects (environment_id, name, root_path, classes_count, input_fingerprint)
             VALUES (?1, 'projeto-legado-v1', 'C:/repos/legado', 5, 'legacy-v1-fp')",
            params![env_id],
        )
        .unwrap();
    }

    // 2. Run v2 migration
    storage::initialize_database(&db).unwrap();

    // 3. Verify environment & project survived intact and stale v1 fingerprint was invalidated cleanly
    let envs = storage::list_environments(&db).unwrap();
    assert_eq!(envs.len(), 1);
    assert_eq!(envs[0].name, "Ambiente Corporativo V1");

    let projs = storage::list_projects_for_env(&db, envs[0].id).unwrap();
    assert_eq!(projs.len(), 1);
    assert_eq!(projs[0].name, "projeto-legado-v1");
    assert_eq!(storage::project_fingerprint(&db, projs[0].id).unwrap(), None);

    let meta = storage::read_schema_meta(&db).unwrap();
    assert!(meta
        .iter()
        .any(|(k, v)| k == "schema_version" && v == &GIR_SCHEMA_VERSION.to_string()));

    // 4. Index a real v2 project into the migrated environment, then verify delete_project & delete_environment leave zero orphan rows
    let proj_dir = temp.join("real-proj");
    std::fs::create_dir_all(&proj_dir).unwrap();
    std::fs::write(
        proj_dir.join("Sample.java"),
        "package demo; public class Sample { public void a() { b(); } public void b() {} }",
    )
    .unwrap();
    std::fs::write(
        proj_dir.join("beans.xml"),
        "<beans><bean id=\"s\" class=\"demo.Sample\"/></beans>",
    )
    .unwrap();

    let indexed = index_project_in_env(&db, envs[0].id, proj_dir, &[]).unwrap();
    relink_environment(&db, envs[0].id).unwrap();

    assert!(!storage::query_occurrences_for_env(&db, envs[0].id)
        .unwrap()
        .is_empty());
    assert!(!storage::query_config_beans_for_env(&db, envs[0].id)
        .unwrap()
        .is_empty());

    // Delete project and verify symbols, occurrences, inventory, diagnostics, and beans for that project are gone
    storage::delete_project(&db, indexed.id).unwrap();
    let conn = storage::open_connection(&db).unwrap();
    for table in [
        "symbols",
        "relation_occurrences",
        "project_diagnostics",
        "file_inventory",
        "config_beans",
    ] {
        let count: i64 = conn
            .query_row(
                &format!("SELECT COUNT(*) FROM {table} WHERE project_id = ?1"),
                params![indexed.id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0, "Tabela {table} não deve reter órfãos após delete_project");
    }
    drop(conn);

    // Delete environment and verify zero rows remain
    storage::delete_environment(&db, envs[0].id).unwrap();
    assert!(storage::list_environments(&db).unwrap().is_empty());

    let _ = Path::new(&db);
    std::fs::remove_dir_all(&temp).unwrap();
}

#[test]
fn complex_legacy_teste_workspace_untangles_jsp_servlet_spring_xml_chains_and_cobol_cics() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let teste_root = manifest_dir.parent().unwrap().join("teste");
    if !teste_root.is_dir() {
        return;
    }

    let temp = unique_temp_dir("teste-showcase");
    let db = temp.join("teste.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Teste Legado + COBOL", "", "orange", "layers", 1)
        .unwrap();

    for folder in [
        "endosso-api-web",
        "endosso-core-service",
        "mainframe-cics-connector",
        "mainframe-cobol-endosso",
    ] {
        index_project_in_env(&db, env.id, teste_root.join(folder), &[]).unwrap();
    }
    relink_environment(&db, env.id).unwrap();
    let snap = build_snapshot(&db, env.id).unwrap();

    assert_eq!(snap.projects.len(), 4);
    assert_eq!(
        snap.coverage.analyzed_partial, 0,
        "Todos os arquivos de teste/ devem ter sintaxe válida completa: {:?}",
        snap.diagnostics
    );

    // 1. JSP jQuery -> REST + web.xml Servlets
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "WEB_REQUESTS"
            && e.source_id.contains("painelOperacionalEndosso.jsp")
            && e.target_id.ends_with("EndossoRestResource")
    }));
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "WEB_REQUESTS"
            && e.source_id.contains("painelOperacionalEndosso.jsp")
            && e.target_id.ends_with("EndossoLegadoActionServlet")
    }));

    // 2. Spring XML bean disambiguates RegraTarifacaoStrategy -> RegraTarifacaoSusep2018AtivaImpl (ignoring Deprecated 2009!)
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.target_id.ends_with("RegraTarifacaoSusep2018AtivaImpl")
            && e.evidence_kind == EvidenceKind::ConfigurationBinding
    }));
    assert!(!snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.target_id.ends_with("RegraTarifacaoLegado2009DeprecatedImpl")
    }));

    // 3. Shadowed local variable `validador` inside `processarEndossoComAlcadaEspecial` resolves to `ValidadorAlcadaGerencialBO`
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.source_method.as_deref() == Some("processarEndossoComAlcadaEspecial")
            && e.target_id.ends_with("ValidadorAlcadaGerencialBO")
            && e.target_method.as_deref() == Some("checarLimiteSubscricao")
    }));

    // 4. 3-hop Chained Factory -> SessionBuilder -> RoteadorCanalCicsAdapter -> CicsEndossoGateway -> COBOL ENDP0042 / ENDPRISC / ENDP0099
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("EndossoServiceImpl")
            && e.target_id.ends_with("RoteadorCanalCicsAdapter")
            && e.target_method.as_deref() == Some("despacharCalculoSincrono")
    }));
    for pgm in ["ENDP0042", "ENDPRISC", "ENDP0099"] {
        assert!(
            snap.edges.iter().any(|e| {
                e.edge_kind == "CICS_LINKS"
                    && e.source_id.ends_with("CicsEndossoGateway")
                    && e.target_id.ends_with(&format!("cobol::program::{pgm}"))
            }),
            "Java CicsEndossoGateway deve conectar ao programa COBOL {pgm}"
        );
    }

    // 5. COBOL ENDP0042 -> EXEC CICS LINK ENDPRISC + CALL 'ENDPTAXA' + COPY ENDOCPY1/SUSEPTAB
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CICS_LINKS"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.target_id.ends_with("cobol::program::ENDPRISC")
    }));
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "CALLS"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.target_id.ends_with("cobol::program::ENDPTAXA")
    }));
    assert!(snap.edges.iter().any(|e| {
        e.edge_kind == "INCLUDES_COPYBOOK"
            && e.source_id.ends_with("cobol::program::ENDP0042")
            && e.target_id.ends_with("cobol::copybook::ENDOCPY1")
    }));

    std::fs::remove_dir_all(&temp).unwrap();
}
