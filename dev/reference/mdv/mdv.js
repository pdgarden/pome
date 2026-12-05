// mdv page behavior: code blocks, tables, alerts, anchors, footnotes, TOC tracking, minimap, find, zoom, theme, live reload.
// Inlined in <head> by `mdv`, everything runs once the document is parsed.
document.addEventListener("DOMContentLoaded", () => {
  const root = document.documentElement;
  const article = document.querySelector(".markdown-body");
  const toc = document.getElementById("TOC");
  const theme = window.mdvTheme;
  if (!article) return;

  const $$ = (sel, scope = document) => [...scope.querySelectorAll(sel)];
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };
  const button = (html, title, onclick) => {
    const b = el("button", { type: "button", title, onclick });
    b.innerHTML = html;
    return b;
  };
  const store = {
    get: k => { try { return localStorage.getItem("mdv-" + k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem("mdv-" + k, v); } catch {} },
  };
  const instant = top => scrollTo({ top, behavior: "instant" });
  const headings = () => $$(":is(h1,h2,h3,h4,h5,h6)[id]", article).filter(h => !h.closest("#TOC"));
  const copyText = async text => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = el("textarea", { value: text });
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
  };

  const toastEl = el("div", { id: "mdv-toast" });
  let toastTimer;
  const toast = msg => {
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), 1400);
  };

  // Remembered toggles: hidden TOC, hidden minimap, code line numbers
  for (const cls of ["no-toc", "no-map", "ln"]) root.classList.toggle(cls, store.get(cls) === "1");
  const togglePref = (cls, msg) => {
    const on = root.classList.toggle(cls);
    store.set(cls, on ? "1" : "0");
    scheduleMap();
    toast(msg(on));
  };

  // GitHub alerts: pandoc emits <div class="note"><div class="title"><p>Note</p></div>…, map it to github-markdown-css classes
  $$("div.title", article).forEach(title => {
    const box = title.parentElement, kind = box.classList[0];
    if (title !== box.firstElementChild || !/^(note|tip|important|warning|caution)$/.test(kind)) return;
    box.classList.add("markdown-alert", "markdown-alert-" + kind);
    title.className = "markdown-alert-title";
    title.replaceChildren(...(title.firstElementChild?.childNodes ?? []));
  });

  // Code blocks: highlight, then wrap with a toolbar (wrap, expand, copy, language) and a line number gutter.
  // Long lines scroll inside the block by default; `w` switches every block between scroll, wrap and wide (remembered)
  const codeModes = ["", "wrap", "wide"];
  let codeMode = codeModes.includes(store.get("code-mode")) ? store.get("code-mode") : "";
  const setCodeMode = (box, mode) => {
    box.classList.toggle("wrap", mode === "wrap");
    box.classList.toggle("wide", mode === "wide");
    box.querySelector(".wrap-btn").setAttribute("aria-pressed", mode === "wrap");
    box.querySelector(".wide-btn").setAttribute("aria-pressed", mode === "wide");
  };
  const relayoutCode = () => {
    markOverflow();
    scheduleMap();
  };
  const cycleCodeMode = () => {
    codeMode = codeModes[(codeModes.indexOf(codeMode) + 1) % codeModes.length];
    store.set("code-mode", codeMode);
    codeBoxes.forEach(b => setCodeMode(b, codeMode));
    relayoutCode();
    toast(`Code: ${{ "": "scroll", wrap: "wrap", wide: "full width" }[codeMode]}`);
  };
  $$("pre:not(.mermaid) > code", article).forEach(code => {
    const pre = code.parentElement, lang = pre.className.trim().split(/\s+/).pop();
    if (window.hljs) {
      if (lang) code.classList.add("language-" + lang);
      hljs.highlightElement(code);
    }
    const lines = code.textContent.replace(/\n$/, "").split("\n");
    const longest = Math.max(...lines.map(l => l.length));
    const nums = el("span", { className: "lnums", textContent: Array.from({ length: lines.length }, (_, i) => i + 1).join("\n") });
    nums.setAttribute("aria-hidden", "true");
    pre.prepend(nums);
    const box = el("div", { className: "code" });
    box.classList.toggle("r80", longest > 80);
    box.classList.toggle("r120", longest > 120);
    pre.replaceWith(box);
    const copy = button("Copy", "Copy code", async () => {
      await copyText(code.textContent);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1200);
    });
    const wrap = button("Wrap", "Toggle line wrapping", () => (setCodeMode(box, box.classList.contains("wrap") ? "" : "wrap"), relayoutCode()));
    const wide = button("Expand", "Toggle full width", () => (setCodeMode(box, box.classList.contains("wide") ? "" : "wide"), relayoutCode()));
    wrap.classList.add("wrap-btn");
    wide.classList.add("wide-btn");
    const bar = el("div", { className: "bar" }, wrap, wide, copy);
    if (lang) {
      bar.append(el("span", { className: "lang", textContent: lang }));
      code.dataset.lang = lang;
    }
    box.append(bar, pre);
    setCodeMode(box, codeMode);
  });
  // Mark the code blocks and tables that don't fit, the only ones offering Wrap and Expand
  const codeBoxes = $$(".code", article);
  let tableBoxes = [];
  const markOverflow = () => [...codeBoxes, ...tableBoxes].forEach(b => {
    if (!b.classList.contains("wrap") && !b.classList.contains("wide")) b.classList.toggle("overflows", b.lastChild.scrollWidth > b.lastChild.clientWidth);
  });

  // Tables scroll in their own box, so wide ones don't overflow the page and the header row stays visible.
  // They keep the text width by default; Expand (per table, or `e` for all, remembered) widens them up to the free width
  let tablesWide = store.get("table-wide") === "1";
  const setTableWide = (box, on) => {
    box.classList.toggle("wide", on);
    box.querySelector(".wide-btn").setAttribute("aria-pressed", on);
  };
  const toggleTablesWide = () => {
    tablesWide = !tablesWide;
    store.set("table-wide", tablesWide ? "1" : "0");
    tableBoxes.forEach(b => setTableWide(b, tablesWide));
    relayoutCode();
    toast(`Tables: ${tablesWide ? "full width" : "text width"}`);
  };
  $$("table", article).forEach(table => {
    const box = el("div", { className: "table" });
    const wrap = el("div", { className: "table-wrap" });
    table.replaceWith(box);
    wrap.append(table);
    const wide = button("Expand", "Toggle full width", () => (setTableWide(box, !box.classList.contains("wide")), relayoutCode()));
    wide.classList.add("wide-btn");
    box.append(el("div", { className: "bar" }, wide), wrap);
    setTableWide(box, tablesWide);
    // Paths in cells may wrap after a slash
    $$("td code", table).forEach(code => {
      if (!code.textContent.includes("/")) return;
      code.replaceChildren(...code.textContent.split(/(?<=\/)/).flatMap((part, i) => i ? [el("wbr"), part] : [part]));
    });
    // Column widths from the longest cell: short columns don't wrap, longer ones get a minimum width
    const rows = $$(":scope > * > tr", table).map(tr => [...tr.cells]);
    const longest = [];
    rows.forEach(cells => cells.forEach((c, i) => { longest[i] = Math.max(longest[i] || 0, c.textContent.trim().length); }));
    rows.forEach(cells => cells.forEach((c, i) => {
      if (longest[i] <= 20) c.classList.add("nowrap");
      else if (c.tagName === "TH") c.classList.add(longest[i] > 80 ? "prose" : "mid");
    }));
  });
  tableBoxes = $$(".table", article);
  markOverflow();
  addEventListener("resize", markOverflow);

  // Heading anchors: click copies the section link
  headings().forEach(h => {
    const a = el("a", { className: "hlink", href: "#" + h.id, textContent: "#", title: "Copy link to this section" });
    a.addEventListener("click", e => {
      e.preventDefault();
      history.replaceState(null, "", a.hash);
      h.scrollIntoView();
      copyText(location.href).then(() => toast("Link copied"));
    });
    h.prepend(a);
  });

  // Footnotes: preview the note when hovering its reference
  const pop = el("div", { id: "mdv-pop", hidden: true });
  article.append(pop);
  let popTimer;
  const hidePop = () => (popTimer = setTimeout(() => (pop.hidden = true), 200));
  $$("a.footnote-ref", article).forEach(ref => {
    const note = document.getElementById(decodeURIComponent(ref.hash.slice(1)));
    if (!note) return;
    ref.addEventListener("mouseenter", () => {
      clearTimeout(popTimer);
      pop.replaceChildren(...note.cloneNode(true).childNodes);
      pop.querySelectorAll(".footnote-back").forEach(b => b.remove());
      pop.hidden = false;
      const r = ref.getBoundingClientRect();
      const maxLeft = root.clientWidth - map.offsetWidth - pop.offsetWidth - 8;
      pop.style.left = scrollX + Math.max(8, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, maxLeft)) + "px";
      pop.style.top = scrollY + r.bottom + 6 + "px";
    });
    ref.addEventListener("mouseleave", hidePop);
  });
  pop.addEventListener("mouseenter", () => clearTimeout(popTimer));
  pop.addEventListener("mouseleave", hidePop);

  // TOC: highlight the section being read, keep it visible in the sidebar
  const tocLinks = toc ? $$("a[href^='#']", toc) : [];
  const tocHeads = tocLinks.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  let activeLink = null;
  const updateToc = () => {
    let cur = 0;
    tocHeads.forEach((h, i) => { if (h && h.getBoundingClientRect().top <= 80) cur = i; });
    const a = tocLinks[cur];
    if (!a || a === activeLink) return;
    activeLink?.classList.remove("active");
    a.classList.add("active");
    activeLink = a;
    if (getComputedStyle(toc).position !== "fixed") return;
    const r = a.getBoundingClientRect(), t = toc.getBoundingClientRect();
    if (r.top < t.top + 48 || r.bottom > t.bottom - 48) toc.scrollTo({ top: toc.scrollTop + r.top - t.top - t.height / 2, behavior: "smooth" });
  };

  const progress = el("div", { id: "mdv-progress" });
  const updateProgress = () => {
    const max = root.scrollHeight - innerHeight;
    progress.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 1})`;
  };

  // Mermaid: swap each ```mermaid <pre> for a div keeping the source, so diagrams can be redrawn on theme change
  const diagrams = $$("pre.mermaid", article).map(pre => {
    const div = el("div", { className: "mermaid" });
    div.dataset.src = pre.textContent;
    pre.replaceWith(div);
    return div;
  });
  let mermaid, mermaidDark = null, mermaidJob = Promise.resolve();
  const drawDiagrams = async () => {
    if (!diagrams.length || mermaidDark === theme.dark) return;
    mermaidDark = theme.dark;
    try {
      mermaid ??= (await import("https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs")).default;
    } catch {
      diagrams.forEach(d => { d.textContent = d.dataset.src; d.classList.add("failed"); });
      return;
    }
    diagrams.forEach(d => { d.textContent = d.dataset.src; d.removeAttribute("data-processed"); });
    mermaid.initialize({ startOnLoad: false, theme: theme.dark ? "dark" : "default" });
    try { await mermaid.run({ nodes: diagrams }); } catch (e) { console.warn("mdv: mermaid", e); }
  };
  const renderMermaid = () => (mermaidJob = mermaidJob.then(drawDiagrams));

  // Minimap: the page drawn small on a canvas (text lines, code, tables, diagrams, find hits), drag or click to scroll
  const map = el("div", { id: "mdv-map" });
  const layer = el("div", { className: "layer" });
  const canvas = el("canvas");
  const slider = el("div", { className: "slider" });
  layer.append(canvas);
  map.append(layer, slider);
  let mm = null; // last drawing: vertical scale, canvas height, heading positions
  let hits = []; // find matches, as Ranges
  const drawMap = () => {
    if (getComputedStyle(map).display === "none") return void (mm = null);
    const cs = getComputedStyle(root), color = n => cs.getPropertyValue(n).trim();
    const W = map.clientWidth, pad = 8, docH = root.scrollHeight;
    const ar = article.getBoundingClientRect(), acs = getComputedStyle(article);
    let x0 = ar.left + parseFloat(acs.paddingLeft), x1 = ar.right - parseFloat(acs.paddingRight);
    for (const b of $$(":scope > :is(.code, .table)", article)) {
      const r = b.getBoundingClientRect();
      x0 = Math.min(x0, r.left);
      x1 = Math.max(x1, r.right);
    }
    const sx = (W - 2 * pad) / Math.max(1, x1 - x0);
    const sy = Math.min(sx, 30000 / docH); // canvas size limit on very long pages
    const H = Math.max(1, Math.ceil(docH * sy));
    const dpr = Math.min(devicePixelRatio || 1, 30000 / H);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = x => pad + (x - x0) * sx, Y = y => (y + scrollY) * sy;
    const box = (r, fill, width = r.width * sx) => {
      g.fillStyle = fill;
      g.fillRect(X(r.left), Y(r.top), width, Math.max(1, r.height * sy));
    };
    const skip = toc && getComputedStyle(toc).position === "fixed" ? ".bar, .lnums, .hlink, .mermaid, #mdv-pop, #TOC" : ".bar, .lnums, .hlink, .mermaid, #mdv-pop";

    $$(".code > pre", article).forEach(p => box(p.getBoundingClientRect(), color("--mm-code-bg")));
    $$(".table-wrap, .mermaid, img", article).filter(e => !e.closest("#TOC, #mdv-pop")).forEach(e => box(e.getBoundingClientRect(), color("--mm-block")));
    $$("blockquote, .markdown-alert", article).forEach(e => box(e.getBoundingClientRect(), getComputedStyle(e).borderLeftColor, 2));
    $$("hr", article).forEach(e => box(e.getBoundingClientRect(), color("--border")));

    const text = color("--mm-text"), code = color("--mm-code-text"), head = color("--accent");
    const range = document.createRange();
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      const p = n.parentElement;
      if (!n.data.trim() || p.closest(skip)) continue;
      const h = p.closest("h1, h2, h3, h4, h5, h6");
      g.fillStyle = h ? head : p.closest("pre") ? code : text;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 0.5) continue;
        const lh = r.height * sy;
        g.fillRect(X(r.left), Y(r.top) + lh * 0.2, r.width * sx, Math.max(h ? 1.5 : 1, lh * (h ? 0.7 : 0.55)));
      }
    }

    g.fillStyle = color("--mm-hit");
    for (const r of hits) {
      const b = r.getBoundingClientRect();
      g.fillRect(W - 6, Y(b.top), 6, Math.max(2, b.height * sy));
    }

    mm = { sy, H, heads: headings().map(h => [h.getBoundingClientRect().top + scrollY, h.textContent.replace(/^#/, "").trim()]) };
    updateMap();
  };
  // When the drawing is taller than the screen, it scrolls along with the page, like VS Code
  const mapOffset = () => {
    const vh = map.clientHeight, max = root.scrollHeight - innerHeight;
    return mm.H <= vh || max <= 0 ? 0 : (scrollY / max) * (mm.H - vh);
  };
  const updateMap = () => {
    if (!mm) return;
    const off = mapOffset();
    layer.style.transform = `translateY(${-off}px)`;
    slider.style.top = scrollY * mm.sy - off + "px";
    slider.style.height = Math.max(8, innerHeight * mm.sy) + "px";
  };
  let mapTimer;
  const scheduleMap = () => {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(drawMap, 80);
  };
  let drag = null;
  map.addEventListener("pointerdown", e => {
    if (!mm || e.button !== 0) return;
    e.preventDefault();
    const y = e.clientY - map.getBoundingClientRect().top, top = parseFloat(slider.style.top);
    if (y < top || y > top + parseFloat(slider.style.height)) instant((y + mapOffset()) / mm.sy - innerHeight / 2);
    const vh = map.clientHeight, max = root.scrollHeight - innerHeight;
    // page pixels per pointer pixel, accounting for the map scrolling under the slider
    const ratio = mm.H > vh ? max / Math.max(1, vh - innerHeight * mm.sy) : 1 / mm.sy;
    drag = { y: e.clientY, scroll: scrollY, ratio };
    map.setPointerCapture(e.pointerId);
    map.classList.add("dragging");
  });
  map.addEventListener("pointermove", e => {
    if (drag) return instant(drag.scroll + (e.clientY - drag.y) * drag.ratio);
    if (!mm) return;
    const y = (e.clientY - map.getBoundingClientRect().top + mapOffset()) / mm.sy;
    let title = "";
    for (const [top, t] of mm.heads) {
      if (top > y) break;
      title = t;
    }
    map.title = title;
  });
  const endDrag = () => {
    drag = null;
    map.classList.remove("dragging");
  };
  map.addEventListener("pointerup", endDrag);
  map.addEventListener("pointercancel", endDrag);

  // Find in page (`/`): CSS custom highlights, matches also marked on the minimap
  const find = el("div", { id: "mdv-find", hidden: true });
  const input = el("input", { type: "text", placeholder: "Find in page", spellcheck: false });
  const count = el("span", { className: "count" });
  const highlights = window.CSS?.highlights;
  let cur = -1;
  const showHit = () => {
    const r = hits[cur];
    if (highlights) highlights.set("mdv-cur", new Highlight(r));
    else {
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }
    const b = r.getBoundingClientRect();
    if (b.top < 60 || b.bottom > innerHeight - 40) instant(scrollY + b.top - innerHeight / 3);
    const scroller = r.startContainer.parentElement.closest(".code > pre, .table-wrap");
    if (scroller) {
      const s = scroller.getBoundingClientRect(), b2 = r.getBoundingClientRect();
      if (b2.left < s.left || b2.right > s.right) scroller.scrollLeft += b2.left - s.left - s.width / 3;
    }
    count.textContent = `${cur + 1}/${hits.length}`;
  };
  const step = d => {
    if (!hits.length) return;
    cur = (cur + d + hits.length) % hits.length;
    showHit();
  };
  const search = q => {
    hits = [];
    const needle = q.toLowerCase();
    if (needle) {
      const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
        acceptNode: n => (n.parentElement.closest(".bar, .lnums, .hlink, .mermaid, #mdv-pop") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      for (let n; (n = walker.nextNode()) && hits.length < 5000; ) {
        const t = n.data.toLowerCase();
        for (let i = t.indexOf(needle); i >= 0 && hits.length < 5000; i = t.indexOf(needle, i + needle.length)) {
          const r = new Range();
          r.setStart(n, i);
          r.setEnd(n, i + needle.length);
          hits.push(r);
        }
      }
    }
    if (highlights) {
      highlights.set("mdv-hit", new Highlight(...hits));
      highlights.delete("mdv-cur");
    }
    cur = Math.max(0, hits.findIndex(r => r.getBoundingClientRect().top >= 0));
    if (hits.length) showHit();
    else count.textContent = needle ? "0/0" : "";
    scheduleMap();
  };
  const openFind = () => {
    find.hidden = false;
    input.focus();
    input.select();
  };
  const closeFind = () => {
    find.hidden = true;
    hits = [];
    highlights?.delete("mdv-hit");
    highlights?.delete("mdv-cur");
    count.textContent = "";
    scheduleMap();
  };
  let findTimer;
  input.addEventListener("input", () => {
    clearTimeout(findTimer);
    findTimer = setTimeout(() => search(input.value), 120);
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeFind();
      input.blur();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!hits.length) search(input.value);
      else step(e.shiftKey ? -1 : 1);
    }
  });
  find.append(input, count, button("&uarr;", "Previous (Shift+Enter)", () => step(-1)), button("&darr;", "Next (Enter)", () => step(1)), button("&times;", "Close (Esc)", closeFind));

  // Zoom viewer for images and diagrams: wheel zooms around the pointer, drag pans, double-click resets
  let zoom = null;
  const closeZoom = () => {
    zoom?.remove();
    zoom = null;
  };
  const openZoom = (node, w, h) => {
    if (!w || !h) return;
    const stage = el("div", { className: "stage" }, node);
    Object.assign(stage.style, { width: w + "px", height: h + "px" });
    zoom = el("div", { id: "mdv-zoom" }, stage, button("&times;", "Close (Esc)", closeZoom), el("div", { className: "hint", textContent: "scroll to zoom · drag to pan · double-click to reset" }));
    document.body.append(zoom);
    let k, tx, ty, pan = null;
    const apply = () => (stage.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`);
    const reset = () => {
      k = Math.min((innerWidth * 0.9) / w, (innerHeight * 0.85) / h, node.tagName === "IMG" ? 2 : 6);
      tx = (innerWidth - w * k) / 2;
      ty = (innerHeight - h * k) / 2;
      apply();
    };
    reset();
    zoom.addEventListener("wheel", e => {
      e.preventDefault();
      const k2 = Math.min(40, Math.max(0.05, k * Math.exp(-e.deltaY * (e.deltaMode ? 0.03 : 0.002))));
      tx = e.clientX - ((e.clientX - tx) * k2) / k;
      ty = e.clientY - ((e.clientY - ty) * k2) / k;
      k = k2;
      apply();
    }, { passive: false });
    zoom.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      pan = { x: e.clientX, y: e.clientY, tx, ty, moved: false, onStage: stage.contains(e.target) };
      zoom.setPointerCapture(e.pointerId);
    });
    zoom.addEventListener("pointermove", e => {
      if (!pan) return;
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
      tx = pan.tx + dx;
      ty = pan.ty + dy;
      apply();
    });
    zoom.addEventListener("pointerup", () => {
      if (pan && !pan.moved && !pan.onStage) closeZoom();
      pan = null;
    });
    zoom.addEventListener("dblclick", reset);
  };
  article.addEventListener("click", e => {
    const img = e.target.closest("img");
    if (img && !img.closest("a")) return openZoom(img.cloneNode(), img.naturalWidth || img.width, img.naturalHeight || img.height);
    const svg = e.target.closest(".mermaid")?.querySelector("svg");
    if (!svg) return;
    const vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();
    openZoom(svg.cloneNode(true), vb?.width || r.width, vb?.height || r.height);
  });

  // Theme switch: auto, light, dark
  const icons = {
    auto: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></svg>',
    dark: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1z"/></svg>',
  };
  const themeBtn = button("", "", () => cycleTheme());
  const paintThemeBtn = () => {
    themeBtn.innerHTML = icons[theme.mode];
    themeBtn.title = `Theme: ${theme.mode} (d)`;
  };
  const cycleTheme = () => {
    const order = ["auto", "light", "dark"];
    theme.set(order[(order.indexOf(theme.mode) + 1) % order.length]);
    toast(`Theme: ${theme.mode}`);
  };
  theme.listeners.push(() => {
    paintThemeBtn();
    scheduleMap();
    renderMermaid();
  });
  paintThemeBtn();
  // Print in light theme whatever the screen theme
  let printMode;
  addEventListener("beforeprint", () => {
    printMode = theme.mode;
    theme.set("light", false);
  });
  addEventListener("afterprint", () => theme.set(printMode, false));

  // Help
  const keys = [
    ["/", "Find in page"],
    ["Enter", "Next match (Shift for previous)"],
    ["j k", "Next / previous heading"],
    ["t", "Toggle table of contents"],
    ["m", "Toggle minimap"],
    ["l", "Toggle line numbers in code"],
    ["w", "Code: scroll, wrap, full width"],
    ["e", "Tables: text width, full width"],
    ["d", "Theme: auto, light, dark"],
    ["?", "This help"],
    ["Esc", "Close"],
  ];
  const help = el("div", { id: "mdv-help", hidden: true },
    el("div", { className: "box" },
      el("h3", { textContent: "Keyboard shortcuts" }),
      el("dl", {}, ...keys.flatMap(([k, d]) => [el("dt", {}, ...k.split(" ").flatMap((x, i) => [i ? " " : "", el("kbd", { textContent: x })])), el("dd", { textContent: d })]))));
  help.addEventListener("click", e => e.target === help && (help.hidden = true));

  const bar = el("div", { id: "mdv-bar" },
    button('<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>', "Find in page (/)", openFind),
    themeBtn,
    button("?", "Keyboard shortcuts (?)", () => (help.hidden = !help.hidden)));

  // Keyboard: j/k jump between headings, quick repeats chain from the last target while the smooth scroll runs
  let jumpTarget = null, jumpTime = 0;
  const jump = d => {
    const hs = headings().filter(h => /^H[1-3]$/.test(h.tagName));
    let i;
    if (jumpTarget && performance.now() - jumpTime < 800 && hs.includes(jumpTarget)) i = hs.indexOf(jumpTarget) + d;
    else {
      const tops = hs.map(h => h.getBoundingClientRect().top);
      i = d > 0 ? tops.findIndex(t => t > 30) : tops.findLastIndex(t => t < -5);
    }
    if (i < 0 || i >= hs.length) return;
    jumpTarget = hs[i];
    jumpTime = performance.now();
    jumpTarget.scrollIntoView({ behavior: "smooth" });
  };
  addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (zoom) closeZoom();
      else if (!help.hidden) help.hidden = true;
      else if (!find.hidden) closeFind();
      return;
    }
    if (zoom || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const actions = {
      "/": openFind,
      j: () => jump(1),
      k: () => jump(-1),
      t: () => togglePref("no-toc", on => `Table of contents ${on ? "hidden" : "shown"}`),
      m: () => togglePref("no-map", on => `Minimap ${on ? "hidden" : "shown"}`),
      l: () => togglePref("ln", on => `Line numbers ${on ? "on" : "off"}`),
      w: cycleCodeMode,
      e: toggleTablesWide,
      d: cycleTheme,
      "?": () => (help.hidden = !help.hidden),
    };
    if (!actions[e.key]) return;
    e.preventDefault();
    actions[e.key]();
  });

  document.body.append(progress, map, bar, find, help, toastEl);

  let ticking = false;
  addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateToc();
      updateProgress();
      updateMap();
    });
  }, { passive: true });
  addEventListener("resize", scheduleMap);
  new ResizeObserver(relayoutCode).observe(article); // images, diagrams, wrapped code change the layout
  updateToc();
  updateProgress();

  // Live reload when served by `mdv --watch`: poll the page, reload on change and come back to the same place
  const loaded = document.readyState === "complete" ? Promise.resolve() : new Promise(r => addEventListener("load", r, { once: true }));
  Promise.all([renderMermaid(), loaded]).then(() => {
    let y = null;
    try { y = sessionStorage.getItem("mdv-scroll"); sessionStorage.removeItem("mdv-scroll"); } catch {}
    if (y !== null) instant(+y);
    scheduleMap();
  });
  if (location.protocol.startsWith("http")) {
    let stamp = null;
    setInterval(async () => {
      try {
        const r = await fetch(location.href, { method: "HEAD", cache: "no-store" });
        const s = `${r.headers.get("last-modified")}|${r.headers.get("content-length")}`;
        if (stamp !== null && s !== stamp) {
          try { sessionStorage.setItem("mdv-scroll", scrollY); } catch {}
          location.reload();
        }
        stamp = s;
      } catch {} // server stopped
    }, 800);
  }
});
