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

  // ---------- Blätter-Ansicht ----------
  var stage = document.getElementById('stage');
  var frame = document.getElementById('frame');
  var dotsEl = document.getElementById('dots');
  var counter = document.getElementById('counter');
  var hosts = [], built = [], page = 0, N = PAGES.length;

  PAGES.forEach(function (def, i) {
    var h = document.createElement('div');
    h.className = 'page'; h.setAttribute('aria-label', 'Seite ' + (i + 1));
    frame.appendChild(h); hosts.push(h);
    var d = document.createElement('button');
    d.type = 'button'; d.className = 'dot'; d.setAttribute('aria-label', 'Seite ' + (i + 1));
    d.addEventListener('click', function () { go(i); });
    dotsEl.appendChild(d);
  });

  function ensure(i) { if (i >= 0 && i < N && !built[i]) { built[i] = makePage(PAGES[i], hosts[i]); } }
  var drag = 0, animating = false;
  function layout(anim) {
    hosts.forEach(function (h, k) {
      var off = k - page;
      if (Math.abs(off) > 1) { h.style.display = 'none'; return; }
      h.style.display = 'block';
      h.style.transition = anim ? 'transform 0.34s cubic-bezier(.22,.8,.3,1)' : 'none';
      h.style.transform = 'translate3d(' + (off * 814 + drag) + 'px,0,0)';
    });
  }
  function go(i, fromSwipe) {
    var np = Math.max(0, Math.min(N - 1, i));
    page = np;
    ensure(page); ensure(page + 1); ensure(page - 1);
    drag = 0;
    layout(true);
    Array.prototype.forEach.call(dotsEl.children, function (d, k) { d.classList.toggle('on', k === page); });
    counter.textContent = (page + 1) + ' / ' + N;
    try { history.replaceState(null, '', '#' + (page + 1)); } catch (e) {}
  }
  window.addEventListener('hashchange', function () {
    var n = parseInt((location.hash || '').slice(1), 10);
    if (!isNaN(n) && n - 1 !== page) go(n - 1);
  });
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
  var tx = null, ty = null, horiz = null, t0 = 0;
  function scaleNow() { var m = /scale\(([^)]+)\)/.exec(frame.style.transform); return m ? parseFloat(m[1]) : 1; }
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { tx = null; return; }
    var t = e.touches[0]; tx = t.clientX; ty = t.clientY; horiz = null; t0 = Date.now();
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (tx == null) return;
    var t = e.touches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    if (horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) horiz = Math.abs(dx) > Math.abs(dy);
    if (!horiz) return;
    e.preventDefault();
    var d = dx / scaleNow();
    if ((page === 0 && d > 0) || (page === N - 1 && d < 0)) d = d / 3;
    drag = d; layout(false);
  }, { passive: false });
  document.addEventListener('touchend', function (e) {
    if (tx == null) return;
    var t = e.changedTouches[0], dx = t.clientX - tx; tx = null;
    if (!horiz) { if (drag) { drag = 0; layout(true); } return; }
    var fast = Math.abs(dx) > 30 && (Date.now() - t0) < 250;
    if ((Math.abs(dx) > window.innerWidth * 0.18 || fast) && !((page === 0 && dx > 0) || (page === N - 1 && dx < 0))) go(page + (dx < 0 ? 1 : -1));
    else { drag = 0; layout(true); }
  }, { passive: true });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') go(page + 1);
    if (e.key === 'ArrowLeft') go(page - 1);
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
