import javaOriginalUrl from "devicon/icons/java/java-original.svg?url";
import javaPlainRaw from "devicon/icons/java/java-plain.svg?raw";
import springOriginalUrl from "devicon/icons/spring/spring-original.svg?url";
import mavenOriginalUrl from "devicon/icons/maven/maven-original.svg?url";
import gradleOriginalUrl from "devicon/icons/gradle/gradle-original.svg?url";
import dockerOriginalUrl from "devicon/icons/docker/docker-original.svg?url";
import postgresqlOriginalUrl from "devicon/icons/postgresql/postgresql-original.svg?url";
import oracleOriginalUrl from "devicon/icons/oracle/oracle-original.svg?url";
import kotlinOriginalUrl from "devicon/icons/kotlin/kotlin-original.svg?url";
import typescriptOriginalUrl from "devicon/icons/typescript/typescript-original.svg?url";
import javascriptOriginalUrl from "devicon/icons/javascript/javascript-original.svg?url";
import pythonOriginalUrl from "devicon/icons/python/python-original.svg?url";
import rustOriginalUrl from "devicon/icons/rust/rust-original.svg?url";
import csharpOriginalUrl from "devicon/icons/csharp/csharp-original.svg?url";
import xmlOriginalUrl from "devicon/icons/xml/xml-original.svg?url";
import openapiOriginalUrl from "devicon/icons/openapi/openapi-original.svg?url";
import hibernateOriginalUrl from "devicon/icons/hibernate/hibernate-original.svg?url";
import tomcatOriginalUrl from "devicon/icons/tomcat/tomcat-original.svg?url";

/* ============================================================================
   OFFICIAL BRAND VECTOR ICON SYSTEM (Powered by Devicon official SVGs)
   - LanguageIcon renders official vector logos and visually differentiates
     technology generations (e.g. Java <= 8 classic Oracle multicolor logo
     vs Java 11..17 LTS amber-gold logo vs Java 21/25+ unified modern OpenJDK
     sapphire-cyan logo).
   - TechBadge renders official brand logos for Spring, Maven, Gradle, Docker,
     PostgreSQL, Oracle, OpenAPI/REST, XML/SOAP, Tomcat/Java EE, Hibernate, etc.
   ============================================================================ */

const OFFICIAL_LANG_URLS: Record<string, { url: string; label: string; accent: string }> = {
  java: { url: javaOriginalUrl, label: "Java", accent: "orange" },
  kotlin: { url: kotlinOriginalUrl, label: "Kotlin", accent: "orchid" },
  typescript: { url: typescriptOriginalUrl, label: "TypeScript", accent: "sky" },
  javascript: { url: javascriptOriginalUrl, label: "JavaScript", accent: "amber" },
  python: { url: pythonOriginalUrl, label: "Python", accent: "sky" },
  rust: { url: rustOriginalUrl, label: "Rust", accent: "orange" },
  csharp: { url: csharpOriginalUrl, label: "C#", accent: "violet" },
  xml: { url: xmlOriginalUrl, label: "XML", accent: "amber" },
  wsdl: { url: xmlOriginalUrl, label: "WSDL / SOAP", accent: "sky" },
  sql: { url: postgresqlOriginalUrl, label: "SQL", accent: "teal" },
};

export function languageLabel(language: string, version?: string | null): string {
  const base =
    language === "cobol"
      ? "COBOL"
      : OFFICIAL_LANG_URLS[language]?.label ?? language.toUpperCase();
  return version ? `${base} ${version}` : base;
}

type JavaEra = "classic" | "lts" | "modern" | "unversioned";

function resolveJavaEra(version?: string | null): JavaEra {
  if (!version) return "unversioned";
  const num = Number.parseInt(version, 10);
  if (Number.isNaN(num)) return "unversioned";
  if (num <= 8) return "classic"; // Java 6, 7, 8 -> Classic Oracle multicolor emblem
  if (num < 21) return "lts"; // Java 11, 17 -> LTS Gold/Teal emblem
  return "modern"; // Java 21, 25+ -> Unified Modern OpenJDK Sapphire/Cyan emblem
}

// Colorize the official Devicon java-plain.svg vector cleanly via currentColor
const JAVA_PLAIN_COLORABLE = javaPlainRaw
  .replace(/fill="#[0-9a-fA-F]{3,6}"/g, 'fill="currentColor"')
  .replace(/<svg /, '<svg width="100%" height="100%" ');

