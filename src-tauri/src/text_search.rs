use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::collections::VecDeque;
use walkdir::WalkDir;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextMatch {
    pub project_id: i64,
    pub project_name: String,
    pub file_path: String,
    pub relative_path: String,
    pub line: usize,
    pub excerpt: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TextSearchResult {
    pub matches: Vec<TextMatch>,
    pub files_searched: usize,
    pub skipped_files: usize,
    pub truncated: bool,
    pub cancelled: bool,
    pub skipped_details: Vec<SkippedEntry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedEntry {
    pub project_name: String,
    pub path: String,
    pub reason: String,
}

fn report_skipped(result: &mut TextSearchResult, project_name: &str, path: &std::path::Path, reason: String) {
    result.skipped_files += 1;
    if result.skipped_details.len() < 100 {
        result.skipped_details.push(SkippedEntry { project_name: project_name.into(), path: path.to_string_lossy().into_owned(), reason });
    }
}

fn record_hit(result: &mut TextSearchResult, hit: Option<(usize, String)>, limit: usize, project_id: i64, project_name: &str, path: &std::path::Path, root: &std::path::Path) {
    if let Some((line, excerpt)) = hit {
        if result.matches.len() == limit { result.truncated = true; }
        else { result.matches.push(TextMatch { project_id, project_name: project_name.into(), file_path: path.to_string_lossy().into_owned(), relative_path: path.strip_prefix(root).unwrap_or(path).to_string_lossy().into_owned(), line, excerpt }); }
    }
}

// Incremental matching avoids retaining a whole line, including minified or generated files.
struct LineMatcher {
    pattern: Vec<char>,
    prefix: Vec<usize>,
    matched: usize,
    found: bool,
    line: usize,
    excerpt: VecDeque<char>,
    omitted_prefix: bool,
    has_content: bool,
}

impl LineMatcher {
    fn new(needle: &str) -> Self {
        let pattern: Vec<char> = needle.chars().collect();
        let mut prefix = vec![0; pattern.len()];
        for i in 1..pattern.len() {
            let mut j = prefix[i - 1];
            while j > 0 && pattern[i] != pattern[j] { j = prefix[j - 1]; }
            if pattern[i] == pattern[j] { j += 1; }
            prefix[i] = j;
        }
        Self { pattern, prefix, matched: 0, found: false, line: 1, excerpt: VecDeque::new(), omitted_prefix: false, has_content: false }
    }

    fn push(&mut self, c: char) -> Option<(usize, String)> {
        if c == '\n' { return self.finish_line(); }
        self.has_content = true;
        // Keep context around the match, not just the beginning of a minified line.
        if !self.found {
            if self.excerpt.len() == 200 { self.excerpt.pop_front(); self.omitted_prefix = true; }
            self.excerpt.push_back(c);
        } else if self.excerpt.len() < 300 {
            self.excerpt.push_back(c);
        }
        if !self.found {
            for folded in c.to_lowercase() {
                while self.matched > 0 && folded != self.pattern[self.matched] { self.matched = self.prefix[self.matched - 1]; }
                if folded == self.pattern[self.matched] { self.matched += 1; }
                if self.matched == self.pattern.len() { self.found = true; break; }
            }
        }
        None
    }

    fn finish_line(&mut self) -> Option<(usize, String)> {
        let hit = self.found.then(|| {
            let excerpt: String = self.excerpt.iter().collect();
            (self.line, format!("{}{}", if self.omitted_prefix { "…" } else { "" }, excerpt.trim()))
        });
        self.line += 1;
        self.excerpt.clear();
        self.omitted_prefix = false;
        self.has_content = false;
        self.found = false;
        self.matched = 0;
        hit
    }
}

enum StreamEncoding { Utf8OrWindows1252, Utf16Le, Utf16Be }

// Carries incomplete UTF-8 sequences and UTF-16 code units/surrogates across reads.
fn decode_chunk(bytes: &mut Vec<u8>, encoding: &StreamEncoding, last: bool, mut emit: impl FnMut(char)) {
    match encoding {
        StreamEncoding::Utf8OrWindows1252 => {
            let mut at = 0;
            while at < bytes.len() {
                match std::str::from_utf8(&bytes[at..]) {
                    Ok(valid) => { valid.chars().for_each(&mut emit); at = bytes.len(); }
                    Err(err) => {
                        let end = at + err.valid_up_to();
                        if end > at { std::str::from_utf8(&bytes[at..end]).unwrap().chars().for_each(&mut emit); }
                        at = end;
                        if err.error_len().is_none() && !last { break; }
                        emit(crate::scanner::decode_cp1252_byte(bytes[at]));
                        at += 1;
                    }
                }
            }
            bytes.drain(..at);
        }
        StreamEncoding::Utf16Le | StreamEncoding::Utf16Be => {
            let mut at = 0;
            while at + 1 < bytes.len() {
                let unit = |i: usize| match encoding {
                    StreamEncoding::Utf16Le => u16::from_le_bytes([bytes[i], bytes[i + 1]]),
                    _ => u16::from_be_bytes([bytes[i], bytes[i + 1]]),
                };
                let first = unit(at);
                if (0xd800..=0xdbff).contains(&first) {
                    if at + 3 >= bytes.len() && !last { break; }
                    if at + 3 < bytes.len() {
                        let second = unit(at + 2);
                        if (0xdc00..=0xdfff).contains(&second) {
                            let value = 0x10000 + (((first as u32 - 0xd800) << 10) | (second as u32 - 0xdc00));
                            emit(char::from_u32(value).unwrap()); at += 4; continue;
                        }
                    }
                    emit('\u{fffd}');
                } else { emit(char::from_u32(first as u32).unwrap_or('\u{fffd}')); }
                at += 2;
            }
            if last && at < bytes.len() { emit('\u{fffd}'); at = bytes.len(); }
            bytes.drain(..at);
        }
    }
}

/// Search source independently from parsing, without following symlinks or reading archives.
pub fn search(roots: &[(i64, String, PathBuf)], query: &str, excluded: &[String], limit: usize, cancelled: impl Fn() -> bool) -> TextSearchResult {
    let mut result = TextSearchResult::default();
    let needle = query.trim().to_lowercase();
    if needle.is_empty() || limit == 0 { return result; }
    for (project_id, project_name, root) in roots {
        let mut entries = WalkDir::new(root).follow_links(false).into_iter();
        while let Some(entry) = entries.next() {
            if cancelled() { result.cancelled = true; return result; }
            let entry = match entry { Ok(e) => e, Err(e) => {
                report_skipped(&mut result, project_name, e.path().unwrap_or(root), format!("Não foi possível acessar: {e}"));
                continue;
            } };
            if entry.depth() > 0 && entry.file_type().is_dir() &&
                (crate::scanner::default_ignored_dir_reason(&entry).is_some() || crate::scanner::is_user_excluded_dir(&entry, root, excluded)) {
                entries.skip_current_dir();
                continue;
            }
            if !entry.file_type().is_file() { continue; }
            let path = entry.path();
            let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            if matches!(ext.as_str(), "jar" | "war" | "ear" | "zip" | "gz" | "7z" | "class" | "exe" | "dll" | "so" | "png" | "jpg" | "jpeg" | "gif" | "pdf" | "db" | "sqlite") { continue; }
            let mut file = match std::fs::File::open(path) {
                Ok(file) => file,
                Err(e) => { report_skipped(&mut result, project_name, path, format!("Arquivo inacessível: {e}")); continue; }
            };
            let mut sample = [0u8; 8192];
            let sample_len = match file.read(&mut sample) {
                Ok(n) => n,
                Err(e) => { report_skipped(&mut result, project_name, path, format!("Arquivo inacessível: {e}")); continue; }
            };
            let sample = &sample[..sample_len];
            let utf16 = sample.starts_with(&[0xff, 0xfe]) || sample.starts_with(&[0xfe, 0xff]);
            if !utf16 && sample.contains(&0) { continue; }
            let (encoding, offset) = if sample.starts_with(&[0xff, 0xfe]) { (StreamEncoding::Utf16Le, 2) }
                else if sample.starts_with(&[0xfe, 0xff]) { (StreamEncoding::Utf16Be, 2) }
                else if sample.starts_with(&[0xef, 0xbb, 0xbf]) { (StreamEncoding::Utf8OrWindows1252, 3) }
                else { (StreamEncoding::Utf8OrWindows1252, 0) };
            if let Err(e) = file.seek(SeekFrom::Start(offset)) { report_skipped(&mut result, project_name, path, format!("Não foi possível posicionar o arquivo: {e}")); continue; }
            let mut matcher = LineMatcher::new(&needle);
            let mut pending = Vec::with_capacity(32772);
            let mut buffer = [0u8; 32768];
            let mut read_failed = None;
            loop {
                if cancelled() { result.cancelled = true; return result; }
                let n = match file.read(&mut buffer) { Ok(n) => n, Err(e) => { read_failed = Some(e); break; } };
                pending.extend_from_slice(&buffer[..n]);
                decode_chunk(&mut pending, &encoding, n == 0, |c| record_hit(&mut result, matcher.push(c), limit, *project_id, project_name, path, root));
                if result.truncated { return result; }
                if n == 0 { break; }
            }
            if let Some(e) = read_failed { report_skipped(&mut result, project_name, path, format!("Leitura incompleta: {e}")); continue; }
            if matcher.has_content { record_hit(&mut result, matcher.finish_line(), limit, *project_id, project_name, path, root); }
            if result.truncated { return result; }
            result.files_searched += 1;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_text_without_parsing_and_respects_excluded_directories_and_limit() {
        let root = std::env::temp_dir().join(format!("grapho-text-search-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(root.join("ignored")).unwrap();
        std::fs::write(root.join("broken.java"), "class Broken {\n  @Path(\"/api/Hidden\")\n invalid syntax\n@Path(\"/api/hidden\")\n").unwrap();
        std::fs::write(root.join("ignored/secret.java"), "/api/hidden").unwrap();
        let roots = vec![(3, "demo".into(), root.clone())];
        let result = search(&roots, "/API/HIDDEN", &["ignored".into()], 10, || false);
        assert_eq!(result.files_searched, 1);
        assert_eq!(result.matches.len(), 2);
        assert_eq!(result.matches[0].line, 2);
        assert!(result.matches.iter().all(|m| m.project_id == 3));
        assert!(!result.truncated);
        let limited = search(&roots, "/api/hidden", &["ignored".into()], 1, || false);
        assert_eq!(limited.matches.len(), 1);
        assert!(limited.truncated);
        let cancelled = search(&roots, "/api/hidden", &[], 10, || true);
        assert!(cancelled.cancelled);
        assert_eq!(cancelled.files_searched, 0);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn searches_uncommon_and_large_text_files_and_reports_missing_paths() {
        let root = std::env::temp_dir().join(format!("grapho-text-coverage-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("legacy.inc"), b"COPY PAYMENT\n").unwrap();
        std::fs::write(root.join("notes.txt"), b"payment info\n").unwrap();
        std::fs::write(root.join("binary.dat"), b"payment\0binary").unwrap();
        let mut large = vec![b'a'; 8 * 1024 * 1024 + 1];
        large[32765..32772].copy_from_slice(b"payment");
        large.push(b'\n');
        std::fs::write(root.join("large.txt"), large).unwrap();
        let roots = vec![(1, "legado".into(), root.clone()), (2, "ausente".into(), root.join("missing"))];
        let result = search(&roots, "payment", &[], 10, || false);
        assert_eq!(result.matches.len(), 3);
        assert_eq!(result.files_searched, 3);
        assert_eq!(result.skipped_files, 1);
        let large_match = result.matches.iter().find(|m| m.file_path.ends_with("large.txt")).unwrap();
        assert_eq!(large_match.line, 1);
        assert!(large_match.excerpt.contains("payment"));
        assert!(large_match.excerpt.starts_with('…'));
        assert!(large_match.excerpt.chars().count() <= 301);
        assert!(result.skipped_details.iter().any(|d| d.project_name == "ausente"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn streaming_decoders_and_matching_preserve_split_unicode_sequences() {
        for (encoding, parts, expected) in [
            (StreamEncoding::Utf8OrWindows1252, vec![vec![0xc3], vec![0xa7]], 'ç'),
            (StreamEncoding::Utf16Le, vec![vec![0x3d, 0xd8, 0x00], vec![0xde]], '😀'),
            (StreamEncoding::Utf16Be, vec![vec![0xd8, 0x3d], vec![0xde, 0x00]], '😀'),
        ] {
            let mut bytes = Vec::new();
            let mut chars = String::new();
            for part in parts { bytes.extend(part); decode_chunk(&mut bytes, &encoding, false, |c| chars.push(c)); }
            decode_chunk(&mut bytes, &encoding, true, |c| chars.push(c));
            assert_eq!(chars, expected.to_string());
        }
        let mut matcher = LineMatcher::new("ação");
        for c in "x AÇÃO".chars() { assert!(matcher.push(c).is_none()); }
        assert_eq!(matcher.push('\n').unwrap().0, 1);
    }
}
