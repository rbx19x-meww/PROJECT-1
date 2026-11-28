/*
 * Lógica pura: no toca la página ni la red. Así se puede probar con `npm test`.
 * Las funciones que devuelven texto reciben `L`: 0 = español, 1 = english.
 */
(function (root) {
  "use strict";
  const K = typeof module !== "undefined" && module.exports ? require("./knowledge.js") : root.Knowledge;

  // ---------- Entrada ----------

  /** Acepta "usuario/repo", URLs de GitHub (con /tree/rama), git@github.com:usuario/repo.git… */
  function parseRepo(input) {
    if (!input) return null;
    let s = String(input).trim().replace(/[?#].*$/, "").replace(/\.git$/, "").replace(/\/+$/, "");
    s = s.replace(/^git@github\.com:/i, "").replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "");
    const parts = s.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const ok = /^[A-Za-z0-9_.-]+$/;
    if (!ok.test(parts[0]) || !ok.test(parts[1])) return null;
    const out = { owner: parts[0], name: parts[1] };
    if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) out.branch = parts[3];
    return out;
  }

  /** Busca en un diccionario sin caer en propiedades heredadas ("constructor", "toString"…). */
  const own = (obj, key) => (Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined);

  const extOf = (name) => {
    const n = name.toLowerCase();
    if (n.endsWith(".d.ts")) return "ts";
    const i = n.lastIndexOf(".");
    return i > 0 ? n.slice(i + 1) : "";
  };

  // ---------- Árbol ----------

  function newNode(name, path, dir) {
    return { name, path, dir, children: new Map(), files: 0, bytes: 0, exts: {}, depth: path ? path.split("/").length : 0 };
  }

  /** Convierte la lista plana de la API de GitHub en un árbol con contadores. */
  function buildTree(entries, rootName) {
    const root = newNode(rootName || "", "", true);
    for (const e of entries) {
      if (e.type !== "blob" && e.type !== "tree") continue; // ignora submódulos ("commit")
      const parts = e.path.split("/");
      let node = root;
      const chain = [root];
      for (let i = 0; i < parts.length; i++) {
        const isDir = i < parts.length - 1 || e.type === "tree";
        let child = node.children.get(parts[i]);
        if (!child) {
          child = newNode(parts[i], parts.slice(0, i + 1).join("/"), isDir);
          node.children.set(parts[i], child);
        }
        node = child;
        chain.push(child);
      }
      if (e.type === "blob") {
        node.size = e.size || 0;
        const x = extOf(node.name);
        for (const n of chain) {
          n.files++;
          n.bytes += e.size || 0;
          if (x) n.exts[x] = (n.exts[x] || 0) + 1;
        }
      }
    }
    return root;
  }

  function sortedChildren(node) {
    return [...node.children.values()].sort((a, b) => (b.dir - a.dir) || (b.files - a.files) || a.name.localeCompare(b.name));
  }

  function walk(node, fn) {
    for (const c of node.children.values()) {
      fn(c);
      if (c.dir) walk(c, fn);
    }
  }

  function allFiles(root) {
    const out = [];
    walk(root, (n) => { if (!n.dir) out.push(n); });
    return out;
  }

  function findNode(root, path) {
    if (!path || path === ".") return root;
    let n = root;
    for (const p of path.split("/")) {
      n = n && n.children.get(p);
      if (!n) return null;
    }
    return n;
  }

  // ---------- Explicaciones ----------

  function extInfo(name) {
    return own(K.EXTENSIONS, extOf(name)) || null;
  }

  function describe(node, L) {
    const lower = node.name.toLowerCase();
    if (node.dir) {
      const f = own(K.FOLDERS, node.name) || own(K.FOLDERS, lower);
      if (f) return f[L];
      if (/tests?$|^tests?[-_]/.test(lower)) return ["Pruebas automáticas.", "Automated tests."][L];
      const top = Object.entries(node.exts).sort((a, b) => b[1] - a[1])[0];
      const topInfo = top && own(K.EXTENSIONS, top[0]);
      if (topInfo) return [`Sobre todo archivos de ${topInfo[0]}.`, `Mostly ${topInfo[1]} files.`][L];
      return "";
    }
    const fileInfo = own(K.FILES, lower);
    if (fileInfo) return fileInfo[L];
    if (/\.(test|spec)\.\w+$/.test(lower) || /^test_.*\.py$/.test(lower) || /_test\.(go|py)$/.test(lower)) return ["Prueba automática.", "Automated test."][L];
    if (/\.d\.ts$/.test(lower)) return ["Definiciones de tipos.", "Type definitions."][L];
    if (/\.stories\.\w+$/.test(lower)) return ["Ejemplos visuales del componente (Storybook).", "Visual component examples (Storybook)."][L];
    if (/\.min\.(js|css)$/.test(lower)) return ["Versión comprimida (generada).", "Minified version (generated)."][L];
    if (/^\.env/.test(lower)) return ["Variables de entorno.", "Environment variables."][L];
    if (/^readme/.test(lower)) return ["Explicación de esta parte del proyecto.", "Explains this part of the project."][L];
    const info = extInfo(lower);
    return info ? info[L] : "";
  }

  function detectProjectType(paths, L) {
    // Primero miramos la raíz: un vite.config escondido en una subcarpeta no convierte el repo en "una web con Vite".
    const top = paths.filter((p) => !p.includes("/"));
    for (const list of [top, paths]) {
      for (const [re, label] of K.PROJECT_TYPES) if (list.some((p) => re.test(p))) return label[L];
    }
    return null;
  }

  const JS_LANGS = ["JavaScript", "TypeScript", "React (JSX)", "React (TSX)", "Vue", "Svelte", "Astro"];

  /** ¿El código es sobre todo Python o sobre todo JavaScript? Sirve cuando un repo tiene package.json y requirements.txt a la vez. */
  function dominantEcosystem(root) {
    const langs = languagesFromTree(root);
    const js = JS_LANGS.reduce((s, l) => s + (langs[l] || 0), 0);
    const py = langs.Python || 0;
    return py > js ? "py" : js > 0 ? "js" : null;
  }

  /** Lista ordenada de "por dónde empezar". */
  function startSteps(root, repoName, L) {
    const top = [...root.children.values()];
    const files = allFiles(root).map((n) => n.path);
    const steps = [];
    const seen = new Set();
    const add = (path, why, dir = false) => { if (!seen.has(path)) { seen.add(path); steps.push({ path, why, dir }); } };

    // El README "de verdad" antes que README-VIM.md, README.es.md…
    const readme = top.find((c) => !c.dir && /^readme(\.(md|markdown|rst|txt))?$/i.test(c.name)) || top.find((c) => !c.dir && /^readme/i.test(c.name));
    if (readme) add(readme.path, ["Empieza aquí: explica qué es el proyecto y cómo usarlo.", "Start here: it explains what the project is and how to use it."][L]);

    const manifests = dominantEcosystem(root) === "py"
      ? [...K.MANIFESTS.filter(([re]) => !re.test("package.json")), ...K.MANIFESTS.filter(([re]) => re.test("package.json"))]
      : K.MANIFESTS;
    for (const [re, why] of manifests) {
      const f = top.find((c) => !c.dir && re.test(c.name));
      if (f) { add(f.path, why[L]); break; }
    }

    const entries = [];
    const rn = repoName.toLowerCase().replace(/[-_.]?js$/, "");
    for (const p of files) {
      const segs = p.split("/");
      const base = segs[segs.length - 1].replace(/\.\w+$/, "").toLowerCase();
      if (/(^|\/)(test|tests|__tests__|examples?|docs?|node_modules|vendor|dist|build)\//i.test(p)) continue;
      const info = extInfo(segs[segs.length - 1]);
      if (rn && base === rn && segs.length <= 3 && info && info[3] && !/\.(html?|css|scss|md)$/i.test(p)) {
        entries.push([1, p, ["Se llama igual que el proyecto: seguramente es su archivo principal.", "It has the same name as the project: probably its main file."][L]]);
        continue;
      }
      for (const [re, prio, why] of K.ENTRY_POINTS) {
        if (re.test(p)) { entries.push([prio, p, why[L]]); break; }
      }
    }
    entries.sort((a, b) => a[0] - b[0] || a[1].split("/").length - b[1].split("/").length || a[1].length - b[1].length);
    for (const [, p, why] of entries.slice(0, 3)) add(p, why);

    // Si no hay punto de entrada claro, la carpeta de código más grande
    if (!entries.length) {
      const biggest = sortedChildren(root).find((c) => c.dir && !c.name.startsWith(".") && !/^(docs?|tests?|examples?)$/i.test(c.name));
      if (biggest) add(biggest.path, [`Es la carpeta con más archivos (${biggest.files}); seguramente aquí está lo importante.`, `It's the folder with the most files (${biggest.files}); the good stuff is probably here.`][L], true);
    }

    for (const name of ["docs", "examples", "example"]) {
      const d = top.find((c) => c.dir && c.name.toLowerCase() === name);
      if (d) add(d.path, K.FOLDERS[name][L], true);
    }
    const contributing = top.find((c) => !c.dir && /^contributing/i.test(c.name));
    if (contributing) add(contributing.path, ["Si quieres colaborar, aquí te explican cómo.", "If you want to contribute, this tells you how."][L]);
    return steps;
  }

  // ---------- Tecnologías ----------

  function depsFromPackageJson(text) {
    try {
      const pkg = JSON.parse(text);
      return { pkg, deps: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }), devDeps: Object.keys({ ...pkg.devDependencies }) };
    } catch {
      return { pkg: null, deps: [], devDeps: [] };
    }
  }

  /** Módulos que pide un go.mod (sin la versión mayor final: "/v2"). */
  function depsFromGoMod(text) {
    const out = new Set();
    const body = (text.match(/require\s*\(([\s\S]*?)\)/g) || []).join("\n") + "\n" + (text.match(/^require\s+\S+.*$/gm) || []).join("\n");
    for (const m of body.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)\s+v[\d.]/gm)) {
      out.add(m[1].replace(/\/v\d+$/, ""));
    }
    return [...out];
  }

  /** Crates que pide un Cargo.toml ([dependencies], [dev-dependencies], [workspace.dependencies]…). */
  function depsFromCargo(text) {
    const out = new Set();
    let section = "";
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      const head = line.match(/^\[([^\]]+)\]$/);
      if (head) {
        section = head[1];
        const dotted = section.match(/(?:^|\.)(?:dev-|build-)?dependencies\.([\w-]+)$/);
        if (dotted) out.add(dotted[1]);
        continue;
      }
      if (/(^|\.)(dev-|build-)?dependencies$/.test(section)) {
        const m = line.match(/^([\w-]+)\s*=/);
        if (m) out.add(m[1]);
      }
    }
    return [...out];
  }

  /** Librerías de un pom.xml (artifactId) o de un build.gradle ("grupo:artefacto:versión"). */
  function depsFromJvm(text) {
    const out = new Set();
    for (const m of text.matchAll(/<dependency>[\s\S]*?<artifactId>\s*([\w.-]+)\s*<\/artifactId>/g)) out.add(m[1]);
    for (const m of text.matchAll(/["']([\w.-]+):([\w.-]+)(?::[^"']*)?["']/g)) out.add(m[2]);
    for (const m of text.matchAll(/id\s*\(?\s*["']org\.springframework\.boot["']/g)) out.add("spring-boot");
    return [...new Set([...out].map((d) => (/^spring-boot-starter/.test(d) ? "spring-boot" : d)))];
  }

  function depsFromPython(text) {
    const out = new Set();
    // requirements.txt: una por línea · pyproject: "nombre>=1.0" entre comillas
    for (const line of text.split(/\r?\n/)) {
      const l = line.trim();
      if (!l || l.startsWith("#") || l.startsWith("-")) continue;
      const m = l.match(/^([A-Za-z0-9_.-]+)\s*(\[.*\])?\s*([<>=!~;].*)?$/);
      if (m) out.add(m[1].toLowerCase());
    }
    for (const m of text.matchAll(/["']([A-Za-z0-9_.-]+)\s*(\[[^\]]*\])?\s*(?:[<>=!~][^"']*)?["']/g)) out.add(m[1].toLowerCase());
    return [...out];
  }

  /** Devuelve [{name, emoji, desc}] con las tecnologías reconocidas. */
  function detectStack(deps, paths, L, devDeps = []) {
    const out = [];
    const seen = new Set();
    // De las dependencias de desarrollo solo contamos herramientas (tests, linters, empaquetadores…):
    // que una librería use Express en sus pruebas no significa que esté hecha con Express.
    // Primero los frameworks (lo que más dice del proyecto), luego el resto en su orden.
    const all = [...deps, ...devDeps.filter((x) => K.DEV_TOOLS.has(x))];
    const ranked = [...all.filter((x) => K.FRAMEWORKS.has(x.toLowerCase())), ...all.filter((x) => !K.FRAMEWORKS.has(x.toLowerCase()))];
    for (const d of ranked) {
      const k = own(K.STACK, d) || own(K.STACK, d.toLowerCase());
      if (k && !seen.has(k[1])) {
        seen.add(k[1]);
        out.push({ name: prettyName(d), emoji: k[0], desc: k[L + 1] });
      }
    }
    for (const [re, name, emoji, desc] of K.PATH_STACK) {
      if (!out.some((s) => s.name.toLowerCase() === name.toLowerCase()) && paths.some((p) => re.test(p))) {
        out.push({ name, emoji, desc: desc[L] });
      }
    }
    return out;
  }

  const PRETTY = {
    react: "React", "react-dom": "React DOM", next: "Next.js", vue: "Vue", nuxt: "Nuxt", svelte: "Svelte", "@sveltejs/kit": "SvelteKit",
    "@angular/core": "Angular", express: "Express", typescript: "TypeScript", tailwindcss: "Tailwind", vite: "Vite", jest: "Jest",
    vitest: "Vitest", eslint: "ESLint", prettier: "Prettier", "@playwright/test": "Playwright", flask: "Flask", django: "Django",
    fastapi: "FastAPI", torch: "PyTorch", numpy: "NumPy", pandas: "pandas", pytest: "pytest", "discord.js": "discord.js",
    three: "Three.js", "socket.io": "Socket.IO", "@nestjs/core": "NestJS", "@prisma/client": "Prisma", prisma: "Prisma",
    "@reduxjs/toolkit": "Redux Toolkit", "@tanstack/react-query": "React Query", "react-native": "React Native", electron: "Electron",
    "@mui/material": "Material UI", "chart.js": "Chart.js", "@supabase/supabase-js": "Supabase", "@anthropic-ai/sdk": "Claude SDK",
    "scikit-learn": "scikit-learn", sqlalchemy: "SQLAlchemy", pydantic: "Pydantic", jinja2: "Jinja", werkzeug: "Werkzeug",
    wagtail: "Wagtail", streamlit: "Streamlit", "github.com/spf13/cobra": "Cobra", "github.com/spf13/viper": "Viper",
    "github.com/spf13/pflag": "pflag", "github.com/gin-gonic/gin": "Gin", "github.com/labstack/echo": "Echo", "github.com/gofiber/fiber": "Fiber",
    "github.com/go-chi/chi": "chi", "github.com/gorilla/mux": "gorilla/mux", "gorm.io/gorm": "GORM", "github.com/jackc/pgx": "pgx",
    "github.com/stretchr/testify": "Testify", "go.uber.org/zap": "zap", "github.com/sirupsen/logrus": "logrus", "google.golang.org/grpc": "gRPC",
    "github.com/charmbracelet/bubbletea": "Bubble Tea", "github.com/charmbracelet/lipgloss": "Lip Gloss", "github.com/gdamore/tcell": "tcell",
    "github.com/prometheus/client_golang": "Prometheus", "k8s.io/client-go": "client-go", tokio: "Tokio", serde: "Serde", clap: "clap",
    axum: "Axum", "actix-web": "Actix Web", "spring-boot": "Spring Boot", "junit-jupiter": "JUnit", junit: "JUnit", lombok: "Lombok",
    "hibernate-core": "Hibernate", "jackson-databind": "Jackson", "mockito-core": "Mockito", retrofit: "Retrofit", okhttp: "OkHttp", h2: "H2", "mysql-connector-j": "MySQL", postgresql: "PostgreSQL", bevy: "Bevy", tauri: "Tauri", pygame: "Pygame", tensorflow: "TensorFlow", "discord.py": "discord.py", celery: "Celery",
  };
  function prettyName(d) {
    return own(PRETTY, d) || d;
  }

  /** Explica un script de package.json en una frase. */
  function explainScript(name, cmd, L) {
    if (own(K.SCRIPT_NAMES, name)) return K.SCRIPT_NAMES[name][L];
    const base = name.split(/[:-]/)[0];
    for (const [re, why] of K.SCRIPT_CMDS) if (re.test(cmd)) return why[L];
    if (own(K.SCRIPT_NAMES, base)) return K.SCRIPT_NAMES[base][L];
    if (/^pre|^post/.test(name)) return [`Se ejecuta solo antes/después de "${name.replace(/^(pre|post)/, "")}".`, `Runs automatically before/after "${name.replace(/^(pre|post)/, "")}".`][L];
    return ["Un comando personalizado del proyecto.", "A custom project command."][L];
  }

  // ---------- Métricas divertidas ----------

  /** Minutos que tardarías en leer todo el código (≈ 600 caracteres por minuto, leyendo con calma). */
  function readingMinutes(root) {
    let bytes = 0;
    for (const f of allFiles(root)) {
      const info = extInfo(f.name);
      if (info && info[3] && !/\.min\.|(^|\/)(dist|vendor|node_modules)\//.test(f.path)) bytes += f.size || 0;
    }
    return Math.round(bytes / 600);
  }

  function formatDuration(min, L) {
    if (min < 1) return ["< 1 min", "< 1 min"][L];
    if (min < 60) return `${min} min`;
    const h = min / 60;
    if (h < 48) return `${Math.round(h)} h`;
    const d = Math.round(h / 24);
    return [`${d} días`, `${d} days`][L];
  }

  function maxDepth(root) {
    let d = 0;
    walk(root, (n) => { if (!n.dir) d = Math.max(d, n.depth); });
    return d;
  }

  /** Nivel para principiantes, del 1 (muy fácil) al 5 (experto), con los motivos. */
  function difficulty(root, languages) {
    const reasons = [];
    let p = 0;
    const n = root.files;
    const fp = n < 30 ? 0 : n < 150 ? 1 : n < 600 ? 2 : n < 2500 ? 3 : 4;
    p += fp;
    reasons.push({ key: "files", n, sign: fp >= 2 ? 1 : fp === 0 ? -1 : 0 });

    const depth = maxDepth(root);
    if (depth > 6) { p++; reasons.push({ key: "deep", n: depth, sign: 1 }); }

    const total = Object.values(languages || {}).reduce((a, b) => a + b, 0) || 1;
    const langs = Object.values(languages || {}).filter((v) => v / total > 0.05).length;
    if (langs > 3) { p++; reasons.push({ key: "langs", n: langs, sign: 1 }); }

    const top = [...root.children.values()];
    const mono = top.some((c) => c.dir && /^(packages|apps)$/.test(c.name) && c.children.size > 1);
    if (mono) { p++; reasons.push({ key: "monorepo", sign: 1 }); }

    if (!top.some((c) => !c.dir && /^readme/i.test(c.name))) { p++; reasons.push({ key: "noReadme", sign: 1 }); }
    if (top.some((c) => c.dir && /^(docs?|examples?|samples?)$/i.test(c.name))) { p--; reasons.push({ key: "docs", sign: -1 }); }

    return { level: Math.max(1, Math.min(5, p + 1)), reasons };
  }

  /** Lista de buenas prácticas: [{key, ok}] */
  function health(root, repo) {
    const top = [...root.children.values()];
    const has = (re) => top.some((c) => re.test(c.name));
    const anyPath = (re) => { let f = false; walk(root, (n) => { if (!f && re.test(n.path)) f = true; }); return f; };
    const gh = root.children.get(".github");
    const inGh = (re) => !!gh && [...gh.children.values()].some((c) => re.test(c.name));
    return [
      { key: "readme", ok: has(/^readme/i) },
      { key: "license", ok: has(/^(license|licence|copying)/i) || !!(repo && repo.license) },
      { key: "description", ok: !!(repo && repo.description) },
      { key: "tests", ok: anyPath(/(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.\w+$|_test\.(go|py)$/i) },
      { key: "ci", ok: anyPath(/^\.github\/workflows\/|^\.gitlab-ci|^\.circleci\/|^\.travis\.yml$/) },
      { key: "contributing", ok: has(/^contributing/i) || inGh(/^contributing/i) },
      { key: "conduct", ok: has(/^code_of_conduct/i) || inGh(/^code_of_conduct/i) },
      { key: "gitignore", ok: has(/^\.gitignore$/) },
    ];
  }

  // ---------- Análisis de un archivo ----------

  const uniq = (arr) => [...new Set(arr)].filter(Boolean);

  function normalizeImport(spec, ext) {
    if (/^[./]/.test(spec)) return spec;
    if (ext === "py") return spec.split(".")[0];
    if (ext === "go") return spec;
    if (ext === "rs") return /^(crate|self|super)::/.test(spec) ? spec : spec.split("::")[0];
    if (spec.startsWith("node:")) spec = spec.slice(5);
    const parts = spec.split("/");
    return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  }

  /** Rutas de los "use" de Rust, con las llaves desplegadas: "use crate::{a, b::C}" → ["crate::a", "crate::b::C"]. */
  function rustUses(text) {
    const out = [];
    const clean = text.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of clean.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm)) {
      const u = m[1].replace(/\s+as\s+\w+/g, "").replace(/\s+/g, "");
      const expand = (prefix, body) => {
        let depth = 0, cur = "";
        const items = [];
        for (const ch of body) {
          if (ch === "{") depth++;
          if (ch === "}") depth--;
          if (ch === "," && depth === 0) { items.push(cur); cur = ""; } else cur += ch;
        }
        if (cur) items.push(cur);
        for (const it of items) {
          const b = it.indexOf("{");
          if (it === "self") out.push(prefix.replace(/::$/, ""));
          else if (b >= 0) expand(prefix + it.slice(0, b), it.slice(b + 1, it.lastIndexOf("}")));
          else if (it && it !== "*") out.push((prefix + it).replace(/::\*$/, ""));
        }
      };
      const b = u.indexOf("{");
      if (b < 0) out.push(u.replace(/::\*$/, ""));
      else expand(u.slice(0, b), u.slice(b + 1, u.lastIndexOf("}")));
    }
    return out.filter(Boolean);
  }

  /** Cuenta líneas y encuentra funciones, clases e imports con expresiones regulares (sin IA). */
  function analyzeCode(text, ext, opts = {}) {
    const norm = opts.raw ? (s) => s : (s, e) => normalizeImport(s, e);
    const lines = text.split(/\r?\n/);
    const res = { lines: lines.length, functions: [], classes: [], imports: [], todos: 0 };
    res.todos = (text.match(/\b(TODO|FIXME|HACK)\b/g) || []).length;
    const all = (re, g = 1) => [...text.matchAll(re)].map((m) => m[g] || m[g + 1]);
    if (["js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts", "vue", "svelte", "astro"].includes(ext)) {
      res.imports = uniq([
        ...all(/\bimport\s+(?:type\s+)?(?:[\w*${}\s,]+\s+from\s+)?["']([^"']+)["']/g),
        ...all(/\brequire\(\s*["']([^"']+)["']\s*\)/g),
        ...all(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
        ...all(/\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+[\w$]+)?\s+from\s+["']([^"']+)["']/g),
      ]).map((s) => norm(s, ext));
      res.functions = uniq([
        ...all(/\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g),
        ...all(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g),
        ...all(/^\s*(?:exports|module\.exports)\.([A-Za-z_$][\w$]*)\s*=\s*function/gm),
        ...all(/^[ \t]*([a-z][A-Za-z_$]*)\s*=\s*function\b/gm),
        ...all(/^[ \t]*[\w$]+\.prototype\.([A-Za-z_$][\w$]*)\s*=\s*function/gm),
      ]);
      res.classes = uniq(all(/\bclass\s+([A-Za-z_$][\w$]*)/g));
    } else if (ext === "py" || ext === "pyi") {
      res.imports = uniq([...text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)].map((m) => m[1] || m[2]))
        .map((s) => (s.startsWith(".") ? s : norm(s, "py")));
      res.functions = uniq(all(/^\s*(?:async\s+)?def\s+(\w+)/gm));
      res.classes = uniq(all(/^\s*class\s+(\w+)/gm));
    } else if (ext === "go") {
      const block = text.match(/import\s*\(([\s\S]*?)\)/);
      const imps = block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
      res.imports = uniq([...imps, ...all(/^import\s+(?:\w+\s+)?"([^"]+)"/gm)]);
      res.functions = uniq(all(/^func\s+(?:\([^)]*\)\s*)?(\w+)/gm));
      res.classes = uniq(all(/^type\s+(\w+)\s+(?:struct|interface)/gm));
    } else if (ext === "rs") {
      res.imports = uniq(rustUses(text).map((s) => norm(s, "rs")));
      res.functions = uniq(all(/\bfn\s+(\w+)/g));
      res.classes = uniq(all(/\b(?:struct|enum|trait)\s+(\w+)/g));
    } else if (ext === "java" || ext === "kt" || ext === "kts") {
      res.imports = uniq(all(/^\s*import\s+(?:static\s+)?([\w.]+(?:\.\*)?)/gm).map((s) => (opts.raw ? s : s.replace(/\.[A-Z]\w*(\.\w+)*$/, "").replace(/\.\*$/, ""))));
      res.classes = uniq(all(/\b(?:class|interface|enum|record|object)\s+([A-Z]\w*)/g));
      res.functions = uniq([...all(/^\s*(?:(?:public|private|protected|static|final|abstract|synchronized|override|suspend|internal|open)\s+)*[\w<>\[\],?\s]+\s+(\w+)\s*\([^;{]*\)\s*(?:throws[\w\s,.]+)?\{/gm), ...all(/\bfun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?(\w+)\s*\(/g)])
        .filter((f) => !["if", "for", "while", "switch", "catch", "return", "new", "else"].includes(f));
    } else if (["cs", "swift", "dart", "php", "rb", "c", "cpp", "cc", "h", "hpp"].includes(ext)) {
      res.imports = uniq(all(/^\s*(?:import|using|require(?:_relative)?|#include)\s+[<"']?([\w./:\\-]+)/gm));
      res.classes = uniq(all(/\b(?:class|interface|struct|enum|module)\s+([A-Z]\w*)/g));
      res.functions = uniq(all(/^\s*(?:def|func|fun|function)\s+(\w+)/gm));
    }
    res.functions = res.functions.slice(0, 40);
    res.classes = res.classes.slice(0, 20);
    res.imports = res.imports.slice(0, 30);
    return res;
  }

  /** ¿Qué es esta importación? */
  function explainImport(spec, L) {
    if (/^[./]/.test(spec)) return ["Otro archivo de este mismo proyecto.", "Another file from this same project."][L];
    const k = own(K.STACK, spec) || own(K.STACK, spec.toLowerCase());
    if (k) return k[L + 1];
    const b = own(K.BUILTINS, spec);
    if (b) return ["Viene de serie: ", "Built in: "][L] + b[L].charAt(0).toLowerCase() + b[L].slice(1);
    return null;
  }


  // ---------- Lenguajes (sin gastar una consulta a la API) ----------

  /** Bytes por lenguaje a partir del árbol, ignorando carpetas generadas o de terceros. */
  function languagesFromTree(root) {
    const out = {};
    for (const f of allFiles(root)) {
      if (/(^|\/)(node_modules|vendor|third_party|dist|build|out|target)\//.test(f.path) || /\.min\.(js|css)$/.test(f.path)) continue;
      const info = extInfo(f.name);
      if (!info || !info[3]) continue;
      out[info[1]] = (out[info[1]] || 0) + (f.size || 0);
    }
    return out;
  }

  // ---------- README ----------

  const stripMd = (s) => s
    .replace(/<[^>]+>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/\[([^\]]+)\](?![(:])/g, "$1")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  /** Primer párrafo de verdad del README (sin títulos, insignias ni imágenes). */
  function readmeSummary(md, max = 320) {
    if (!md) return "";
    const text = md.replace(/\r/g, "").replace(/```[\s\S]*?```/g, "\n\n").replace(/<!--[\s\S]*?-->/g, "");
    for (const block of text.split(/\n\s*\n/)) {
      let lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      // Un bloque que empieza por una etiqueta HTML es HTML entero (logos, patrocinadores…): fuera.
      if (!lines.length || lines[0].startsWith("<")) continue;
      // Citas y avisos de GitHub ("> [!NOTE]")
      lines = lines.map((l) => l.replace(/^(>\s?)+/, "").replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i, "")).filter(Boolean);
      // Títulos subrayados ("Título" + "-----")
      lines = lines.filter((l, i) => !/^(-{3,}|={3,})$/.test(l) && !(lines[i + 1] && /^(-{3,}|={3,})$/.test(lines[i + 1])));
      if (!lines.length || lines.every((l) => /^(#|!\[|\[!\[|<|\||\[.*\]:\s)/.test(l))) continue;
      const para = stripMd(lines.filter((l) => !/^(#|\||[-*+]\s|\d+\.\s)/.test(l)).join(" "));
      if (para.length < 40 || !/[a-záéíóúñ]{3}/i.test(para)) continue;
      if (para.length <= max) return para;
      const cut = para.slice(0, max);
      const dot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
      return dot > 80 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, "") + "…";
    }
    return "";
  }

  const CMD_RE = /^(npm|npx|pnpm|pnpx|yarn|bun|bunx|deno|pip3?|pipx|python3?|py|uv|poetry|conda|cargo|rustup|go|docker|docker-compose|podman|make|cmake|git clone|brew|apt(-get)?|gem|bundle|rails|composer|php|dotnet|mvn|\.\/mvnw|gradle|\.\/gradlew|flutter|dart|mix|swift|cd)\b/;

  /** Comandos de terminal que aparecen en los bloques de código del README. */
  function readmeCommands(md, max = 8) {
    if (!md) return [];
    const out = [];
    for (const m of md.matchAll(/```[ \t]*(\w*)[^\n]*\n([\s\S]*?)```/g)) {
      const lang = m[1].toLowerCase();
      if (lang && !["bash", "sh", "shell", "console", "zsh", "terminal", "powershell", "ps1", "cmd", "text", "sh-session", "shellsession"].includes(lang)) continue;
      for (let line of m[2].split("\n")) {
        line = line.trim().replace(/^(\$|>|%|#)\s+/, "");
        if (line.length > 140 || !CMD_RE.test(line)) continue;
        if (!out.includes(line)) out.push(line);
        if (out.length >= max) return out;
      }
    }
    return out;
  }

  // ---------- Cómo ponerlo en marcha ----------

  /** Pasos para descargar y arrancar el proyecto en tu ordenador: [{cmd, why}] */
  function runSteps(root, repo, pkg, L) {
    const has = (p) => !!findNode(root, p);
    const T = (es, en) => [es, en][L];
    const steps = [{ cmd: `git clone https://github.com/${repo.full_name}.git\ncd ${repo.name}`, why: T("Descarga el código y entra en la carpeta.", "Download the code and go into the folder.") }];
    const scripts = (pkg && pkg.scripts) || {};

    const isPy = has("pyproject.toml") || has("requirements.txt") || has("setup.py");
    const compose = ["docker-compose.yml", "docker-compose.yaml", "compose.yaml", "compose.yml"].some(has);
    if (has("package.json") && !(isPy && dominantEcosystem(root) === "py")) {
      const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lockb") || has("bun.lock") ? "bun" : "npm";
      steps.push({ cmd: pm === "yarn" ? "yarn" : `${pm} install`, why: T(`Instala las dependencias (usa ${pm}${pm === "npm" ? "" : `, por el archivo de bloqueo que hay en el repo`}).`, `Install the dependencies (it uses ${pm}${pm === "npm" ? "" : `, judging by the lockfile in the repo`}).`) });
      const run = (s) => (pm !== "bun" && (s === "start" || s === "test") ? `${pm} ${s}` : pm === "yarn" ? `yarn ${s}` : `${pm} run ${s}`);
      if (scripts.dev) steps.push({ cmd: run("dev"), why: T("Arranca el proyecto en modo desarrollo.", "Start the project in dev mode.") });
      else if (scripts.start) steps.push({ cmd: run("start"), why: T("Arranca el proyecto.", "Start the project.") });
      else if (scripts.build) steps.push({ cmd: run("build"), why: T("Compila el proyecto.", "Build the project.") });
      if (scripts.test) steps.push({ cmd: run("test"), why: T("Ejecuta las pruebas para comprobar que todo va bien.", "Run the tests to check everything works.") });
    } else if (isPy) {
      const pre = has("uv.lock") ? "uv run " : has("poetry.lock") ? "poetry run " : "";
      if (has("uv.lock")) steps.push({ cmd: "uv sync", why: T("Crea el entorno e instala las dependencias con uv.", "Create the environment and install dependencies with uv.") });
      else if (has("poetry.lock")) steps.push({ cmd: "poetry install", why: T("Instala las dependencias con Poetry.", "Install the dependencies with Poetry.") });
      else {
        steps.push({ cmd: "python -m venv .venv\nsource .venv/bin/activate", why: T("Crea un entorno aislado para no mezclar librerías (en Windows: .venv\\Scripts\\activate).", "Create an isolated environment so libraries don't mix (on Windows: .venv\\Scripts\\activate).") });
        steps.push(has("requirements.txt")
          ? { cmd: "pip install -r requirements.txt", why: T("Instala las librerías que necesita.", "Install the libraries it needs.") }
          : { cmd: "pip install -e .", why: T("Instala el proyecto en modo editable.", "Install the project in editable mode.") });
      }
      if (has("manage.py")) steps.push({ cmd: `${pre}python manage.py runserver`, why: T("Arranca el servidor de Django.", "Start the Django server.") });
      else for (const f of ["main.py", "app.py", "bot.py", "run.py"]) if (has(f)) { steps.push({ cmd: `${pre}python ${f}`, why: T("Ejecuta el programa.", "Run the program.") }); break; }
      if (has("tests") || has("test")) steps.push({ cmd: `${pre}pytest`, why: T("Ejecuta las pruebas (si usa pytest).", "Run the tests (if it uses pytest).") });
    } else if (has("pom.xml") || has("build.gradle") || has("build.gradle.kts")) {
      const boot = ["src/main/resources/application.properties", "src/main/resources/application.yml", "src/main/resources/application.yaml"].some(has);
      if (has("pom.xml")) {
        const mvn = has("mvnw") ? "./mvnw" : "mvn";
        steps.push({ cmd: `${mvn} verify`, why: T("Compila y ejecuta las pruebas con Maven.", "Build and run the tests with Maven.") });
        if (boot) steps.push({ cmd: `${mvn} spring-boot:run`, why: T("Arranca la aplicación de Spring Boot.", "Start the Spring Boot app.") });
      } else {
        const gr = has("gradlew") ? "./gradlew" : "gradle";
        steps.push({ cmd: `${gr} build`, why: T("Compila y ejecuta las pruebas con Gradle.", "Build and run the tests with Gradle.") });
        if (boot) steps.push({ cmd: `${gr} bootRun`, why: T("Arranca la aplicación de Spring Boot.", "Start the Spring Boot app.") });
      }
    } else if (has("Cargo.toml")) {
      steps.push({ cmd: "cargo run", why: T("Compila y ejecuta el proyecto Rust.", "Build and run the Rust project.") });
      steps.push({ cmd: "cargo test", why: T("Ejecuta las pruebas.", "Run the tests.") });
    } else if (has("go.mod")) {
      const cmd = findNode(root, "cmd");
      const sub = cmd && cmd.dir ? [...cmd.children.values()].find((c) => c.dir) : null;
      steps.push({ cmd: sub ? `go run ./cmd/${sub.name}` : "go run .", why: T("Compila y ejecuta el programa Go.", "Build and run the Go program.") });
      steps.push({ cmd: "go test ./...", why: T("Ejecuta las pruebas.", "Run the tests.") });
    } else if (compose) {
      steps.push({ cmd: "docker compose up", why: T("Arranca todos los servicios con Docker.", "Start every service with Docker.") });
    } else if (has("Makefile")) {
      steps.push({ cmd: "make", why: T("Compila usando el Makefile.", "Build using the Makefile.") });
    } else if (has("index.html")) {
      steps.push({ cmd: "python3 -m http.server 8000", why: T("Es una web estática: sírvela y abre http://localhost:8000.", "It's a static site: serve it and open http://localhost:8000.") });
    }
    if (compose && !steps.some((s) => s.cmd.startsWith("docker"))) {
      steps.push({ cmd: "docker compose up", why: T("Alternativa: si tienes Docker, esto lo arranca todo de una vez.", "Alternatively, if you have Docker, this starts everything at once.") });
    }
    return steps;
  }

  // ---------- Quién importa a quién ----------

  const GRAPH_EXTS = new Set(["js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts", "vue", "svelte", "py", "go", "rs", "java", "kt"]);
  // Carpetas que nunca son "el código principal", estén donde estén…
  const SKIP_DIRS = /(^|\/)(node_modules|vendor|third_party|dist|build|out|coverage|fixtures?|__fixtures__|__mocks__|mocks?|tests?|__tests__|spec|e2e|testdata|\.[^/]+)\//i;
  // …y otras que solo descartamos cerca de la raíz (en Java, "samples" o "docs" pueden ser parte del nombre del paquete).
  const SKIP_TOP = /^([^/]+\/){0,1}(examples?|samples?|docs?|documentation|benchmarks?|bench|benches|playground|demo)\//i;
  const SKIP_FILES = /\.(test|spec|stories|d)\.\w+$|\.min\.js$|^test_|_test\.(py|go)$|Tests?\.(java|kt)$|(^|\/)conftest\.py$/i;

  /** Archivos de código que merece la pena leer para el grafo (los de la parte principal primero). */
  function graphCandidates(root, max = 250) {
    const out = [];
    for (const f of allFiles(root)) {
      if (!GRAPH_EXTS.has(extOf(f.name)) || SKIP_DIRS.test(f.path) || SKIP_TOP.test(f.path) || SKIP_FILES.test(f.name) || (f.size || 0) > 300000) continue;
      const main = /(^|\/)(src|lib|app|packages\/[^/]+\/src|source|core|server|client)\//.test(f.path) ? -3 : 0;
      out.push({ path: f.path, score: f.depth + main, size: f.size || 0 });
    }
    out.sort((a, b) => a.score - b.score || a.size - b.size);
    return out.slice(0, max).map((f) => f.path);
  }

  const JS_EXTS = ["", ".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".mts", ".vue", ".svelte", ".json",
    "/index.js", "/index.ts", "/index.jsx", "/index.tsx", "/index.mjs", "/index.vue"];

  function joinPath(baseParts, rel) {
    const out = [...baseParts];
    for (const p of rel.split("/")) {
      if (!p || p === ".") continue;
      if (p === "..") out.pop(); else out.push(p);
    }
    return out.join("/");
  }

  /** Convierte un import ("./utils", "@/lib/x", ".views", "flask.app") en una ruta del repo, o null. */
  function resolveImport(from, spec, exists, ctx = {}) {
    const dir = from.split("/").slice(0, -1);
    const isPy = /\.pyi?$/.test(from);
    if (from.endsWith(".go")) return resolveGo(spec, ctx);
    if (/\.(java|kt)$/.test(from)) return resolveJava(spec, ctx);
    if (from.endsWith(".rs")) return resolveRust(from, spec, exists);
    const tryAll = (bases, exts) => {
      for (const b of bases) for (const e of exts) { const p = b + e; if (p && exists(p)) return p; }
      return null;
    };
    if (isPy) {
      if (spec.startsWith(".")) {
        const dots = spec.match(/^\.+/)[0].length;
        const base = joinPath(dir.slice(0, dir.length - (dots - 1)), spec.slice(dots).split(".").filter(Boolean).join("/"));
        return tryAll([base], [".py", "/__init__.py"]);
      }
      const rel = spec.split(".").join("/");
      return tryAll(["", "src/", "lib/", "app/"].map((p) => p + rel), [".py", "/__init__.py"]);
    }
    let bases;
    if (spec.startsWith(".") || spec.startsWith("/")) bases = [spec.startsWith("/") ? joinPath([], spec) : joinPath(dir, spec)];
    else if (/^[@~#]\//.test(spec)) bases = [`src/${spec.slice(2)}`, spec.slice(2), `app/${spec.slice(2)}`];
    else if (spec.startsWith("$lib/")) bases = [`src/lib/${spec.slice(5)}`];
    else return null;
    // "./x.js" en TypeScript suele apuntar a "./x.ts"
    const stripped = bases.map((b) => b.replace(/\.(js|mjs|cjs)$/, ""));
    return tryAll([...bases, ...stripped], JS_EXTS);
  }

  /** Go importa paquetes (carpetas): "github.com/spf13/cobra/doc" → "doc" si el módulo es github.com/spf13/cobra. */
  function resolveGo(spec, ctx) {
    const mod = ctx.goModule;
    if (!mod || !(spec === mod || spec.startsWith(mod + "/"))) return null;
    const rel = spec.slice(mod.length).replace(/^\//, "") || ".";
    return ctx.isDir && ctx.isDir(rel) ? rel : null;
  }

  /** Índice "org/acme/Foo" → "src/main/java/org/acme/Foo.java" (por sufijos, porque la raíz de paquetes varía). */
  function javaIndex(ctx) {
    if (ctx._java) return ctx._java;
    const idx = new Map();
    for (const p of ctx.files || []) {
      const m = p.match(/^(.*)\.(java|kt)$/);
      if (!m) continue;
      const segs = m[1].split("/");
      for (let i = segs.length - 1; i >= 0; i--) {
        const key = segs.slice(i).join("/");
        idx.set(key, idx.has(key) && idx.get(key) !== p ? null : p); // null = ambiguo
      }
    }
    ctx._java = idx;
    return idx;
  }

  /** Java/Kotlin: "org.acme.model.Owner" → el archivo de esa clase dentro del repo. */
  function resolveJava(spec, ctx) {
    const idx = javaIndex(ctx);
    const parts = spec.replace(/\.\*$/, "").split(".");
    // "org.acme.Owner.Inner" o "import static org.acme.Util.method": probamos quitando trozos del final
    for (let k = parts.length; k >= 2; k--) {
      const hit = idx.get(parts.slice(0, k).join("/"));
      if (hit) return hit;
    }
    return null;
  }

  /** Rust: "crate::flags::parse", "super::x", "self::y" → el archivo del módulo (x.rs o x/mod.rs). */
  function resolveRust(from, spec, exists) {
    const segs = spec.split("::");
    const dir = from.split("/").slice(0, -1);
    const file = from.split("/").pop();
    let base;
    if (segs[0] === "crate") {
      // La raíz del crate es la carpeta más cercana que tenga lib.rs o main.rs
      for (let i = dir.length; i >= 0 && base === undefined; i--) {
        const d = dir.slice(0, i).join("/");
        if (exists(`${d ? d + "/" : ""}lib.rs`) || exists(`${d ? d + "/" : ""}main.rs`)) base = dir.slice(0, i);
      }
      if (base === undefined) return null;
      segs.shift();
    } else if (segs[0] === "self" || segs[0] === "super") {
      base = /^(mod|lib|main)\.rs$/.test(file) ? [...dir] : [...dir, file.replace(/\.rs$/, "")];
      if (segs[0] === "self") segs.shift();
      while (segs[0] === "super") { base.pop(); segs.shift(); }
    } else return null;
    for (let k = segs.length; k >= 1; k--) {
      const p = [...base, ...segs.slice(0, k)].join("/");
      if (exists(`${p}.rs`)) return `${p}.rs`;
      if (exists(`${p}/mod.rs`)) return `${p}/mod.rs`;
    }
    return null;
  }

  /** Grafo de imports entre archivos del repo a partir de su contenido. */
  function importGraph(texts, exists, ctx = {}) {
    const inbound = new Map(), outbound = new Map();
    for (const [path, text] of texts) {
      const ext = extOf(path);
      const { imports } = analyzeCode(text, ext, { raw: true });
      const targets = new Set();
      for (const spec of imports) {
        const to = resolveImport(path, spec, exists, ctx);
        // En Go, los archivos de un mismo paquete no "se importan" entre sí
        if (to && to !== path && !(path.endsWith(".go") && to === (path.split("/").slice(0, -1).join("/") || "."))) targets.add(to);
      }
      // Java/Kotlin: las clases del mismo paquete se usan sin import. Las buscamos por su nombre.
      if (/\.(java|kt)$/.test(path) && ctx.listDir) {
        const dir = path.split("/").slice(0, -1).join("/");
        const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
        for (const name of ctx.listDir(dir)) {
          const m = name.match(/^([A-Z]\w*)\.(java|kt)$/);
          const sib = `${dir}/${name}`;
          if (m && sib !== path && new RegExp(`\\b${m[1]}\\b`).test(code)) targets.add(sib);
        }
      }
      outbound.set(path, targets);
      for (const to of targets) {
        if (!inbound.has(to)) inbound.set(to, new Set());
        inbound.get(to).add(path);
      }
    }
    return { inbound, outbound };
  }

  /** Los archivos de los que más depende el resto: [{path, count}] */
  function keyFiles(graph, n = 6) {
    return [...graph.inbound.entries()]
      .filter(([p, set]) => set.size >= 2 && !/\.json$/.test(p))
      .map(([path, set]) => ({ path, count: set.size }))
      .sort((a, b) => b.count - a.count || a.path.length - b.path.length)
      .slice(0, n);
  }

  // ---------- Treemap ----------

  /** Algoritmo "squarified": reparte un rectángulo en bloques lo más cuadrados posible. */
  function squarify(items, rect) {
    const out = [];
    const list = items.filter((i) => i.value > 0);
    const total = list.reduce((s, i) => s + i.value, 0);
    if (!total || rect.w <= 0 || rect.h <= 0) return out;
    const scale = (rect.w * rect.h) / total;
    const queue = list.map((i) => ({ ...i, area: i.value * scale }));
    let row = [];
    const worst = (r, side) => {
      const s = r.reduce((a, i) => a + i.area, 0);
      let max = -Infinity, min = Infinity;
      for (const i of r) { if (i.area > max) max = i.area; if (i.area < min) min = i.area; }
      return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
    };
    const place = (r) => {
      const s = r.reduce((a, i) => a + i.area, 0);
      if (rect.w >= rect.h) {
        const cw = s / rect.h;
        let y = rect.y;
        for (const i of r) { const h = i.area / cw; out.push({ ...i, x: rect.x, y, w: cw, h }); y += h; }
        rect = { x: rect.x + cw, y: rect.y, w: rect.w - cw, h: rect.h };
      } else {
        const ch = s / rect.w;
        let x = rect.x;
        for (const i of r) { const w = i.area / ch; out.push({ ...i, x, y: rect.y, w, h: ch }); x += w; }
        rect = { x: rect.x, y: rect.y + ch, w: rect.w, h: rect.h - ch };
      }
    };
    while (queue.length) {
      const side = Math.min(rect.w, rect.h);
      if (!row.length || worst([...row, queue[0]], side) <= worst(row, side)) row.push(queue.shift());
      else { place(row); row = []; }
    }
    if (row.length) place(row);
    return out;
  }

  const api = {
    parseRepo, extOf, buildTree, sortedChildren, walk, allFiles, findNode, extInfo, describe, detectProjectType,
    startSteps, depsFromPackageJson, depsFromPython, detectStack, prettyName, explainScript, readingMinutes,
    formatDuration, maxDepth, difficulty, health, analyzeCode, explainImport, squarify,
    normalizeImport, rustUses, depsFromJvm, depsFromGoMod, depsFromCargo, dominantEcosystem, languagesFromTree, readmeSummary, readmeCommands, runSteps, graphCandidates, resolveImport, importGraph, keyFiles,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
