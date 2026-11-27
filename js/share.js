/* Dibuja la tarjeta para compartir (1200×630, el tamaño que usan X, LinkedIn, WhatsApp…). */
(function (root) {
  "use strict";
  const W = 1200, H = 630;
  const SERIF = '"Fraunces", Georgia, serif';
  const SANS = '"Plex", system-ui, sans-serif';
  const MONO = '"Plex Mono", ui-monospace, monospace';
  const INK = "#eee8dc", MUTED = "#a59e90", ACCENT = "#f0844a", BG = "#1c1a16";

  // El logo se carga una vez; si llega tarde, se vuelve a pintar la última tarjeta.
  const logo = new Image();
  let last = null;
  logo.onload = () => { if (last) draw(last.canvas, last.d); };
  logo.src = "assets/logo.svg";

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function ellipsize(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    while (text.length > 1 && ctx.measureText("…" + text).width > maxW) text = text.slice(1);
    return "…" + text;
  }

  function fit(ctx, text, maxW, size, weight, family, min) {
    let s = size;
    ctx.font = `${weight} ${s}px ${family}`;
    while (ctx.measureText(text).width > maxW && s > min) { s -= 2; ctx.font = `${weight} ${s}px ${family}`; }
    if (ctx.measureText(text).width > maxW) {
      while (text.length > 1 && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
      text += "…";
    }
    return { text, size: s };
  }

  function wrap(ctx, text, maxW, maxLines) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = w;
        if (lines.length === maxLines) break;
      } else line = test;
    }
    if (lines.length < maxLines && line) lines.push(line);
    if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) {
      let l = lines[maxLines - 1];
      while (l.length > 1 && ctx.measureText(l + "…").width > maxW) l = l.slice(0, -1);
      lines[maxLines - 1] = l.replace(/[\s,.;:]+$/, "") + "…";
    }
    return lines;
  }

  function draw(canvas, d) {
    last = { canvas, d };
    const ctx = canvas.getContext("2d");
    canvas.width = W;
    canvas.height = H;
    ctx.textBaseline = "alphabetic";

    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    // Curvas de nivel
    ctx.strokeStyle = "rgba(238,232,220,.05)";
    ctx.lineWidth = 1.5;
    for (let r = 70; r < 520; r += 58) { ctx.beginPath(); ctx.ellipse(1080, 40, r * 1.25, r, -0.3, 0, Math.PI * 2); ctx.stroke(); }

    const X = 64, colW = 600;

    // Marca
    if (logo.complete && logo.naturalWidth) ctx.drawImage(logo, X, 46, 42, 42);
    ctx.fillStyle = INK;
    ctx.font = `600 26px ${SERIF}`;
    ctx.fillText("Mapache", X + 54, 76);

    // Nombre del repo
    ctx.fillStyle = MUTED;
    const owner = fit(ctx, `${d.owner}/`, colW, 34, 400, SERIF, 20);
    ctx.fillText(owner.text, X, 166);
    ctx.fillStyle = "#ffffff";
    const name = fit(ctx, d.name, colW, 76, 600, SERIF, 34);
    ctx.fillText(name.text, X, 166 + name.size * 0.98);

    // Descripción
    let y = 166 + name.size + 46;
    ctx.fillStyle = "#c7bfb0";
    ctx.font = `400 24px ${SANS}`;
    const desc = wrap(ctx, d.description || "", colW, 2);
    desc.forEach((l, i) => ctx.fillText(l, X, y + i * 34));
    y += desc.length ? desc.length * 34 + 30 : 10;

    // Cifras
    const stats = [
      [Number(d.files).toLocaleString(), d.labels.files],
      [d.levelName, `${d.labels.level} ${d.level}/5`],
      [d.reading, d.labels.read],
      [`★ ${Number(d.stars).toLocaleString()}`, d.labels.stars],
    ];
    const sy = Math.max(y, 400);
    let sx = X;
    stats.forEach(([v, label], i) => {
      ctx.fillStyle = i === 1 ? ACCENT : INK;
      const fv = fit(ctx, v, 170, 34, 600, SERIF, 20);
      ctx.fillText(fv.text, sx, sy);
      ctx.fillStyle = MUTED;
      ctx.font = `500 14px ${MONO}`;
      ctx.fillText(label.toUpperCase(), sx, sy + 26);
      const w = Math.max(ctx.measureText(label.toUpperCase()).width, (ctx.font = `600 ${fv.size}px ${SERIF}`, ctx.measureText(fv.text).width));
      sx += w + 34;
      if (i < stats.length - 1) {
        ctx.strokeStyle = "rgba(238,232,220,.15)";
        ctx.beginPath(); ctx.moveTo(sx - 17, sy - 30); ctx.lineTo(sx - 17, sy + 30); ctx.stroke();
      }
    });

    // Archivo clave
    if (d.key) {
      ctx.fillStyle = ACCENT;
      ctx.font = `600 14px ${MONO}`;
      const lbl = d.labels.key.toUpperCase();
      ctx.fillText(lbl, X, 540);
      const lw = ctx.measureText(lbl).width + 14;
      ctx.fillStyle = INK;
      ctx.font = `400 18px ${MONO}`;
      ctx.fillText(ellipsize(ctx, d.key, colW - lw), X + lw, 540);
    }

    // Lenguajes
    let lx = X;
    (d.langs || []).forEach((lang) => {
      const w = Math.max(4, lang.pct * colW);
      ctx.fillStyle = lang.color;
      ctx.fillRect(lx, 572, Math.min(w, X + colW - lx), 6);
      lx += w;
    });

    // Mini mapa
    const mx = 712, my = 118, mw = W - mx - 64, mh = 420;
    const rects = root.Core.squarify((d.blocks || []).map((b, i) => ({ ...b, i })), { x: mx, y: my, w: mw, h: mh });
    rects.forEach((r) => {
      ctx.fillStyle = r.name === "…" ? "#5b564d" : d.palette[r.i % d.palette.length];
      roundRect(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 6);
      ctx.fill();
      if (r.w > 64 && r.h > 34) {
        ctx.fillStyle = "#ffffff";
        const big = r.w > 150 && r.h > 70;
        const f = fit(ctx, r.name === "…" ? "…" : `${r.name}/`, r.w - 26, big ? 19 : 14, 600, MONO, 11);
        ctx.fillText(f.text, r.x + 14, r.y + 14 + f.size);
        if (r.h > 66 && r.w > 96) {
          ctx.globalAlpha = 0.8;
          ctx.font = `400 14px ${SANS}`;
          ctx.fillText(`${Number(r.value).toLocaleString()} ${d.labels.files}`, r.x + 14, r.y + 22 + f.size + 18);
          ctx.globalAlpha = 1;
        }
      }
    });

    // Dirección
    ctx.fillStyle = MUTED;
    ctx.font = `400 17px ${MONO}`;
    ctx.textAlign = "right";
    ctx.fillText(d.url, W - 64, 584);
    ctx.textAlign = "left";
  }

  root.ShareCard = { draw };
})(window);
