/* Dibuja la tarjeta para compartir (1200×630, el tamaño que usan X, LinkedIn, WhatsApp…). */
(function (root) {
  "use strict";
  const W = 1200, H = 630;
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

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

  function fitText(ctx, text, maxW, size, weight, min = 26) {
    let s = size;
    do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > min);
    if (ctx.measureText(text).width > maxW) {
      while (text.length > 1 && ctx.measureText(text + "…").width > maxW) text = text.slice(0, -1);
      text += "…";
    }
    return text;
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
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/[\s,.;:]+$/, "") + "…";
    }
    return lines;
  }

  function draw(canvas, d) {
    const ctx = canvas.getContext("2d");
    canvas.width = W;
    canvas.height = H;

    // Fondo
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#15122b");
    bg.addColorStop(1, "#2b1f55");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W - 120, 40, 10, W - 120, 40, 520);
    glow.addColorStop(0, "rgba(224,69,123,.35)");
    glow.addColorStop(1, "rgba(224,69,123,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    const L = 64, colW = 560;

    // Marca
    ctx.fillStyle = "#c9c3ff";
    ctx.font = `700 26px ${FONT}`;
    ctx.textBaseline = "top";
    ctx.fillText("🦝 Mapache", L, 52);

    // Nombre del repo
    ctx.fillStyle = "#ffffff";
    const name = fitText(ctx, d.fullName, colW, 58, 800);
    ctx.fillText(name, L, 104);

    // Descripción
    ctx.fillStyle = "#b9b4d9";
    ctx.font = `400 25px ${FONT}`;
    wrap(ctx, d.description || "", colW, 2).forEach((l, i) => ctx.fillText(l, L, 186 + i * 34));

    // Estadísticas (2×2)
    const stats = [
      [Number(d.files).toLocaleString(), d.labels.files],
      [`${d.level}/5`, `${d.labels.level} · ${d.levelName}`],
      [d.reading, d.labels.read],
      [`★ ${Number(d.stars).toLocaleString()}`, "GitHub"],
    ];
    const bw = (colW - 16) / 2, bh = 104;
    stats.forEach(([v, label], i) => {
      const x = L + (i % 2) * (bw + 16), y = 280 + Math.floor(i / 2) * (bh + 16);
      ctx.fillStyle = "rgba(255,255,255,.07)";
      roundRect(ctx, x, y, bw, bh, 18);
      ctx.fill();
      ctx.fillStyle = i === 1 ? d.levelColor : "#ffffff";
      ctx.font = `800 38px ${FONT}`;
      ctx.fillText(fitText(ctx, v, bw - 40, 38, 800, 22), x + 20, y + 18);
      ctx.fillStyle = "#a9a3cf";
      ctx.font = `500 20px ${FONT}`;
      ctx.fillText(fitText(ctx, label, bw - 40, 20, 500, 14), x + 20, y + 66);
    });

    // Barra de lenguajes
    let lx = L;
    const ly = 528, lw = colW;
    (d.langs || []).forEach((lang) => {
      const w = Math.max(4, lang.pct * lw);
      ctx.fillStyle = lang.color;
      ctx.fillRect(lx, ly, Math.min(w, L + lw - lx), 10);
      lx += w;
    });
    ctx.font = `500 18px ${FONT}`;
    let tx = L;
    (d.langs || []).slice(0, 3).forEach((lang) => {
      const label = `${lang.name} ${Math.round(lang.pct * 100)}%`;
      ctx.fillStyle = lang.color;
      ctx.beginPath();
      ctx.arc(tx + 6, 560, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#b9b4d9";
      ctx.fillText(label, tx + 18, 550);
      tx += ctx.measureText(label).width + 44;
    });

    // Mini mapa
    const mx = 680, my = 52, mw = W - mx - 56, mh = H - my - 96;
    ctx.fillStyle = "rgba(255,255,255,.05)";
    roundRect(ctx, mx, my, mw, mh, 22);
    ctx.fill();
    const rects = root.Core.squarify((d.blocks || []).map((b, i) => ({ ...b, i })), { x: mx + 8, y: my + 8, w: mw - 16, h: mh - 16 });
    rects.forEach((r) => {
      ctx.fillStyle = r.name === "…" ? "#6c6888" : d.palette[r.i % d.palette.length];
      roundRect(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 12);
      ctx.fill();
      if (r.w > 70 && r.h > 36) {
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${r.w > 160 && r.h > 70 ? 22 : 16}px ${FONT}`;
        ctx.fillText(fitText(ctx, r.name === "…" ? "…" : `${r.name}/`, r.w - 24, r.w > 160 && r.h > 70 ? 22 : 16, 700, 12), r.x + 14, r.y + 13);
        if (r.h > 70 && r.w > 100) {
          ctx.globalAlpha = 0.85;
          ctx.font = `500 15px ${FONT}`;
          ctx.fillText(`${Number(r.value).toLocaleString()} ${d.labels.files}`, r.x + 14, r.y + (r.w > 160 ? 42 : 36));
          ctx.globalAlpha = 1;
        }
      }
    });

    // Pie
    ctx.fillStyle = "#8f89b8";
    ctx.font = `500 20px ${FONT}`;
    ctx.textAlign = "right";
    ctx.fillText(d.url, W - 56, H - 64);
    ctx.textAlign = "left";
  }

  root.ShareCard = { draw };
})(window);
