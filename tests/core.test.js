const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/core.js");

const ES = 0, EN = 1;

function tree(paths, sizes = {}) {
  const dirs = new Set();
  for (const p of paths) {
    const parts = p.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  return [
    ...[...dirs].map((path) => ({ path, type: "tree" })),
    ...paths.map((path) => ({ path, type: "blob", size: sizes[path] ?? 1000 })),
  ];
}

const EXPRESS = [
  "README.md", "package.json", "LICENSE", ".gitignore", "index.js",
  "lib/express.js", "lib/router/index.js", "lib/request.js", "lib/utils.js",
  "test/app.js", "test/res.json.js", "examples/hello-world/index.js", ".github/workflows/ci.yml",
];

test("parseRepo entiende muchos formatos", () => {
  assert.deepEqual(C.parseRepo("expressjs/express"), { owner: "expressjs", name: "express" });
  assert.deepEqual(C.parseRepo("https://github.com/expressjs/express"), { owner: "expressjs", name: "express" });
  assert.deepEqual(C.parseRepo("github.com/pallets/flask/"), { owner: "pallets", name: "flask" });
  assert.deepEqual(C.parseRepo("git@github.com:sveltejs/svelte.git"), { owner: "sveltejs", name: "svelte" });
  assert.deepEqual(C.parseRepo("https://github.com/vercel/next.js/tree/canary/packages"), { owner: "vercel", name: "next.js", branch: "canary" });
  assert.deepEqual(C.parseRepo("https://github.com/a/b?tab=readme"), { owner: "a", name: "b" });
  assert.equal(C.parseRepo("solo-una-palabra"), null);
  assert.equal(C.parseRepo(""), null);
  assert.equal(C.parseRepo("<script>/x"), null);
});

test("buildTree cuenta archivos y bytes por carpeta", () => {
  const root = C.buildTree(tree(EXPRESS), "express");
  assert.equal(root.files, EXPRESS.length);
  assert.equal(root.children.get("lib").files, 4);
  assert.equal(root.children.get("lib").children.get("router").files, 1);
  assert.equal(root.children.get("lib").bytes, 4000);
  assert.equal(C.findNode(root, "lib/router/index.js").dir, false);
  assert.equal(C.findNode(root, "no/existe"), null);
});

test("buildTree ignora submódulos", () => {
  const root = C.buildTree([{ path: "sub", type: "commit" }, { path: "a.js", type: "blob", size: 1 }], "x");
  assert.equal(root.files, 1);
  assert.equal(root.children.has("sub"), false);
});

test("describe explica carpetas y archivos en los dos idiomas", () => {
  const root = C.buildTree(tree(EXPRESS), "express");
  assert.match(C.describe(root.children.get("lib"), ES), /librería/);
  assert.match(C.describe(root.children.get("lib"), EN), /Library/);
  assert.match(C.describe(root.children.get("README.md"), ES), /portada/);
  assert.match(C.describe({ name: "Button.test.tsx", dir: false }, ES), /Prueba/);
  assert.match(C.describe({ name: "weird", dir: true, exts: { py: 3 } }, EN), /Python/);
});

test("startSteps recomienda README, package.json y el archivo principal", () => {
  const root = C.buildTree(tree(EXPRESS), "express");
  const steps = C.startSteps(root, "express", ES).map((s) => s.path);
  assert.deepEqual(steps.slice(0, 4), ["README.md", "package.json", "index.js", "lib/express.js"]);
  assert.ok(steps.includes("examples"));
  assert.ok(!steps.includes("lib/utils.js"));
});

test("startSteps no recomienda archivos de tests o ejemplos como entrada", () => {
  const root = C.buildTree(tree(["README.md", "examples/index.js", "src/thing/a.py"]), "thing");
  const steps = C.startSteps(root, "thing", EN).map((s) => s.path);
  assert.ok(!steps.includes("examples/index.js"));
  assert.ok(steps.includes("src"));
});

test("detectProjectType", () => {
  assert.equal(C.detectProjectType(["package.json", "next.config.js"], ES), "Web con Next.js (React)");
  assert.equal(C.detectProjectType(["pyproject.toml"], EN), "Python project");
  assert.equal(C.detectProjectType(["foo.txt"], EN), null);
});

test("detectStack reconoce dependencias y estructura", () => {
  const { deps, devDeps } = C.depsFromPackageJson(JSON.stringify({ dependencies: { react: "1", next: "1" }, devDependencies: { jest: "1", express: "1" } }));
  const stack = C.detectStack(deps, ["Dockerfile", ".github/workflows/ci.yml"], ES, devDeps).map((s) => s.name);
  assert.deepEqual(stack, ["React", "Next.js", "Jest", "Docker", "GitHub Actions"]);
  assert.deepEqual(C.depsFromPackageJson("no es json").deps, []);
});

test("depsFromPython lee requirements.txt y pyproject.toml", () => {
  assert.deepEqual(C.depsFromPython("# comentario\nFlask>=2.0\nrequests\n-r otros.txt\n").sort(), ["flask", "requests"]);
  const py = '[project]\ndependencies = [\n  "Werkzeug>=3.0",\n  "click>=8.1.3",\n]';
  const deps = C.depsFromPython(py);
  assert.ok(deps.includes("werkzeug") && deps.includes("click"));
});

test("explainScript usa el nombre o el comando", () => {
  assert.match(C.explainScript("test", "jest", ES), /pruebas/);
  assert.match(C.explainScript("check", "tsc --noEmit", EN), /Type-checks/);
  assert.match(C.explainScript("e2e", "playwright test", EN), /tests/);
  assert.match(C.explainScript("pretest", "echo hi", ES), /antes\/después/);
  assert.match(C.explainScript("magic", "echo hi", EN), /custom/);
});

test("difficulty: proyecto pequeño con ejemplos es fácil", () => {
  const root = C.buildTree(tree(EXPRESS), "express");
  const d = C.difficulty(root, { JavaScript: 100 });
  assert.equal(d.level, 1);
});

test("difficulty: monorepo enorme sin README es experto", () => {
  const paths = [];
  for (let i = 0; i < 3000; i++) paths.push(`packages/p${i % 20}/src/a/b/c/d/f${i}.ts`);
  const root = C.buildTree(tree(paths), "mono");
  const d = C.difficulty(root, { TypeScript: 50, Rust: 20, Go: 15, Python: 15 });
  assert.equal(d.level, 5);
  assert.ok(d.reasons.some((r) => r.key === "monorepo"));
  assert.ok(d.reasons.some((r) => r.key === "noReadme"));
});

test("health marca lo que tiene y lo que falta", () => {
  const root = C.buildTree(tree(EXPRESS), "express");
  const h = Object.fromEntries(C.health(root, { description: "x" }).map((c) => [c.key, c.ok]));
  assert.deepEqual(h, { readme: true, license: true, description: true, tests: true, ci: true, contributing: false, conduct: false, gitignore: true });
});

test("readingMinutes solo cuenta código", () => {
  const root = C.buildTree(tree(["a.js", "b.png", "dist/c.js", "d.min.js"], { "a.js": 6000, "b.png": 999999, "dist/c.js": 99999, "d.min.js": 99999 }), "x");
  assert.equal(C.readingMinutes(root), 10);
  assert.equal(C.formatDuration(10, ES), "10 min");
  assert.equal(C.formatDuration(600, EN), "10 h");
  assert.equal(C.formatDuration(60 * 24 * 3, ES), "3 días");
});

test("analyzeCode entiende JavaScript", () => {
  const js = `
    import React, { useState } from "react";
    import "./styles.css";
    const fs = require('node:fs');
    const path = require("path/posix");
    import x from "@scope/pkg/deep";
    function hola() {}
    const suma = (a, b) => a + b;
    const resta = async function () {};
    class Coche {}
    // TODO: mejorar
  `;
  const r = C.analyzeCode(js, "js");
  assert.deepEqual(r.imports.sort(), ["./styles.css", "@scope/pkg", "fs", "path", "react"].sort());
  assert.deepEqual(r.functions.sort(), ["hola", "resta", "suma"]);
  assert.deepEqual(r.classes, ["Coche"]);
  assert.equal(r.todos, 1);
});

test("analyzeCode entiende Python y Go", () => {
  const py = "import os\nfrom flask import Flask\nfrom .views import bp\n\nclass App:\n    def run(self):\n        pass\n\nasync def main():\n    pass\n";
  const r = C.analyzeCode(py, "py");
  assert.deepEqual(r.imports, ["os", "flask", ".views"]);
  assert.deepEqual(r.functions, ["run", "main"]);
  assert.deepEqual(r.classes, ["App"]);
  const go = 'package main\n\nimport (\n  "fmt"\n  "net/http"\n)\n\ntype Server struct{}\n\nfunc (s *Server) Start() {}\nfunc main() {}\n';
  const g = C.analyzeCode(go, "go");
  assert.deepEqual(g.imports, ["fmt", "net/http"]);
  assert.deepEqual(g.functions, ["Start", "main"]);
  assert.deepEqual(g.classes, ["Server"]);
});

test("explainImport", () => {
  assert.match(C.explainImport("react", ES), /React/);
  assert.match(C.explainImport("fs", EN), /Built in/);
  assert.match(C.explainImport("./utils", ES), /mismo proyecto/);
  assert.equal(C.explainImport("paquete-desconocido-xyz", ES), null);
});

test("squarify llena el rectángulo sin salirse", () => {
  const items = [6, 6, 4, 3, 2, 2, 1].map((value, i) => ({ id: i, value }));
  const rects = C.squarify(items, { x: 0, y: 0, w: 600, h: 400 });
  assert.equal(rects.length, items.length);
  const area = rects.reduce((s, r) => s + r.w * r.h, 0);
  assert.ok(Math.abs(area - 600 * 400) < 1e-6);
  for (const r of rects) {
    assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 600 + 1e-6 && r.y + r.h <= 400 + 1e-6);
  }
  assert.deepEqual(C.squarify([], { x: 0, y: 0, w: 10, h: 10 }), []);
  assert.deepEqual(C.squarify([{ value: 0 }], { x: 0, y: 0, w: 10, h: 10 }), []);
});

