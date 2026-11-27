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
    if (!path) return root;
    let n = root;
    for (const p of path.split("/")) {
      n = n && n.children.get(p);
      if (!n) return null;
    }
    return n;
  }

  // ---------- Explicaciones ----------

  function extInfo(name) {
    return K.EXTENSIONS[extOf(name)] || null;
  }

  function describe(node, L) {
    const lower = node.name.toLowerCase();
    if (node.dir) {
      const f = K.FOLDERS[node.name] || K.FOLDERS[lower];
      if (f) return f[L];
      if (/tests?$|^tests?[-_]/.test(lower)) return ["Pruebas automáticas.", "Automated tests."][L];
      const top = Object.entries(node.exts).sort((a, b) => b[1] - a[1])[0];
      if (top && K.EXTENSIONS[top[0]]) return [`Sobre todo archivos de ${K.EXTENSIONS[top[0]][0]}.`, `Mostly ${K.EXTENSIONS[top[0]][1]} files.`][L];
      return "";
    }
    if (K.FILES[lower]) return K.FILES[lower][L];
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
    for (const [re, label] of K.PROJECT_TYPES) if (paths.some((p) => re.test(p))) return label[L];
    return null;
  }

  /** Lista ordenada de "por dónde empezar". */
  function startSteps(root, repoName, L) {
    const top = [...root.children.values()];
    const files = allFiles(root).map((n) => n.path);
    const steps = [];
    const seen = new Set();
    const add = (path, why, dir = false) => { if (!seen.has(path)) { seen.add(path); steps.push({ path, why, dir }); } };

    const readme = top.find((c) => !c.dir && /^readme/i.test(c.name));
    if (readme) add(readme.path, ["Empieza aquí: explica qué es el proyecto y cómo usarlo.", "Start here: it explains what the project is and how to use it."][L]);

    for (const [re, why] of K.MANIFESTS) {
      const f = top.find((c) => !c.dir && re.test(c.name));
      if (f) { add(f.path, why[L]); break; }
    }

    const entries = [];
    const rn = repoName.toLowerCase().replace(/[-_.]?js$/, "");
    for (const p of files) {
      const segs = p.split("/");
      const base = segs[segs.length - 1].replace(/\.\w+$/, "").toLowerCase();
      if (/(^|\/)(test|tests|__tests__|examples?|docs?|node_modules|vendor|dist|build)\//i.test(p)) continue;
      if (rn && base === rn && segs.length <= 3) {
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
      return { pkg, deps: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }) };
    } catch {
      return { pkg: null, deps: [] };
    }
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
  function detectStack(deps, paths, L) {
    const out = [];
    const seen = new Set();
    for (const d of deps) {
      const k = K.STACK[d] || K.STACK[d.toLowerCase()];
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
  };
  function prettyName(d) {
    return PRETTY[d] || d.charAt(0).toUpperCase() + d.slice(1);
  }

  /** Explica un script de package.json en una frase. */
  function explainScript(name, cmd, L) {
    if (K.SCRIPT_NAMES[name]) return K.SCRIPT_NAMES[name][L];
    const base = name.split(/[:-]/)[0];
    for (const [re, why] of K.SCRIPT_CMDS) if (re.test(cmd)) return why[L];
    if (K.SCRIPT_NAMES[base]) return K.SCRIPT_NAMES[base][L];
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
    if (ext === "go" || ext === "rs") return spec;
    if (spec.startsWith("node:")) spec = spec.slice(5);
    const parts = spec.split("/");
    return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  }

  /** Cuenta líneas y encuentra funciones, clases e imports con expresiones regulares (sin IA). */
  function analyzeCode(text, ext) {
    const lines = text.split(/\r?\n/);
    const res = { lines: lines.length, functions: [], classes: [], imports: [], todos: 0 };
    res.todos = (text.match(/\b(TODO|FIXME|HACK)\b/g) || []).length;
    const all = (re, g = 1) => [...text.matchAll(re)].map((m) => m[g] || m[g + 1]);
    if (["js", "mjs", "cjs", "jsx", "ts", "tsx", "mts", "cts", "vue", "svelte", "astro"].includes(ext)) {
      res.imports = uniq([
        ...all(/\bimport\s+(?:type\s+)?(?:[\w*${}\s,]+\s+from\s+)?["']([^"']+)["']/g),
        ...all(/\brequire\(\s*["']([^"']+)["']\s*\)/g),
        ...all(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
      ]).map((s) => normalizeImport(s, ext));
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
        .map((s) => (s.startsWith(".") ? s : normalizeImport(s, "py")));
      res.functions = uniq(all(/^\s*(?:async\s+)?def\s+(\w+)/gm));
      res.classes = uniq(all(/^\s*class\s+(\w+)/gm));
    } else if (ext === "go") {
      const block = text.match(/import\s*\(([\s\S]*?)\)/);
      const imps = block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
      res.imports = uniq([...imps, ...all(/^import\s+(?:\w+\s+)?"([^"]+)"/gm)]);
      res.functions = uniq(all(/^func\s+(?:\([^)]*\)\s*)?(\w+)/gm));
      res.classes = uniq(all(/^type\s+(\w+)\s+(?:struct|interface)/gm));
    } else if (ext === "rs") {
      res.imports = uniq(all(/^\s*use\s+([\w:]+)/gm).map((s) => s.split("::")[0]));
      res.functions = uniq(all(/\bfn\s+(\w+)/g));
      res.classes = uniq(all(/\b(?:struct|enum|trait)\s+(\w+)/g));
    } else if (["java", "kt", "cs", "swift", "dart", "php", "rb", "c", "cpp", "cc", "h", "hpp"].includes(ext)) {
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
    const k = K.STACK[spec] || K.STACK[spec.toLowerCase()];
    if (k) return k[L + 1];
    const b = K.BUILTINS[spec];
    if (b) return ["Viene de serie: ", "Built in: "][L] + b[L].charAt(0).toLowerCase() + b[L].slice(1);
    return null;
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
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
