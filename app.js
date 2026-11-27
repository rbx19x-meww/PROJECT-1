// RepoGuía: lee un repo público de GitHub y explica cómo está organizado.
// Todo corre en el navegador, sin servidor.

const $ = (sel) => document.querySelector(sel);
const PALETTE = ["#5b5bd6", "#0e9384", "#c4320a", "#7a5af8", "#1570ef", "#b54708", "#3f621a", "#c11574", "#155b75", "#6941c6"];
const TREE_LIMIT = 60; // máximo de hijos que listamos por carpeta

let state = null; // { repo, root, branch }
let mapPath = []; // carpeta que se está viendo en el mapa

// ---------- Utilidades ----------

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "style") node.style.cssText = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function parseRepo(input) {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/(?:github\.com[/:])?([\w.-]+)\/([\w.-]+)/i);
  return m ? { owner: m[1], name: m[2] } : null;
}

function setStatus(msg, isError = false) {
  const s = $("#status");
  s.textContent = msg;
  s.classList.toggle("error", isError);
}

function getToken() {
  try { return localStorage.getItem("repoguia-token") || ""; } catch { return ""; }
}

async function api(path) {
  const headers = { Accept: "application/vnd.github+json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.ok) return res.json();
  if (res.status === 404) throw new Error("No encuentro ese repo. ¿Está bien escrito y es público?");
  if (res.status === 403 || res.status === 429) {
    throw new Error("GitHub dice que hemos hecho demasiadas consultas. Espera un rato o añade un token arriba.");
  }
  if (res.status === 401) throw new Error("El token no es válido.");
  throw new Error(`GitHub respondió con un error (${res.status}).`);
}

const plural = (n) => `${n.toLocaleString("es")} ${n === 1 ? "archivo" : "archivos"}`;
const ext = (name) => (name.includes(".") ? name.split(".").pop().toLowerCase() : "");
const blobUrl = (path) => `https://github.com/${state.repo.full_name}/blob/${state.branch}/${path}`;
const treeUrl = (path) => `https://github.com/${state.repo.full_name}/tree/${state.branch}/${path}`;

// ---------- Construir el árbol ----------

function buildTree(entries) {
  const root = { name: state.repo.name, path: "", dir: true, children: new Map(), files: 0, exts: {} };
  for (const e of entries) {
    const parts = e.path.split("/");
    let node = root;
    const chain = [root];
    for (let i = 0; i < parts.length; i++) {
      const isLast = i === parts.length - 1;
      const isDir = !isLast || e.type === "tree";
      let child = node.children.get(parts[i]);
      if (!child) {
        child = { name: parts[i], path: parts.slice(0, i + 1).join("/"), dir: isDir, children: new Map(), files: 0, exts: {} };
        node.children.set(parts[i], child);
      }
      node = child;
      chain.push(child);
    }
    if (e.type === "blob") {
      const x = ext(node.name);
      for (const n of chain) {
        n.files++;
        if (x) n.exts[x] = (n.exts[x] || 0) + 1;
      }
    }
  }
  return root;
}

function sortedChildren(node) {
  return [...node.children.values()].sort((a, b) => (b.dir - a.dir) || (b.files - a.files) || a.name.localeCompare(b.name));
}

function describe(node) {
  const lower = node.name.toLowerCase();
  if (node.dir) {
    if (FOLDERS[lower]) return FOLDERS[lower];
    if (/test/.test(lower)) return "Pruebas automáticas.";
    const top = Object.entries(node.exts).sort((a, b) => b[1] - a[1])[0];
    if (top && EXTENSIONS[top[0]]) return `Sobre todo archivos de ${EXTENSIONS[top[0]][0]}.`;
    return "";
  }
  if (FILES[lower]) return FILES[lower];
  if (/\.(test|spec)\.\w+$/.test(lower) || /^test_.*\.py$/.test(lower)) return "Prueba automática.";
  if (/\.d\.ts$/.test(lower)) return "Definiciones de tipos.";
  if (/^\.env/.test(lower)) return "Variables de entorno.";
  const info = EXTENSIONS[ext(lower)];
  return info ? info[0] : "";
}

function detectType(paths) {
  for (const [re, label] of PROJECT_TYPES) if (paths.some((p) => re.test(p))) return label;
  return null;
}

// ---------- Pintar el resumen ----------

function renderSummary(repo, root, languages, truncated) {
  const paths = [];
  (function walk(n) { for (const c of n.children.values()) { paths.push(c.path); if (c.dir) walk(c); } })(root);
  const folders = paths.length - root.files;
  const type = detectType(paths);

  const langTotal = Object.values(languages).reduce((a, b) => a + b, 0);
  const langs = Object.entries(languages).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const colorOf = (name) => (Object.values(EXTENSIONS).find(([n]) => n === name) || [null, "#9aa0a6"])[1];

  const box = $("#summary");
  box.replaceChildren(...[
    el("div", { class: "summary-head" },
      el("h2", {}, el("a", { href: repo.html_url, target: "_blank", rel: "noopener" }, repo.full_name)),
      el("span", { class: "hint" }, `⭐ ${repo.stargazers_count.toLocaleString("es")}`)),
    el("p", { class: "desc" }, repo.description || "Este repo no tiene descripción."),
    el("div", { class: "stats" },
      el("div", { class: "stat" }, el("b", {}, root.files.toLocaleString("es")), el("span", {}, "archivos")),
      el("div", { class: "stat" }, el("b", {}, folders.toLocaleString("es")), el("span", {}, "carpetas")),
      el("div", { class: "stat" }, el("b", {}, repo.language || "—"), el("span", {}, "lenguaje principal")),
      el("div", { class: "stat" }, el("b", {}, state.branch), el("span", {}, "rama"))),
    type && el("p", { class: "kind" }, "Tipo de proyecto: ", el("b", {}, type)),
    langTotal > 0 && el("div", { class: "langbar" },
      langs.map(([n, v]) => el("span", { title: n, style: `width:${(v / langTotal) * 100}%;background:${colorOf(n)}` }))),
    langTotal > 0 && el("div", { class: "legend" },
      langs.map(([n, v]) => el("span", {}, el("i", { class: "dot", style: `background:${colorOf(n)}` }), `${n} ${((v / langTotal) * 100).toFixed(1)}%`))),
    truncated && el("p", { class: "hint" }, "Este repo es enorme: GitHub solo nos dio una parte de los archivos."),
  ].filter(Boolean));
}

// ---------- Por dónde empezar ----------

function renderStart(root) {
  const top = [...root.children.values()];
  const all = [];
  (function walk(n) { for (const c of n.children.values()) { if (c.dir) walk(c); else all.push(c.path); } })(root);
  const steps = [];

  const readme = top.find((c) => !c.dir && /^readme/i.test(c.name));
  if (readme) steps.push([readme.path, "Empieza aquí: explica qué es el proyecto y cómo usarlo.", false]);

  for (const [re, why] of MANIFESTS) {
    const f = top.find((c) => !c.dir && re.test(c.name));
    if (f) { steps.push([f.path, why, false]); break; }
  }

  const entries = [];
  const repoName = state.repo.name.toLowerCase();
  for (const p of all) {
    // Un archivo que se llama igual que el repo (lib/express.js, src/flask/…) suele ser el corazón.
    const base = p.split("/").pop().replace(/\.\w+$/, "").toLowerCase();
    if (base === repoName && p.split("/").length <= 3) { entries.push([1, p, "Se llama igual que el proyecto: seguramente es su archivo principal."]); continue; }
    for (const [re, prio, why] of ENTRY_POINTS) {
      if (re.test(p)) { entries.push([prio, p, why]); break; }
    }
  }
  entries.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length);
  for (const [, p, why] of entries.slice(0, 3)) steps.push([p, why, false]);

  for (const name of ["docs", "examples", "example"]) {
    const d = top.find((c) => c.dir && c.name.toLowerCase() === name);
    if (d) steps.push([d.path, FOLDERS[name], true]);
  }

  if (steps.length <= 1) {
    const biggest = sortedChildren(root).find((c) => c.dir);
    if (biggest) steps.push([biggest.path, `Es la carpeta con más archivos (${biggest.files}); seguramente aquí está lo importante.`, true]);
  }

  const list = $("#start");
  list.replaceChildren(...steps.map(([path, why, isDir]) =>
    el("li", {},
      el("a", { href: isDir ? treeUrl(path) : blobUrl(path), target: "_blank", rel: "noopener" }, el("code", {}, path + (isDir ? "/" : ""))),
      el("p", {}, why))));
  if (!steps.length) list.replaceChildren(el("li", {}, "No encontré un punto de entrada claro. Prueba a mirar el mapa de abajo."));
}