test("languagesFromTree suma bytes de código e ignora lo generado", () => {
  const root = C.buildTree(tree(["a.js", "b.ts", "c.md", "dist/x.js", "y.min.js", "p.py"], { "a.js": 100, "b.ts": 50, "c.md": 999, "dist/x.js": 999, "y.min.js": 999, "p.py": 10 }), "x");
  assert.deepEqual(C.languagesFromTree(root), { JavaScript: 100, TypeScript: 50, Python: 10 });
});

test("readmeSummary encuentra el primer párrafo real", () => {
  const md = `<p align="center"><img src="logo.png"></p>

# Flask

[![PyPI](https://img.shields.io/pypi/v/flask)](https://pypi.org)

Flask is a lightweight [WSGI] web application framework. It is designed to make getting started **quick and easy**, with the ability to scale up to complex applications.

## Install
`;
  assert.equal(C.readmeSummary(md), "Flask is a lightweight WSGI web application framework. It is designed to make getting started quick and easy, with the ability to scale up to complex applications.");
  assert.equal(C.readmeSummary(""), "");
  assert.equal(C.readmeSummary("# Solo un título"), "");
  const long = "Esto es una frase de prueba bastante larga. ".repeat(20);
  assert.ok(C.readmeSummary(long, 120).length <= 121);
});

