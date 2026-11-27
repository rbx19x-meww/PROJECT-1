<div align="center">

# 🦝 Mapache

### Entiende cualquier repo de GitHub en 10 segundos

Pega un repo y Mapache te enseña **cómo está organizado**, **por dónde empezar a leer** y **qué hace cada archivo**.<br>
Gratis, sin cuenta, sin instalar nada y sin IA: todo pasa en tu navegador.

**[🚀 Probar Mapache](https://rbx19x-meww.github.io/mapache/)** ·
[Ejemplo: express](https://rbx19x-meww.github.io/mapache/?repo=expressjs/express) ·
[English](#-english)

[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-5b4bdb)](LICENSE)
[![Tests](https://github.com/rbx19x-meww/mapache/actions/workflows/ci.yml/badge.svg)](https://github.com/rbx19x-meww/mapache/actions/workflows/ci.yml)
[![PRs bienvenidos](https://img.shields.io/badge/PRs-bienvenidos-e0457b)](CONTRIBUTING.md)
![Sin instalar nada](https://img.shields.io/badge/instalar-nada-12a150)

<img src="assets/demo.gif" alt="Demo de Mapache explorando el repo de express" width="760">

</div>

---

## 🤔 ¿Para qué sirve?

Abres un proyecto de GitHub con 300 archivos y… ¿por dónde empiezo? 😵‍💫

Mapache hace de guía. Le das un repo y te devuelve:

| | |
| --- | --- |
| 🚶 **Ruta de lectura** | Una visita guiada, paso a paso, por los archivos que tienes que leer primero (README → configuración → punto de arranque → archivo principal…). |
| 🗺️ **Mapa visual** | Cada carpeta es un bloque, más grande cuantos más archivos tiene. Haz clic para entrar. |
| 🔍 **Cada archivo explicado** | Ábrelo y verás qué es, cuántas líneas tiene, sus funciones y clases, y **qué librerías usa y para qué sirven**. Los imports locales son clicables: saltas de archivo en archivo. |
| 🎓 **Nivel para principiantes** | Del 1 (muy fácil) al 5 (experto), con los motivos. |
| 🩺 **Salud del repo** | ¿Tiene README, licencia, tests, CI, guía para colaborar…? |
| 🧰 **Tecnologías** | Detecta React, Next, Express, Flask, Django, Jest, Tailwind, Docker… y te dice qué es cada una. |
| ⌨️ **Comandos explicados** | Cada script de `package.json` (`dev`, `build`, `test`…) traducido a lenguaje humano. |
| ⏱️ **Tiempo de lectura** | Cuánto tardarías en leerte todo el código. Spoiler: mucho. |
| 🤝 **¿Quieres colaborar?** | Cuántos *good first issues* tiene y dónde están. |
| 📸 **Tarjeta para compartir** | Descarga una imagen del repo con su mapa y su nivel, lista para redes. |

<img src="assets/viewer.png" alt="Visor de archivos de Mapache en modo oscuro" width="760">

## ✨ Trucos

- **Enlaces directos:** `https://rbx19x-meww.github.io/mapache/?repo=usuario/repo` (también vale `&branch=rama`).
- **Desde GitHub con un clic:** en la web hay un botón **“🦝 Explorar con Mapache”**. Arrástralo a tu barra de marcadores y púlsalo cuando estés viendo cualquier repo.
- **Atajos:** `/` para buscar archivos · `←` `→` para moverte por la ruta de lectura · `Esc` para cerrar.
- **Idiomas:** español e inglés (detecta el de tu navegador).
- **Modo oscuro** automático.

## 🎯 Ideal para…

- **Estudiantes** que quieren aprender leyendo código de verdad.
- **Tu primera contribución open source:** entiende el repo antes de tocarlo.
- **Profes y creadores de contenido:** enseña un proyecto en clase o en un vídeo.
- **Entrevistas técnicas:** ponte al día de un repo en minutos.
- **Equipos:** comparte el enlace con quien acaba de llegar.

## 🔒 Privacidad

Mapache no tiene servidor. Tu navegador habla directamente con GitHub y nada más.
No hay cuentas, analíticas ni cookies. Tus preferencias (idioma, repos recientes y el token de GitHub si lo añades) se guardan solo en tu navegador.

## 🧠 ¿Cómo funciona?

Sin IA y sin magia: reglas que cualquiera puede leer y mejorar.

1. Pide a la [API de GitHub](https://docs.github.com/rest) la lista de archivos del repo (1 sola petición para todo el árbol).
2. La convierte en un árbol con contadores y la compara con lo que Mapache “sabe” (`js/knowledge.js`): carpetas típicas, archivos famosos, extensiones, librerías, scripts…
3. Los archivos se leen de `raw.githubusercontent.com`, que no gasta consultas de la API.
4. El mapa usa el algoritmo *squarified treemap*, y la tarjeta se dibuja en un `<canvas>`.

```
index.html        La página
css/style.css     Estilos (claro y oscuro)
js/knowledge.js   🧠 Lo que Mapache sabe: ¡el mejor sitio para colaborar!
js/core.js        Lógica pura (árbol, explicaciones, nivel, análisis de código)
js/app.js         La interfaz
js/share.js       La tarjeta para compartir
js/i18n.js        Textos en español e inglés
tests/            Pruebas de la lógica (node --test)
vendor/           marked, DOMPurify y highlight.js (copiados, sin CDN)
```

## 💻 Ejecutarlo en local

No hace falta instalar nada:

```bash
git clone https://github.com/rbx19x-meww/mapache
cd mapache
python3 -m http.server 8000   # o: npx serve
# abre http://localhost:8000
```

Pruebas: `npm test` (solo necesita Node 18+).

## 🙌 Colaborar: enséñale cosas al mapache

La forma más fácil de ayudar es **enseñarle algo nuevo** en [`js/knowledge.js`](js/knowledge.js):
una carpeta típica, un archivo famoso, una librería o un comando que no reconozca. Una línea basta. 🦝

Lee la [guía para colaborar](CONTRIBUTING.md). Ideas para el futuro:

- [ ] Explicar `Cargo.toml`, `go.mod` y `pom.xml` igual que `package.json`.
- [ ] Gráfico de dependencias entre archivos (quién importa a quién).
- [ ] Soporte para GitLab y Bitbucket.
- [ ] Más idiomas (¿portugués? ¿catalán? ¡anímate!).
- [ ] Extensión de navegador con un botón dentro de GitHub.

Si Mapache te ha ayudado, **dale una ⭐ al repo**: ayuda a que lo encuentre más gente.

---

## 🇬🇧 English

**Mapache** (Spanish for *raccoon* 🦝, and it sounds like *map*) helps you **understand any GitHub repo in 10 seconds**.

Paste a repo and get a **guided reading tour** of the files you should read first, a **visual map** of its folders,
**every file explained** (functions, classes and what each imported library is for), a **beginner difficulty level**,
a **repo health** checklist, the **tech stack**, **npm scripts in plain English**, *good first issues* and a **shareable image card**.

No account, no install, no AI, no server: it all runs in your browser using the GitHub API.
Available in English and Spanish. **[Try it →](https://rbx19x-meww.github.io/mapache/?repo=expressjs/express)**

Contributions are very welcome, especially teaching Mapache new folders, files and libraries in [`js/knowledge.js`](js/knowledge.js).

## 📄 Licencia / License

[MIT](LICENSE). Usa, copia y mejora lo que quieras.
