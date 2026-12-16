import type { ReactNode } from "react";
import javaOriginalUrl from "devicon/icons/java/java-original.svg?url";
import springOriginalUrl from "devicon/icons/spring/spring-original.svg?url";
import dockerOriginalUrl from "devicon/icons/docker/docker-original.svg?url";
import postgresqlOriginalUrl from "devicon/icons/postgresql/postgresql-original.svg?url";
import kotlinOriginalUrl from "devicon/icons/kotlin/kotlin-original.svg?url";
import typescriptOriginalUrl from "devicon/icons/typescript/typescript-original.svg?url";
import javascriptOriginalUrl from "devicon/icons/javascript/javascript-original.svg?url";
import pythonOriginalUrl from "devicon/icons/python/python-original.svg?url";
import rustOriginalUrl from "devicon/icons/rust/rust-original.svg?url";
import csharpOriginalUrl from "devicon/icons/csharp/csharp-original.svg?url";
import gradleOriginalRaw from "devicon/icons/gradle/gradle-original.svg?raw";
import openapiPlainRaw from "devicon/icons/openapi/openapi-plain.svg?raw";

/* ============================================================================
   CLEAN, HIGH-CONTRAST LANGUAGE & TECHNOLOGY ICON SYSTEM
   - Square official brand emblems (Java, Spring, PostgreSQL, Docker, Kotlin, TS,
     JS, Python, Rust, C#) render directly on soft borderless matte tiles.
   - Dark-invisible or wide-wordmark Devicon SVGs (Gradle, Hibernate, OpenAPI,
     Oracle, Maven, SOAP/WSDL, XML, SQL, Jakarta EE, DB2, CICS) use theme-aware
     high-contrast vector glyphs engineered for 13px-40px UI legibility.
   ============================================================================ */

const GRADLE_COLORABLE = gradleOriginalRaw
  .replace(/fill="#[0-9a-fA-F]{3,6}"/g, 'fill="currentColor"')
  .replace(/<svg /, '<svg width="100%" height="100%" ');

const OPENAPI_COLORABLE = openapiPlainRaw
  .replace(/fill="#[0-9a-fA-F]{3,6}"/g, 'fill="currentColor"')
  .replace(/<svg /, '<svg width="100%" height="100%" ');

const OFFICIAL_LANG_URLS: Record<string, { url: string; label: string }> = {
  java: { url: javaOriginalUrl, label: "Java" },
  kotlin: { url: kotlinOriginalUrl, label: "Kotlin" },
  typescript: { url: typescriptOriginalUrl, label: "TypeScript" },
  javascript: { url: javascriptOriginalUrl, label: "JavaScript" },
  python: { url: pythonOriginalUrl, label: "Python" },
  rust: { url: rustOriginalUrl, label: "Rust" },
  csharp: { url: csharpOriginalUrl, label: "C#" },
};

const CUSTOM_LANG_LABELS: Record<string, string> = {
  xml: "XML",
  wsdl: "WSDL / SOAP",
  sql: "SQL",
  cobol: "COBOL",
};

export function languageLabel(language: string, version?: string | null): string {
  const key = language.toLowerCase();
  const base =
    OFFICIAL_LANG_URLS[key]?.label ??
    CUSTOM_LANG_LABELS[key] ??
    language.toUpperCase();
  return version ? `${base} ${version}` : base;
}