test("readmeCommands saca comandos de los bloques de código", () => {
  const md = "Instala:\n\n```bash\n$ npm install express\n# comentario\nnode app.js\n```\n\n```js\nnpm run fake\n```\n\n```\npip install flask\n```";
  assert.deepEqual(C.readmeCommands(md), ["npm install express", "pip install flask"]);
});

test("runSteps: proyecto Node con pnpm", () => {
  const root = C.buildTree(tree(["package.json", "pnpm-lock.yaml", "src/index.ts"]), "app");
  const steps = C.runSteps(root, { full_name: "a/app", name: "app" }, { scripts: { dev: "vite", test: "vitest" } }, ES).map((s) => s.cmd);
  assert.deepEqual(steps, ["git clone https://github.com/a/app.git\ncd app", "pnpm install", "pnpm run dev", "pnpm test"]);
});

test("runSteps: Python con uv usa uv run", () => {
  const steps = C.runSteps(C.buildTree(tree(["pyproject.toml", "uv.lock", "tests/test_a.py"]), "x"), { full_name: "a/x", name: "x" }, null, ES).map((s) => s.cmd);
  assert.deepEqual(steps.slice(1), ["uv sync", "uv run pytest"]);
});

test("runSteps: Python, Go y web estática", () => {
  const py = C.runSteps(C.buildTree(tree(["requirements.txt", "app.py"]), "x"), { full_name: "a/x", name: "x" }, null, EN).map((s) => s.cmd);
  assert.deepEqual(py.slice(1), ["python -m venv .venv\nsource .venv/bin/activate", "pip install -r requirements.txt", "python app.py"]);
  const go = C.runSteps(C.buildTree(tree(["go.mod", "cmd/server/main.go"]), "x"), { full_name: "a/x", name: "x" }, null, EN).map((s) => s.cmd);
  assert.equal(go[1], "go run ./cmd/server");
  const web = C.runSteps(C.buildTree(tree(["index.html"]), "x"), { full_name: "a/x", name: "x" }, null, ES);
  assert.match(web[1].cmd, /http\.server/);
});

