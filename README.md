# RepoGuía 🧭

**Pega un repo de GitHub y te explico cómo está organizado y por dónde empezar a leer.**

¿Alguna vez abriste un proyecto de GitHub y no supiste ni por dónde empezar? RepoGuía lo mira por ti y te da:

- 📊 **Un resumen**: qué tipo de proyecto es, cuántos archivos tiene y qué lenguajes usa.
- 🚪 **Por dónde empezar**: los 3-5 archivos que deberías leer primero (README, punto de arranque, configuración…).
- 🗺️ **Un mapa visual**: cada carpeta es un bloque, más grande cuantos más archivos tiene. Haz clic para entrar.
- 📁 **Qué hay en cada sitio**: el árbol de carpetas con una explicación en español de para qué sirve cada una.

Funciona entero en tu navegador. No necesita servidor ni cuenta.

## Usarlo

Abre `index.html` en el navegador, o publícalo gratis con GitHub Pages
(Settings → Pages → rama principal). Puedes compartir enlaces directos:

```
https://TU-USUARIO.github.io/project-1/?repo=expressjs/express
```

> GitHub permite unas 60 consultas por hora sin token. Si llegas al límite, crea un
> [token personal](https://github.com/settings/tokens) (sin marcar ningún permiso) y pégalo
> en la casilla opcional. Solo se guarda en tu navegador.

## Probarlo en local

```bash
python3 -m http.server 8000
# y abre http://localhost:8000
```

## Cómo está hecho

| Archivo | Para qué sirve |
| --- | --- |
| `index.html` | La página. |
| `style.css` | Los estilos (con modo oscuro automático). |
| `app.js` | Lee el repo con la API de GitHub, construye el árbol y pinta todo. |
| `knowledge.js` | Lo que RepoGuía "sabe": qué significa cada carpeta, archivo y extensión. |

## Colaborar

La forma más fácil de mejorar RepoGuía es enseñarle cosas nuevas en `knowledge.js`:
añade una carpeta, un archivo típico o un framework que no reconozca, y abre un PR. 🙌

Ideas para el futuro:

- [ ] Leer el `package.json` y explicar cada script.
- [ ] Resumen del README con IA.
- [ ] Exportar el mapa como imagen para compartir.
- [ ] Soporte para GitLab.