function renderCustomLangGlyph(key: string): ReactNode | null {
  if (key === "xml" || key === "wsdl") {
    const color = key === "wsdl" ? "var(--c-sky)" : "var(--c-amber)";
    return (
      <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" style={{ color }}>
        <path
          d="M8.5 7.5L3.5 12L8.5 16.5M15.5 7.5L20.5 12L15.5 16.5M13.5 5.5L10.5 18.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (key === "sql") {
    return (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-teal)" }}
      >
        <ellipse cx="12" cy="6.5" rx="7" ry="3" stroke="currentColor" strokeWidth="1.9" />
        <path
          d="M5 6.5V12C5 13.66 8.13 15 12 15C15.87 15 19 13.66 19 12V6.5"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <path
          d="M5 12V17.5C5 19.16 8.13 20.5 12 20.5C15.87 20.5 19 19.16 19 17.5V12"
          stroke="currentColor"
          strokeWidth="1.9"
        />
      </svg>
    );
  }
  if (key === "cobol") {
    return (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-orange)" }}
      >
        <rect
          x="4"
          y="4"
          width="16"
          height="16"
          rx="3.5"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <path
          d="M8 9H16M8 12.5H13.5M8 16H11.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return null;
}

export function LanguageIcon({
  language,
  version,
  size = 26,
}: {
  language: string;
  version?: string | null;
  size?: number;
}) {
  const key = language.toLowerCase();
  const label = languageLabel(language, version);
  const pad = Math.max(2, Math.round(size * 0.13));
  const radius = Math.max(5, Math.round(size * 0.24));

  const customGlyph = renderCustomLangGlyph(key);
  if (customGlyph) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center select-none"
        style={{
          width: size,
          height: size,
          padding: pad,
          borderRadius: radius,
          background: "color-mix(in srgb, var(--ink) 6%, transparent)",
        }}
        title={label}
      >
        {customGlyph}
      </span>
    );
  }

  const entry = OFFICIAL_LANG_URLS[key] ?? OFFICIAL_LANG_URLS.java;

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center select-none"
      style={{
        width: size,
        height: size,
        padding: pad,
        borderRadius: radius,
        background: "color-mix(in srgb, var(--ink) 6%, transparent)",
      }}
      title={label}
    >
      <img
        src={entry.url}
        alt={label}
        className="h-full w-full object-contain"
        draggable={false}
      />
    </span>
  );
}

/* --------------------- Technology Glyphs & Badges -------------------------- */

interface TechEntry {
  label: string;
  logoUrl?: string;
  renderSvg?: () => ReactNode;
}