export function LanguageIcon({
  language,
  version,
  size = 22,
}: {
  language: string;
  version?: string | null;
  size?: number;
}) {
  const label = languageLabel(language, version);
  const pad = Math.max(3, Math.round(size * 0.14));
  const radius = Math.max(6, Math.round(size * 0.26));

  if (language === "java") {
    const era = resolveJavaEra(version);

    if (era === "modern") {
      // Java 21 & Java 25+ share this unified modern OpenJDK Sapphire/Cyan badge
      return (
        <span
          className="relative inline-flex shrink-0 items-center justify-center select-none"
          style={{
            width: size,
            height: size,
            padding: pad,
            borderRadius: radius,
            background:
              "linear-gradient(135deg, color-mix(in srgb, var(--c-sky) 26%, var(--island-solid)), color-mix(in srgb, var(--c-teal) 22%, var(--island-solid)))",
            border: "1px solid color-mix(in srgb, var(--c-sky) 52%, transparent)",
            color: "var(--c-sky)",
          }}
          title={`${label} (Geracao Moderna 21+)`}
        >
          <span
            className="inline-flex h-full w-full items-center justify-center"
            dangerouslySetInnerHTML={{ __html: JAVA_PLAIN_COLORABLE }}
          />
          {version && (
            <span
              className="absolute -bottom-1 -right-1.5 rounded-[4px] px-1 font-mono text-[8.5px] font-bold leading-[12px] tracking-tight"
              style={{
                background: "var(--c-sky)",
                color: "#09111f",
                boxShadow: "0 1px 4px rgba(0,0,0,0.35)",
              }}
            >
              {version}
            </span>
          )}
        </span>
      );
    }

    if (era === "lts") {
      // Java 11 .. 17 transitional LTS Gold/Amber official silhouette
      return (
        <span
          className="relative inline-flex shrink-0 items-center justify-center select-none"
          style={{
            width: size,
            height: size,
            padding: pad,
            borderRadius: radius,
            background: "color-mix(in srgb, var(--c-amber) 18%, var(--island-solid))",
            border: "1px solid color-mix(in srgb, var(--c-amber) 45%, transparent)",
            color: "var(--c-amber)",
          }}
          title={`${label} (LTS)`}
        >
          <span
            className="inline-flex h-full w-full items-center justify-center"
            dangerouslySetInnerHTML={{ __html: JAVA_PLAIN_COLORABLE }}
          />
          {version && (
            <span
              className="absolute -bottom-1 -right-1.5 rounded-[4px] px-1 font-mono text-[8.5px] font-bold leading-[12px]"
              style={{
                background: "var(--island-solid)",
                color: "var(--c-amber)",
                border: "1px solid color-mix(in srgb, var(--c-amber) 55%, transparent)",
              }}
            >
              {version}
            </span>
          )}
        </span>
      );
    }

    // Classic Java (<= 8, e.g. Java 7, 8) or unversioned: Official multicolor Oracle Java SVG
    return (
      <span
        className="relative inline-flex shrink-0 items-center justify-center select-none"
        style={{
          width: size,
          height: size,
          padding: pad,
          borderRadius: radius,
          background:
            era === "classic"
              ? "color-mix(in srgb, var(--c-orange) 18%, var(--island-solid))"
              : "var(--island-2)",
          border:
            era === "classic"
              ? "1px solid color-mix(in srgb, var(--c-orange) 44%, transparent)"
              : "1px solid var(--line-strong)",
        }}
        title={era === "classic" ? `${label} (Classico)` : label}
      >
        <img
          src={javaOriginalUrl}
          alt={label}
          className="h-full w-full object-contain"
          draggable={false}
        />
        {version && (
          <span
            className="absolute -bottom-1 -right-1.5 rounded-[4px] px-1 font-mono text-[8.5px] font-bold leading-[12px]"
            style={{
              background: "var(--island-solid)",
              color: "var(--c-orange)",
              border: "1px solid color-mix(in srgb, var(--c-orange) 55%, transparent)",
            }}
          >
            {version}
          </span>
        )}
      </span>
    );
  }

  if (language === "cobol") {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center font-mono font-bold select-none"
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          fontSize: Math.max(8, Math.round(size * 0.34)),
          background: "color-mix(in srgb, var(--c-orange) 18%, var(--island-solid))",
          border: "1px solid color-mix(in srgb, var(--c-orange) 45%, transparent)",
          color: "var(--c-orange)",
        }}
        title="COBOL / Mainframe"
      >
        COB
      </span>
    );
  }

  const entry = OFFICIAL_LANG_URLS[language] ?? OFFICIAL_LANG_URLS.java;

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center select-none"
      style={{
        width: size,
        height: size,
        padding: pad,
        borderRadius: radius,
        background: `color-mix(in srgb, var(--c-${entry.accent}) 15%, var(--island-solid))`,
        border: `1px solid color-mix(in srgb, var(--c-${entry.accent}) 36%, transparent)`,
      }}
      title={label}
    >
      <img
        src={entry.url}
        alt={label}
        className="h-full w-full object-contain"
        draggable={false}
      />
      {version && (
        <span
          className="absolute -bottom-1 -right-1.5 rounded-[4px] px-1 font-mono text-[8.5px] font-bold leading-[12px]"
          style={{
            background: "var(--island-solid)",
            color: `var(--c-${entry.accent})`,
            border: `1px solid color-mix(in srgb, var(--c-${entry.accent}) 50%, transparent)`,
          }}
        >
          {version}
        </span>
      )}
    </span>
  );
}