test("resolveImport entiende rutas relativas, alias y Python", () => {
  const files = new Set(["lib/a.js", "lib/b/index.js", "src/utils.ts", "src/flask/app.py", "src/flask/__init__.py", "src/flask/json/__init__.py", "pkg/views.py"]);
  const ex = (p) => files.has(p);
  assert.equal(C.resolveImport("lib/x.js", "./a", ex), "lib/a.js");
  assert.equal(C.resolveImport("lib/x.js", "./b", ex), "lib/b/index.js");
  assert.equal(C.resolveImport("lib/deep/x.js", "../a.js", ex), "lib/a.js");
  assert.equal(C.resolveImport("src/x.ts", "./utils.js", ex), "src/utils.ts");
  assert.equal(C.resolveImport("app/page.tsx", "@/utils", ex), "src/utils.ts");
  assert.equal(C.resolveImport("lib/x.js", "express", ex), null);
  assert.equal(C.resolveImport("pkg/main.py", ".views", ex), "pkg/views.py");
  assert.equal(C.resolveImport("src/flask/cli.py", "flask.app", ex), "src/flask/app.py");
  assert.equal(C.resolveImport("src/flask/cli.py", ".json", ex), "src/flask/json/__init__.py");
  assert.equal(C.resolveImport("src/flask/cli.py", "os", ex), null);
});

test("importGraph y keyFiles encuentran el corazón del proyecto", () => {
  const texts = new Map([
    ["src/a.js", "import u from './utils'; import x from 'react';"],
    ["src/b.js", "const u = require('./utils.js');"],
    ["src/c.js", "export * from './utils'; import b from './b'"],
    ["src/utils.js", "export const x = 1;"],
  ]);
  const files = new Set(texts.keys());
  const g = C.importGraph(texts, (p) => files.has(p));
  assert.deepEqual([...g.inbound.get("src/utils.js")].sort(), ["src/a.js", "src/b.js", "src/c.js"]);
  assert.deepEqual(C.keyFiles(g), [{ path: "src/utils.js", count: 3 }]);
});

test("graphCandidates prefiere el código principal y evita tests", () => {
  const root = C.buildTree(tree(["src/a.ts", "src/a.test.ts", "test/x.js", "examples/e.js", "scripts/build.js", "src/deep/b.ts"]), "x");
  assert.deepEqual(C.graphCandidates(root), ["src/a.ts", "src/deep/b.ts", "scripts/build.js"]);
});

test("nombres que coinciden con propiedades de Object no rompen nada", () => {
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(C.describe({ name, dir: true, exts: {} }, ES), "");
    assert.equal(C.describe({ name, dir: false }, EN), "");
    assert.equal(C.explainImport(name, ES), null);
    assert.match(C.explainScript(name, "echo", EN), /custom/);
  }
  assert.deepEqual(C.detectStack(["constructor", "toString"], [], ES), []);
  assert.equal(C.extInfo("x.constructor"), null);
});

