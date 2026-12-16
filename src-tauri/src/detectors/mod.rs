pub fn classify_stereotype(
    kind: &str,
    name: &str,
    annotations: &[String],
    source_text: &str,
) -> String {
    let has_ann = |needle: &str| annotations.iter().any(|a| a.contains(needle));

    if has_ann("WebService") || has_ann("WebServiceClient") || name.ends_with("Soap") || name.ends_with("PortType") {
        return "SOAP".to_string();
    }
    if has_ann("Path")
        || has_ann("RestController")
        || has_ann("Controller")
        || has_ann("RequestMapping")
        || name.ends_with("Controller")
        || name.ends_with("Resource")
    {
        return "REST".to_string();
    }
    if source_text.contains("ECIRequest")
        || source_text.contains("JavaGateway")
        || source_text.contains("Commarea")
        || name.contains("Cics")
        || name.ends_with("Book")
        || name.ends_with("Copybook")
    {
        return "CICS".to_string();
    }
    if has_ann("Repository")
        || has_ann("Entity")
        || has_ann("Table")
        || name.ends_with("DAO")
        || name.ends_with("Dao")
        || name.ends_with("Repository")
    {
        return "DB".to_string();
    }
    if name.ends_with("Exception") || name.ends_with("Fault") {
        return "ERROR".to_string();
    }
    if has_ann("XmlRootElement")
        || has_ann("XmlType")
        || name.ends_with("DTO")
        || name.ends_with("Dto")
        || name.ends_with("Request")
        || name.ends_with("Response")
        || name.ends_with("VO")
    {
        return "PAYLOAD".to_string();
    }
    if kind == "Interface"
        || has_ann("Service")
        || has_ann("Stateless")
        || name.ends_with("Service")
        || name.ends_with("ServiceImpl")
        || name.ends_with("Impl")
    {
        return "SERVICE".to_string();
    }

    "CLASS".to_string()
}
