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
  const { deps } = C.depsFromPackageJson(JSON.stringify({ dependencies: { react: "1", next: "1" }, devDependencies: { jest: "1" } }));
  const stack = C.detectStack(deps, ["Dockerfile", ".github/workflows/ci.yml"], ES).map((s) => s.name);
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