/* --------------------- Official Technology Badges -------------------------- */

interface TechEntry {
  label: string;
  color: string;
  logoUrl?: string;
  monogram?: string;
}

const TECH_CATALOG: Record<string, TechEntry> = {
  "spring-boot": { label: "Spring Boot", color: "jade", logoUrl: springOriginalUrl },
  "spring-classic": { label: "Spring", color: "jade", logoUrl: springOriginalUrl },
  maven: { label: "Maven", color: "orange", logoUrl: mavenOriginalUrl },
  gradle: { label: "Gradle", color: "teal", logoUrl: gradleOriginalUrl },
  docker: { label: "Docker", color: "sky", logoUrl: dockerOriginalUrl },
  postgresql: { label: "PostgreSQL", color: "sky", logoUrl: postgresqlOriginalUrl },
  oracle: { label: "Oracle DB", color: "rose", logoUrl: oracleOriginalUrl },
  db2: { label: "IBM DB2", color: "teal", monogram: "DB2" },
  hibernate: { label: "Hibernate", color: "amber", logoUrl: hibernateOriginalUrl },
  rest: { label: "REST API", color: "jade", logoUrl: openapiOriginalUrl },
  soap: { label: "SOAP / WSDL", color: "sky", logoUrl: xmlOriginalUrl },
  javaee: { label: "Java EE", color: "amber", logoUrl: tomcatOriginalUrl },
  jakartaee: { label: "Jakarta EE", color: "violet", logoUrl: tomcatOriginalUrl },
  cics: { label: "IBM CICS", color: "orange", monogram: "CICS" },
};

export function TechIconOnly({ tech, size = 16 }: { tech: string; size?: number }) {
  const meta = TECH_CATALOG[tech] ?? { label: tech, color: "sky" };
  if (meta.logoUrl) {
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
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded px-1 font-mono text-[8.5px] font-bold"
      style={{
        height: size,
        background: `color-mix(in srgb, var(--c-${meta.color}) 22%, transparent)`,
        color: `var(--c-${meta.color})`,
      }}
    >
      {meta.monogram ?? tech.slice(0, 3).toUpperCase()}
    </span>
  );
}

export function TechBadge({ tech }: { tech: string }) {
  const meta = TECH_CATALOG[tech] ?? { label: tech, color: "sky" };
  const c = `var(--c-${meta.color})`;
  return (
    <span
      className="inline-flex h-[24px] shrink-0 items-center gap-1.5 rounded-[7px] px-2 font-mono text-[11px] font-medium select-none"
      style={{
        color: "var(--ink)",
        background: `color-mix(in srgb, ${c} 13%, var(--island-2))`,
        border: `1px solid color-mix(in srgb, ${c} 34%, var(--line))`,
      }}
      title={meta.label}
    >
      <TechIconOnly tech={tech} size={14} />
      <span>{meta.label}</span>
    </span>
  );
}
