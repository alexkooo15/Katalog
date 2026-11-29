/* ZimaTec Katalog – Mini-Runtime + Blätter-Ansicht */
(function () {
  'use strict';
  var PAGES = window.ZT_PAGES;
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var VOID = { img: 1, br: 1, input: 1, meta: 1, link: 1, hr: 1, source: 1 };

  function DCLogic(props) { this.props = props || {}; this.state = null; }
  DCLogic.prototype.setState = function (patch) {
    this.state = Object.assign({}, this.state || {}, typeof patch === 'function' ? patch(this.state || {}) : patch);
    if (this._rerender) this._rerender();
  };
  DCLogic.prototype.forceUpdate = function () { if (this._rerender) this._rerender(); };

  function lookup(scope, path) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) { if (v == null) return undefined; v = v[parts[i]]; }
    return v;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function interp(str, scope) { return str.replace(HOLE, function (_, p) { var v = lookup(scope, p); return v == null ? '' : v; }); }
  function whole(str) { var m = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/.exec(str); return m ? m[1] : null; }

  function serialize(node, scope, ctx) {
    var out = '';
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { out += esc(interp(c.nodeValue, scope)); continue; }
      if (c.nodeType !== 1) continue;
      var tag = c.localName;
      if (tag === 'helmet') continue;
      if (tag === 'sc-for') {
        var list = lookup(scope, whole(c.getAttribute('list')) || '') || [];
        var as = c.getAttribute('as') || 'item';
        for (var i = 0; i < list.length; i++) {
          var s2 = Object.create(scope); s2[as] = list[i]; s2.$index = i;
          out += serialize(c, s2, ctx);
        }
        continue;
      }
      if (tag === 'sc-if') {
        if (lookup(scope, whole(c.getAttribute('value')) || '')) out += serialize(c, scope, ctx);
        continue;
      }
      var attrs = '', evs = [];
      for (var a = 0; a < c.attributes.length; a++) {
        var at = c.attributes[a], name = at.name, val = at.value;
        if (name.indexOf('hint-') === 0) continue;
        if (name.indexOf('on') === 0 && name.length > 2) {
          var fn = lookup(scope, whole(val) || '');
          if (typeof fn === 'function') { ctx.h.push(fn); evs.push(name.slice(2) + ':' + (ctx.h.length - 1)); }
          continue;
        }
        attrs += ' ' + name + '="' + esc(interp(val, scope)) + '"';
      }
      if (evs.length) attrs += ' data-dcev="' + evs.join(';') + '"';
      out += '<' + tag + attrs + '>';
      if (!VOID[tag]) out += serialize(c.content || c, scope, ctx) + '</' + tag + '>';
    }
    return out;
  }

  // ---------- Seiten aufbauen ----------
  var injected = {};
  function injectHelmet(html) {
    var t = document.createElement('template'); t.innerHTML = html;
    Array.prototype.forEach.call(t.content.children, function (el) {
      var key = el.outerHTML;
      if (injected[key]) return; injected[key] = 1;
      document.head.appendChild(el.cloneNode(true));
    });
  }

  function makePage(def, host) {
    injectHelmet(def.helmet);
    var t = document.createElement('template'); t.innerHTML = def.body;
    var Comp = new Function('DCLogic', def.logic + '\n;return Component;')(DCLogic);
    if (Object.getPrototypeOf(Comp.prototype) !== DCLogic.prototype) Object.setPrototypeOf(Comp.prototype, DCLogic.prototype);
    var inst = new Comp({});
    if (!inst.setState) { inst.setState = DCLogic.prototype.setState; }
    inst.props = inst.props || {};
    function render() {
      var vals = inst.renderVals ? inst.renderVals() : {};
      var ctx = { h: [] };
      host.innerHTML = serialize(t.content, vals, ctx);
      Array.prototype.forEach.call(host.querySelectorAll('[data-dcev]'), function (el) {
        el.getAttribute('data-dcev').split(';').forEach(function (pair) {
          var p = pair.split(':'), ev = p[0], fn = ctx.h[+p[1]];
          el.addEventListener(ev, function (e) { if (ev === 'click') e.stopPropagation(); fn(e); }, ev.indexOf('touch') === 0 ? { passive: true } : false);
        });
      });
    }
    inst._rerender = render;
    render();
    if (inst.componentDidMount) inst.componentDidMount();
    return inst;
  }

  // ---------- Blätter-Ansicht (Katalog-Umblättern) ----------
  var stage = document.getElementById('stage');
  var frame = document.getElementById('frame');
  var dotsEl = document.getElementById('dots');
  var counter = document.getElementById('counter');
  var sheets = [], built = [], page = 0, N = PAGES.length, busy = false;

  PAGES.forEach(function (def, i) {
    var sh = document.createElement('div'); sh.className = 'sheet';
    var c = document.createElement('div'); c.className = 'content';
    var sd = document.createElement('div'); sd.className = 'shade';
    var gl = document.createElement('div'); gl.className = 'gloss';
    sh.appendChild(c); sh.appendChild(sd); sh.appendChild(gl);
    frame.appendChild(sh); sheets.push({ el: sh, content: c, shade: sd, gloss: gl });
    var d = document.createElement('button');
    d.type = 'button'; d.className = 'dot'; d.setAttribute('aria-label', 'Seite ' + (i + 1));
    d.addEventListener('click', function () { flipTo(i); });
    dotsEl.appendChild(d);
  });

  function ensure(i) { if (i >= 0 && i < N && !built[i]) { built[i] = makePage(PAGES[i], sheets[i].content); } }
  function setDots(i) {
    Array.prototype.forEach.call(dotsEl.children, function (d, k) { d.classList.toggle('on', k === i); });
    counter.textContent = (i + 1) + ' / ' + N;
  }
  function setMeta() {
    setDots(page);
    try { history.replaceState(null, '', '#' + (page + 1)); } catch (e) {}
  }
  function showOnly(list) {
    sheets.forEach(function (s, k) {
      var on = list.indexOf(k) >= 0;
      s.el.style.display = on ? 'block' : 'none';
      if (!on) { s.el.style.transform = 'none'; s.shade.style.opacity = 0; s.gloss.style.opacity = 0; }
    });
  }
  // ---- Gebogene Seite (Papier-Kurve) aus Streifen ----
  var NS = 14, SW = 794 / NS, curl = document.createElement('div'), curlFor = -1, strips = [];
  curl.id = 'curl'; curl.style.cssText = 'position:absolute;left:0;top:0;width:794px;height:1123px;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;z-index:5;display:none;pointer-events:none';
  frame.appendChild(curl);
  function buildCurl(i) {
    curl.innerHTML = ''; strips = []; curlFor = i;
    var src = sheets[i].content;
    for (var k = 0; k < NS; k++) {
      var st = document.createElement('div');
      st.style.cssText = 'position:absolute;left:0;top:0;width:' + (SW + 1.5) + 'px;height:1123px;overflow:hidden;background:#fff;transform-origin:0 50%;backface-visibility:hidden;-webkit-backface-visibility:hidden';
      var c = src.cloneNode(true); c.style.position = 'absolute'; c.style.left = (-k * SW) + 'px'; c.style.top = '0';
      var sh = document.createElement('div'); sh.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0';
      st.appendChild(c); st.appendChild(sh); curl.appendChild(st); strips.push({ el: st, sh: sh });
    }
  }
  function renderCurl(i, ang) {
    if (curlFor !== i) buildCurl(i);
    curl.style.display = 'block';
    var r = Math.PI / 180, B = 38 * Math.sin(ang * r), x = 0, z = 0;
    function angOf(f) { return Math.min(180, Math.max(0, ang - B * 0.35 + B * Math.pow(f, 1.6))); }
    function dark(a) { return 0.32 * (1 - Math.cos(a * r)) / 2 + 0.06 * Math.sin(a * r); }
    for (var k = 0; k < NS; k++) {
      var a = angOf(k / NS), a2 = angOf((k + 1) / NS), am = (a + a2) / 2;
      var s = strips[k];
      s.el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,' + z.toFixed(2) + 'px) rotateY(' + (-am).toFixed(2) + 'deg)';
      s.sh.style.background = 'linear-gradient(to right,rgba(10,18,32,' + dark(a).toFixed(3) + '),rgba(10,18,32,' + dark(a2).toFixed(3) + '))';
      s.sh.style.opacity = 1;
      x += SW * Math.cos(am * r); z += SW * Math.sin(am * r);
    }
  }
  function hideCurl() { curl.style.display = 'none'; curl.innerHTML = ''; strips = []; curlFor = -1; }
  function rest() {
    hideCurl();
    showOnly([page]);
    var s = sheets[page]; s.el.style.zIndex = 1; s.el.style.transform = 'none'; s.shade.style.opacity = 0; s.gloss.style.opacity = 0;
  }
  // p: 0..1 Fortschritt; from -> to
  function render(from, to, p) {
    ensure(from); ensure(to);
    showOnly([from, to]);
    var fwd = to > from;
    var top = fwd ? sheets[from] : sheets[to];
    var under = fwd ? sheets[to] : sheets[from];
    var ang = fwd ? p * 180 : (1 - p) * 180;           // 0 = flach, 180 = umgeblättert
    top.el.style.zIndex = 3; under.el.style.zIndex = 1;
    under.el.style.transform = 'none';
    top.el.style.display = 'none';
    renderCurl(fwd ? from : to, ang);
    under.shade.style.opacity = ((1 - Math.min(ang, 120) / 120) * 0.28).toFixed(3);
    under.gloss.style.opacity = 0;
  }
  function ease(t) { return -(Math.cos(Math.PI * t) - 1) / 2; }
  function animate(from, to, p0, p1, ms, done) {
    var t0 = performance.now();
    function step(now) {
      var t = Math.min(1, (now - t0) / ms), p = p0 + (p1 - p0) * ease(t);
      render(from, to, p);
      if (t < 1) requestAnimationFrame(step); else done();
    }
    requestAnimationFrame(step);
  }
  function flipTo(target, ms) {
    target = Math.max(0, Math.min(N - 1, target));
    if (busy || target === page) return;
    busy = true;
    var from = page;
    setDots(target);
    animate(from, target, 0, 1, ms || 820, function () { page = target; busy = false; rest(); ensure(page + 1); ensure(page - 1); setMeta(); });
  }
  function go(i) { page = Math.max(0, Math.min(N - 1, i)); ensure(page); ensure(page + 1); ensure(page - 1); rest(); setMeta(); }

  // Tippen auf interne Links (#n): Kasten kurz hervorheben, dann blättern
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var n = parseInt(a.getAttribute('href').slice(1), 10);
    if (isNaN(n)) return;
    e.preventDefault();
    a.classList.add('zt-pulse');
    setTimeout(function () { a.classList.remove('zt-pulse'); flipTo(n - 1, 950); }, 380);
  }, true);
  window.addEventListener('hashchange', function () {
    var n = parseInt((location.hash || '').slice(1), 10);
    if (!isNaN(n) && n - 1 !== page && !busy) flipTo(n - 1);
  });

  // Finger: Seite wird mitgenommen und umgeschlagen
  var tx = null, ty = null, horiz = null, t0 = 0, dragTo = null, dragP = 0;
  document.addEventListener('touchstart', function (e) {
    if (busy || e.touches.length !== 1) { tx = null; return; }
    var t = e.touches[0]; tx = t.clientX; ty = t.clientY; horiz = null; t0 = Date.now(); dragTo = null; dragP = 0;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (tx == null) return;
    var t = e.touches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    if (horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) horiz = Math.abs(dx) > Math.abs(dy);
    if (!horiz) return;
    e.preventDefault();
    var to = dx < 0 ? page + 1 : page - 1;
    if (to < 0 || to >= N) { return; }
    dragTo = to;
    var w = stage.getBoundingClientRect().width;
    dragP = Math.max(0, Math.min(1, Math.abs(dx) / (w * 0.85)));
    render(page, dragTo, dragP);
  }, { passive: false });
  document.addEventListener('touchend', function (e) {
    if (tx == null) return;
    tx = null;
    if (!horiz || dragTo === null) return;
    var fast = (Date.now() - t0) < 260 && dragP > 0.06;
    var from = page, to = dragTo; busy = true;
    if (dragP > 0.3 || fast) {
      setDots(to);
      animate(from, to, dragP, 1, 520 * (1 - dragP) + 220, function () { page = to; busy = false; rest(); ensure(page + 1); ensure(page - 1); setMeta(); });
    } else {
      animate(from, to, dragP, 0, 320, function () { busy = false; rest(); });
    }
  }, { passive: true });

  var lastW = 0, lastH = 0;
  function fit() {
    var vv = window.visualViewport;
    var w = Math.max(document.documentElement.clientWidth, vv ? vv.width : 0, window.innerWidth);
    var h = Math.max(document.documentElement.clientHeight, vv ? vv.height : 0, window.innerHeight);
    if (w === lastW && h === lastH) return;
    lastW = w; lastH = h;
    var s = w / 794;
    var landscape = 1123 * s > h * 1.02;
    if (landscape) s = h / 1123;
    document.getElementById('app').style.justifyContent = landscape ? 'center' : 'flex-start';
    document.body.style.background = landscape ? '#0E1626' : '#13213C';
    frame.style.transform = 'scale(' + s + ')';
    stage.style.width = Math.round(794 * s) + 'px';
    stage.style.height = Math.round(1123 * s) + 'px';
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') flipTo(page + 1);
    if (e.key === 'ArrowLeft') flipTo(page - 1);
  });
  function refit() { lastW = 0; fit(); setTimeout(function () { lastW = 0; fit(); }, 150); setTimeout(function () { lastW = 0; fit(); }, 600); }
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
  window.addEventListener('pageshow', refit);
  window.addEventListener('focus', refit);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refit(); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
  setInterval(fit, 1000);
  fit();
  var start = parseInt((location.hash || '').slice(1), 10);
  go(isNaN(start) ? 0 : start - 1);

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').then(function (r) { r.update(); }).catch(function () {});
  }
})();