test("readmeSummary ignora HTML, avisos y títulos subrayados", () => {
  const got = '<div align="center">\n\t<img src="logo.svg">\n\t<sup>\n\t\tSupported by the community.<br>Special thanks to:\n\t</sup>\n</div>\n\n> Human-friendly and powerful HTTP request library for Node.js\n';
  assert.equal(C.readmeSummary(got), "Human-friendly and powerful HTTP request library for Node.js");
  const note = "# Taxonomy\n\n> [!NOTE]\n> This project has been officially archived and will no longer receive updates.\n";
  assert.equal(C.readmeSummary(note), "This project has been officially archived and will no longer receive updates.");
  const setext = "ripgrep (rg)\n------------\nripgrep is a line-oriented search tool that recursively searches the current directory.\n";
  assert.equal(C.readmeSummary(setext), "ripgrep is a line-oriented search tool that recursively searches the current directory.");
});

test("detectProjectType mira primero la raíz y reconoce monorepos", () => {
  assert.equal(C.detectProjectType(["package.json", "pnpm-workspace.yaml", "packages/x/vite.config.ts"], ES), "Monorepo JavaScript (varios paquetes en uno)");
  assert.equal(C.detectProjectType(["package.json", "demo/vite.config.ts"], EN), "JavaScript/Node project");
});

test("Django con package.json: manda Python", () => {
  const root = C.buildTree(tree(["README.md", "package.json", "requirements.txt", "manage.py", "docker-compose.yml", "app/models.py", "app/views.py", "static/x.js"],
    { "app/models.py": 9000, "app/views.py": 9000, "static/x.js": 500 }), "demo");
  assert.equal(C.dominantEcosystem(root), "py");
  const steps = C.runSteps(root, { full_name: "a/demo", name: "demo" }, { scripts: { build: "webpack" } }, ES).map((s) => s.cmd);
  assert.ok(steps.includes("pip install -r requirements.txt"));
  assert.ok(steps.includes("python manage.py runserver"));
  assert.ok(!steps.includes("npm install"));
  assert.equal(steps[steps.length - 1], "docker compose up");
  assert.equal(C.startSteps(root, "demo", ES)[1].path, "requirements.txt");
});

test("Rust: encuentra main.rs dentro de crates/", () => {
  const root = C.buildTree(tree(["README.md", "Cargo.toml", "crates/core/main.rs", "crates/core/app.rs", "fuzz/x.rs"]), "ripgrep");
  assert.ok(C.startSteps(root, "ripgrep", EN).some((s) => s.path === "crates/core/main.rs"));
});

test("Go: los paquetes del propio módulo son las piezas clave", () => {
  const files = ["go.mod", "main.go", "src/core.go", "src/util/util.go", "src/tui/tui.go", "src/tui/light.go"];
  const root = C.buildTree(tree(files), "fzf");
  const ctx = { goModule: "github.com/junegunn/fzf", isDir: (p) => { const n = C.findNode(root, p); return !!n && n.dir; } };
  const texts = new Map([
    ["main.go", 'package main\nimport (\n  "fmt"\n  fzf "github.com/junegunn/fzf/src"\n)\n'],
    ["src/core.go", 'package fzf\nimport (\n  "github.com/junegunn/fzf/src/util"\n  "github.com/junegunn/fzf/src/tui"\n)\n'],
    ["src/tui/tui.go", 'package tui\nimport "github.com/junegunn/fzf/src/util"\n'],
    ["src/tui/light.go", 'package tui\nimport "github.com/junegunn/fzf/src/tui"\n'],
  ]);
  const g = C.importGraph(texts, (p) => files.includes(p), ctx);
  assert.deepEqual(C.keyFiles(g), [{ path: "src/util", count: 2 }]);
  assert.equal(g.inbound.get("src/tui").size, 1, "un archivo no importa su propio paquete");
  assert.deepEqual(C.depsFromGoMod("module x\n\ngo 1.22\n\nrequire (\n\tgithub.com/gdamore/tcell/v2 v2.7.0\n\tgithub.com/rivo/uniseg v0.4.7 // indirect\n)\nrequire github.com/spf13/cobra v1.8.0\n"),
    ["github.com/gdamore/tcell", "github.com/rivo/uniseg", "github.com/spf13/cobra"]);
});