const TECH_CATALOG: Record<string, TechEntry> = {
  "spring-boot": { label: "Spring Boot", logoUrl: springOriginalUrl },
  "spring-classic": { label: "Spring", logoUrl: springOriginalUrl },
  postgresql: { label: "PostgreSQL", logoUrl: postgresqlOriginalUrl },
  docker: { label: "Docker", logoUrl: dockerOriginalUrl },
  gradle: {
    label: "Gradle",
    renderSvg: () => (
      <span
        className="inline-flex h-full w-full items-center justify-center"
        style={{ color: "var(--c-teal)" }}
        dangerouslySetInnerHTML={{ __html: GRADLE_COLORABLE }}
      />
    ),
  },
  rest: {
    label: "REST API",
    renderSvg: () => (
      <span
        className="inline-flex h-full w-full items-center justify-center"
        style={{ color: "var(--c-jade)" }}
        dangerouslySetInnerHTML={{ __html: OPENAPI_COLORABLE }}
      />
    ),
  },
  hibernate: {
    label: "Hibernate",
    renderSvg: () => (
      <svg viewBox="0 0 128 128" width="100%" height="100%">
        <path
          style={{ fill: "var(--ink-2)" }}
          d="m29.246 3.766 23.168 40.129-23.18 40.19-23.156-40.19Zm69.508 120.468L75.586 84.105l23.18-40.19 23.156 40.19Z"
        />
        <path
          style={{ fill: "var(--c-amber)" }}
          d="M75.594 3.766H29.258L52.43 43.898h46.35ZM52.406 124.23H98.75L75.594 84.102H29.219Z"
        />
      </svg>
    ),
  },
  maven: {
    label: "Maven",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-orange)" }}
      >
        <path
          d="M4 17.5V6.5L9.2 13.5L14.4 6.5V17.5"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.5 9.5L20.5 17.5"
          stroke="var(--c-rose)"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  oracle: {
    label: "Oracle DB",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-rose)" }}
      >
        <rect
          x="2.5"
          y="6.5"
          width="19"
          height="11"
          rx="5.5"
          stroke="currentColor"
          strokeWidth="2.8"
        />
      </svg>
    ),
  },
  soap: {
    label: "SOAP / WSDL",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-sky)" }}
      >
        <path
          d="M8 7.5L3.5 12L8 16.5M16 7.5L20.5 12L16 16.5M13.5 5.5L10.5 18.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  javaee: {
    label: "Java EE",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-amber)" }}
      >
        <path
          d="M12 3.5L20 8V16L12 20.5L4 16V8L12 3.5Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M12 8.5V15.5M8.5 10.5L12 12.5L15.5 10.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  jakartaee: {
    label: "Jakarta EE",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-violet)" }}
      >
        <path
          d="M14.5 3.5C14.5 9.5 10.5 14 5 17.5C9.5 18.5 15.5 16.5 18.5 11.5C19.8 9.3 18.5 5.5 14.5 3.5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M5 20H19"
          stroke="var(--c-amber)"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  db2: {
    label: "IBM DB2",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-teal)" }}
      >
        <ellipse cx="12" cy="6.5" rx="7" ry="2.8" stroke="currentColor" strokeWidth="2" />
        <path
          d="M5 6.5V17.5C5 19.1 8.1 20.3 12 20.3C15.9 20.3 19 19.1 19 17.5V6.5"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path
          d="M5 12C5 13.6 8.1 14.8 12 14.8C15.9 14.8 19 13.6 19 12"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
    ),
  },
  cics: {
    label: "IBM CICS",
    renderSvg: () => (
      <svg
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        fill="none"
        style={{ color: "var(--c-orange)" }}
      >
        <rect x="6" y="6" width="12" height="12" rx="2.5" stroke="currentColor" strokeWidth="2" />
        <rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="currentColor" />
        <path
          d="M9 3V6M15 3V6M9 18V21M15 18V21M3 9H6M3 15H6M18 9H21M18 15H21"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  cobol: {
    label: "COBOL",
    renderSvg: () => renderCustomLangGlyph("cobol"),
  },
  ant: {
    label: "Apache Ant",
    renderSvg: () => (
      <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" style={{ color: "var(--c-rose)" }}>
        <path d="M12 4L19 19H15.8L14.2 15.2H9.8L8.2 19H5L12 4Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    ),
  },
  eclipse: {
    label: "Eclipse",
    renderSvg: () => (
      <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" style={{ color: "var(--c-violet)" }}>
        <circle cx="12.5" cy="12" r="7.5" stroke="currentColor" strokeWidth="2.1" />
        <path d="M6 10H18.5M5.5 12H19M6 14H18.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    ),
  },
  jquery: {
    label: "jQuery / JSP",
    renderSvg: () => (
      <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" style={{ color: "var(--c-sky)" }}>
        <path d="M6.5 8.5C6.5 13.5 10.5 17.5 15.5 17.5C17.2 17.5 18.7 17 20 16" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M11 6.5C11 10.2 14 13.2 17.7 13.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },
};

export function TechIconOnly({
  tech,
  size = 20,
}: {
  tech: string;
  size?: number;
}) {
  const meta = TECH_CATALOG[tech];
  if (meta?.logoUrl) {
    return (
      <img
        src={meta.logoUrl}
        alt={meta.label}
        width={size}
        height={size}
        className="shrink-0 object-contain"
        draggable={false}
      />
    );
  }
  if (meta?.renderSvg) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center"
        style={{ width: size, height: size }}
        title={meta.label}
      >
        {meta.renderSvg()}
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded px-1 font-mono text-[8.5px] font-semibold text-ink-2"
      style={{ height: size, background: "var(--island-2)" }}
    >
      {tech.slice(0, 3).toUpperCase()}
    </span>
  );
}

export function TechBadge({
  tech,
  size = "md",
}: {
  tech: string;
  size?: "md" | "lg";
}) {
  const meta = TECH_CATALOG[tech] ?? { label: tech };
  const isLg = size === "lg";
  return (
    <span
      className={
        isLg
          ? "inline-flex h-[34px] shrink-0 items-center gap-2 rounded-lg px-3 text-[12.5px] font-medium text-ink-2 select-none"
          : "inline-flex h-[30px] shrink-0 items-center gap-2 rounded-lg px-2.5 text-[12px] font-medium text-ink-2 select-none"
      }
      style={{ background: "color-mix(in srgb, var(--ink) 6%, transparent)" }}
      title={meta.label}
    >
      <TechIconOnly tech={tech} size={isLg ? 22 : 18.5} />
      <span>{meta.label}</span>
    </span>
  );
}