// ---------- Mapa (treemap) ----------

function squarify(items, rect) {
  const out = [];
  const total = items.reduce((s, i) => s + i.value, 0);
  const scale = (rect.w * rect.h) / total;
  const queue = items.map((i) => ({ ...i, area: i.value * scale }));
  let row = [];
  const worst = (r, side) => {
    const s = r.reduce((a, i) => a + i.area, 0);
    const max = Math.max(...r.map((i) => i.area));
    const min = Math.min(...r.map((i) => i.area));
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

function nodeAt(path) {
  let n = state.root;
  for (const p of path) n = n.children.get(p);
  return n;
}

function renderMap() {
  const node = nodeAt(mapPath);
  const crumbs = $("#crumbs");
  const parts = [state.repo.name, ...mapPath];
  crumbs.replaceChildren(...parts.flatMap((p, i) => [
    i > 0 ? " / " : null,
    i < parts.length - 1 ? el("button", { onclick: () => { mapPath = mapPath.slice(0, i); renderMap(); } }, p) : el("b", {}, p),
  ]).filter(Boolean));

  let kids = sortedChildren(node).map((c) => ({ node: c, value: Math.max(c.files, c.dir ? 1 : 1) }));
  kids.sort((a, b) => b.value - a.value);
  if (kids.length > 24) {
    const rest = kids.slice(23);
    kids = kids.slice(0, 23);
    kids.push({ node: null, label: `y ${rest.length} más`, value: rest.reduce((s, k) => s + k.value, 0) });
  }

  const map = $("#map");
  const W = map.clientWidth, H = map.clientHeight;
  map.replaceChildren();
  if (!kids.length) { map.append(el("p", { class: "hint", style: "padding:16px" }, "Carpeta vacía.")); return; }

  squarify(kids, { x: 0, y: 0, w: W, h: H }).forEach((r, i) => {
    const n = r.node;
    const isDir = n && n.dir;
    const tile = el("div", {
      class: "tile" + (isDir ? "" : " file"),
      style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;background:${isDir ? PALETTE[i % PALETTE.length] : "#667085"}`,
      title: n ? `${n.path}${isDir ? "/" : ""}\n${describe(n)}` : r.label,
    });
    if (r.w > 50 && r.h > 26) {
      tile.append(el("b", {}, n ? n.name + (isDir ? "/" : "") : r.label));
      if (isDir && r.h > 44) tile.append(el("small", {}, plural(n.files)));
    }
    if (isDir) tile.addEventListener("click", () => { mapPath = n.path.split("/"); renderMap(); });
    map.append(tile);
  });
}

// ---------- Árbol con explicaciones ----------

function renderTreeList(node, depth) {
  const kids = sortedChildren(node);
  const ul = el("ul");
  for (const c of kids.slice(0, TREE_LIMIT)) {
    const note = describe(c);
    const label = [
      el("span", { class: "name" }, c.dir ? `📁 ${c.name}/` : `📄 ${c.name}`),
      c.dir && el("span", { class: "note" }, `${plural(c.files)}${note ? " · " + note : ""}`),
      !c.dir && note && el("span", { class: "note" }, note),
    ];
    if (c.dir) {
      const det = el("details", depth < 1 ? { open: "" } : {}, el("summary", {}, label));
      // Se pinta al abrir, así los repos grandes no congelan la página.
      let filled = false;
      const fill = () => { if (!filled && det.open) { filled = true; det.append(renderTreeList(c, depth + 1)); } };
      det.addEventListener("toggle", fill);
      if (depth < 1) fill();
      ul.append(el("li", {}, det));
    } else {
      ul.append(el("li", {}, el("a", { href: blobUrl(c.path), target: "_blank", rel: "noopener" }, label)));
    }
  }
  if (kids.length > TREE_LIMIT) {
    ul.append(el("li", { class: "more" }, `…y ${kids.length - TREE_LIMIT} más. `,
      el("a", { href: treeUrl(node.path), target: "_blank", rel: "noopener" }, "Ver en GitHub")));
  }
  return ul;
}

// ---------- Flujo principal ----------

async function explain(input) {
  const parsed = parseRepo(input);
  if (!parsed) { setStatus("Eso no parece un repo. Escribe algo como usuario/repo.", true); return; }

  const btn = $("#form button");
  btn.disabled = true;
  $("#out").hidden = true;
  setStatus(`Leyendo ${parsed.owner}/${parsed.name}…`);

  try {
    const repo = await api(`/repos/${parsed.owner}/${parsed.name}`);
    const [tree, languages] = await Promise.all([
      api(`/repos/${repo.full_name}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`),
      api(`/repos/${repo.full_name}/languages`).catch(() => ({})),
    ]);

    state = { repo, branch: repo.default_branch };
    state.root = buildTree(tree.tree || []);
    mapPath = [];

    const url = new URL(location.href);
    url.searchParams.set("repo", repo.full_name);
    history.replaceState(null, "", url);
    document.title = `${repo.full_name} — RepoGuía`;

    $("#out").hidden = false;
    renderSummary(repo, state.root, languages, tree.truncated);
    renderStart(state.root);
    renderMap();
    $("#tree").replaceChildren(renderTreeList(state.root, 0));
    setStatus("");
  } catch (err) {
    setStatus(err.message || "Algo salió mal.", true);
  } finally {
    btn.disabled = false;
  }
}

$("#form").addEventListener("submit", (e) => { e.preventDefault(); explain($("#repo").value); });

const tokenInput = $("#token");
tokenInput.value = getToken();
tokenInput.addEventListener("change", () => {
  try { localStorage.setItem("repoguia-token", tokenInput.value.trim()); } catch { /* sin almacenamiento */ }
});

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state) renderMap(); }, 150);
});

const initial = new URLSearchParams(location.search).get("repo");
if (initial) { $("#repo").value = initial; explain(initial); }
