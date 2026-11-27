/*
 * Mapache 🦝 — la interfaz.
 * Lee un repo público con la API de GitHub y los archivos desde raw.githubusercontent.com.
 * Todo corre en el navegador: no hay servidor.
 */
(function () {
  "use strict";
  const C = window.Core;
  const K = window.Knowledge;
  const $ = (sel) => document.querySelector(sel);

  const PALETTE = ["#5b4bdb", "#0e9384", "#d1495b", "#7a5af8", "#1570ef", "#c4630a", "#3f7d20", "#c11574", "#155b75", "#8a4baf"];
  const LEVEL_COLORS = ["#12a150", "#5bab2c", "#e0a100", "#e86a1f", "#d63a3a"];
  const TREE_LIMIT = 80;
  const VIEW_LINES = 1500;
  const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
  const CACHE_MIN = 15;

  const S = {
    lang: I18n.detectLang(),
    data: null, // { repo, branch, root, languages, truncated, gfi, pkg, deps, paths }
    mapPath: [],
    files: new Map(), // caché de contenido de archivos
    viewer: { stack: [], tour: null },
  };
  const L = () => (S.lang === "es" ? 0 : 1);

  // ---------- Utilidades ----------

  function t(key, vars) {
    let s = I18n.STRINGS[S.lang][key];
    if (s == null) s = I18n.STRINGS.es[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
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

  /** Como replaceChildren, pero ignora null/false/"" (para poder usar condiciones en línea). */
  function put(target, ...kids) {
    target.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ""));
    return target;
  }

  const kb = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${fmt(Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
  const fmt = (n) => Number(n).toLocaleString(S.lang);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } },
  };

  function setStatus(msg, kind) {
    const s = $("#status");
    s.replaceChildren();
    s.classList.toggle("error", kind === "error");
    if (!msg) return;
    if (kind === "loading") s.append(el("span", { class: "spinner", "aria-hidden": "true" }, "🦝"), " ");
    s.append(msg);
  }

  const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
  const ghBlob = (p) => `https://github.com/${S.data.repo.full_name}/blob/${encodeURIComponent(S.data.branch)}/${encPath(p)}`;
  const ghTree = (p) => `https://github.com/${S.data.repo.full_name}/tree/${encodeURIComponent(S.data.branch)}/${encPath(p)}`;
  const rawUrl = (p) => `https://raw.githubusercontent.com/${S.data.repo.full_name}/${encodeURIComponent(S.data.branch)}/${encPath(p)}`;
  const appUrl = () => location.origin + location.pathname;
  const shareUrl = () => `${appUrl()}?repo=${S.data.repo.full_name}${S.data.branch !== S.data.repo.default_branch ? `&branch=${encodeURIComponent(S.data.branch)}` : ""}`;

  // ---------- GitHub ----------

  class GhError extends Error {
    constructor(key, n) { super(key); this.key = key; this.n = n; }
  }

  async function api(path, { allow404 = false } = {}) {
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
    if (left != null) $("#rate").textContent = t("rateLeft", { n: left });
    if (res.ok) return { json: await res.json(), headers: res.headers };
    if (res.status === 404 && allow404) return { json: null, headers: res.headers };
    if (res.status === 404) throw new GhError("errNotFound");
    if (res.status === 409) throw new GhError("errEmpty");
    if (res.status === 401) throw new GhError("errToken");
    if (res.status === 403 || res.status === 429) throw new GhError(left === "0" || res.status === 429 ? "errRate" : "errNotFound");
    throw new GhError("errGeneric", res.status);
  }

  async function fetchRaw(path) {
    if (S.files.has(path)) return S.files.get(path);
    const res = await fetch(rawUrl(path));
    if (!res.ok) throw new Error(String(res.status));
    const text = await res.text();
    S.files.set(path, text);
    return text;
  }

  function lastPage(link) {
    const m = link && link.match(/[?&]page=(\d+)>;\s*rel="last"/);
    return m ? Number(m[1]) : null;
  }

  async function loadRepo(parsed) {
    const key = `mapache-cache:${parsed.owner}/${parsed.name}`.toLowerCase();
    const cached = store.get(key);
    if (cached) {
      try {
        const c = JSON.parse(cached);
        if (Date.now() - c.time < CACHE_MIN * 60e3 && (!parsed.branch || parsed.branch === c.branch)) return c;
      } catch { /* caché rota */ }
    }
    const { json: repo } = await api(`/repos/${parsed.owner}/${parsed.name}`);
    const branch = parsed.branch || repo.default_branch;
    const [tree, languages, gfi] = await Promise.all([
      api(`/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`),
      api(`/repos/${repo.full_name}/languages`).then((r) => r.json).catch(() => ({})),
      api(`/repos/${repo.full_name}/issues?labels=${encodeURIComponent("good first issue")}&state=open&per_page=1`)
        .then((r) => lastPage(r.headers.get("link")) ?? (Array.isArray(r.json) ? r.json.length : 0))
        .catch(() => null),
    ]);
    const slim = (({ name, full_name, html_url, description, stargazers_count, forks_count, language, default_branch, license, owner, pushed_at, homepage, topics, open_issues_count, has_issues }) =>
      ({ name, full_name, html_url, description, stargazers_count, forks_count, language, default_branch, license: license && { spdx_id: license.spdx_id }, owner: { login: owner.login, avatar_url: owner.avatar_url }, pushed_at, homepage, topics, open_issues_count, has_issues }))(repo);
    const data = {
      time: Date.now(), repo: slim, branch, languages, gfi,
      tree: tree.json.tree.map((e) => (e.type === "blob" ? { path: e.path, type: "blob", size: e.size } : { path: e.path, type: e.type })),
      truncated: !!tree.json.truncated,
    };
    const str = JSON.stringify(data);
    if (str.length < 1.5e6) store.set(key, str);
    return data;
  }

  // ---------- Flujo principal ----------

  let loadSeq = 0;
  async function explain(input, { push = true } = {}) {
    const parsed = C.parseRepo(input);
    if (!parsed) { setStatus(t("errInvalid"), "error"); return; }
    const seq = ++loadSeq;
    const btn = $("#form button");
    btn.disabled = true;
    setStatus(t("loading", { repo: `${parsed.owner}/${parsed.name}` }), "loading");
    try {
      const raw = await loadRepo(parsed);
      if (seq !== loadSeq) return;
      const root = C.buildTree(raw.tree, raw.repo.name);
      const paths = raw.tree.map((e) => e.path);
      S.data = { ...raw, root, paths, deps: [], pkg: null };
      S.mapPath = [];
      S.files.clear();
      await loadManifests();
      if (seq !== loadSeq) return;

      // A mano para que la barra "/" no salga como %2F: así el enlace queda bonito al compartirlo.
      const url = `${location.pathname}?repo=${raw.repo.full_name}${parsed.branch ? `&branch=${encodeURIComponent(parsed.branch)}` : ""}`;
      if (push && url !== location.pathname + location.search) history.pushState(null, "", url);
      $("#q").value = raw.repo.full_name;
      remember(raw.repo.full_name);

      document.body.classList.add("has-repo");
      $("#out").hidden = false;
      setStatus("");
      renderAll();
      $("#out").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
      if (seq !== loadSeq) return;
      setStatus(err instanceof GhError ? t(err.key, { n: err.n }) : t("errGeneric", { n: "?" }), "error");
      if (!(err instanceof GhError)) console.error(err);
    } finally {
      if (seq === loadSeq) btn.disabled = false;
    }
  }

  async function loadManifests() {
    const d = S.data;
    const top = (n) => d.root.children.get(n);
    const jobs = [];
    if (top("package.json")) {
      jobs.push(fetchRaw("package.json").then((txt) => {
        const { pkg, deps } = C.depsFromPackageJson(txt);
        d.pkg = pkg;
        d.deps.push(...deps);
      }));
    }
    for (const f of ["requirements.txt", "pyproject.toml"]) {
      if (top(f)) jobs.push(fetchRaw(f).then((txt) => d.deps.push(...C.depsFromPython(txt))));
    }
    await Promise.allSettled(jobs);
  }

  function renderAll() {
    if (!S.data) return;
    document.title = `${S.data.repo.full_name} · Mapache 🦝`;
    renderSummary();
    renderDifficulty();
    renderHealth();
    renderTour();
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
    return hit ? hit[2] : "#9a98b0";
  }

  function renderSummary() {
    const { repo, root, languages, paths, truncated } = S.data;
    let folders = 0;
    C.walk(root, (n) => { if (n.dir) folders++; });
    const type = C.detectProjectType(paths, L());
    const total = Object.values(languages).reduce((a, b) => a + b, 0);
    const langs = Object.entries(languages).sort((a, b) => b[1] - a[1]).slice(0, 7);
    const minutes = C.readingMinutes(root);

    put($("#summary"), 
      el("div", { class: "summary-head" },
        el("img", { class: "avatar", src: `${repo.owner.avatar_url}&s=88`, alt: "", width: 44, height: 44, loading: "lazy" }),
        el("h2", {}, el("a", { href: repo.html_url, target: "_blank", rel: "noopener" }, repo.full_name)),
        el("div", { class: "badges" },
          el("span", { class: "badge" }, `⭐ ${fmt(repo.stargazers_count)}`),
          repo.forks_count ? el("span", { class: "badge" }, `🍴 ${fmt(repo.forks_count)}`) : null,
          repo.license && repo.license.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? el("span", { class: "badge" }, `⚖️ ${repo.license.spdx_id}`) : null,
          S.data.branch !== repo.default_branch ? el("span", { class: "badge" }, `🌿 ${S.data.branch}`) : null)),
      el("p", { class: "desc" }, repo.description || t("noDescription")),
      el("div", { class: "stats" },
        stat(fmt(root.files), t("files")),
        stat(fmt(folders), t("folders")),
        stat(repo.language || "—", t("mainLang")),
        el("div", { class: "stat", title: t("readTimeHint") }, el("b", {}, `⏱️ ${C.formatDuration(minutes, L())}`), el("span", {}, t("readTime")))),
      type ? el("p", { class: "kind" }, t("projectType"), " ", el("b", {}, type)) : null,
      total ? el("div", { class: "langbar", role: "img", "aria-label": langs.map(([n, v]) => `${n} ${((v / total) * 100).toFixed(1)}%`).join(", ") },
        langs.map(([n, v]) => el("span", { title: n, style: `flex:${v};background:${langColor(n)}` }))) : null,
      total ? el("div", { class: "legend" },
        langs.map(([n, v]) => el("span", {}, el("i", { class: "dot", style: `background:${langColor(n)}` }), `${n} ${((v / total) * 100).toFixed(1)}%`))) : null,
      truncated ? el("p", { class: "hint", style: "margin-top:12px" }, "⚠️ ", t("truncated")) : null,
    );
  }

  const stat = (v, label) => el("div", { class: "stat" }, el("b", {}, v), el("span", {}, label));

  // ---------- Dificultad y salud ----------

  function renderDifficulty() {
    const d = C.difficulty(S.data.root, S.data.languages);
    S.data.level = d.level;
    const color = LEVEL_COLORS[d.level - 1];
    const icon = (s) => (s > 0 ? "🔺" : s < 0 ? "🟢" : "▫️");
    put($("#difficulty"), 
      el("h2", {}, "🎓 ", t("difficulty")),
      el("p", { class: "level", style: `--lvl:${color}` }, `${t("levels")[d.level - 1]} · ${d.level}/5`),
      el("div", { class: "meter", style: `--lvl:${color}`, role: "img", "aria-label": `${d.level}/5` },
        [1, 2, 3, 4, 5].map((i) => el("i", { class: i <= d.level ? "on" : "" }))),
      el("ul", { class: "reasons" }, d.reasons.map((r) => el("li", {}, icon(r.sign), " ", t(`r_${r.key}`, { n: fmt(r.n ?? 0) })))),
    );
  }

  function renderHealth() {
    const checks = C.health(S.data.root, S.data.repo);
    const ok = checks.filter((c) => c.ok).length;
    put($("#health"), 
      el("h2", {}, "🩺 ", t("health")),
      el("p", { class: "score" }, `${ok}/${checks.length}`, " ", ok === checks.length ? "🏆" : ok >= 6 ? "💪" : ok >= 4 ? "👍" : "🌱"),
      el("ul", { class: "checks" }, checks.map((c) => el("li", { class: c.ok ? "" : "no" }, c.ok ? "✅ " : "⬜ ", t(`h_${c.key}`)))),
    );
  }

  // ---------- Ruta de lectura ----------

  function renderTour() {
    const steps = C.startSteps(S.data.root, S.data.repo.name, L());
    S.data.steps = steps;
    $("#tourBtn").hidden = !steps.length;
    put($("#tour"), ...steps.map((s, i) =>
      el("li", {}, el("button", { type: "button", onclick: () => openTour(i) },
        el("code", {}, s.dir ? `📁 ${s.path}/` : s.path),
        el("span", { class: "arrow", "aria-hidden": "true" }, "→"),
        el("small", {}, s.why)))));
  }

  function openTour(i) {
    S.viewer.tour = { steps: S.data.steps, i };
    S.viewer.stack = [];
    const s = S.data.steps[i];
    showInViewer({ path: s.path, why: s.why });
  }

  // ---------- Tecnologías y scripts ----------

  function renderStack() {
    const stack = C.detectStack(S.data.deps, S.data.paths, L());
    $("#stackCard").hidden = !stack.length;
    put($("#stack"), ...stack.map((s) =>
      el("div", { class: "tech" }, el("span", { class: "e", "aria-hidden": "true" }, s.emoji), el("div", {}, el("b", {}, s.name), el("small", {}, s.desc)))));
  }

  function renderScripts() {
    const scripts = (S.data.pkg && S.data.pkg.scripts) || {};
    const entries = Object.entries(scripts).slice(0, 30);
    $("#scriptsCard").hidden = !entries.length;
    put($("#scripts"), ...entries.flatMap(([name, cmd]) => [
      el("dt", {}, el("code", {}, name)),
      el("dd", {}, C.explainScript(name, String(cmd), L()), el("small", {}, String(cmd))),
    ]));
  }

  // ---------- Mapa ----------

  function renderMap() {
    const node = C.findNode(S.data.root, S.mapPath.join("/")) || S.data.root;
    const parts = [S.data.repo.name, ...S.mapPath];
    put($("#crumbs"), ...parts.flatMap((p, i) => [
      i > 0 ? el("span", { "aria-hidden": "true" }, "/") : null,
      i < parts.length - 1
        ? el("button", { type: "button", onclick: () => { S.mapPath = S.mapPath.slice(0, i); renderMap(); } }, i === 0 ? `🏠 ${p}` : p)
        : el("b", {}, i === 0 ? `🏠 ${p}` : p),
    ]).filter(Boolean));

    // Si la carpeta solo tiene archivos, el tamaño de cada bloque es lo que pesa el archivo.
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
    C.squarify(items, { x: 0, y: 0, w: W, h: H }).forEach((r, i) => {
      const n = r.node;
      const isDir = n && n.dir;
      const label = n ? n.name + (isDir ? "/" : "") : t("more", { n: r.more });
      const note = n ? C.describe(n, L()) : "";
      const tile = el(n ? "button" : "div", {
        class: "tile" + (n ? (isDir ? "" : " file") : " more"),
        type: n ? "button" : null,
        style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;${isDir ? `--c:${PALETTE[i % PALETTE.length]}` : n ? `--ext:${(C.extInfo(n.name) || [0, 0, "#77758f"])[2]}` : ""}`,
        title: n ? `${n.path}${isDir ? "/" : ""}${isDir ? ` · ${fmt(n.files)} ${t("files")}` : ""}${note ? `\n${note}` : ""}` : label,
        "aria-label": n ? `${label} ${isDir ? `${n.files} ${t("files")}` : ""}` : label,
      });
      if (r.w > 46 && r.h > 24) {
        tile.append(el("b", {}, label));
        if (isDir && r.h > 44) tile.append(el("small", {}, `${fmt(n.files)} ${t("files")}`));
        if (n && !n.dir && r.h > 44) tile.append(el("small", {}, kb(n.size)));
        if (r.h > 90 && r.w > 150 && note) tile.append(el("small", { style: "margin-top:4px" }, note));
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
      el("span", { class: "name" }, c.dir ? `📁 ${c.name}/` : `${fileIcon(c.name)} ${c.name}`),
      c.dir ? el("span", { class: "note" }, `${fmt(c.files)} ${t("files")}${note ? " · " + note : ""}`) : note ? el("span", { class: "note" }, note) : null,
    ];
  }

  function fileIcon(name) {
    const x = C.extOf(name);
    if (/^readme/i.test(name)) return "📘";
    if (/^license/i.test(name)) return "⚖️";
    if (K.IMAGES.has(x)) return "🖼️";
    if (/\.(test|spec)\./.test(name)) return "🧪";
    if (["json", "yml", "yaml", "toml", "ini", "lock"].includes(x) || name.startsWith(".")) return "⚙️";
    if (["md", "mdx", "rst", "txt"].includes(x)) return "📝";
    return "📄";
  }

  function treeList(node, depth) {
    const kids = C.sortedChildren(node);
    const ul = el("ul");
    for (const c of kids.slice(0, TREE_LIMIT)) {
      if (c.dir) {
        const det = el("details", {}, el("summary", {}, rowLabel(c)));
        let filled = false;
        const fill = () => { if (!filled && det.open) { filled = true; det.append(treeList(c, depth + 1)); } };
        det.addEventListener("toggle", fill);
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
    if (!q) { box.replaceChildren(treeList(S.data.root, 0)); return; }
    const hits = C.allFiles(S.data.root).filter((f) => f.path.toLowerCase().includes(q));
    if (!hits.length) { box.replaceChildren(el("p", { class: "hint" }, t("noResults"))); return; }
    hits.sort((a, b) => (a.name.toLowerCase().includes(q) ? 0 : 1) - (b.name.toLowerCase().includes(q) ? 0 : 1) || a.path.length - b.path.length);
    box.replaceChildren(el("ul", {}, hits.slice(0, 150).map((f) => {
      const note = C.describe(f, L());
      return el("li", {}, el("button", { class: "row", type: "button", onclick: () => openFile(f.path) },
        el("span", { class: "name" }, `${fileIcon(f.name)} `, highlightMatch(f.path, q)), note ? el("span", { class: "note" }, note) : null));
    }), hits.length > 150 ? el("li", { class: "more" }, t("treeMore", { n: fmt(hits.length - 150) })) : null));
  }

  // ---------- Colaborar ----------

  function renderContribute() {
    const { repo, gfi, root } = S.data;
    const base = `https://github.com/${repo.full_name}/issues`;
    const contributing = [...root.children.values()].find((c) => !c.dir && /^contributing/i.test(c.name))
      || (root.children.get(".github") && [...root.children.get(".github").children.values()].find((c) => /^contributing/i.test(c.name)));
    put($("#contribute"), 
      el("h2", {}, "🤝 ", t("contribute")),
      gfi ? el("p", { class: "contrib-num" }, fmt(gfi)) : null,
      el("p", {}, gfi ? t("gfi", { n: fmt(gfi) }) : t("gfiNone")),
      el("div", { class: "links" },
        gfi ? el("a", { class: "button", href: `${base}?q=${encodeURIComponent('is:open is:issue label:"good first issue"')}`, target: "_blank", rel: "noopener" }, "🌱 ", t("seeGfi")) : null,
        repo.has_issues !== false ? el("a", { class: "button ghost", href: base, target: "_blank", rel: "noopener" }, t("seeIssues")) : null,
        contributing ? el("button", { class: "ghost", type: "button", onclick: () => openFile(contributing.path) }, "📘 ", t("contributingGuide")) : null),
    );
  }

  // ---------- Compartir ----------

  function cardData() {
    const { repo, root, languages } = S.data;
    let folders = 0;
    C.walk(root, (n) => { if (n.dir) folders++; });
    const top = C.sortedChildren(root).filter((c) => c.dir).slice(0, 12).map((c) => ({ name: c.name, value: c.files }));
    const others = root.files - top.reduce((s, c) => s + c.value, 0);
    if (others > 0) top.push({ name: "…", value: others });
    const total = Object.values(languages).reduce((a, b) => a + b, 0) || 1;
    return {
      fullName: repo.full_name, description: repo.description || "", stars: repo.stargazers_count,
      files: root.files, folders, level: S.data.level, levelName: t("levels")[S.data.level - 1], levelColor: LEVEL_COLORS[S.data.level - 1],
      reading: C.formatDuration(C.readingMinutes(root), L()),
      langs: Object.entries(languages).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => ({ name: n, pct: v / total, color: langColor(n) })),
      blocks: top, palette: PALETTE, url: appUrl().replace(/^https?:\/\//, "").replace(/\/$/, ""),
      labels: { files: t("card_files"), level: t("card_level"), read: t("card_read"), folders: t("card_folders") },
    };
  }

  function renderShare() {
    const canvas = $("#cardPreview");
    window.ShareCard.draw(canvas, cardData());
    const text = t("tweetText", { repo: S.data.repo.full_name, files: fmt(S.data.root.files), level: t("levels")[S.data.level - 1].toLowerCase() });
    $("#tweetBtn").href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl())}`;
    $("#shareBtn").hidden = !navigator.share;
  }

  function canvasBlob() {
    return new Promise((res) => $("#cardPreview").toBlob(res, "image/png"));
  }

  async function download() {
    const blob = await canvasBlob();
    const a = el("a", { href: URL.createObjectURL(blob), download: `${S.data.repo.full_name.replace("/", "-")}-mapache.png` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function nativeShare() {
    const title = `${S.data.repo.full_name} · Mapache 🦝`;
    try {
      const blob = await canvasBlob();
      const file = new File([blob], "mapache.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, url: shareUrl(), files: [file] });
      } else {
        await navigator.share({ title, url: shareUrl() });
      }
    } catch { /* cancelado */ }
  }

  async function copyLink() {
    const btn = $("#copyBtn");
    try {
      await navigator.clipboard.writeText(shareUrl());
    } catch {
      const tmp = el("textarea", { style: "position:fixed;opacity:0" }, shareUrl());
      document.body.append(tmp);
      tmp.select();
      document.execCommand("copy");
      tmp.remove();
    }
    btn.textContent = "✅ " + t("copied");
    setTimeout(() => { btn.textContent = t("copyLink"); }, 1800);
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
    const node = C.findNode(S.data.root, item.path);
    const tour = S.viewer.tour;
    const inTour = tour && !S.viewer.stack.length;

    $("#vTitle").textContent = node && node.dir ? `${item.path}/` : item.path;
    $("#vStep").hidden = !inTour;
    if (inTour) $("#vStep").textContent = t("step", { i: tour.i + 1, n: tour.steps.length });
    $("#vBack").hidden = !S.viewer.stack.length;
    $("#vGithub").href = node && node.dir ? ghTree(item.path) : ghBlob(item.path);
    $("#vPrev").hidden = !inTour || tour.i === 0;
    $("#vNext").hidden = !inTour;
    if (inTour) $("#vNext").textContent = tour.i === tour.steps.length - 1 ? `${t("finish")} 🎉` : `${t("next")} →`;

    const body = $("#vBody");
    body.replaceChildren();
    body.scrollTop = 0;
    const why = item.why || (node ? C.describe(node, L()) : "");
    if (why) body.append(el("p", { class: "why" }, "💡 ", why));

    if (!viewer.open) viewer.showModal();

    if (!node) { body.append(el("p", { class: "hint" }, t("fileError"))); return; }
    if (node.dir) { body.append(folderView(node)); return; }
    fileView(node, body);
  }

  function folderView(node) {
    return el("div", {},
      el("p", { class: "hint" }, t("folderContents")),
      el("ul", { class: "folder-list" }, C.sortedChildren(node).slice(0, 100).map((c) =>
        el("li", {}, el("button", {
          type: "button",
          onclick: () => showInViewer({ path: c.path }, { push: true }),
        }, rowLabel(c))))));
  }

  async function fileView(node, body) {
    const x = C.extOf(node.name);
    const path = node.path;
    if (K.IMAGES.has(x)) {
      body.append(el("img", { class: "preview-img", src: rawUrl(path), alt: node.name }));
      return;
    }
    if (K.BINARY.has(x)) { body.append(el("p", { class: "hint" }, "📦 ", t("binary"))); return; }
    if ((node.size || 0) > MAX_FILE_BYTES) { body.append(el("p", { class: "hint" }, "🐘 ", t("tooBig"))); return; }

    const loading = el("p", { class: "hint" }, t("loadingFile"));
    body.append(loading);
    let text;
    try {
      text = await fetchRaw(path);
    } catch {
      loading.textContent = t("fileError");
      return;
    }
    if (S.viewer.current.path !== path) return; // el usuario ya cambió de archivo
    loading.remove();

    if (/\u0000/.test(text.slice(0, 2000))) { body.append(el("p", { class: "hint" }, "📦 ", t("binary"))); return; }

    const a = C.analyzeCode(text, x);
    body.append(el("div", { class: "meta" },
      el("span", { class: "badge" }, `📏 ${t("lines", { n: fmt(a.lines) })}`),
      a.functions.length ? el("span", { class: "badge" }, `🔧 ${a.functions.length} ${t("functions").toLowerCase()}`) : null,
      a.todos ? el("span", { class: "badge" }, `📌 ${t("todos", { n: a.todos })}`) : null));

    const facts = el("div", { class: "facts" });
    if (a.imports.length) {
      facts.append(el("h4", {}, t("imports")), el("div", { class: "tags" }, a.imports.map((imp) => {
        const why = C.explainImport(imp, L());
        const local = /^[./]/.test(imp) ? resolveLocal(path, imp) : null;
        return local
          ? el("button", { class: "tag ghost small", type: "button", title: why, onclick: () => showInViewer({ path: local }, { push: true }) }, `↪ ${imp}`)
          : el("span", { class: "tag", title: why || null }, why ? `${imp} ℹ️` : imp);
      })));
    }
    if (a.classes.length) facts.append(el("h4", {}, t("classes")), el("div", { class: "tags" }, a.classes.map((c) => el("span", { class: "tag" }, c))));
    if (a.functions.length) facts.append(el("h4", {}, t("functions")), el("div", { class: "tags" }, a.functions.map((f) => el("span", { class: "tag" }, `${f}()`))));
    if (facts.childNodes.length) body.append(facts);

    if (["md", "mdx", "markdown"].includes(x) || /^readme$/i.test(node.name)) body.append(markdownView(text, path));
    else body.append(codeView(text, x));
  }

  /** Convierte "./utils" desde "lib/app.js" en una ruta real del repo (probando extensiones). */
  function resolveLocal(from, spec) {
    const dir = from.split("/").slice(0, -1);
    const parts = spec.startsWith("/") ? spec.slice(1).split("/") : [...dir, ...spec.split("/")];
    const out = [];
    for (const p of parts) {
      if (!p || p === ".") continue;
      if (p === "..") out.pop(); else out.push(p);
    }
    const base = out.join("/");
    const candidates = [base, ...["js", "ts", "jsx", "tsx", "mjs", "cjs", "vue", "svelte", "py", "json"].map((e) => `${base}.${e}`),
      ...["index.js", "index.ts", "index.jsx", "index.tsx", "__init__.py"].map((f) => `${base}/${f}`)];
    // Python: "from .views import x" → views.py
    if (/^\.+[\w.]*$/.test(spec)) {
      const dots = spec.match(/^\.+/)[0].length;
      const pyDir = dir.slice(0, dir.length - (dots - 1));
      const mod = spec.slice(dots).split(".").filter(Boolean);
      const b = [...pyDir, ...mod].join("/");
      candidates.push(`${b}.py`, `${b}/__init__.py`);
    }
    for (const c of candidates) {
      const n = C.findNode(S.data.root, c);
      if (n && !n.dir) return c;
    }
    return null;
  }

  function markdownView(text, path) {
    const box = el("div", { class: "md" });
    if (window.marked && window.DOMPurify) {
      box.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true }));
      const baseDir = path.split("/").slice(0, -1).join("/");
      const resolve = (u, toRaw) => {
        if (!u || /^(https?:|mailto:|#|data:)/i.test(u)) return u;
        const clean = new URL(u, `https://x.invalid/${baseDir ? baseDir + "/" : ""}`).pathname.slice(1);
        return toRaw ? rawUrl(decodeURIComponent(clean)) : ghBlob(decodeURIComponent(clean));
      };
      box.querySelectorAll("img").forEach((img) => { img.src = resolve(img.getAttribute("src"), true); img.loading = "lazy"; });
      box.querySelectorAll("a").forEach((a) => {
        const h = a.getAttribute("href");
        if (h && !h.startsWith("#")) { a.href = resolve(h, false); a.target = "_blank"; a.rel = "noopener"; }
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
    const alias = { jsx: "javascript", tsx: "typescript", mjs: "javascript", cjs: "javascript", mts: "typescript", vue: "xml", svelte: "xml", astro: "xml", ejs: "xml", htm: "xml", html: "xml", yml: "yaml", h: "c", hpp: "cpp", cc: "cpp", kts: "kotlin", rs: "rust", py: "python", rb: "ruby", sh: "bash", zsh: "bash", md: "markdown" };
    const lang = alias[x] || x;
    if (window.hljs && lang && hljs.getLanguage(lang) && src.length < 400000) {
      code.className = "hljs";
      code.innerHTML = hljs.highlight(src, { language: lang, ignoreIllegals: true }).value;
    } else {
      code.textContent = src;
    }
    const gutter = el("pre", { class: "gutter", "aria-hidden": "true" }, lines.map((_, i) => i + 1).join("\n"));
    return el("div", {},
      truncated ? el("p", { class: "hint" }, t("shownLines", { n: fmt(VIEW_LINES) })) : null,
      el("div", { class: "code" }, gutter, el("pre", {}, code)));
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
  viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea")) return;
    if (e.key === "ArrowRight") viewerNav(1);
    if (e.key === "ArrowLeft") viewerNav(-1);
  });

  // ---------- Historial, idioma, marcador ----------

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
    box.replaceChildren(el("span", {}, t("recent")), ...list.map((n) => el("a", { class: "chip", href: `?repo=${encodeURIComponent(n).replace("%2F", "/")}` }, n)));
  }

  function applyStaticText() {
    document.documentElement.lang = S.lang;
    document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((n) => { n.placeholder = t(n.dataset.i18nPlaceholder); });
    $("#langBtn").textContent = t("langName");
    $("#vClose").setAttribute("aria-label", t("close"));
    $("#filter").setAttribute("aria-label", t("search"));
    $("#bookmarklet").textContent = t("bookmarkletBtn");
  }

  function setupBookmarklet() {
    const target = JSON.stringify(appUrl());
    const msg = JSON.stringify(t("bookmarkletAlert"));
    const code = `(()=>{const p=location.pathname.split('/').filter(Boolean);if(location.hostname!=='github.com'||p.length<2){alert(${msg});return}location.href=${target}+'?repo='+p[0]+'/'+p[1]})()`;
    const a = $("#bookmarklet");
    a.setAttribute("href", `javascript:${encodeURI(code)}`);
    a.onclick = (e) => { e.preventDefault(); a.textContent = "👆 " + t("bookmarkletDrag"); setTimeout(() => { a.textContent = t("bookmarkletBtn"); }, 2200); };
  }

  // ---------- Arranque ----------

  $("#form").addEventListener("submit", (e) => { e.preventDefault(); explain($("#q").value); });
  $("#filter").addEventListener("input", () => { if (S.data) renderTree(); });
  $("#tourBtn").addEventListener("click", () => openTour(0));
  $("#downloadBtn").addEventListener("click", download);
  $("#shareBtn").addEventListener("click", nativeShare);
  $("#copyBtn").addEventListener("click", copyLink);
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

  // Enlaces de ejemplo sin recargar la página
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a.chip");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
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
  let lastWidth = $("#map").clientWidth;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const w = $("#map").clientWidth;
      if (S.data && w !== lastWidth) { lastWidth = w; renderMap(); }
    }, 120);
  });

  function fromUrl({ push }) {
    const params = new URLSearchParams(location.search);
    const repo = params.get("repo");
    if (repo) {
      const branch = params.get("branch");
      $("#q").value = repo;
      explain(branch ? `${repo}/tree/${branch}` : repo, { push });
    } else {
      S.data = null;
      document.body.classList.remove("has-repo");
      $("#out").hidden = true;
      document.title = "Mapache 🦝";
      setStatus("");
    }
  }
  window.addEventListener("popstate", () => fromUrl({ push: false }));

  applyStaticText();
  setupBookmarklet();
  renderRecent();
  fromUrl({ push: false });
})();
