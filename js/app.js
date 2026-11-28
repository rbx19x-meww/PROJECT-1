/*
 * Mapache — la interfaz.
 * Pide a la API de GitHub los datos del repo y su árbol de archivos (2 o 3 consultas)
 * y lee el contenido de los archivos desde raw.githubusercontent.com, que no gasta consultas.
 * No hay servidor: todo pasa en el navegador.
 */
(function () {
  "use strict";
  const C = window.Core;
  const K = window.Knowledge;
  const $ = (sel) => document.querySelector(sel);

  // Colores de mapa topográfico: bosque, naranja, lago, ocre, ciruela, musgo…
  const PALETTE = ["#2f5d50", "#c2410c", "#35658f", "#87600f", "#6b4f8a", "#4d7c0f", "#9f1239", "#0f766e", "#7c5c3b", "#4b5563"];
  const TREE_LIMIT = 80;
  const VIEW_LINES = 1500;
  const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
  const CACHE_MIN = 15;
  const GRAPH_MAX = 250;

  const S = {
    lang: I18n.detectLang(),
    data: null,
    mapPath: [],
    files: new Map(),
    viewer: { stack: [], tour: null, current: null },
  };
  const L = () => (S.lang === "es" ? 0 : 1);

  // ---------- Utilidades ----------

  function t(key, vars) {
    // Singular: si n vale 1 y existe "clave_one", se usa esa ("1 archivo", no "1 archivos").
    if (vars && Number(String(vars.n).replace(/\D/g, "")) === 1 && I18n.STRINGS[S.lang][`${key}_one`] != null) key = `${key}_one`;
    let s = I18n.STRINGS[S.lang][key];
    if (s == null) s = I18n.STRINGS.es[key] ?? key;
    if (vars && typeof s === "string") for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
    return s;
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "style") node.style.cssText = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false || c === "") continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  /** Como replaceChildren, pero ignora null/false/"" para poder escribir condiciones en línea. */
  function put(target, ...kids) {
    target.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ""));
    return target;
  }

  const fmt = (n) => Number(n).toLocaleString(S.lang);
  const nFiles = (n) => t("nFiles", { n: fmt(n) });
  const kb = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${fmt(Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } },
  };

  function setStatus(msg, kind) {
    const s = $("#status");
    s.classList.toggle("error", kind === "error");
    if (!msg) { s.replaceChildren(); return; }
    put(s, msg, kind === "loading" ? el("div", { class: "loading-bar" }, el("i")) : null);
  }

  async function copyText(text, btn, label) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const tmp = el("textarea", { style: "position:fixed;opacity:0" }, text);
      document.body.append(tmp);
      tmp.select();
      document.execCommand("copy");
      tmp.remove();
    }
    if (btn) {
      btn.textContent = t("copied");
      setTimeout(() => { btn.textContent = label; }, 1600);
    }
  }

  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  // Las ramas pueden llevar "/" (feature/x): se codifica cada trozo, no la barra.
  const ghBlob = (p) => `https://github.com/${S.data.repo.full_name}/blob/${encPath(S.data.branch)}/${encPath(p)}`;
  const ghTree = (p) => `https://github.com/${S.data.repo.full_name}/tree/${encPath(S.data.branch)}/${encPath(p)}`;
  const rawUrl = (p) => `https://raw.githubusercontent.com/${S.data.repo.full_name}/${encPath(S.data.branch)}/${encPath(p)}`;
  // raw.githubusercontent.com sirve los SVG como texto plano y el navegador no los pinta; jsDelivr los sirve bien.
  const imgUrl = (p) => (/\.svg$/i.test(p) && !S.data.branch.includes("/")
    ? `https://cdn.jsdelivr.net/gh/${S.data.repo.full_name}@${encodeURIComponent(S.data.branch)}/${encPath(p)}`
    : rawUrl(p));
  const appUrl = () => location.origin + location.pathname;
  const branchParam = () => (S.data.branch !== S.data.repo.default_branch ? `&branch=${encodeURIComponent(S.data.branch)}` : "");
  const shareUrl = () => `${appUrl()}?repo=${S.data.repo.full_name}${branchParam()}`;
  const encFile = (p) => encodeURIComponent(p).replace(/%2F/g, "/");
  const fileUrl = (p) => `${shareUrl()}&file=${encFile(p)}`;

  // ---------- GitHub ----------

  class GhError extends Error {
    constructor(key, n) { super(key); this.key = key; this.n = n; }
  }

  async function api(path) {
    const headers = { Accept: "application/vnd.github+json" };
    const token = store.get("mapache-token");
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(`https://api.github.com${path}`, { headers });
    } catch {
      throw new GhError("errNetwork");
    }
    const left = res.headers.get("x-ratelimit-remaining");
    if (left != null) { S.rateLeft = left; renderRate(); }
    if (res.ok) return { json: await res.json(), headers: res.headers };
    if (res.status === 404) throw new GhError("errNotFound");
    if (res.status === 409) throw new GhError("errEmpty");
    if (res.status === 401) throw new GhError("errToken");
    if (res.status === 403 || res.status === 429) throw new GhError(left === "0" || res.status === 429 ? "errRate" : "errNotFound");
    throw new GhError("errGeneric", res.status);
  }

  /** Contenido de un archivo. La caché va por URL completa para que nunca se mezclen archivos de repos distintos. */
  function renderRate() {
    $("#rate").textContent = S.rateLeft != null ? t("rateLeft", { n: S.rateLeft }) : "";
  }

  async function fetchRaw(path) {
    const url = rawUrl(path);
    if (S.files.has(url)) return S.files.get(url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    if (S.files.size > 600) S.files.clear();
    S.files.set(url, text);
    return text;
  }

  function lastPage(link) {
    const m = link && link.match(/[?&]page=(\d+)>;\s*rel="last"/);
    return m ? Number(m[1]) : null;
  }

  const CACHE_PREFIX = "mapache-cache-v2:";
  const CACHE_KEEP = 4;

  /** Guarda un repo en localStorage sin pasarse: como mucho CACHE_KEEP repos, y si no cabe se borra la caché antigua. */
  function cacheSave(key, str) {
    if (str.length > 1.5e6) return;
    let index = [];
    try { index = JSON.parse(store.get("mapache-cache-index") || "[]"); } catch { /* nada */ }
    index = [key, ...index.filter((k) => k !== key)];
    for (const old of index.splice(CACHE_KEEP)) store.del(old);
    if (!store.set(key, str)) {
      // Lleno: borramos toda la caché (también la de versiones anteriores) y lo intentamos una vez más.
      try { Object.keys(localStorage).filter((k) => k.startsWith("mapache-cache")).forEach((k) => store.del(k)); } catch { /* nada */ }
      index = [key];
      if (!store.set(key, str)) return;
    }
    store.set("mapache-cache-index", JSON.stringify(index));
  }

  async function loadRepo(parsed) {
    const key = `${CACHE_PREFIX}${parsed.owner}/${parsed.name}${parsed.branch ? "@" + parsed.branch : ""}`.toLowerCase();
    try {
      const c = JSON.parse(store.get(key) || "null");
      if (c && Date.now() - c.time < CACHE_MIN * 60e3) return c;
    } catch { /* caché rota */ }

    const { json: repo } = await api(`/repos/${parsed.owner}/${parsed.name}`);
    const branch = parsed.branch || repo.default_branch;
    const wantsIssues = repo.has_issues && repo.open_issues_count > 0;
    const [tree, gfi] = await Promise.all([
      api(`/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`),
      wantsIssues
        ? api(`/repos/${repo.full_name}/issues?labels=${encodeURIComponent("good first issue")}&state=open&per_page=1`)
          .then((r) => lastPage(r.headers.get("link")) ?? (Array.isArray(r.json) ? r.json.length : 0))
          .catch(() => null)
        : Promise.resolve(0),
    ]);
    const data = {
      time: Date.now(), branch, gfi,
      repo: {
        name: repo.name, full_name: repo.full_name, html_url: repo.html_url, description: repo.description,
        stargazers_count: repo.stargazers_count, forks_count: repo.forks_count, language: repo.language,
        default_branch: repo.default_branch, license: repo.license && { spdx_id: repo.license.spdx_id },
        owner: { login: repo.owner.login, avatar_url: repo.owner.avatar_url }, homepage: repo.homepage,
        has_issues: repo.has_issues, archived: repo.archived, pushed_at: repo.pushed_at,
      },
      tree: tree.json.tree.map((e) => (e.type === "blob" ? { path: e.path, type: "blob", size: e.size } : { path: e.path, type: e.type })),
      truncated: !!tree.json.truncated,
    };
    cacheSave(key, JSON.stringify(data));
    return data;
  }

  // ---------- Flujo principal ----------

  let loadSeq = 0;
  async function explain(input, { push = true, file = null, branch = null } = {}) {
    const parsed = C.parseRepo(input);
    if (!parsed) { setStatus(t("errInvalid"), "error"); return; }
    if (branch) parsed.branch = branch;
    const seq = ++loadSeq;
    const btn = $("#form button");
    btn.disabled = true;
    setStatus(t("loading", { repo: `${parsed.owner}/${parsed.name}` }), "loading");
    try {
      const raw = await loadRepo(parsed);
      if (seq !== loadSeq) return;
      const root = C.buildTree(raw.tree, raw.repo.name);
      S.data = {
        ...raw, root, seq,
        paths: raw.tree.map((e) => e.path),
        languages: C.languagesFromTree(root),
        deps: [], devDeps: [], pkg: null, readme: null, graph: null, keys: null,
      };
      S.mapPath = [];
      S.files.clear();

      const url = `${location.pathname}?repo=${raw.repo.full_name}${parsed.branch ? `&branch=${encodeURIComponent(parsed.branch)}` : ""}${file ? `&file=${encFile(file)}` : ""}`;
      if (push && url !== location.pathname + location.search) history.pushState(null, "", url);
      lastSearch = location.search;
      $("#q").value = raw.repo.full_name;
      remember(raw.repo.full_name);

      document.body.classList.add("has-repo");
      $("#out").hidden = false;
      setStatus("");
      renderAll();
      if (!file) $("#summary").scrollIntoView({ behavior: "smooth", block: "start" });
      else if (C.findNode(root, file)) openFile(file);

      loadExtras(seq);
      buildGraph(seq);
    } catch (err) {
      if (seq !== loadSeq) return;
      setStatus(err instanceof GhError ? t(err.key, { n: err.n }) : t("errGeneric", { n: "?" }), "error");
      if (!(err instanceof GhError)) console.error(err);
    } finally {
      if (seq === loadSeq) btn.disabled = false;
    }
  }

  /** README y archivos de dependencias. Llegan después del primer pintado y lo completan. */
  async function loadExtras(seq) {
    const d = S.data;
    const top = [...d.root.children.values()];
    const readme = top.find((c) => !c.dir && /^readme(\.(md|markdown|rst|txt))?$/i.test(c.name));
    const jobs = [];
    if (readme) jobs.push(fetchRaw(readme.path).then((txt) => { d.readme = txt; }));
    if (d.root.children.get("package.json")) {
      jobs.push(fetchRaw("package.json").then((txt) => {
        const { pkg, deps, devDeps } = C.depsFromPackageJson(txt);
        d.pkg = pkg;
        d.deps.push(...deps);
        d.devDeps.push(...devDeps);
      }));
    }
    // requirements.txt suele incluir otros con "-r requirements/base.txt", que a su vez incluyen más: los seguimos (hasta 3 niveles).
    const seenReq = new Set();
    const readReqs = async (path, depth) => {
      if (depth > 3 || seenReq.has(path) || !C.findNode(d.root, path)) return;
      seenReq.add(path);
      const txt = await fetchRaw(path);
      d.deps.push(...C.depsFromPython(txt));
      const dir = path.split("/").slice(0, -1);
      const includes = [...txt.matchAll(/^\s*-[rc]\s+(\S+)/gm)].map((m) => [...dir, ...m[1].split("/")].filter((s) => s && s !== ".").join("/")).slice(0, 6);
      await Promise.allSettled(includes.map((p) => readReqs(p, depth + 1)));
    };
    if (d.root.children.get("requirements.txt")) jobs.push(readReqs("requirements.txt", 0));
    if (d.root.children.get("pyproject.toml")) jobs.push(fetchRaw("pyproject.toml").then((txt) => d.deps.push(...C.depsFromPython(txt))));
    for (const f of ["pom.xml", "build.gradle", "build.gradle.kts", "app/build.gradle", "app/build.gradle.kts"]) {
      if (C.findNode(d.root, f)) jobs.push(fetchRaw(f).then((txt) => d.deps.push(...C.depsFromJvm(txt))));
    }
    if (d.root.children.get("go.mod")) jobs.push(fetchRaw("go.mod").then((txt) => d.deps.push(...C.depsFromGoMod(txt))));
    // Rust: el Cargo.toml de la raíz y los de los crates del workspace (crates/x/Cargo.toml…)
    const cargos = d.paths.filter((p) => /^([^/]+\/){0,2}Cargo\.toml$/.test(p) && !/(^|\/)(tests?|examples?|benches|fuzz)\//.test(p)).slice(0, 10);
    for (const f of cargos) jobs.push(fetchRaw(f).then((txt) => d.deps.push(...C.depsFromCargo(txt))));
    await Promise.allSettled(jobs);
    if (seq !== loadSeq) return;
    renderSummary();
    renderStack();
    renderScripts();
    renderRun();
  }

  /** Lo que el grafo necesita saber del repo: el nombre del módulo de Go y qué rutas son carpetas. */
  async function graphCtx(d) {
    let goModule = null;
    if (d.root.children.get("go.mod")) {
      try { goModule = ((await fetchRaw("go.mod")).match(/^module\s+(\S+)/m) || [])[1] || null; } catch { /* sin go.mod legible */ }
    }
    return {
      goModule,
      files: d.paths,
      isDir: (p) => { const n = C.findNode(d.root, p); return !!n && n.dir; },
      listDir: (p) => { const n = C.findNode(d.root, p); return n && n.dir ? [...n.children.keys()] : []; },
    };
  }

  /** Lee el código y averigua quién importa a quién. */
  async function buildGraph(seq) {
    const d = S.data;
    const box = $("#keys");
    const candidates = C.graphCandidates(d.root, GRAPH_MAX);
    if (!candidates.length) { d.keys = []; renderKeys(); return; }
    const texts = new Map();
    let done = 0;
    const progress = el("p", { class: "note" }, t("keysLoading", { n: 0, total: candidates.length }));
    put(box, progress, el("div", { class: "loading-bar" }, el("i")));
    const queue = [...candidates];
    const worker = async () => {
      while (queue.length) {
        const p = queue.shift();
        try { texts.set(p, await fetchRaw(p)); } catch { /* lo saltamos */ }
        if (seq !== loadSeq) return;
        done++;
        if (done % 5 === 0 || done === candidates.length) progress.textContent = t("keysLoading", { n: done, total: candidates.length });
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    if (seq !== loadSeq) return;
    if (!texts.size) { put(box, el("p", { class: "note" }, t("keysFailed"))); d.keys = null; return; }
    const exists = (p) => { const n = C.findNode(d.root, p); return !!n && !n.dir; };
    d.graphCtx = await graphCtx(d);
    if (seq !== loadSeq) return;
    d.graph = C.importGraph(texts, exists, d.graphCtx);
    d.keys = C.keyFiles(d.graph, 8);
    renderKeys();
    renderTour();
    renderShare();
    // Si hay un archivo abierto, le añadimos "Lo usan" sin moverle el scroll a nadie.
    if (viewer.open && S.viewer.current) addUsedBy(S.viewer.current.path);
  }

  function renderAll() {
    if (!S.data) return;
    document.title = `${S.data.repo.full_name} · Mapache`;
    renderSummary();
    renderTour();
    renderKeys();
    renderRun();
    renderDifficulty();
    renderHealth();
    renderStack();
    renderScripts();
    renderMap();
    renderTree();
    renderContribute();
    renderShare();
  }

  // ---------- Resumen ----------

  function langColor(name) {
    const hit = Object.values(K.EXTENSIONS).find((e) => e[1] === name || e[0] === name);
    return hit ? hit[2] : "#8a847a";
  }

  /** Nombre del lenguaje en el idioma de la interfaz (las claves internas van en inglés). */
  function langLabel(name) {
    const hit = Object.values(K.EXTENSIONS).find((e) => e[1] === name);
    return hit ? hit[L()] : name;
  }

  function topLanguages(n = 6) {
    const langs = S.data.languages;
    const total = Object.values(langs).reduce((a, b) => a + b, 0);
    const list = Object.entries(langs).sort((a, b) => b[1] - a[1]).filter(([, v], i) => i === 0 || v / total >= 0.001).slice(0, n);
    return { total, list };
  }

  function renderSummary() {
    const { repo, root, paths, truncated, readme } = S.data;
    let folders = 0;
    C.walk(root, (n) => { if (n.dir) folders++; });
    const type = C.detectProjectType(paths, L());
    const { total, list } = topLanguages(6);
    const summary = C.readmeSummary(readme || "");
    const showQuote = summary && (!repo.description || !summary.toLowerCase().startsWith(repo.description.toLowerCase().slice(0, 30)));
    const lic = repo.license && repo.license.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : null;

    put($("#summary"),
      el("div", { class: "sum-head" },
        el("img", { class: "avatar", src: `${repo.owner.avatar_url}${repo.owner.avatar_url.includes("?") ? "&" : "?"}s=104`, alt: "", width: 52, height: 52 }),
        el("div", {},
          el("h2", {}, el("a", { href: repo.html_url, target: "_blank", rel: "noopener" }, el("span", { class: "owner" }, `${repo.owner.login}/`), repo.name)),
          el("p", { class: "meta-line" },
            el("span", {}, `★ ${fmt(repo.stargazers_count)} ${t("stars")}`),
            lic ? el("span", {}, lic) : null,
            type ? el("span", {}, type) : null,
            S.data.branch !== repo.default_branch ? el("span", {}, `${S.data.branch}`) : null))),
      el("p", { class: "desc" }, repo.description || t("noDescription")),
      showQuote ? el("blockquote", { class: "readme-quote" }, el("small", {}, t("readmeSays")), el("p", {}, summary)) : null,
      el("div", { class: "stats" },
        stat(fmt(root.files), root.files === 1 ? t("file") : t("files")),
        stat(fmt(folders), t("folders")),
        stat(repo.language || "—", t("mainLang")),
        el("div", { class: "stat", title: t("readTimeHint") }, el("b", {}, C.formatDuration(C.readingMinutes(root), L())), el("span", {}, t("readTime")))),
      total ? el("div", { class: "langbar", role: "img", "aria-label": list.map(([n, v]) => `${langLabel(n)} ${pct(v, total)}`).join(", ") },
        list.map(([n, v]) => el("span", { title: `${langLabel(n)} ${pct(v, total)}`, style: `flex:${v};background:${langColor(n)}` }))) : null,
      total ? el("div", { class: "legend" }, list.map(([n, v]) => el("span", {}, el("i", { class: "dot", style: `background:${langColor(n)}` }), `${langLabel(n)} ${pct(v, total)}`))) : null,
      truncated ? el("p", { class: "note" }, t("truncated")) : null,
    );
  }

  const pct = (v, total) => `${((v / total) * 100).toFixed(v / total < 0.1 ? 1 : 0)}%`;
  const stat = (v, label) => el("div", { class: "stat" }, el("b", {}, v), el("span", {}, label));

  // ---------- Ruta de lectura y archivos clave ----------

  function tourSteps() {
    const d = S.data;
    const steps = C.startSteps(d.root, d.repo.name, L());
    // Añadimos los archivos clave que la ruta aún no incluye, justo antes de las carpetas de docs/ejemplos.
    if (d.keys && d.keys.length) {
      const inTour = new Set(steps.map((s) => s.path));
      const extra = d.keys.filter((k) => !inTour.has(k.path)).slice(0, 2).map((k) => {
        const isDir = !!(C.findNode(d.root, k.path) || {}).dir;
        return {
          path: k.path, key: true, dir: isDir,
          why: isDir
            ? [`Es uno de los paquetes más usados del proyecto: lo importan ${k.count} archivos. Mucho de lo demás se apoya en él.`,
              `One of the most used packages in the project: ${k.count} files import it. A lot of the rest leans on it.`][L()]
            : [`Es uno de los archivos más usados del proyecto: lo importan ${k.count} archivos. Mucho de lo demás se apoya en él.`,
              `One of the most used files in the project: ${k.count} files import it. A lot of the rest leans on it.`][L()],
        };
      });
      const late = steps.findIndex((s) => s.dir || /(^|\/)contributing/i.test(s.path));
      steps.splice(late < 0 ? steps.length : late, 0, ...extra);
    }
    return steps;
  }

  function renderTour() {
    const steps = tourSteps();
    S.data.steps = steps;
    $("#tourBtn").hidden = !steps.length;
    if (!steps.length) { put($("#tour"), el("li", { class: "note" }, t("tourNone"))); return; }
    put($("#tour"), steps.map((s, i) =>
      el("li", {}, el("button", { type: "button", onclick: () => openTour(i) },
        el("span", {}, el("code", {}, s.dir ? `${s.path}/` : s.path), s.key ? el("span", { class: "tag-key" }, t("keyTag")) : null),
        el("span", { class: "go", "aria-hidden": "true" }, "→"),
        el("small", {}, s.why)))));
  }

  /** En Go lo que se importa son paquetes (carpetas): se muestran con "/" y la raíz como "./". */
  const keyLabel = (p, n) => (p === "." ? "./" : n && n.dir ? `${p}/` : p);

  function renderKeys() {
    const d = S.data;
    if (!d.keys) return; // todavía cargando (buildGraph pinta el progreso)
    const box = $("#keys");
    if (!d.keys.length) { put(box, el("p", { class: "note" }, t("keysNone"))); return; }
    const max = d.keys[0].count;
    // Si todas comparten un prefijo largo (src/main/java/org/…), lo atenuamos para que se lea lo que cambia.
    const dirs = d.keys.map((k) => k.path.split("/").slice(0, -1));
    let common = dirs[0] || [];
    for (const parts of dirs) { let i = 0; while (i < common.length && common[i] === parts[i]) i++; common = common.slice(0, i); }
    const prefix = common.length >= 3 ? common.join("/") + "/" : "";
    put(box, prefix ? el("p", { class: "keys-in" }, t("keysIn"), " ", el("code", {}, prefix)) : null, el("ul", { class: "keys" }, d.keys.map((k) => {
      const n = C.findNode(d.root, k.path);
      const label = keyLabel(k.path, n);
      return el("li", {}, el("button", { type: "button", onclick: () => openFile(k.path), title: k.path },
        el("span", {}, el("code", {}, prefix && label.startsWith(prefix) ? label.slice(prefix.length) : label), el("small", {}, `${t("importedBy", { n: k.count })}${n ? ` · ${C.describe(n, L())}` : ""}`)),
        el("span", { class: "bar", "aria-hidden": "true" }, el("i", { style: `width:${Math.max(6, (k.count / max) * 100)}%` }))));
    })));
  }

  function openTour(i) {
    S.viewer.tour = { steps: S.data.steps, i };
    S.viewer.stack = [];
    const s = S.data.steps[i];
    showInViewer({ path: s.path, why: s.why });
  }

  // ---------- Cómo ponerlo en marcha ----------

  function cmdBlock(text) {
    const btn = el("button", { type: "button" }, t("copy"));
    btn.addEventListener("click", () => copyText(text.replace(/^#.*$/gm, "").trim(), btn, t("copy")));
    return el("pre", { class: "cmd" }, text, btn);
  }

  function renderRun() {
    const d = S.data;
    const steps = C.runSteps(d.root, d.repo, d.pkg, L());
    put($("#run"), steps.map((s) => el("li", {}, el("p", {}, s.why), cmdBlock(s.cmd))));
    // Del README solo enseñamos lo que no hayamos puesto ya en los pasos.
    const norm = (c) => c.trim().replace(/^(npm|pnpm|yarn|bun) run /, "$1 ").replace(/\s+/g, " ");
    const known = new Set(steps.flatMap((s) => s.cmd.split("\n")).map(norm));
    const cmds = C.readmeCommands(d.readme || "", 12).filter((c) => !known.has(norm(c))).slice(0, 6);
    put($("#readmeCmds"), cmds.length ? el("div", { class: "readme-cmds" }, el("h3", {}, t("readmeCmds")), cmds.map(cmdBlock)) : null);
  }

  // ---------- Nivel y buenas prácticas ----------

  function renderDifficulty() {
    const d = C.difficulty(S.data.root, S.data.languages);
    S.data.level = d.level;
    put($("#difficulty"),
      el("h2", {}, el("span", { class: "num" }), el("span", {}, t("s_level"))),
      el("p", { class: "level" }, t("levels")[d.level - 1], el("small", {}, `${d.level}/5`)),
      el("div", { class: "meter", role: "img", "aria-label": `${d.level}/5` }, [1, 2, 3, 4, 5].map((i) => el("i", { class: i <= d.level ? "on" : "" }))),
      el("ul", { class: "reasons" }, d.reasons.map((r) => el("li", {},
        el("b", { class: r.sign < 0 ? "minus" : "" }, r.sign > 0 ? "+" : r.sign < 0 ? "−" : "·"),
        t(`r_${r.key}`, { n: fmt(r.n ?? 0) })))),
    );
  }

  function renderHealth() {
    const checks = C.health(S.data.root, S.data.repo);
    const ok = checks.filter((c) => c.ok).length;
    put($("#health"),
      el("h2", {}, el("span", { class: "num" }), el("span", {}, t("s_health"))),
      el("p", { class: "score" }, `${ok}`, el("small", {}, ` / ${checks.length}`)),
      el("ul", { class: "checks" }, checks.map((c) => el("li", { class: c.ok ? "" : "no" }, t(`h_${c.key}`)))),
    );
  }

  // ---------- Tecnologías y scripts ----------

  function renderStack() {
    const stack = C.detectStack(S.data.deps, S.data.paths, L(), S.data.devDeps);
    $("#stackCard").hidden = !stack.length;
    put($("#stack"), stack.flatMap((s) => [el("dt", {}, s.name), el("dd", {}, s.desc)]));
  }

  function renderScripts() {
    const entries = Object.entries((S.data.pkg && S.data.pkg.scripts) || {}).slice(0, 30);
    $("#scriptsCard").hidden = !entries.length;
    put($("#scripts"), entries.flatMap(([name, cmd]) => [
      el("dt", {}, el("code", {}, name)),
      el("dd", {}, C.explainScript(name, String(cmd), L()), el("small", {}, String(cmd))),
    ]));
  }

  // ---------- Mapa ----------

  function renderMap() {
    const node = C.findNode(S.data.root, S.mapPath.join("/")) || S.data.root;
    const parts = [S.data.repo.name, ...S.mapPath];
    put($("#crumbs"), parts.flatMap((p, i) => [
      i > 0 ? el("span", { "aria-hidden": "true" }, "/") : null,
      i < parts.length - 1 ? el("button", { type: "button", onclick: () => { S.mapPath = S.mapPath.slice(0, i); renderMap(); } }, p) : el("b", {}, p),
    ]));

    // Si la carpeta solo tiene archivos, cada bloque mide lo que pesa el archivo.
    const kids = C.sortedChildren(node);
    const onlyFiles = kids.every((c) => !c.dir);
    let items = kids.map((c) => ({ node: c, value: c.dir ? Math.max(c.files, 1) : onlyFiles ? Math.max(c.size || 0, 200) : 1 }));
    items.sort((a, b) => b.value - a.value);
    const MAX = 28;
    if (items.length > MAX) {
      const rest = items.slice(MAX - 1);
      items = items.slice(0, MAX - 1);
      items.push({ node: null, more: rest.length, value: rest.reduce((s, k) => s + k.value, 0) });
    }

    const map = $("#map");
    const W = map.clientWidth, H = map.clientHeight;
    map.replaceChildren();
    let dirIndex = 0;
    C.squarify(items, { x: 0, y: 0, w: W, h: H }).forEach((r) => {
      const n = r.node;
      const isDir = n && n.dir;
      const label = n ? n.name + (isDir ? "/" : "") : t("more", { n: r.more });
      const note = n ? C.describe(n, L()) : "";
      const color = isDir ? PALETTE[dirIndex++ % PALETTE.length] : null;
      const tile = el(n ? "button" : "div", {
        class: "tile" + (n ? (isDir ? "" : " file") : " more"),
        type: n ? "button" : null,
        style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;${color ? `--c:${color}` : n ? `--ext:${(C.extInfo(n.name) || [0, 0, "#8a847a"])[2]}` : ""}`,
        title: n ? `${n.path}${isDir ? `/ · ${nFiles(n.files)}` : ` · ${kb(n.size || 0)}`}${note ? `\n${note}` : ""}` : label,
      });
      if (r.w > 46 && r.h > 24) {
        tile.append(el("b", {}, label));
        if (n && r.h > 44) tile.append(el("small", {}, isDir ? nFiles(n.files) : kb(n.size || 0)));
        if (n && r.h > 96 && r.w > 160 && note) tile.append(el("small", { style: "margin-top:6px" }, note));
      }
      if (isDir) tile.addEventListener("click", () => { S.mapPath = n.path.split("/"); renderMap(); });
      else if (n) tile.addEventListener("click", () => openFile(n.path));
      map.append(tile);
    });
  }

  // ---------- Árbol ----------

  function rowLabel(c) {
    const note = C.describe(c, L());
    return [
      el("span", { class: "name" }, c.dir ? `${c.name}/` : c.name),
      el("span", { class: "desc-note" }, c.dir ? `${nFiles(c.files)}${note ? ` · ${note}` : ""}` : note),
    ];
  }

  function treeList(node) {
    const kids = C.sortedChildren(node);
    const ul = el("ul");
    for (const c of kids.slice(0, TREE_LIMIT)) {
      if (c.dir) {
        const det = el("details", { class: "dir" }, el("summary", {}, rowLabel(c)));
        let filled = false;
        det.addEventListener("toggle", () => { if (!filled && det.open) { filled = true; det.append(treeList(c)); } });
        ul.append(el("li", {}, det));
      } else {
        ul.append(el("li", {}, el("button", { class: "row", type: "button", onclick: () => openFile(c.path) }, rowLabel(c))));
      }
    }
    if (kids.length > TREE_LIMIT) {
      ul.append(el("li", { class: "more" }, t("treeMore", { n: fmt(kids.length - TREE_LIMIT) }), " ",
        el("a", { href: ghTree(node.path), target: "_blank", rel: "noopener" }, t("viewOnGithub"))));
    }
    return ul;
  }

  function highlightMatch(text, q) {
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return text;
    return [text.slice(0, i), el("mark", {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
  }

  function renderTree() {
    const q = $("#filter").value.trim().toLowerCase();
    const box = $("#tree");
    if (!q) { put(box, treeList(S.data.root)); return; }
    const hits = C.allFiles(S.data.root).filter((f) => f.path.toLowerCase().includes(q));
    if (!hits.length) { put(box, el("p", { class: "note" }, t("noResults"))); return; }
    hits.sort((a, b) => (a.name.toLowerCase().includes(q) ? 0 : 1) - (b.name.toLowerCase().includes(q) ? 0 : 1) || a.path.length - b.path.length);
    put(box, el("ul", {}, hits.slice(0, 150).map((f) => {
      const note = C.describe(f, L());
      return el("li", {}, el("button", { class: "row", type: "button", onclick: () => openFile(f.path) },
        el("span", { class: "name" }, highlightMatch(f.path, q)), note ? el("span", { class: "desc-note" }, note) : null));
    }), hits.length > 150 ? el("li", { class: "more" }, t("treeMore", { n: fmt(hits.length - 150) })) : null));
  }

  // ---------- Colaborar ----------

  function renderContribute() {
    const { repo, gfi, root } = S.data;
    const base = `https://github.com/${repo.full_name}/issues`;
    const gh = root.children.get(".github");
    const contributing = [...root.children.values()].find((c) => !c.dir && /^contributing/i.test(c.name))
      || (gh && [...gh.children.values()].find((c) => /^contributing/i.test(c.name)));
    put($("#contribute"),
      el("h2", {}, el("span", { class: "num" }), el("span", {}, t("s_contribute"))),
      gfi ? el("p", { class: "big-num" }, fmt(gfi)) : null,
      el("p", {}, repo.has_issues === false ? t("noIssues") : gfi ? t("gfi", { n: fmt(gfi) }) : gfi === 0 ? t("gfiNone") : t("gfiUnknown")),
      el("div", { class: "links" },
        gfi ? el("a", { class: "button primary", href: `${base}?q=${encodeURIComponent('is:open is:issue label:"good first issue"')}`, target: "_blank", rel: "noopener" }, t("seeGfi")) : null,
        repo.has_issues !== false ? el("a", { class: "button", href: base, target: "_blank", rel: "noopener" }, t("seeIssues")) : null,
        contributing ? el("button", { type: "button", onclick: () => openFile(contributing.path) }, t("contributingGuide")) : null),
    );
  }

  // ---------- Compartir ----------

  function cardData() {
    const { repo, root, keys } = S.data;
    const top = C.sortedChildren(root).filter((c) => c.dir).slice(0, 12).map((c) => ({ name: c.name, value: c.files }));
    const others = root.files - top.reduce((s, c) => s + c.value, 0);
    if (others > 0) top.push({ name: "…", value: others });
    const { total, list } = topLanguages(4);
    return {
      fullName: repo.full_name, owner: repo.owner.login, name: repo.name, description: repo.description || "",
      stars: repo.stargazers_count, files: root.files, level: S.data.level, levelName: t("levels")[S.data.level - 1],
      reading: C.formatDuration(C.readingMinutes(root), L()),
      key: keys && keys[0] ? keys[0].path : null,
      langs: list.map(([n, v]) => ({ name: langLabel(n), pct: v / (total || 1), color: langColor(n) })),
      blocks: top, palette: PALETTE, url: appUrl().replace(/^https?:\/\//, "").replace(/\/$/, ""),
      labels: { files: t("card_files"), level: t("card_level"), read: t("card_read"), stars: t("card_stars"), key: t("card_key") },
    };
  }

  function renderShare() {
    const data = cardData();
    const draw = () => window.ShareCard.draw($("#cardPreview"), data);
    draw();
    if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(draw);
    const text = t("tweetText", { repo: S.data.repo.full_name, files: fmt(S.data.root.files), level: t("levels")[S.data.level - 1].toLowerCase() });
    $("#tweetBtn").href = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl())}`;
    $("#shareBtn").hidden = !navigator.share;
  }

  const canvasBlob = () => new Promise((res) => $("#cardPreview").toBlob(res, "image/png"));

  async function download() {
    const blob = await canvasBlob();
    const a = el("a", { href: URL.createObjectURL(blob), download: `${S.data.repo.full_name.replace("/", "-")}-mapache.png` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function nativeShare() {
    const title = `${S.data.repo.full_name} · Mapache`;
    try {
      const file = new File([await canvasBlob()], "mapache.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ title, url: shareUrl(), files: [file] });
      else await navigator.share({ title, url: shareUrl() });
    } catch { /* cancelado */ }
  }

  // ---------- Visor de archivos ----------

  const viewer = $("#viewer");

  function openFile(path) {
    S.viewer.tour = null;
    S.viewer.stack = [];
    showInViewer({ path });
  }

  function showInViewer(item, { push = false } = {}) {
    if (push && S.viewer.current) S.viewer.stack.push(S.viewer.current);
    S.viewer.current = item;
    S.viewer.token = (S.viewer.token || 0) + 1;
    const node = C.findNode(S.data.root, item.path);
    const tour = S.viewer.tour;
    const inTour = !!tour && !S.viewer.stack.length;

    $("#vTitle").textContent = node && node.dir ? `${item.path}/` : item.path;
    $("#vStep").hidden = !inTour;
    if (inTour) $("#vStep").textContent = t("step", { i: tour.i + 1, n: tour.steps.length });
    $("#vBack").hidden = !S.viewer.stack.length;
    $("#vGithub").href = node && node.dir ? ghTree(item.path) : ghBlob(item.path);
    $("#vPrev").hidden = !inTour || tour.i === 0;
    $("#vNext").hidden = !inTour;
    if (inTour) $("#vNext").textContent = tour.i === tour.steps.length - 1 ? t("finish") : `${t("next")} →`;

    const body = $("#vBody");
    body.replaceChildren();
    body.scrollTop = 0;
    const why = item.why || (node ? autoWhy(node) : "");
    if (why) body.append(el("p", { class: "why" }, why));

    if (!viewer.open) viewer.showModal();
    if (!node) { body.append(el("p", { class: "note" }, t("fileError"))); return; }
    if (node.dir) { body.append(folderView(node)); return; }
    fileView(node, body, S.viewer.token);
  }

  /** Explicación de un archivo cuando no venimos de la ruta: si es clave lo decimos; si solo sabemos el lenguaje, mejor callarse. */
  function autoWhy(node) {
    const parts = [];
    const key = !node.dir && S.data.keys && S.data.keys.find((k) => k.path === node.path);
    if (key) parts.push([`Archivo clave: lo importan ${key.count} archivos del proyecto.`, `Key file: ${key.count} files in the project import it.`][L()]);
    const desc = C.describe(node, L());
    const info = C.extInfo(node.name);
    if (desc && (node.dir || !info || desc !== info[L()])) parts.push(desc);
    return parts.join(" ");
  }

  function folderView(node) {
    // En Go, una carpeta es un paquete y otros archivos la importan
    const set = S.data.graph && S.data.graph.inbound.get(node.path || ".");
    const facts = set && set.size ? el("dl", { class: "facts", "data-path": node.path || "." }, el("dt", {}, t("usedBy")), el("dd", { class: "used-by" }, usedByTags(set))) : null;
    return el("div", {},
      facts,
      el("h4", { class: "hint" }, t("folderContents")),
      el("ul", { class: "folder-list" }, C.sortedChildren(node).slice(0, 100).map((c) =>
        el("li", {}, el("button", { type: "button", onclick: () => showInViewer({ path: c.path }, { push: true }) }, rowLabel(c))))));
  }

  /** Etiquetas de "Lo usan": las 8 primeras y un botón para ver el resto (en móvil una lista de 30 rutas es eterna). */
  function usedByTags(set, from) {
    const all = [...set].sort();
    // Si está en la misma carpeta que el archivo abierto, basta con el nombre.
    const dir = from ? from.split("/").slice(0, -1).join("/") : null;
    const jump = (p) => jumpTo(p, dir !== null && p.split("/").slice(0, -1).join("/") === dir ? p.split("/").pop() : p, p);
    if (all.length <= 10) return all.map((p) => jump(p));
    const more = el("button", { class: "tag more-tags", type: "button" }, t("showAll", { n: all.length }));
    more.addEventListener("click", () => more.replaceWith(...all.slice(8).map((p) => jump(p))));
    return [all.slice(0, 8).map((p) => jump(p)), more];
  }

  /** Añade la fila "Lo usan" al archivo abierto, cuando el grafo llega después de abrirlo. */
  function addUsedBy(path) {
    const facts = $("#vBody .facts");
    const set = S.data.graph && S.data.graph.inbound.get(path);
    if (!facts || !set || !set.size || facts.dataset.path !== path || facts.querySelector(".used-by")) return;
    const dd = el("dd", { class: "used-by" }, usedByTags(set, path));
    const anchor = facts.querySelector("dd");
    facts.insertBefore(el("dt", {}, t("usedBy")), anchor ? anchor.nextSibling : null);
    facts.insertBefore(dd, anchor ? anchor.nextSibling.nextSibling : null);
  }

  const jumpTo = (path, label, title) => el("button", { class: "tag", type: "button", title, onclick: () => showInViewer({ path }, { push: true }) }, label || path);

  async function fileView(node, body, token) {
    const x = C.extOf(node.name);
    const path = node.path;
    if (K.IMAGES.has(x)) { body.append(el("img", { class: "preview-img", src: imgUrl(path), alt: node.name })); return; }
    if (K.BINARY.has(x)) { body.append(el("p", { class: "note" }, t("binary"))); return; }
    if ((node.size || 0) > MAX_FILE_BYTES) { body.append(el("p", { class: "note" }, t("tooBig"))); return; }

    const loading = el("p", { class: "note" }, t("loadingFile"));
    body.append(loading);
    let text;
    try {
      text = await fetchRaw(path);
    } catch {
      loading.textContent = t("fileError");
      return;
    }
    if (token !== S.viewer.token) return; // mientras cargaba, se abrió otra cosa
    loading.remove();
    if (/\u0000/.test(text.slice(0, 2000))) { body.append(el("p", { class: "note" }, t("binary"))); return; }

    const a = C.analyzeCode(text, x);
    const raw = C.analyzeCode(text, x, { raw: true }).imports;
    const exists = (p) => { const n = C.findNode(S.data.root, p); return !!n && !n.dir; };
    const usedBy = S.data.graph && S.data.graph.inbound.get(path);

    const facts = el("dl", { class: "facts", "data-path": path });
    const addFact = (label, ...items) => facts.append(el("dt", {}, label), el("dd", {}, ...items));
    addFact(t("size"), el("span", {}, `${t("lines", { n: fmt(a.lines) })} · ${kb(node.size || text.length)}`), a.todos ? el("span", { class: "tag" }, t("todos", { n: a.todos })) : null);
    if (usedBy && usedBy.size) { addFact(t("usedBy"), usedByTags(usedBy, path)); facts.lastChild.classList.add("used-by"); }
    if (raw.length) {
      const seen = new Set();
      const tags = [];
      for (const spec of raw) {
        const local = C.resolveImport(path, spec, exists, S.data.graphCtx || {});
        const label = local ? spec : C.normalizeImport(spec, x);
        if (seen.has(label)) continue;
        seen.add(label);
        const why = C.explainImport(label, L());
        tags.push(local ? jumpTo(local, spec, local) : el("span", { class: "tag", title: why || null }, label));
      }
      addFact(t("imports"), tags);
    }
    if (a.classes.length) addFact(t("classes"), a.classes.map((c) => el("span", { class: "tag" }, c)));
    if (a.functions.length) addFact(t("functions"), a.functions.map((f) => el("span", { class: "tag" }, `${f}()`)));
    body.append(facts);

    if (["md", "mdx", "markdown"].includes(x) || /^readme$/i.test(node.name)) body.append(markdownView(text, path));
    else body.append(codeView(text, x));
  }

  function markdownView(text, path) {
    const box = el("div", { class: "md" });
    if (window.marked && window.DOMPurify) {
      box.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true }));
      const baseDir = path.split("/").slice(0, -1).join("/");
      const repoPath = (u) => {
        let clean = new URL(u, `https://x.invalid/${baseDir ? baseDir + "/" : ""}`).pathname.slice(1);
        try { clean = decodeURIComponent(clean); } catch { /* se queda codificada */ }
        return clean.replace(/\/$/, "");
      };
      const external = (u) => !u || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u);
      box.querySelectorAll("img").forEach((img) => {
        const src = img.getAttribute("src");
        if (!external(src)) img.src = imgUrl(repoPath(src));
        img.loading = "lazy";
      });
      // Títulos con id al estilo GitHub, para que funcionen los enlaces "#instalación" del propio README
      const slug = (s) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
      box.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((h) => { if (!h.id) h.id = `md-${slug(h.textContent)}`; });
      box.querySelectorAll("a").forEach((a) => {
        const h = a.getAttribute("href");
        if (!h) return;
        if (h.startsWith("#")) {
          // No tocamos la dirección de la página (eso recargaría el repo): solo desplazamos el visor.
          a.addEventListener("click", (e) => {
            e.preventDefault();
            let id = h.slice(1);
            try { id = decodeURIComponent(id); } catch { /* nada */ }
            const target = box.querySelector(`#md-${CSS.escape(slug(id))}`) || box.querySelector(`#${CSS.escape(id)}`);
            if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
          });
          return;
        }
        if (external(h)) { a.target = "_blank"; a.rel = "noopener"; return; }
        const target = repoPath(h.split("#")[0]);
        const node = C.findNode(S.data.root, target);
        if (node) {
          // Enlace a otro archivo del repo: se abre aquí mismo, con "Volver".
          a.href = node.dir ? ghTree(target) : ghBlob(target);
          a.addEventListener("click", (e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); showInViewer({ path: target }, { push: true }); } });
        } else {
          a.href = ghBlob(target); a.target = "_blank"; a.rel = "noopener";
        }
      });
    } else {
      box.append(el("pre", {}, text));
    }
    return box;
  }

  function codeView(text, x) {
    let lines = text.split(/\r?\n/);
    const truncated = lines.length > VIEW_LINES;
    if (truncated) lines = lines.slice(0, VIEW_LINES);
    const src = lines.join("\n");
    const code = el("code", {});
    const alias = { jsx: "javascript", tsx: "typescript", mjs: "javascript", cjs: "javascript", mts: "typescript", cts: "typescript", vue: "xml", svelte: "xml", astro: "xml", ejs: "xml", htm: "xml", html: "xml", yml: "yaml", h: "c", hpp: "cpp", cc: "cpp", kts: "kotlin", rs: "rust", py: "python", rb: "ruby", sh: "bash", zsh: "bash", md: "markdown" };
    const lang = alias[x] || x;
    if (window.hljs && lang && hljs.getLanguage(lang) && src.length < 400000) {
      code.className = "hljs";
      code.innerHTML = hljs.highlight(src, { language: lang, ignoreIllegals: true }).value;
    } else {
      code.textContent = src;
    }
    return el("div", {},
      truncated ? el("p", { class: "note" }, t("shownLines", { n: fmt(VIEW_LINES) })) : null,
      el("div", { class: "code" }, el("pre", { class: "gutter", "aria-hidden": "true" }, lines.map((_, i) => i + 1).join("\n")), el("pre", {}, code)));
  }

  function viewerNav(delta) {
    const tour = S.viewer.tour;
    if (!tour || S.viewer.stack.length) return;
    const i = tour.i + delta;
    if (i < 0) return;
    if (i >= tour.steps.length) { viewer.close(); return; }
    tour.i = i;
    showInViewer({ path: tour.steps[i].path, why: tour.steps[i].why });
  }

  $("#vClose").addEventListener("click", () => viewer.close());
  $("#vPrev").addEventListener("click", () => viewerNav(-1));
  $("#vNext").addEventListener("click", () => viewerNav(1));
  $("#vBack").addEventListener("click", () => {
    const prev = S.viewer.stack.pop();
    if (prev) { S.viewer.current = null; showInViewer(prev); }
  });
  $("#vCopy").addEventListener("click", (e) => { if (S.viewer.current) copyText(fileUrl(S.viewer.current.path), e.currentTarget, t("copyFileLink")); });
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea")) return;
    if (e.key === "ArrowRight") viewerNav(1);
    if (e.key === "ArrowLeft") viewerNav(-1);
  });

  // ---------- Portada, historial, idioma, marcador ----------

  const EXAMPLES = ["expressjs/express", "pallets/flask", "sveltejs/svelte", "microsoft/vscode"];

  function renderLanding() {
    const ex = EXAMPLES.map((r) => el("a", { class: "ex", href: `?repo=${r}` }, r));
    put($("#examples"), `${t("tryWith")} `, ex[0], ", ", ex[1], ", ", ex[2], ` ${t("or")} `, ex[3], ".");
    put($("#doesList"), t("doesList").map((s) => el("li", {}, s)));
    put($("#doesNotList"), t("doesNotList").map((s) => el("li", {}, s)));
    // Mini mapa de la muestra (las carpetas reales de express)
    const box = $("#spMap");
    if (box && !box.childElementCount) {
      const blocks = [["test", 113], ["examples", 79], ["lib", 6], [".github", 6], ["benchmarks", 5], ["…", 7]].map(([name, value]) => ({ name, value }));
      C.squarify(blocks, { x: 0, y: 0, w: 100, h: 100 }).forEach((r, i) => {
        box.append(el("div", { style: `left:${r.x}%;top:${r.y}%;width:${r.w}%;height:${r.h}%;background:${r.name === "…" ? "#8a847a" : PALETTE[i % PALETTE.length]}` }, r.w > 12 && r.h > 14 ? `${r.name}/` : ""));
      });
    }
  }

  function remember(name) {
    let list = [];
    try { list = JSON.parse(store.get("mapache-recent") || "[]"); } catch { /* nada */ }
    list = [name, ...list.filter((n) => n.toLowerCase() !== name.toLowerCase())].slice(0, 6);
    store.set("mapache-recent", JSON.stringify(list));
    renderRecent();
  }

  function renderRecent() {
    let list = [];
    try { list = JSON.parse(store.get("mapache-recent") || "[]"); } catch { /* nada */ }
    const box = $("#recent");
    box.hidden = !list.length;
    put(box, `${t("recent")} `, list.flatMap((n, i) => [i ? ", " : null, el("a", { class: "ex", href: `?repo=${n}` }, n)]));
  }

  function applyStaticText() {
    document.documentElement.lang = S.lang;
    document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((n) => { n.placeholder = t(n.dataset.i18nPlaceholder); });
    $("#langBtn").textContent = t("langName");
    renderRate();
    if (!S.data) document.title = `Mapache · ${t("h1")}`;
    $("#vClose").setAttribute("aria-label", t("close"));
    $("#filter").setAttribute("aria-label", t("search"));
    renderLanding();
  }

  function setupBookmarklet() {
    const target = JSON.stringify(appUrl());
    const msg = JSON.stringify(t("bookmarkletAlert"));
    const code = `(()=>{const p=location.pathname.split('/').filter(Boolean);if(location.hostname!=='github.com'||p.length<2){alert(${msg});return}location.href=${target}+'?repo='+p[0]+'/'+p[1]+((p[2]==='blob'||p[2]==='tree')&&p[3]?'&branch='+encodeURIComponent(p[3]):'')+(p[2]==='blob'&&p.length>4?'&file='+encodeURIComponent(p.slice(4).join('/')):'')})()`;
    const a = $("#bookmarklet");
    a.setAttribute("href", `javascript:${encodeURI(code)}`);
    a.onclick = (e) => { e.preventDefault(); a.textContent = t("bookmarkletDrag"); setTimeout(() => { a.textContent = t("bookmarkletBtn"); }, 2200); };
  }

  // ---------- Arranque ----------

  $("#form").addEventListener("submit", (e) => { e.preventDefault(); explain($("#q").value); });
  $("#filter").addEventListener("input", () => { if (S.data) renderTree(); });
  $("#tourBtn").addEventListener("click", () => openTour(0));
  $("#downloadBtn").addEventListener("click", download);
  $("#shareBtn").addEventListener("click", nativeShare);
  $("#copyBtn").addEventListener("click", (e) => copyText(shareUrl(), e.currentTarget, t("copyLink")));
  $("#langBtn").addEventListener("click", () => {
    S.lang = S.lang === "es" ? "en" : "es";
    store.set("mapache-lang", S.lang);
    applyStaticText();
    setupBookmarklet();
    renderRecent();
    renderAll();
    if (viewer.open && S.viewer.current) showInViewer(S.viewer.current);
  });

  const tokenInput = $("#token");
  tokenInput.value = store.get("mapache-token") || "";
  tokenInput.addEventListener("change", () => {
    const v = tokenInput.value.trim();
    if (v) store.set("mapache-token", v); else store.del("mapache-token");
  });

  // Los enlaces de ejemplo cargan sin recargar la página
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a.ex");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    const repo = new URL(a.href).searchParams.get("repo");
    if (repo) { e.preventDefault(); $("#q").value = repo; explain(repo); }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !e.target.closest("input, textarea") && !viewer.open) {
      e.preventDefault();
      (S.data ? $("#filter") : $("#q")).focus();
    }
  });

  let resizeTimer;
  let lastWidth = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const w = $("#map").clientWidth;
      if (S.data && w !== lastWidth) { lastWidth = w; renderMap(); }
    }, 120);
  });

  function fromUrl({ push }) {
    lastSearch = location.search;
    const params = new URLSearchParams(location.search);
    const repo = params.get("repo");
    if (repo) {
      const branch = params.get("branch");
      $("#q").value = repo;
      explain(repo, { push, file: params.get("file"), branch });
    } else {
      S.data = null;
      loadSeq++;
      $("#form button").disabled = false;
      document.body.classList.remove("has-repo");
      $("#out").hidden = true;
      document.title = `Mapache · ${t("h1")}`;
      setStatus("");
    }
  }
  let lastSearch = location.search;
  window.addEventListener("popstate", () => {
    if (location.search === lastSearch) return; // solo cambió el "#": no hay que recargar nada
    if (viewer.open) viewer.close();
    fromUrl({ push: false });
  });

  applyStaticText();
  setupBookmarklet();
  renderRecent();
  fromUrl({ push: false });
})();