test("Rust: use crate::, super:: y llaves", () => {
  assert.deepEqual(C.rustUses("use crate::{flags::{self, parse::Parsed}, haystack};\npub(crate) use super::low as l;\n// use crate::no;\nuse std::io::{self, Write};"),
    ["crate::flags", "crate::flags::parse::Parsed", "crate::haystack", "super::low", "std::io", "std::io::Write"]);
  const files = new Set(["crates/core/main.rs", "crates/core/flags/mod.rs", "crates/core/flags/parse.rs", "crates/core/haystack.rs", "crates/core/flags/low.rs"]);
  const ex = (p) => files.has(p);
  assert.equal(C.resolveImport("crates/core/flags/parse.rs", "crate::haystack::Haystack", ex), "crates/core/haystack.rs");
  assert.equal(C.resolveImport("crates/core/flags/parse.rs", "crate::flags::parse::Parsed", ex), "crates/core/flags/parse.rs");
  assert.equal(C.resolveImport("crates/core/flags/parse.rs", "super::low", ex), "crates/core/flags/low.rs");
  assert.equal(C.resolveImport("crates/core/flags/mod.rs", "self::low::X", ex), "crates/core/flags/low.rs");
  assert.equal(C.resolveImport("crates/core/main.rs", "std::io", ex), null);
  assert.deepEqual(C.depsFromCargo('[package]\nname = "x"\n\n[dependencies]\nserde = { version = "1" }\nanyhow = "1"\n\n[dev-dependencies]\ntempfile = "3"\n\n[dependencies.clap]\nversion = "4"\n'),
    ["serde", "anyhow", "tempfile", "clap"]);
});

test("README principal antes que README-VIM.md, y el nombre del repo solo cuenta en código", () => {
  const root = C.buildTree(tree(["README-VIM.md", "README.md", "go.mod", "main.go", "plugin/fzf.vim", "man/man1/fzf.1"]), "fzf");
  const steps = C.startSteps(root, "fzf", ES).map((s) => s.path);
  assert.equal(steps[0], "README.md");
  assert.ok(!steps.includes("plugin/fzf.vim") && !steps.includes("man/man1/fzf.1"));
});

test("Java: imports y clases del mismo paquete (que no necesitan import)", () => {
  const P = "src/main/java/org/acme/";
  const files = [P + "App.java", P + "owner/Owner.java", P + "owner/OwnerController.java", P + "model/BaseEntity.java", "pom.xml"];
  const root = C.buildTree(tree(files), "acme");
  const ctx = { files, listDir: (d) => { const n = C.findNode(root, d); return n ? [...n.children.keys()] : []; } };
  const texts = new Map([
    [P + "owner/Owner.java", "package org.acme.owner;\nimport org.acme.model.BaseEntity;\npublic class Owner extends BaseEntity {}"],
    [P + "owner/OwnerController.java", "package org.acme.owner;\nimport java.util.List;\n// Owner en un comentario no cuenta… pero aquí sí:\nclass OwnerController { Owner find() { return null; } }"],
    [P + "App.java", "package org.acme;\nimport static org.acme.model.BaseEntity.ID;\nclass App {}"],
  ]);
  const g = C.importGraph(texts, (p) => files.includes(p), ctx);
  assert.deepEqual([...g.inbound.get(P + "model/BaseEntity.java")].sort(), [P + "App.java", P + "owner/Owner.java"]);
  assert.deepEqual([...g.inbound.get(P + "owner/Owner.java")], [P + "owner/OwnerController.java"]);
  assert.deepEqual(C.depsFromJvm("<dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency><dependency><artifactId>h2</artifactId></dependency>"), ["spring-boot", "h2"]);
  assert.deepEqual(C.depsFromJvm("dependencies {\n  implementation 'com.squareup.retrofit2:retrofit:2.9.0'\n  testImplementation(\"junit:junit:4.13.2\")\n}"), ["retrofit", "junit"]);
  assert.ok(C.startSteps(root, "acme", ES).some((s) => s.path === P + "App.java"));
});
