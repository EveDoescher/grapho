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
fn project_links_require_matching_maven_group_and_do_not_claim_missing_libraries() {
    let temp = unique_temp_dir("dependency-coordinates");
    let app = temp.join("app");
    let library = temp.join("library");
    std::fs::create_dir_all(&app).unwrap();
    std::fs::create_dir_all(&library).unwrap();
    std::fs::write(library.join("pom.xml"), "<project><groupId>company.b</groupId><artifactId>shared</artifactId><version>1</version></project>").unwrap();
    std::fs::write(library.join("Worker.java"), "package library; public class Worker { public void run() {} } class Base {} interface Port {}").unwrap();
    std::fs::write(app.join("Caller.java"), "package app; import library.Worker; import library.Base; import library.Port; class Caller extends Base implements Port { Worker worker; void work() { worker.run(); } }").unwrap();
    let pom = |group: &str| format!("<project><groupId>company.app</groupId><artifactId>application</artifactId><version>1</version><dependencies><dependency><groupId>{group}</groupId><artifactId>shared</artifactId><version>1</version></dependency></dependencies></project>");
    std::fs::write(app.join("pom.xml"), pom("company.a")).unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Projetos", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, library.clone(), &[]).unwrap();
    index_project_in_env(&db, env.id, app.clone(), &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let caller = snapshot.symbols.iter().find(|s| s.name == "Caller").unwrap();
    assert!(!snapshot.edges.iter().any(|e| e.source_id == caller.id && e.target_id.ends_with("library.Worker")));
    assert!(!snapshot.project_links.iter().any(|link| link.link_kind == "MAVEN"));
    let app_project = snapshot.projects.iter().find(|p| p.artifact_id.as_deref() == Some("application")).unwrap();
    assert_eq!(app_project.coverage.missing_dependencies, None);
    assert_eq!(app_project.coverage.dependencies_without_workspace_match, 1);
    assert!(snapshot.occurrences.iter().any(|o| o.source_symbol_id == caller.id && o.target_name == "run" && o.resolution_state != ResolutionState::ResolvedStatically));

    // Older indexes used this field for unmatched projects, not verified missing libraries.
    let conn = storage::open_connection(&db).unwrap();
    conn.execute("UPDATE projects SET coverage_json = json_set(coverage_json, '$.missingDependencies', 7, '$.dependenciesWithoutWorkspaceMatch', 0) WHERE id = ?1", params![app_project.id]).unwrap();
    drop(conn);
    let migrated = storage::list_projects_for_env(&db, env.id).unwrap();
    let migrated_app = migrated.iter().find(|p| p.id == app_project.id).unwrap();
    assert_eq!(migrated_app.coverage.missing_dependencies, None);
    assert_eq!(migrated_app.coverage.dependencies_without_workspace_match, 7);

    std::fs::write(app.join("pom.xml"), pom("company.b")).unwrap();
    index_project_in_env(&db, env.id, app.clone(), &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let caller = snapshot.symbols.iter().find(|s| s.name == "Caller").unwrap();
    assert!(snapshot.edges.iter().any(|e| e.source_id == caller.id && e.target_id.ends_with("library.Worker") && e.target_method.as_deref() == Some("run")));
    assert!(snapshot.project_links.iter().any(|link| link.link_kind == "MAVEN"));
    let architecture = serde_json::to_value(crate::commands::architecture_at_revision(&db, env.id, snapshot.index_revision, None).unwrap()).unwrap();
    assert!(architecture["declaredLinks"].as_array().unwrap().iter().any(|link| link["linkKind"] == "MAVEN"));
    assert!(architecture["staticConnections"].as_array().unwrap().iter().any(|link| link["kind"] == "CALLS" && link["count"].as_u64().unwrap() > 0));
    assert!(crate::commands::architecture_at_revision(&db, env.id, snapshot.index_revision - 1, None).is_err());
    let app_project = snapshot.projects.iter().find(|p| p.artifact_id.as_deref() == Some("application")).unwrap();
    assert_eq!(app_project.coverage.dependencies_without_workspace_match, 0);
    assert_eq!(app_project.coverage.missing_dependencies, None);

    let range_pom = pom("company.b").replace("<artifactId>shared</artifactId><version>1</version>", "<artifactId>shared</artifactId><version>[1,3)</version>");
    std::fs::write(app.join("pom.xml"), range_pom).unwrap();
    index_project_in_env(&db, env.id, app.clone(), &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let caller = snapshot.symbols.iter().find(|s| s.name == "Caller").unwrap();
    for (kind, name) in [("CALLS", "run"), ("EXTENDS", "Base"), ("IMPLEMENTS", "Port")] {
        let occurrence = snapshot.occurrences.iter().find(|o| o.source_symbol_id == caller.id && o.relation_kind == kind && o.target_name == name).unwrap();
        assert_eq!(occurrence.resolution_state, ResolutionState::Unresolved);
        assert_eq!(occurrence.candidate_symbol_ids.len(), 1);
        assert!(occurrence.evidences.iter().any(|e| e.rule == "dependency_version_unverified"));
    }
    assert!(!snapshot.edges.iter().any(|e| e.source_id == caller.id && (e.target_id.ends_with("library.Worker") || e.target_id.ends_with("library.Base"))));
    assert!(snapshot.project_links.iter().any(|link| link.link_kind == "MAVEN_CANDIDATE"));
    assert!(!snapshot.project_links.iter().any(|link| link.link_kind == "MAVEN"));

    std::fs::write(app.join("pom.xml"), pom("company.b")).unwrap();
    index_project_in_env(&db, env.id, app, &[]).unwrap();

    std::fs::write(library.join("pom.xml"), "<project><groupId>company.b</groupId><artifactId>shared</artifactId><version>2</version></project>").unwrap();
    index_project_in_env(&db, env.id, library, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let caller = snapshot.symbols.iter().find(|s| s.name == "Caller").unwrap();
    assert!(!snapshot.edges.iter().any(|e| e.source_id == caller.id && e.target_id.ends_with("library.Worker")), "Versões literais divergentes não devem ser vinculadas");
    assert!(!snapshot.project_links.iter().any(|link| link.link_kind == "MAVEN"));
    let app_project = snapshot.projects.iter().find(|p| p.artifact_id.as_deref() == Some("application")).unwrap();
    assert_eq!(app_project.coverage.dependencies_without_workspace_match, 1);
    let lib_project = snapshot.projects.iter().find(|p| p.artifact_id.as_deref() == Some("shared")).unwrap();
    assert_eq!(lib_project.artifact_version.as_deref(), Some("2"));
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn project_inventory_is_paginated_filtered_and_scoped_to_environment() {
    let temp = unique_temp_dir("inventory-pages");
    let project = temp.join("project");
    std::fs::create_dir_all(project.join("ignored")).unwrap();
    for n in 0..6 {
        std::fs::write(project.join(format!("Class{n}.java")), format!("class Class{n} {{}} ")).unwrap();
    }
    std::fs::write(project.join("broken.xml"), "<beans>").unwrap();
    std::fs::write(project.join("library.jar"), b"archive").unwrap();
    std::fs::write(project.join("ignored/Hidden.java"), "class Hidden {}").unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Origem", "", "sky", "layers", 1).unwrap();
    let other_env = storage::create_environment(&db, "Outro", "", "sky", "layers", 2).unwrap();
    let indexed = index_project_in_env(&db, env.id, project, &["ignored".into()]).unwrap();
    let (first, more) = storage::query_project_inventory_page(&db, env.id, indexed.id, Some("complete"), 0, 2).unwrap();
    let (second, more_second) = storage::query_project_inventory_page(&db, env.id, indexed.id, Some("complete"), 2, 2).unwrap();
    assert!(more && more_second);
    assert_eq!(first.len(), 2);
    assert!(first.iter().all(|entry| entry.status == "complete"));
    assert!(first.iter().all(|a| second.iter().all(|b| a.file_path != b.file_path)));
    let (partial, _) = storage::query_project_inventory_page(&db, env.id, indexed.id, Some("partial"), 0, 20).unwrap();
    assert_eq!(partial.len(), 1);
    assert!(partial[0].relative_path.ends_with("broken.xml") && partial[0].reason.is_some());
    let revision = build_snapshot(&db, env.id).unwrap().index_revision;
    let inventory = crate::commands::inventory_at_revision(&db, env.id, indexed.id, revision, Some("partial"), 0, 20).unwrap();
    let inventory = serde_json::to_value(inventory).unwrap();
    assert!(inventory["diagnostics"].as_array().unwrap().iter().any(|d| d["filePath"].as_str().unwrap().ends_with("broken.xml")));
    let conn = storage::open_connection(&db).unwrap();
    for _ in 0..6 {
        conn.execute("INSERT INTO project_diagnostics (environment_id,project_id,severity,code,file_path,line,column_num,message) VALUES (?1,?2,'warning','EXTRA',?3,1,1,'extra')", rusqlite::params![env.id, indexed.id, partial[0].file_path]).unwrap();
    }
    let inventory = crate::commands::inventory_at_revision(&db, env.id, indexed.id, revision, Some("partial"), 0, 20).unwrap();
    let inventory = serde_json::to_value(inventory).unwrap();
    assert_eq!(inventory["diagnostics"].as_array().unwrap().len(), 5);
    assert_eq!(inventory["diagnosticsTruncated"], true);
    let (rest, _) = storage::query_file_diagnostics_on(&conn, env.id, indexed.id, &partial[0].file_path, 5, 50).unwrap();
    assert!(!rest.is_empty());
    assert!(storage::query_file_diagnostics_on(&conn, other_env.id, indexed.id, &partial[0].file_path, 0, 50).unwrap().0.is_empty());
    drop(conn);
    let (excluded, _) = storage::query_project_inventory_page(&db, env.id, indexed.id, Some("excluded"), 0, 20).unwrap();
    assert!(excluded.iter().any(|entry| entry.relative_path == "ignored" && entry.reason.is_some()));
    let (metadata, _) = storage::query_project_inventory_page(&db, env.id, indexed.id, Some("metadata_only"), 0, 20).unwrap();
    assert_eq!(metadata.len(), 1);
    let (foreign, _) = storage::query_project_inventory_page(&db, other_env.id, indexed.id, None, 0, 50).unwrap();
    assert!(foreign.is_empty());
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn multiple_http_verbs_are_preserved_and_unknown_verbs_are_candidates() {
    let temp = unique_temp_dir("multiple-http-verbs");
    let project = temp.join("project");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("Controller.java"), r#"
        @RestController class Controller {
            @RequestMapping(path="/items", method={RequestMethod.GET, org.springframework.web.bind.annotation.RequestMethod.POST}) void items() {}
            @RequestMapping(path="/unknown", method=OTHER) void unknown() {}
            @javax.ws.rs.DELETE @Path("/legacy") void legacy() {}
        }
    "#).unwrap();
    std::fs::write(project.join("page.js"), r#"
        $.ajax({ url: "/items", type: "GET" });
        $.ajax({ url: "/items", type: "POST" });
        $.ajax({ url: "/items", type: "DELETE" });
        $.ajax({ url: "/unknown", type: "GET" });
        $.ajax({ url: "/legacy", type: "DELETE" });
    "#).unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Verbos", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let controller = snapshot.symbols.iter().find(|s| s.name == "Controller").unwrap();
    let items = controller.methods.iter().find(|m| m.name == "items").unwrap();
    assert_eq!(items.http_methods, vec!["GET", "POST"]);
    assert_eq!(controller.methods.iter().find(|m| m.name == "legacy").unwrap().http_methods, vec!["DELETE"]);
    let found: Vec<_> = snapshot.occurrences.iter().filter(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/items").collect();
    assert_eq!(found.len(), 3);
    assert_eq!(found.iter().filter(|o| o.resolution_state == ResolutionState::ResolvedStatically).count(), 2);
    assert_eq!(found.iter().filter(|o| o.resolution_state == ResolutionState::Unresolved).count(), 1);
    let unknown = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/unknown").unwrap();
    assert_eq!(unknown.resolution_state, ResolutionState::Unresolved);
    assert_eq!(unknown.candidate_callable_ids.len(), 1);
    assert!(!snapshot.edges.iter().any(|e| e.edge_kind == "WEB_REQUESTS" && e.target_method.as_deref() == Some("unknown")));
    let legacy = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/legacy").unwrap();
    assert_eq!(legacy.resolution_state, ResolutionState::ResolvedStatically);
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn multiple_java_route_alternatives_survive_index_and_linking() {
    let temp = unique_temp_dir("multiple-routes");
    let project = temp.join("project");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("Controller.java"), r#"
        @RestController @RequestMapping({"/api", "/v2"}) class Controller {
            @GetMapping(path = {"/one", "/two", UNKNOWN}) void handle() {}
        }
    "#).unwrap();
    std::fs::write(project.join("page.js"), r#"$.ajax({ url: "/api/two", type: "GET" });
        $.ajax({ url: "/v2/other", type: "GET" });"#).unwrap();
    std::fs::write(project.join("Pagamento.java"), "enum Pagamento { PIX, CARTAO }").unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Rotas", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let method = snapshot.symbols.iter().find(|s| s.name == "Controller").unwrap().methods.iter().find(|m| m.name == "handle").unwrap();
    assert_eq!(method.route_paths, vec!["/api/one", "/api/two", "/api/{caminho não resolvido}", "/v2/one", "/v2/two", "/v2/{caminho não resolvido}"]);
    assert_eq!(method.route_path.as_deref(), Some("/api/one"));
    let conn = storage::open_connection(&db).unwrap();
    let page = crate::structural_search::search(&conn, env.id, "/v2/two", 10, || false).unwrap();
    let page = serde_json::to_value(page).unwrap();
    assert_eq!(page["items"][0]["category"], "Entrada");
    assert_eq!(page["items"][0]["methodName"], method.id);
    assert!(page["items"][0].get("projectId").is_none(), "Endpoint navigation must use symbolId rather than a null projectId");
    assert!(page["items"][0]["title"].as_str().unwrap().contains("/v2/two"));
    let combined = serde_json::to_value(crate::structural_search::search(&conn, env.id, "GET /v2/two", 10, || false).unwrap()).unwrap();
    assert_eq!(combined["items"][0]["methodName"], method.id);
    assert!(crate::structural_search::search(&conn, env.id, "POST /v2/two", 10, || false).unwrap().items.is_empty());
    let enum_page = serde_json::to_value(crate::structural_search::search(&conn, env.id, "pix", 10, || false).unwrap()).unwrap();
    assert_eq!(enum_page["items"][0]["category"], "Valor de enum");
    assert_eq!(enum_page["items"][0]["title"], "Pagamento.PIX");
    let project_id = snapshot.projects[0].id;
    let entries = serde_json::to_value(crate::structural_search::search_filtered_page(&conn, env.id, "", 0, 10, Some("Entrada"), Some(project_id), || false).unwrap()).unwrap();
    assert_eq!(entries["items"].as_array().unwrap().len(), 1);
    assert_eq!(entries["items"][0]["category"], "Entrada");
    let wrong_project = crate::structural_search::search_filtered_page(&conn, env.id, "", 0, 10, Some("Entrada"), Some(project_id + 1000), || false).unwrap();
    assert!(wrong_project.items.is_empty());
    let method_page = crate::structural_search::search(&conn, env.id, "handle", 1, || false).unwrap();
    assert!(method_page.has_more);
    let next_page = crate::structural_search::search_page(&conn, env.id, "handle", 1, 1, || false).unwrap();
    let first = serde_json::to_value(method_page).unwrap();
    let next = serde_json::to_value(next_page).unwrap();
    assert_ne!(first["items"][0]["id"], next["items"][0]["id"]);
    assert_eq!(next["items"][0]["category"], "Metodo");
    assert_eq!(next["hasMore"], false);
    let cancelled = crate::structural_search::search(&conn, env.id, "controller", 10, || true).unwrap();
    assert!(cancelled.cancelled);
    assert!(crate::structural_search::search(&conn, env.id + 1, "/v2/two", 10, || false).unwrap().items.is_empty());
    drop(conn);
    let known = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/api/two").unwrap();
    assert_eq!(known.resolution_state, ResolutionState::ResolvedStatically);
    assert_eq!(known.candidate_callable_ids.len(), 1);
    let unknown = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/v2/other").unwrap();
    assert_eq!(unknown.resolution_state, ResolutionState::Unresolved);
    assert_eq!(unknown.candidate_callable_ids, vec![method.id.clone()]);
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn java_callers_with_logger_like_names_keep_their_occurrences() {
    let root = unique_temp_dir("java-receiver-names");
    std::fs::write(root.join("Job.java"), r#"
        class Audit { void publish() {} }
        class Job {
            void run(Audit logger) {
                logger.publish();
                logger.publish();
            }
        }
    "#).unwrap();
    let database = root.join("workspace.db");
    storage::initialize_database(&database).unwrap();
    let env = storage::create_environment(&database, "Auditoria", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&database, env.id, root.clone(), &[]).unwrap();
    let snapshot = build_snapshot(&database, env.id).unwrap();
    let audit = snapshot.symbols.iter().find(|symbol| symbol.name == "Audit").unwrap();
    let published_calls: Vec<_> = snapshot.occurrences.iter()
        .filter(|occurrence| occurrence.relation_kind == "CALLS" && occurrence.candidate_callable_ids.contains(&audit.methods[0].id))
        .collect();
    assert_eq!(published_calls.len(), 2);
    assert!(published_calls.iter().all(|call| call.resolution_state == ResolutionState::ResolvedStatically));
    assert_ne!(published_calls[0].line, published_calls[1].line);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn duplicate_java_types_across_modules_are_preserved_as_ambiguous() {
    let temp = unique_temp_dir("duplicate-java");
    let project = temp.join("project");
    for module in ["module-a", "module-b"] {
        let folder = project.join(module).join("src");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("Target.java"), "package corp; public class Target { public void run() {} class Nested {} }").unwrap();
    }
    std::fs::write(project.join("module-a/src/Caller.java"), "package corp; class Caller { Target target; void call() { target.run(); } }").unwrap();
    std::fs::write(project.join("module-a/src/Broken.java"), "package corp; class Broken {} class Broken {}").unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Duplicados", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let types: Vec<_> = snapshot.symbols.iter().filter(|s| s.qualified_name == "corp.Target").collect();
    assert_eq!(types.len(), 2);
    assert_ne!(types[0].id, types[1].id);
    assert_ne!(types[0].methods[0].id, types[1].methods[0].id);
    assert_eq!(snapshot.symbols.iter().filter(|s| s.qualified_name == "corp.Target.Nested").count(), 2);
    assert_eq!(snapshot.symbols.iter().filter(|s| s.qualified_name == "corp.Broken").count(), 2);
    assert!(snapshot.diagnostics.iter().filter(|d| d.code == "DUPLICATE_QUALIFIED_TYPE" && d.message.contains("corp.Target")).count() >= 2);
    let call = snapshot.occurrences.iter().find(|o| o.source_symbol_id.ends_with("corp.Caller") && o.target_name == "run").unwrap();
    assert_eq!(call.resolution_state, ResolutionState::MultipleCandidates);
    assert!(!snapshot.edges.iter().any(|e| e.source_id.ends_with("corp.Caller") && e.target_method.as_deref() == Some("run") && e.resolution_state == ResolutionState::ResolvedStatically));
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn unknown_endpoint_routes_remain_candidates_without_false_web_edges() {
    let temp = unique_temp_dir("partial-route");
    let project = temp.join("project");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("Controller.java"), r#"
        @RestController @RequestMapping("/api") class Controller {
            @GetMapping(path = UNKNOWN) void uncertain() {}
            @GetMapping(path = "/orders") void known() {}
        }
    "#).unwrap();
    std::fs::write(project.join("page.js"), r#"$.ajax({ url: "/api/orders", type: "GET" });
        $.ajax({ url: "/api/customers", type: "GET" });"#).unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Test", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let controller = snapshot.symbols.iter().find(|s| s.name == "Controller").unwrap();
    let uncertain = controller.methods.iter().find(|m| m.name == "uncertain").unwrap();
    assert!(!snapshot.edges.iter().any(|e| e.edge_kind == "WEB_REQUESTS" && e.target_method.as_deref() == Some("uncertain")));
    let orders = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/api/orders").unwrap();
    assert_eq!(orders.resolution_state, ResolutionState::MultipleCandidates);
    assert!(orders.candidate_callable_ids.contains(&uncertain.id));
    let customers = snapshot.occurrences.iter().find(|o| o.relation_kind == "WEB_REQUESTS" && o.target_name == "/api/customers").unwrap();
    assert_eq!(customers.resolution_state, ResolutionState::Unresolved);
    assert!(customers.candidate_callable_ids.contains(&uncertain.id));
    assert!(customers.evidences.iter().any(|e| e.limitation.as_deref().unwrap_or("").contains("parcialmente")));
    std::fs::remove_dir_all(temp).unwrap();
}

#[test]
fn duplicate_cobol_names_are_preserved_and_copy_ambiguity_is_not_a_link() {
    let temp = unique_temp_dir("duplicate-cobol");
    let project = temp.join("project");
    for dir in ["one", "two"] {
        std::fs::create_dir_all(project.join(dir)).unwrap();
        std::fs::write(project.join(dir).join("SHARED.cpy"),
            format!("       01  {dir}-FIELD PIC X(10).\n")).unwrap();
        std::fs::write(project.join(dir).join("MAIN.cbl"),
            "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. MAIN.\n       DATA DIVISION.\n       WORKING-STORAGE SECTION.\n           COPY SHARED.\n           COPY SHARED.\n       PROCEDURE DIVISION.\n           GOBACK.\n").unwrap();
    }
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "COBOL", "", "orange", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    relink_environment(&db, env.id).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let programs: Vec<_> = snapshot.symbols.iter().filter(|s| s.name == "MAIN").collect();
    let copies: Vec<_> = snapshot.symbols.iter().filter(|s| s.name == "SHARED").collect();
    assert_eq!(programs.len(), 2);
    assert_eq!(copies.len(), 2);
    assert_ne!(programs[0].id, programs[1].id);
    assert_ne!(copies[0].id, copies[1].id);
    assert!(programs.iter().all(|s| s.parse_status == "partial" && s.fields.is_empty()));
    assert_eq!(snapshot.diagnostics.iter().filter(|d| d.code == "AMBIGUOUS_COPYBOOK").count(), 4);
    assert!(!snapshot.edges.iter().any(|e| e.edge_kind == "INCLUDES_COPYBOOK"));
    let occurrences: Vec<_> = snapshot.occurrences.iter().filter(|o| o.relation_kind == "INCLUDES_COPYBOOK").collect();
    assert_eq!(occurrences.len(), 4);
    assert!(occurrences.iter().all(|o| o.resolution_state == ResolutionState::MultipleCandidates && o.candidate_symbol_ids.len() == 2));
    for program in &programs {
        let lines: Vec<_> = occurrences.iter().filter(|o| o.source_symbol_id == program.id).map(|o| o.line).collect();
        assert_eq!(lines, vec![5, 6]);
        assert!(occurrences.iter().filter(|o| o.source_symbol_id == program.id).all(|o| o.evidences[0].line == o.line));
    }
    std::fs::remove_dir_all(temp).unwrap();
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

    let source = snap.symbols.iter().find(|s| s.name == "EndossoRestResource").unwrap();
    let detail = storage::query_occurrences_for_symbol(&db, env.id, &source.id).unwrap();
    assert!(!detail.is_empty());
    assert!(detail.iter().any(|occ| !occ.evidences.is_empty()));
    let compact = crate::commands::compact_snapshot(snap.clone());
    let original_occurrences = snap.occurrences.iter().filter(|o| o.source_symbol_id == source.id).collect::<Vec<_>>();
    let compact_occurrences = compact.occurrences.iter().filter(|o| o.source_symbol_id == source.id).collect::<Vec<_>>();
    assert_eq!(detail.len(), original_occurrences.len());
    assert_eq!(compact_occurrences.len(), original_occurrences.len());
    for (before, after) in original_occurrences.iter().zip(compact_occurrences) {
        assert_eq!(before.id, after.id);
        assert_eq!(before.resolution_state, after.resolution_state);
        assert_eq!(before.candidate_symbol_ids, after.candidate_symbol_ids);
        assert!(after.evidences.is_empty());
    }
    let original_edges = snap.edges.iter().filter(|edge| edge.source_id == source.id).cloned().collect::<Vec<_>>();
    let detailed_edges = storage::query_edges_for_symbol(&db, env.id, &source.id).unwrap();
    assert!(!original_edges.is_empty());
    assert!(detailed_edges.iter().any(|edge| !edge.evidences.is_empty()));
    assert_eq!(serde_json::to_string(&original_edges).unwrap(), serde_json::to_string(&detailed_edges).unwrap());
    assert!(storage::query_edges_for_symbol(&db, env.id + 1000, &source.id).unwrap().is_empty());
    assert_eq!(compact.edges.len(), snap.edges.len());
    for (before, after) in snap.edges.iter().zip(&compact.edges) {
        assert_eq!(before.source_id, after.source_id);
        assert_eq!(before.target_id, after.target_id);
        assert_eq!(before.resolution_state, after.resolution_state);
        assert_eq!(before.runtime_dependent, after.runtime_dependent);
        assert!(after.evidences.is_empty());
    }
    let direct_compact = crate::commands::build_compact_snapshot(&db, env.id).unwrap();
    assert_eq!(serde_json::to_value(&direct_compact).unwrap(), serde_json::to_value(&compact).unwrap(),
        "A leitura compacta direta deve preservar a mesma projeção da leitura completa");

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
        id.rsplit_once("::")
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

/// Manual benchmark: synthetic stress workload, not a proxy for all real corporate systems.
#[test]
#[ignore = "benchmark sintético manual; cria arquivos temporários"]
fn benchmark_synthetic_java_100k_lines() {
    let files = match std::env::var("GRAPHO_BENCH_JAVA_SCALE").as_deref() {
        Ok("100k") | Err(std::env::VarError::NotPresent) => 250,
        Ok("500k") => 1_250,
        Ok("1m") => 2_500,
        _ => panic!("GRAPHO_BENCH_JAVA_SCALE deve ser 100k, 500k ou 1m"),
    };
    const METHODS: usize = 80;
    let root = unique_temp_dir("benchmark-java");
    let src = root.join("src");
    std::fs::create_dir_all(&src).unwrap();
    for i in 0..files {
        let controller = if i + 1 == files { "@RestController " } else { "" };
        let mut source = format!("package benchmark;\n{controller}public class Service{i} {{\n private Service{} next;\n", (i + 1) % files);
        for j in 0..METHODS {
            let mapping = if i + 1 == files && j + 1 == METHODS {
                "@GetMapping({\"/benchmark/primary\", \"/benchmark/last-endpoint\"}) "
            } else { "" };
            source.push_str(&format!(" {mapping}public int method{j}(int input) {{\n  int value = next.method{j}(input);\n  if (value < 0) {{ value = 0; }}\n  return value;\n }}\n"));
        }
        source.push_str("}\n");
        std::fs::write(src.join(format!("Service{i}.java")), source).unwrap();
    }
    let started = std::time::Instant::now();
    let scanned = crate::scanner::scan_project_directory(&root).unwrap();
    let scan_ms = started.elapsed().as_millis();
    let started = std::time::Instant::now();
    let parsed = crate::parser::parse_java_files_with_diagnostics("benchmark", Some(&root), &scanned.java_files);
    let parse_ms = started.elapsed().as_millis();
    let started = std::time::Instant::now();
    let linked = crate::linker::resolve_environment_graph(&[], &parsed.symbols, &[]);
    let link_ms = started.elapsed().as_millis();
    assert_eq!(scanned.java_files.len(), files);
    assert_eq!(parsed.symbols.len(), files);
    assert_eq!(parsed.symbols.iter().map(|s| s.methods.len()).sum::<usize>(), files * METHODS);
    assert_eq!(linked.occurrences.iter().filter(|o| o.relation_kind == "CALLS").count(), files * METHODS);
    println!("benchmark_sintetico arquivos={files} linhas={} metodos={} scan_ms={scan_ms} parse_ms={parse_ms} link_ms={link_ms} arestas={} ocorrencias={}", files * (4 + METHODS * 5), files * METHODS, linked.edges.len(), linked.occurrences.len());
    // Also measure the actual persisted pipeline and the payload sent to the webview.
    drop(linked);
    drop(parsed);
    let db = root.join("benchmark.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Benchmark", "", "violet", "layers", 1).unwrap();
    let started = std::time::Instant::now();
    index_project_in_env(&db, env.id, root.clone(), &[]).unwrap();
    let index_ms = started.elapsed().as_millis();
    let conn = storage::open_connection(&db).unwrap();
    let started = std::time::Instant::now();
    let search = crate::structural_search::search(&conn, env.id, "method79", 28, || false).unwrap();
    let search_ms = started.elapsed().as_millis();
    assert_eq!(search.items.len(), 28);
    assert!(search.has_more);
    let started = std::time::Instant::now();
    let missing = crate::structural_search::search(&conn, env.id, "/rota-inexistente", 28, || false).unwrap();
    let missing_search_ms = started.elapsed().as_millis();
    assert!(missing.items.is_empty());
    let started = std::time::Instant::now();
    let endpoint = crate::structural_search::search(&conn, env.id, "GET /benchmark/last-endpoint", 28, || false).unwrap();
    let endpoint_search_ms = started.elapsed().as_millis();
    assert_eq!(endpoint.items.len(), 1);
    println!("busca_estrutural method79_ms={search_ms} rota_ausente_ms={missing_search_ms} rota_alternativa_ms={endpoint_search_ms}");
    drop(conn);
    let started = std::time::Instant::now();
    relink_environment(&db, env.id).unwrap();
    let persist_links_ms = started.elapsed().as_millis();
    let started = std::time::Instant::now();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let snapshot_ms = started.elapsed().as_millis();
    let started = std::time::Instant::now();
    let bytes = serde_json::to_vec(&snapshot).unwrap();
    let serialize_ms = started.elapsed().as_millis();
    assert_eq!(snapshot.symbols.len(), files);
    assert_eq!(snapshot.occurrences.iter().filter(|o| o.relation_kind == "CALLS").count(), files * METHODS);
    println!("pipeline_persistido index_ms={index_ms} relink_persist_ms={persist_links_ms} snapshot_ms={snapshot_ms} serializacao_ms={serialize_ms} snapshot_bytes={}", bytes.len());
    println!("componentes_bytes simbolos={} arestas={} ocorrencias={} diagnosticos={} configs={}",
        serde_json::to_vec(&snapshot.symbols).unwrap().len(),
        serde_json::to_vec(&snapshot.edges).unwrap().len(),
        serde_json::to_vec(&snapshot.occurrences).unwrap().len(),
        serde_json::to_vec(&snapshot.diagnostics).unwrap().len(),
        serde_json::to_vec(&snapshot.config_beans).unwrap().len());
    let symbol = &snapshot.symbols[0];
    let detailed = storage::query_occurrences_for_symbol(&db, env.id, &symbol.id).unwrap();
    let expected = snapshot.occurrences.iter().filter(|o| o.source_symbol_id == symbol.id).count();
    assert_eq!(detailed.len(), expected);
    assert!(detailed.iter().any(|o| !o.evidences.is_empty()));
    let compact = crate::commands::compact_snapshot(snapshot);
    assert!(compact.occurrences.iter().all(|o| o.evidences.is_empty()));
    assert_eq!(compact.occurrences.len(), files * METHODS);
    let compact_bytes = serde_json::to_vec(&compact).unwrap();
    println!("snapshot_compacto_bytes={}", compact_bytes.len());
    drop(compact);
    let started = std::time::Instant::now();
    let direct_compact = crate::commands::build_compact_snapshot(&db, env.id).unwrap();
    let direct_compact_ms = started.elapsed().as_millis();
    assert_eq!(serde_json::to_vec(&direct_compact).unwrap(), compact_bytes);
    println!("snapshot_compacto_direto_ms={direct_compact_ms}");
    drop(direct_compact);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn enum_constructor_arguments_survive_index_and_snapshot() {
    let temp = unique_temp_dir("enum-args");
    let project = temp.join("project");
    std::fs::create_dir_all(&project).unwrap();
    std::fs::write(project.join("Franquia.java"), "public enum Franquia { NORMAL(22, \"Obrigatória (22)\"), BAU        (2,\"Baú\"); Franquia(int c, String d) {} }").unwrap();
    let db = temp.join("workspace.db");
    storage::initialize_database(&db).unwrap();
    let env = storage::create_environment(&db, "Enums", "", "sky", "layers", 1).unwrap();
    index_project_in_env(&db, env.id, project, &[]).unwrap();
    let snapshot = build_snapshot(&db, env.id).unwrap();
    let e = snapshot.symbols.iter().find(|s| s.name == "Franquia").unwrap();
    assert_eq!(e.fields.iter().find(|f| f.name == "NORMAL").unwrap().enum_args.as_deref(), Some("22, \"Obrigatória (22)\""));
    let json = serde_json::to_string(&e.fields[0]).unwrap();
    assert!(json.contains("\"enumArgs\""), "{json}");
    std::fs::remove_dir_all(temp).unwrap();
}
