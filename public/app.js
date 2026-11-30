'use strict';

/* Game Night: single-page frontend, no build step.
 * Hash routing (#/, #/login, #/admin/record, ...).
 * All user-provided text goes through esc() before reaching innerHTML.
 * Inline style attributes are blocked by CSP; dynamic values are applied
 * afterwards via CSSOM (see applyDynamic). */

(() => {
  const $app = document.getElementById('app');
  const $nav = document.getElementById('nav');
  const $menuBtn = document.getElementById('menu-btn');
  const $toasts = document.getElementById('toasts');

  const state = { meta: null, timers: [], lastRender: '', tv: { leaderId: null, latestMatchId: null } };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- utils
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const PLACE_LABEL = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };
  const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

  const ICON = {
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    dice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1"/><circle cx="15.5" cy="15.5" r="1"/><circle cx="12" cy="12" r="1"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    tv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="15" rx="2"/><path d="M17 2l-5 5-5-5"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    adjust: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>',
  };

  /** Stable, well-spread hue per name (FNV-1a hash, scattered by the golden angle). */
  function hue(name) {
    let h = 0x811c9dc5;
    for (const ch of String(name).toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
    return Math.round(((h % 1000) * 137.508) % 360);
  }

  function initials(name) {
    const parts = String(name).trim().split(/[\s_.-]+/).filter(Boolean);
    const chars = parts.length > 1 ? [...parts[0]][0] + [...parts[1]][0] : [...String(name)].slice(0, 2).join('');
    return esc(chars);
  }

  const avatar = (name, size = '') => `<span class="avatar ${size}" data-hue="${hue(name)}" aria-hidden="true">${initials(name)}</span>`;
  const botAvatar = (size = '') => `<span class="avatar bot ${size}" aria-hidden="true">🤖</span>`;

  /** Apply CSSOM values that can't be inline styles under the CSP. */
  function applyDynamic(root = document) {
    root.querySelectorAll('[data-hue]').forEach((el) => el.style.setProperty('--h', el.dataset.hue));
    const bars = root.querySelectorAll('[data-w]');
    // next frame so width transitions animate from 0
    requestAnimationFrame(() => bars.forEach((el) => el.style.setProperty('--w', `${el.dataset.w}%`)));
  }

  function timeAgo(iso) {
    const d = new Date(iso);
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 6 * 3600) return `${Math.round(s / 3600)}h ago`;
    return fmtTime(iso);
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
  }

  function toLocalInput(iso) {
    const d = iso ? new Date(iso) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const signed = (n) => (n > 0 ? `+${n}` : String(n));
  const ptsLabel = (n) => `${n} pt${Math.abs(n) === 1 ? '' : 's'}`;

  /** toast('Saved', 'ok' | 'error', { action: { label, onClick } }) */
  function toast(message, type = 'ok', { action } = {}) {
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : ''}`;
    el.innerHTML = `<span class="ticon">${type === 'error' ? '!' : '✓'}</span><span class="tmsg"></span>`;
    el.querySelector('.tmsg').textContent = message;
    const dismiss = () => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 260);
    };
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try { await action.onClick(); } finally { dismiss(); }
      });
      el.appendChild(btn);
    }
    $toasts.appendChild(el);
    setTimeout(dismiss, action ? 8000 : type === 'error' ? 6000 : 3200);
  }

  // ------------------------------------------------------------- confetti
  /** Lightweight canvas confetti. No-op when the user prefers reduced motion. */
  function confetti({ count = 140, duration = 2600 } = {}) {
    if (reducedMotion) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'confetti';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
    };
    resize();
    const colors = ['#185aa2', '#2c74c4', '#f5c935', '#e6b400', '#ca2a27', '#3a9a3e'];
    const parts = Array.from({ length: count }, () => ({
      x: innerWidth * (0.2 + Math.random() * 0.6),
      y: innerHeight * 0.35 + Math.random() * 40,
      vx: (Math.random() - 0.5) * 14,
      vy: -8 - Math.random() * 10,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      color: colors[(Math.random() * colors.length) | 0],
    }));
    const start = performance.now();
    function frame(now) {
      const t = now - start;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - duration * 0.6) / (duration * 0.4));
      for (const p of parts) {
        p.vy += 0.35;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (t < duration) requestAnimationFrame(frame);
      else canvas.remove();
    }
    requestAnimationFrame(frame);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  const joinUrl = () => `${location.origin}/#/register`;

  // ------------------------------------------------------------- QR code
  let qrLoading = null;
  /** Loads the vendored QR library on demand (only TV mode and settings use it). */
  function loadQr() {
    if (window.qrcode) return Promise.resolve(true);
    if (!qrLoading) {
      qrLoading = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = '/vendor/qrcode.js';
        s.onload = () => resolve(true);
        s.onerror = () => { qrLoading = null; resolve(false); };
        document.head.appendChild(s);
      });
    }
    return qrLoading;
  }

  /** QR code as an SVG string: dark modules on white with a quiet zone, for reliable scanning. */
  function qrSvg(text, label = 'QR code') {
    if (!window.qrcode) return '';
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const pad = 4;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
    }
    const size = n + pad * 2;
    return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#0b0f1a"/></svg>`;
  }

  async function api(method, path, body) {
    const res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function every(ms, fn) {
    state.timers.push(setInterval(() => { if (!document.hidden) fn(); }, ms));
  }

  function clearTimers() {
    state.timers.forEach(clearInterval);
    state.timers = [];
  }

  /** Render into #app, skipping if identical (keeps auto-refresh calm). */
  function render(html) {
    if (html === state.lastRender) return false;
    state.lastRender = html;
    $app.innerHTML = html;
    applyDynamic($app);
    return true;
  }

  const me = () => state.meta && state.meta.user;
  const isAdmin = () => !!(me() && me().isAdmin);
  const formData = (form) => Object.fromEntries(new FormData(form).entries());

  /** Wire a <form> to an async handler with error display and busy state. */
  function onSubmit(form, handler) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type="submit"]');
      const errBox = form.querySelector('.form-error');
      if (errBox) errBox.classList.add('hidden');
      if (btn) btn.disabled = true;
      try {
        await handler(formData(form));
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
        } else {
          toast(err.message, 'error');
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  const eventName = () => (state.meta && state.meta.eventName) || 'Game Night';

  async function refreshMeta() {
    state.meta = await api('GET', '/meta');
    document.title = eventName();
    document.getElementById('foot-event').textContent = eventName();
    renderNav();
  }

  // ------------------------------------------------------------------ nav
  function renderNav() {
    const route = location.hash.slice(1) || '/';
    const active = (href) => route === href || (href !== '/' && route.startsWith(href + '/'));
    const link = (href, label, cls = '') => `<a href="#${href}" class="${cls} ${active(href) ? 'active' : ''}">${label}</a>`;
    const u = me();
    let html = link('/', 'Leaderboard') + link('/play', 'Play online') + link('/how', 'How it works') + link('/tv', 'TV mode');
    if (u) {
      if (u.isAdmin) html += link('/admin', 'Admin');
      html += '<span class="nav-sep"></span>';
      html += link(`/player/${u.id}`, `${avatar(u.username)}<span>${esc(u.username)}</span>`, 'me-chip');
      html += link('/account', 'Account');
      html += '<button type="button" class="navlink" data-action="logout">Log out</button>';
    } else {
      html += '<span class="nav-sep"></span>';
      html += link('/login', 'Log in');
      if (state.meta && state.meta.registrationOpen) html += link('/register', 'Join game night', 'nav-cta');
    }
    $nav.innerHTML = html;
    applyDynamic($nav);
    const foot = [['#/play', 'Play online'], ['#/how', 'How it works'], ['#/tv', 'TV mode']];
    if (u && state.meta && state.meta.feedbackOpen) foot.push(['#/feedback', 'Feedback']);
    if (!u) foot.push(['#/login', 'Organizer login']);
    else if (u.isAdmin) foot.push(['#/admin', 'Admin portal']);
    document.getElementById('foot-links').innerHTML = foot.map(([h, t]) => `<a href="${h}">${t}</a>`).join('<span aria-hidden="true">·</span>');
  }

  function closeMenu() {
    $nav.classList.remove('open');
    $menuBtn.setAttribute('aria-expanded', 'false');
  }

  // ---------------------------------------------------------- dark mode
  const $themeBtn = document.getElementById('theme-btn');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const effectiveTheme = () => document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
  function syncThemeButton() {
    const dark = effectiveTheme() === 'dark';
    $themeBtn.classList.toggle('is-dark', dark);
    $themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  $themeBtn.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('gn-theme', next); } catch { /* not persisted */ }
    syncThemeButton();
  });
  darkQuery.addEventListener('change', syncThemeButton);
  syncThemeButton();

  $menuBtn.addEventListener('click', () => {
    const open = !$nav.classList.contains('open');
    $nav.classList.toggle('open', open);
    $menuBtn.setAttribute('aria-expanded', String(open));
  });

  $nav.addEventListener('click', async (e) => {
    if (e.target.closest('a')) closeMenu();
    if (e.target.closest('[data-action="logout"]')) {
      closeMenu();
      await api('POST', '/auth/logout').catch(() => {});
      await refreshMeta();
      toast('Logged out. See you next round!');
      location.hash = '#/';
    }
  });

  // --------------------------------------------------------- shared views
  function matchHtml(m, { showVoided = false } = {}) {
    const seats = m.seats
      .map((s) => {
        const who = s.isBot
          ? `${botAvatar()}<span class="sname bot">Bot</span>`
          : `${avatar(s.username)}<a class="sname" href="#/player/${s.userId}">${esc(s.username)}</a>`;
        const pts = s.points ? `<span class="spts">+${s.points}</span>` : '';
        return `<li class="pl-${s.place}"><span class="place">${s.place}</span>${who}${pts}</li>`;
      })
      .join('');
    return `
      <article class="match">
        <div class="match-head">
          <span class="match-game"><span class="gname">${esc(m.game.name)}</span>
            <span class="chip ${esc(m.game.kind)}">${esc(m.game.kind)}</span>
            ${showVoided && m.voided ? '<span class="chip voided">voided</span>' : ''}</span>
          <span class="muted tiny" title="${esc(new Date(m.playedAt).toLocaleString())}">${timeAgo(m.playedAt)}</span>
        </div>
        <ul class="seat-list">${seats}</ul>
        ${m.notes ? `<div class="note">${esc(m.notes)}</div>` : ''}
      </article>`;
  }

  function podiumHtml(rows) {
    const spot = (place) => {
      const r = rows[place - 1];
      if (!r || r.points <= 0) {
        return `
          <div class="podium-spot p${place} empty">
            <div class="who-col"><span class="avatar bot lg">?</span><span class="pname">Open spot</span><span class="pmeta">Win a game</span></div>
            <div class="podium-block"><span class="pplace">${PLACE_LABEL[place]}</span><span class="ppts">–</span></div>
          </div>`;
      }
      const placeText = r.rank === place ? PLACE_LABEL[place] : `Tied ${PLACE_LABEL[r.rank]}`;
      return `
        <div class="podium-spot p${place}">
          <div class="who-col">
            ${place === 1 ? '<span class="crown" aria-hidden="true">👑</span>' : ''}
            ${avatar(r.username, 'lg')}
            <a class="pname" href="#/player/${r.userId}">${esc(r.username)}</a>
            <span class="pmeta">${r.firsts}× 1st · ${r.seconds}× 2nd</span>
          </div>
          <div class="podium-block"><span class="pplace">${placeText}</span><span class="ppts">${r.points}<small>pts</small></span></div>
        </div>`;
    };
    return `<div class="podium">${spot(2)}${spot(1)}${spot(3)}</div>`;
  }

  function movementHtml(m) {
    if (m === null || m === undefined) return '';
    if (m === 'new') return '<span class="move new" title="New on the board">new</span>';
    if (m > 0) return `<span class="move up" title="Up ${m} since the last match">▲${m}</span>`;
    if (m < 0) return `<span class="move down" title="Down ${-m} since the last match">▼${-m}</span>`;
    return '<span class="move same" title="No change">•</span>';
  }

  /** Last finishing places, oldest → newest (newest on the right). */
  function formHtml(form) {
    if (!form || !form.length) return '<span class="muted tiny">–</span>';
    return `<span class="form" aria-label="Recent places: ${form.map((p) => PLACE_LABEL[p]).join(', ')}">${form
      .slice()
      .reverse()
      .map((p) => `<i class="fd fd-${p}" title="${PLACE_LABEL[p]}">${p}</i>`)
      .join('')}</span>`;
  }

  const streakHtml = (n) => (n >= 2 ? `<span class="streak" title="${n} wins in a row">🔥${n}</span>` : '');

  function leaderboardTable(rows, { compact = false } = {}) {
    if (rows.length === 0) {
      const reg = state.meta && state.meta.registrationOpen && !me();
      return `<div class="empty-state"><div class="big">🎲</div><h3>No players yet</h3>
        <p>${reg ? 'Be the first on the board.' : 'Results will show up here as games finish.'}</p>
        ${reg ? '<a class="btn" href="#/register">Join game night</a>' : ''}</div>`;
    }
    const myId = me() && me().id;
    const top = Math.max(1, ...rows.map((r) => r.points));
    const body = rows
      .map((r) => `
        <tr class="${r.userId === myId ? 'me' : ''}">
          <td class="rank-cell"><span class="rank-badge ${r.rank <= 3 ? 'r' + r.rank : ''}">${r.rank}</span>${movementHtml(r.movement)}</td>
          <td><div class="who">${avatar(r.username)}<a class="name" href="#/player/${r.userId}">${esc(r.username)}</a>${streakHtml(r.winStreak)}${r.userId === myId ? '<span class="chip you">you</span>' : ''}</div></td>
          <td class="hide-sm">${formHtml(r.form)}</td>
          <td class="num hide-sm">${r.firsts}</td>
          <td class="num hide-sm">${r.seconds}</td>
          ${compact ? '' : `<td class="num hide-md muted">${r.played}</td>`}
          <td class="pts-col"><div class="ptsbar"><span class="track"><span class="fill" data-w="${Math.max(0, Math.round((r.points / top) * 100))}"></span></span><span class="val">${r.points}</span></div></td>
        </tr>`)
      .join('');
    return `
      <div class="table-wrap"><table class="lb">
        <thead><tr>
          <th><span class="sr-only">Rank</span>#</th><th>Player</th>
          <th class="hide-sm">Form</th>
          <th class="num hide-sm" title="1st places">1st</th><th class="num hide-sm" title="2nd places">2nd</th>
          ${compact ? '' : '<th class="num hide-md">Played</th>'}
          <th class="num">Points</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table></div>`;
  }

  /** Fun facts computed from the leaderboard: only shown when meaningful. */
  function highlights(rows) {
    const best = (score, ok = () => true) => {
      const pool = rows.filter(ok);
      if (!pool.length) return null;
      const max = Math.max(...pool.map(score));
      return max > 0 ? pool.find((r) => score(r) === max) : null;
    };
    const out = [];
    const wins = best((r) => r.firsts);
    if (wins) out.push({ icon: '🏆', label: 'Most wins', r: wins, value: `${wins.firsts} win${wins.firsts === 1 ? '' : 's'}` });
    const streak = best((r) => r.winStreak, (r) => r.winStreak >= 2);
    if (streak) out.push({ icon: '🔥', label: 'On fire', r: streak, value: `${streak.winStreak} wins in a row` });
    const active = best((r) => r.played);
    if (active) out.push({ icon: '🎮', label: 'Most games', r: active, value: `${active.played} played` });
    const rate = best((r) => r.winRate, (r) => r.played >= 3);
    if (rate) out.push({ icon: '🎯', label: 'Best win rate', r: rate, value: `${Math.round(rate.winRate * 100)}% won` });
    return out;
  }

  function highlightsHtml(rows) {
    const items = highlights(rows);
    if (!items.length) return '';
    return `<div class="highlights">${items
      .map((h) => `
        <a class="hl" href="#/player/${h.r.userId}">
          <span class="hl-icon" aria-hidden="true">${h.icon}</span>
          <span class="hl-body"><span class="hl-label">${h.label}</span>
            <span class="hl-who">${avatar(h.r.username)}<span class="hl-name">${esc(h.r.username)}</span></span>
            <span class="hl-value">${h.value}</span></span>
        </a>`)
      .join('')}</div>`;
  }

  function rulesHtml() {
    const rules = state.meta.rules;
    return `<div class="rules">
      <span class="chip" title="1st place">🥇 +${rules.pointsByPlace[1]}</span>
      <span class="chip" title="2nd place">🥈 +${rules.pointsByPlace[2]}</span>
      <span class="chip" title="${rules.seatsPerMatch} seats per match. Empty seats are bots: they take places but never score.">🤖 bots score 0</span>
      <a class="chip link-chip" href="#/how">Rules →</a>
    </div>`;
  }

  function statsHtml(stats) {
    const tile = (label, value, icon) => `<div class="stat"><div class="icon">${ICON[icon]}</div><div class="label">${label}</div><div class="value">${value}</div></div>`;
    return `<div class="stats">
      ${tile('Players', stats.players, 'users')}
      ${tile('Matches', stats.matches, 'dice')}
      ${tile('Games played', stats.gamesPlayed, 'star')}
      ${tile('Points won', stats.pointsAwarded, 'trophy')}
    </div>`;
  }

  /** Big chunky action buttons: blue = primary, yellow = secondary, white = tertiary. */
  const bigBtn = (href, color, icon, title, sub = '') =>
    `<a class="btn-big ${color}" href="${href}"><span class="bicon">${ICON[icon]}</span><span>${title}${sub ? `<span class="bsub">${sub}</span>` : ''}</span></a>`;

  function actionStackHtml() {
    const u = me();
    let items;
    const tv = (color) => bigBtn('#/tv', `${color} tv-action`, 'tv', 'TV mode');
    if (!u) {
      items = [
        state.meta.registrationOpen ? bigBtn('#/register', 'blue', 'users', 'Join game night', 'Create your player') : bigBtn('#/login', 'blue', 'key', 'Log in'),
        state.meta.registrationOpen ? bigBtn('#/login', 'yellow', 'key', 'Log in', 'Already registered') : '',
        tv('white'),
      ];
    } else if (u.isAdmin) {
      items = [bigBtn('#/admin/record', 'blue', 'plus', 'Record a match'), bigBtn(`#/player/${u.id}`, 'yellow', 'user', 'My stats'), tv('white')];
    } else {
      items = [bigBtn(`#/player/${u.id}`, 'blue', 'user', 'My stats'), tv('yellow')];
    }
    items.splice(u ? 1 : 2, 0, bigBtn('#/play', 'yellow play-action', 'globe', 'Play online', 'Wins count here'));
    if (u && state.meta.feedbackOpen) items.splice(1, 0, bigBtn('#/feedback', 'yellow', 'star', 'Give feedback', 'How was tonight?'));
    return `<div class="actions-stack">${items.join('')}</div>`;
  }

  // ---------------------------------------------------------------- views
  const views = {};

  views.leaderboard = async () => {
    const draw = async () => {
      const [{ leaderboard, stats }, { matches }] = await Promise.all([api('GET', '/leaderboard'), api('GET', '/matches/recent?limit=20')]);
      const shown = state.showAllResults ? matches : matches.slice(0, 4);
      const hl = highlightsHtml(leaderboard);
      const changed = render(`
        <div class="page-head">
          <div><div class="eyebrow">${esc(eventName())}</div><h1>Leaderboard</h1></div>
          <div class="head-side"><span class="live"><span class="live-dot"></span>Live</span>${rulesHtml()}</div>
        </div>
        <div class="only-mobile">${actionStackHtml()}</div>
        ${statsHtml(stats)}
        <div class="lb-layout">
          <section class="stack">
            ${leaderboard.length ? podiumHtml(leaderboard) : ''}
            <div class="card flush">${leaderboardTable(leaderboard)}</div>
          </section>
          <aside class="stack">
            <div class="only-desktop">${actionStackHtml()}</div>
            ${hl ? `<div class="card"><div class="card-title"><h2>Highlights</h2></div>${hl}</div>` : ''}
            <div class="card">
              <div class="card-title"><h2>Recent results</h2>${matches.length ? `<span class="muted tiny">${matches.length} played</span>` : ''}</div>
              ${matches.length ? `<div class="feed">${shown.map((m) => matchHtml(m)).join('')}</div>` : '<div class="empty-state"><div class="big">🃏</div><p>No matches played yet.</p></div>'}
              ${matches.length > 4 ? `<button type="button" class="secondary small btn-full more-btn" data-toggle-results>${state.showAllResults ? 'Show less' : `Show all ${matches.length} results`}</button>` : ''}
            </div>
          </aside>
        </div>`);
      if (changed) $app.querySelector('[data-toggle-results]')?.addEventListener('click', () => {
        state.showAllResults = !state.showAllResults;
        draw().catch(() => {});
      });
    };
    await draw();
    every(15000, () => draw().catch(() => {}));
  };

  // ------------------------------------------------------------ play online
  const gameUrl = () => (state.meta && state.meta.onlineGameUrl) || 'https://documentation-phone.vercel.app';
  const gameHost = () => { try { return new URL(gameUrl()).host; } catch { return gameUrl(); } };

  /** Sends players to the online game, with the exact name to type so their wins come back here. */
  views.play = async () => {
    await loadQr();
    const u = me();
    const reg = state.meta.registrationOpen;
    const nameCard = u ? `
      <div class="card play-name">
        <div class="eyebrow">Your name in the game</div>
        <div class="play-name-row"><span class="play-name-val">${esc(u.username)}</span>
          <button type="button" class="secondary small" data-copy-name>Copy</button></div>
        <p class="small muted">Type <strong>exactly this name</strong> when you join a game. Capitals don't matter. Any other name means your wins don't reach the leaderboard.</p>
      </div>` : `
      <div class="card play-name warn">
        <div class="eyebrow">Before you play</div>
        <h2>Register first, so your wins count</h2>
        <p class="small muted">Online results are matched to leaderboard names. Make your player, then use that same name in the game.</p>
        <div class="row">${reg ? '<a class="btn" href="#/register">Join game night</a>' : ''}<a class="btn secondary" href="#/login">Log in</a></div>
      </div>`;
    render(`
      <div class="narrow play">
        <div class="page-head"><div><div class="eyebrow">${esc(eventName())}</div><h1>Play online</h1></div></div>
        ${nameCard}
        <a class="btn-big blue play-open" href="${esc(gameUrl())}" target="_blank" rel="noopener"><span class="bicon">${ICON.globe}</span><span>Open the game<span class="bsub">${esc(gameHost())}</span></span></a>
        <div class="card">
          <h3>How it works</h3>
          <ol class="play-steps">
            <li><b>Open the game</b> with the button above, or scan the code on another phone.</li>
            <li><b>Start or join a room</b> in the game and type your leaderboard name${u ? `: <strong>${esc(u.username)}</strong>` : ''}.</li>
            <li><b>Finish the match.</b> The result lands on this leaderboard by itself within seconds: 1st = 2 pts, 2nd = 1 pt, bots never score.</li>
          </ol>
        </div>
        <div class="card play-qr-card">
          <div class="tv-card-title">📱 Online game</div><div class="eyebrow">Scan to play on your phone</div>
          <div class="play-qr">${qrSvg(gameUrl(), 'QR code for the online game')}</div>
          <div class="row copy-row"><code>${esc(gameUrl())}</code><button type="button" class="small secondary" data-copy-game>Copy link</button></div>
        </div>
      </div>`);
    $app.querySelector('[data-copy-name]')?.addEventListener('click', async (e) => {
      await copyText(u.username);
      e.currentTarget.textContent = 'Copied!';
    });
    $app.querySelector('[data-copy-game]')?.addEventListener('click', async (e) => {
      await copyText(gameUrl());
      e.currentTarget.textContent = 'Copied!';
    });
  };

  views.tv = async () => {
    document.body.classList.add('tv');
    await loadQr();
    const draw = async () => {
      const [{ leaderboard }, { matches }] = await Promise.all([api('GET', '/leaderboard'), api('GET', '/matches/recent?limit=3')]);
      const leader = leaderboard[0] && leaderboard[0].points > 0 ? leaderboard[0] : null;
      const latest = matches[0] || null;

      // Celebrate a new leader or a fresh result (not on first load).
      let banner = '';
      const tv = state.tv;
      if (tv.loaded) {
        if (leader && tv.leaderId !== leader.userId) {
          banner = `<div class="tv-banner" role="status">👑 New leader: <strong>${esc(leader.username)}</strong></div>`;
          confetti({ count: 220, duration: 3500 });
        } else if (latest && tv.latestMatchId !== latest.id) {
          confetti({ count: 90, duration: 2200 });
        }
      }
      tv.loaded = true;
      tv.leaderId = leader ? leader.userId : null;
      tv.latestMatchId = latest ? latest.id : null;

      const changed = render(`
        <a class="btn secondary small tv-exit" href="#/">Exit TV mode</a>
        <div class="tv-head">
          <div class="tv-title">🎲 <span class="gradient-text">${esc(eventName())}</span></div>
          <div class="tv-sub">
            <span class="live"><span class="live-dot"></span>Live</span>
            <span>🥇 1st = 2 pts · 🥈 2nd = 1 pt · 🤖 bots never score</span>
          </div>
        </div>
        <div class="tv-grid">
          <section>
            ${leaderboard.length ? podiumHtml(leaderboard) : ''}
            <div class="card flush">${leaderboardTable(leaderboard.slice(0, 10), { compact: true })}</div>
          </section>
          <aside class="tv-side">
            <div class="card tv-join-card">
              <div class="tv-card-title">🎲 Physical game</div>
              <div class="tv-card-sub">Scan to join the leaderboard</div>
              ${qrSvg(joinUrl(), 'Physical game: scan to join the leaderboard')}
              <div class="tv-url">${esc(location.host)}</div>
              <div class="muted small">Make your player, then play at the tables. An organiser records your result.</div>
            </div>
            <div class="card tv-play-card">
              <div class="tv-card-title">📱 Online game</div>
              <div class="tv-card-sub">Scan to play on your phone</div>
              ${qrSvg(gameUrl(), 'Online game: scan to play on your phone')}
              <div class="tv-url">${esc(gameHost())}</div>
              <div class="muted small">Use your leaderboard name in the game, and your wins appear here.</div>
            </div>
            ${highlights(leaderboard).length ? `<div class="card"><h3>Highlights</h3>${highlightsHtml(leaderboard)}</div>` : ''}
            <div class="card">
              <h3>Latest results</h3>
              ${matches.length ? `<div class="feed">${matches.map((m, i) => (i === 0 ? m && matchHtml(m).replace('class="match"', 'class="match just-in"') : matchHtml(m))).join('')}</div>` : '<p class="muted small">Waiting for the first game…</p>'}
            </div>
          </aside>
        </div>`);
      if (changed && banner) {
        $app.insertAdjacentHTML('afterbegin', banner);
        state.lastRender = ''; // banner is transient; allow the next poll to redraw
        setTimeout(() => document.querySelector('.tv-banner')?.remove(), 6000);
      }
    };
    await draw();
    every(10000, () => draw().catch(() => {}));
  };

  views.how = async () => {
    const r = state.meta.rules;
    const step = (n, icon, title, body) => `
      <li class="how-step"><span class="how-num">${n}</span><span class="how-icon">${ICON[icon]}</span>
        <div><strong>${title}</strong><p>${body}</p></div></li>`;
    const u = me();
    render(`
      <div class="page-head"><div><div class="eyebrow">${esc(eventName())}</div><h1>How it works</h1></div></div>
      <p class="lead">One evening, one leaderboard. Players sign up on their phones, play games, and organizers enter each result in the admin portal. The board and the TV screen update by themselves.</p>
      <div class="how-grid">
        <section class="card">
          <div class="how-head"><span class="how-badge blue">${ICON.users}</span><div><h2>For players</h2><p class="muted small">Takes 30 seconds.</p></div></div>
          <ol class="how-steps">
            ${step(1, 'globe', 'Join', 'Scan the QR code on the TV screen, or open the link, and tap <b>Join game night</b>. Pick a name and a password.')}
            ${step(2, 'dice', 'Play', 'Play any game on tonight\'s list. Digital games always have 4 seats: empty seats are filled by bots.')}
            ${step(3, 'trophy', 'Climb the board', `Finish 1st for <b>${r.pointsByPlace[1]} points</b>, 2nd for <b>${r.pointsByPlace[2]} point</b>. Your stats page shows your form and every match.`)}
          </ol>
        </section>
        <section class="card">
          <div class="how-head"><span class="how-badge yellow">${ICON.key}</span><div><h2>For organizers</h2><p class="muted small">Everything happens in the <a href="#/admin">admin portal</a>.</p></div></div>
          <ol class="how-steps">
            ${step(1, 'key', 'Log in as admin', 'Use <b>Organizer login</b> (bottom of every page) with the admin account set up when the site was deployed.')}
            ${step(2, 'dice', 'Set up the evening', 'In <b>Admin → Settings</b> name the event. In <b>Admin → Games</b> add tonight\'s games as <b>At the table</b> or <b>Digital</b>.')}
            ${step(3, 'plus', 'Results', '<b>Online games</b> send their results automatically. For <b>table games</b>, open <b>Admin → Record match</b> when a game ends, pick who finished 1st–4th and save. Tapped the wrong name? Hit <b>Undo</b>.')}
            ${step(4, 'adjust', 'Fix and adjust', '<b>Matches</b> lets you edit or void any result. <b>Points</b> adds or removes points by hand, with a reason, for bonuses or corrections.')}
            ${step(5, 'tv', 'Put the board on the TV', 'Open <b>TV mode</b> on the big screen. It refreshes on its own, shows the join QR code and celebrates new leaders.')}
          </ol>
        </section>
      </div>
      <div class="card mist rules-card">
        <h2>Fair-play rules</h2>
        <div class="rule-tiles">
          <div class="rule-tile"><span class="rt-icon">🥇</span><strong>1st = ${r.pointsByPlace[1]} pts, 2nd = ${r.pointsByPlace[2]} pt</strong><span>3rd and 4th score nothing.</span></div>
          <div class="rule-tile"><span class="rt-icon">🤖</span><strong>${r.seatsPerMatch} seats, empty = bots</strong><span>Bots take places but never score, so 2 people can't farm 1st + 2nd.</span></div>
          <div class="rule-tile"><span class="rt-icon">🎲</span><strong>Table games: ${r.minHumansPhysical}+ players</strong><span>A physical game with fewer real players doesn't count. Empty seats go last.</span></div>
          <div class="rule-tile"><span class="rt-icon">📱</span><strong>Online games: ${r.minHumansDigital}+ players</strong><span>Playing alone against bots doesn't count. Bring at least one friend.</span></div>
          <div class="rule-tile"><span class="rt-icon">📝</span><strong>Every change is logged</strong><span>Admins see who recorded, edited or voided what in the activity log.</span></div>
        </div>
      </div>
      <div class="how-cta">
        ${u ? (u.isAdmin ? bigBtn('#/admin/record', 'blue', 'plus', 'Record a match') : bigBtn(`#/player/${u.id}`, 'blue', 'user', 'My stats'))
            : (state.meta.registrationOpen ? bigBtn('#/register', 'blue', 'users', 'Join game night', 'Create your player') : '')}
        ${u ? bigBtn('#/', 'yellow', 'trophy', 'Leaderboard') : bigBtn('#/login', 'yellow', 'key', 'Organizer login', 'Or log in as a player')}
      </div>`);
  };

  function authSide() {
    const p = state.meta.rules.pointsByPlace;
    return `
      <div class="auth-side">
        <div class="eyebrow">Game night</div>
        <h2>Play games. Win points.<br><span class="gradient-text">Climb the board.</span></h2>
        <p class="muted">Every finished game counts. Your place decides your points.</p>
        <ul class="point-list">
          <li><span class="medal">🥇</span>1st place<span class="pv">+${p[1]}</span></li>
          <li><span class="medal">🥈</span>2nd place<span class="pv">+${p[2]}</span></li>
          <li><span class="medal">🤖</span><span>Empty seats are bots. They never score.</span></li>
        </ul>
      </div>`;
  }

  views.login = async () => {
    if (me()) { location.hash = '#/'; return; }
    render(`
      <div class="auth-wrap">
        ${authSide()}
        <div class="card auth-card">
          <h1>Welcome back</h1>
          <p class="muted">Log in to see your stats.</p>
          <form id="login-form" autocomplete="on">
            <div class="form-error alert error hidden"></div>
            <div class="field"><label for="username">Name</label><input id="username" name="username" autocomplete="username" required autofocus></div>
            <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
            <button type="submit" class="btn-full">Log in</button>
          </form>
          ${state.meta.registrationOpen ? '<p class="muted small">New here? <a href="#/register">Create an account</a></p>' : ''}
        </div>
      </div>`);
    onSubmit(document.getElementById('login-form'), async (data) => {
      await api('POST', '/auth/login', data);
      await refreshMeta();
      toast(`Welcome back, ${me().username}!`);
      location.hash = me().isAdmin ? '#/admin' : '#/';
    });
  };

  views.register = async () => {
    if (me()) { location.hash = '#/'; return; }
    if (!state.meta.registrationOpen) {
      render(`<div class="narrow card auth-card"><h1>Registration closed</h1><p class="muted">Ask an organizer to create an account for you.</p></div>`);
      return;
    }
    render(`
      <div class="auth-wrap">
        ${authSide()}
        <div class="card auth-card">
          <h1>Join game night</h1>
          <p class="muted">Pick the name everyone will see on the board.</p>
          <form id="register-form">
            <div class="form-error alert error hidden"></div>
            <div class="field"><label for="username">Name</label>
              <input id="username" name="username" autocomplete="username" required minlength="3" maxlength="24" autofocus>
              <div class="hint">3–24 characters: letters, numbers, spaces, - _ .</div></div>
            <div class="field"><label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="new-password" required minlength="6">
              <div class="hint">At least 6 characters.</div></div>
            <div class="field"><label for="password2">Repeat password</label>
              <input id="password2" name="password2" type="password" autocomplete="new-password" required minlength="6"></div>
            <button type="submit" class="btn-full">Create account</button>
          </form>
          <p class="muted small">Already have an account? <a href="#/login">Log in</a></p>
        </div>
      </div>`);
    onSubmit(document.getElementById('register-form'), async (data) => {
      if (data.password !== data.password2) throw new Error('Passwords do not match.');
      await api('POST', '/auth/register', { username: data.username, password: data.password });
      await refreshMeta();
      confetti();
      toast(`Welcome, ${me().username}! You're on the board.`);
      location.hash = '#/welcome';
    });
  };

  views.account = async () => {
    if (!me()) { location.hash = '#/login'; return; }
    render(`
      <div class="narrow">
        <div class="card">
          <div class="profile-head">${avatar(me().username, 'lg')}<div><h2>${esc(me().username)}</h2>
            ${me().isAdmin ? '<span class="chip admin">admin</span>' : '<span class="chip">player</span>'}</div></div>
          <p class="small"><a href="#/player/${me().id}">View my stats →</a> · <a href="#/welcome">Pre-game questions →</a></p>
        </div>
        <div class="card">
          <h2>Change password</h2>
          <form id="pw-form">
            <div class="form-error alert error hidden"></div>
            <div class="field"><label for="cur">Current password</label><input id="cur" name="currentPassword" type="password" autocomplete="current-password" required></div>
            <div class="field"><label for="new">New password</label><input id="new" name="newPassword" type="password" autocomplete="new-password" minlength="6" required></div>
            <button type="submit">Update password</button>
          </form>
          <p class="muted tiny">This logs you out on your other devices.</p>
        </div>
      </div>`);
    const form = document.getElementById('pw-form');
    onSubmit(form, async (data) => {
      await api('POST', '/auth/password', data);
      form.reset();
      toast('Password updated.');
    });
  };

  views.player = async (id) => {
    const { standing: s, matches, adjustments, games } = await api('GET', `/players/${encodeURIComponent(id)}`);
    const topGamePts = Math.max(1, ...games.map((g) => g.points));
    const total = Math.max(1, s.played);
    const pct = (n) => Math.round((n / total) * 100);
    render(`
      <div class="page-head">
        <div class="profile-head">
          ${avatar(s.username, 'xl')}
          <div>
            <div class="eyebrow">${s.rank ? `Rank #${s.rank}` : 'Unranked'} ${movementHtml(s.movement)}</div>
            <h1>${esc(s.username)} ${streakHtml(s.winStreak)}</h1>
            <div class="row small muted">Form ${formHtml(s.form)}</div>
          </div>
        </div>
        <a class="btn secondary small" href="#/">← Leaderboard</a>
      </div>
      <div class="stats">
        <div class="stat"><div class="icon">${ICON.trophy}</div><div class="label">Points</div><div class="value">${s.points}</div></div>
        <div class="stat"><div class="icon">${ICON.dice}</div><div class="label">Played</div><div class="value">${s.played}</div></div>
        <div class="stat"><div class="label">🎯 Win rate</div><div class="value">${s.played ? Math.round(s.winRate * 100) + '%' : '–'}</div></div>
        <div class="stat"><div class="label">🥇 Wins</div><div class="value">${s.firsts}</div></div>
      </div>
      ${s.played ? `
      <div class="card">
        <h3>Finishing places</h3>
        <div class="distribution">
          <span class="d1" data-w="${pct(s.firsts)}"></span><span class="d2" data-w="${pct(s.seconds)}"></span>
          <span class="d3" data-w="${pct(s.thirds)}"></span><span class="d4" data-w="${pct(s.fourths)}"></span>
        </div>
        <div class="legend"><span><i class="d1"></i>1st ${s.firsts}</span><span><i class="d2"></i>2nd ${s.seconds}</span><span><i class="d3"></i>3rd ${s.thirds}</span><span><i class="d4"></i>4th ${s.fourths}</span>
          ${s.adjustmentPoints ? `<span>Adjustments ${signed(s.adjustmentPoints)} pts</span>` : ''}</div>
      </div>` : ''}
      ${games.length ? `
      <div class="card">
        <h3>By game</h3>
        <div class="table-wrap"><table class="plain">
          <thead><tr><th>Game</th><th class="num">Played</th><th class="num">Wins</th><th class="num">2nd</th><th class="num">Points</th></tr></thead>
          <tbody>${games.map((g) => `
            <tr><td><strong>${esc(g.name)}</strong> <span class="chip ${esc(g.kind)}">${esc(g.kind)}</span></td>
              <td class="num">${g.played}</td><td class="num">${g.wins}</td><td class="num">${g.seconds}</td>
              <td class="num"><div class="ptsbar"><span class="track"><span class="fill" data-w="${Math.round((g.points / topGamePts) * 100)}"></span></span><span class="val">${g.points}</span></div></td></tr>`).join('')}
          </tbody></table></div>
      </div>` : ''}
      <div class="grid-2">
        <section class="card">
          <h2>Matches</h2>
          ${matches.length ? `<div class="feed">${matches.map((m) => matchHtml(m)).join('')}</div>` : '<div class="empty-state"><div class="big">🎮</div><p>No matches yet.</p></div>'}
        </section>
        <aside class="card">
          <h2>Point adjustments</h2>
          ${adjustments.length
            ? `<table class="plain"><tbody>${adjustments.map((a) => `<tr><td class="num"><span class="pts-delta ${a.points > 0 ? 'pos' : 'neg'}">${signed(a.points)}</span></td><td>${esc(a.reason)}<div class="muted tiny">${fmtTime(a.createdAt)}</div></td></tr>`).join('')}</tbody></table>`
            : '<p class="muted small">None.</p>'}
        </aside>
      </div>`);
  };

  // ------------------------------------------------------------- feedback
  let questionsCache = null;
  async function loadQuestions() {
    questionsCache = await api('GET', '/feedback/questions');
    return questionsCache;
  }

  const NUMERIC_Q = new Set(['rating', 'likert', 'nps']);

  /** One question as HTML. Buttons carry data-q/data-v; text fields carry data-q. */
  function questionHtml(q, value, { num = null, scale5 = [] } = {}) {
    const label = `<div class="fb-label">${num ? `<span class="fb-num">${num}.</span>` : ''}<span>${esc(q.label)}</span></div>`;
    const pressed = (v) => (value !== undefined && value !== null && String(value) === String(v) ? 'true' : 'false');
    const btn = (v, text) => `<button type="button" data-q="${q.id}" data-v="${esc(v)}" aria-pressed="${pressed(v)}">${text}</button>`;
    let body;
    if (q.type === 'text') {
      body = q.short
        ? `<input type="text" maxlength="500" data-q="${q.id}" value="${esc(value ?? '')}" placeholder="Optional" aria-label="${esc(q.label)}">`
        : `<textarea maxlength="500" data-q="${q.id}" placeholder="Optional" aria-label="${esc(q.label)}">${esc(value ?? '')}</textarea>`;
    } else if (q.type === 'single') {
      body = `<div class="fb-options" role="group" aria-label="${esc(q.label)}">${q.options.map((o) => btn(o, esc(o))).join('')}</div>`;
    } else if (q.type === 'nps') {
      body = `<div class="fb-scale nps" role="group" aria-label="${esc(q.label)}">${Array.from({ length: 11 }, (_, i) => btn(i, i)).join('')}</div>
        <div class="fb-hint"><span>Not at all</span><span>Definitely</span></div>`;
    } else if (q.type === 'likert') {
      body = `<div class="fb-scale likert" role="group" aria-label="${esc(q.label)}">${scale5.map((l, i) => btn(i + 1, esc(l))).join('')}</div>`;
    } else {
      body = `<div class="fb-scale" role="group" aria-label="${esc(q.label)}">${[1, 2, 3, 4, 5].map((n) => btn(n, n)).join('')}</div>
        ${q.low || q.high ? `<div class="fb-hint"><span>${esc(q.low || '')}</span><span>${esc(q.high || '')}</span></div>` : ''}`;
    }
    return `<div class="fb-q" data-qid="${q.id}">${label}${body}</div>`;
  }

  /**
   * Delegated answer handling for everything rendered with questionHtml()
   * inside $root. Tapping a pressed button clears it. onChange(id, value).
   */
  function bindQuestions($root, questions, onChange) {
    const types = Object.fromEntries(questions.map((q) => [q.id, q.type]));
    $root.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-q]');
      if (!btn || !$root.contains(btn)) return;
      const was = btn.getAttribute('aria-pressed') === 'true';
      btn.closest('.fb-q').querySelectorAll('button[data-q]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      if (!was) btn.setAttribute('aria-pressed', 'true');
      const id = btn.dataset.q;
      onChange(id, was ? undefined : NUMERIC_Q.has(types[id]) ? Number(btn.dataset.v) : btn.dataset.v);
    });
    $root.addEventListener('input', (e) => {
      const el = e.target.closest('[data-q]');
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) onChange(el.dataset.q, el.value.trim() || undefined);
    });
  }

  const setAnswer = (obj, id, value) => { if (value === undefined) delete obj[id]; else obj[id] = value; };

  /**
   * "Ask the table": the quick check-in for every real player of one match.
   * Used right after an admin records a match and from the match list.
   */
  async function checkinPanel($el, matchId, { onDone, backHref } = {}) {
    const { match, feedback, questions } = await api('GET', `/admin/matches/${matchId}/feedback`);
    const players = match.seats.filter((s) => !s.isBot);
    const answers = Object.fromEntries(players.map((p) => [p.userId, { ...((feedback.find((f) => f.userId === p.userId) || {}).answers || {}) }]));
    let current = players.length ? players[0].userId : null;
    const answered = (uid) => Object.keys(answers[uid] || {}).length > 0;

    fill($el, `
      <div class="card" id="checkin">
        <div class="card-title"><div><div class="eyebrow">Ask the table</div>
          <h2>${esc(match.game.name)} <span class="chip ${esc(match.game.kind)}">${esc(match.game.kind)}</span> <span class="muted small">match #${match.id}</span></h2></div>
          ${backHref ? `<a class="btn secondary small" href="${backHref}">Back</a>` : ''}</div>
        ${players.length === 0 ? '<div class="empty-state"><div class="big">🤖</div><p>Only bots in this match, nobody to ask.</p></div>' : `
        <p class="fb-intro">Six quick questions per player, while it's fresh. Read the scale out once ("one is not fun, five is great"), then just ask the number. Everything is optional; tap an answer again to clear it.</p>
        <div class="fb-players" id="fb-players" role="tablist"></div>
        <div id="fb-questions"></div>
        <div class="fb-actions">
          <button type="button" class="secondary small" data-skip>Skip, do it later</button>
          <span class="spacer"></span>
          <button type="button" class="secondary" data-next>Next player →</button>
          <button type="button" data-save>Save feedback</button>
        </div>`}
      </div>`);
    if (players.length === 0) {
      $el.querySelector('.card').insertAdjacentHTML('beforeend', `<div class="fb-actions"><button type="button" class="secondary" data-skip>Continue</button></div>`);
      $el.querySelector('[data-skip]').addEventListener('click', () => onDone && onDone());
      return;
    }

    const $tabs = $el.querySelector('#fb-players');
    const $qs = $el.querySelector('#fb-questions');

    function drawTabs() {
      $tabs.innerHTML = players.map((p) => `
        <button type="button" role="tab" aria-selected="${p.userId === current}" class="${p.userId === current ? 'active' : ''} ${answered(p.userId) ? 'done' : ''}" data-player="${p.userId}">
          ${avatar(p.username)}<span>${esc(p.username)}</span><span class="fb-place">${PLACE_LABEL[p.place]}</span></button>`).join('');
      applyDynamic($tabs);
    }
    function drawQuestions() {
      const a = answers[current];
      $qs.innerHTML = questions.map((q) => questionHtml(q, a[q.id])).join('');
      $el.querySelector('[data-next]').classList.toggle('hidden', players.length < 2);
    }
    drawTabs();
    drawQuestions();

    $tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-player]');
      if (!b) return;
      current = Number(b.dataset.player);
      drawTabs();
      drawQuestions();
    });
    bindQuestions($qs, questions, (id, value) => { setAnswer(answers[current], id, value); drawTabs(); });

    $el.querySelector('[data-next]').addEventListener('click', () => {
      const i = players.findIndex((p) => p.userId === current);
      current = players[(i + 1) % players.length].userId;
      drawTabs();
      drawQuestions();
      $qs.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    });
    $el.querySelector('[data-skip]').addEventListener('click', () => onDone && onDone());
    $el.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await api('PUT', `/admin/matches/${match.id}/feedback`, { players: players.map((p) => ({ userId: p.userId, answers: answers[p.userId] })) });
        const n = players.filter((p) => answered(p.userId)).length;
        toast(n ? `Feedback saved for ${n} player${n === 1 ? '' : 's'}.` : 'No answers given, nothing saved.');
        if (onDone) onDone();
      } catch (err) {
        toast(err.message, 'error');
      } finally { btn.disabled = false; }
    });
  }

  /** Pre-game questions, shown once right after sign-up. Every answer is optional; Skip is always there. */
  views.welcome = async () => {
    if (!me()) { location.hash = '#/login'; return; }
    const [q, { response }] = await Promise.all([loadQuestions(), api('GET', '/feedback/pregame/mine')]);
    const pre = q.pregame;
    const answers = { ...((response && response.answers) || {}) };
    render(`
      <div class="narrow">
        <div class="page-head"><div><div class="eyebrow">Welcome, ${esc(me().username)}</div><h1>${esc(pre.title)}</h1></div></div>
        <p class="lead">${esc(pre.intro)}${response ? ' You answered before; saving again replaces it.' : ''}</p>
        <div class="card">
          <div id="fb-questions">${pre.questions.map((qq, i) => questionHtml(qq, answers[qq.id], { num: i + 1, scale5: q.scale5 })).join('')}</div>
          <div class="form-error alert error hidden" id="fb-error"></div>
          <div class="fb-actions">
            <button type="button" class="secondary" data-skip>Skip for now</button>
            <span class="spacer"></span>
            <button type="button" data-save>Save and go to the board</button>
          </div>
        </div>
      </div>`);
    bindQuestions(document.getElementById('fb-questions'), pre.questions, (id, value) => setAnswer(answers, id, value));
    $app.querySelector('[data-skip]').addEventListener('click', () => { location.hash = '#/'; });
    $app.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        if (Object.keys(answers).length) await api('PUT', '/feedback/pregame', { answers });
        toast(Object.keys(answers).length ? 'Thanks! Have a great game night.' : 'No answers given, nothing saved.');
        location.hash = '#/';
      } catch (err) {
        const box = document.getElementById('fb-error');
        box.textContent = err.message;
        box.classList.remove('hidden');
        btn.disabled = false;
      }
    });
  };

  /** End-of-night questionnaire, one section per step. */
  views.feedback = async () => {
    if (!me()) { location.hash = '#/login'; return; }
    const [q, { response }] = await Promise.all([loadQuestions(), api('GET', '/feedback/mine')]);
    if (!q.open) {
      render(`<div class="narrow"><div class="card empty-state"><div class="big">💬</div><h3>Feedback is closed</h3>
        <p>The organisers open it at the end of the evening.${response ? ' Your earlier answers are saved.' : ''}</p><a class="btn" href="#/">Back to the leaderboard</a></div></div>`);
      return;
    }
    const KEY = `gn-feedback-${me().id}`;
    let answers = {};
    if (response && response.answers) answers = { ...response.answers };
    else { try { answers = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { answers = {}; } }
    const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(answers)); } catch { /* ignore */ } };
    const visible = () => q.sections.filter((s) => !s.showIf || Object.entries(s.showIf).every(([id, allowed]) => allowed.includes(answers[id])));
    let step = 0;

    function draw() {
      const secs = visible();
      step = Math.max(0, Math.min(step, secs.length - 1));
      const sec = secs[step];
      const offset = secs.slice(0, step).reduce((n, s) => n + s.questions.length, 0);
      const last = step === secs.length - 1;
      render(`
        <div class="narrow">
          <div class="page-head"><div><div class="eyebrow">${esc(q.title)}</div><h1>${esc(sec.title)}</h1></div></div>
          ${step === 0 ? `<p class="lead">${esc(q.intro)}${response ? ' You already sent answers; saving again replaces them.' : ''}</p>` : ''}
          <div class="card">
            <div class="fb-progress"><span>${step + 1} of ${secs.length}</span><span class="track"><span class="fill" data-w="${Math.round(((step + 1) / secs.length) * 100)}"></span></span></div>
            ${sec.note ? `<p class="muted small">${esc(sec.note)}</p>` : ''}
            <div id="fb-questions">${sec.questions.map((qq, i) => questionHtml(qq, answers[qq.id], { num: offset + i + 1, scale5: q.scale5 })).join('')}</div>
            <div class="form-error alert error hidden" id="fb-error"></div>
            <div class="fb-actions">
              ${step > 0 ? '<button type="button" class="secondary" data-prev>← Back</button>' : '<a class="btn secondary" href="#/">Cancel</a>'}
              <span class="spacer"></span>
              ${last ? '<button type="button" data-submit>Send feedback</button>' : '<button type="button" data-next>Next →</button>'}
            </div>
          </div>
        </div>`);
      const $qs = document.getElementById('fb-questions');
      bindQuestions($qs, sec.questions, (id, value) => { setAnswer(answers, id, value); remember(); });
      $app.querySelector('[data-prev]')?.addEventListener('click', () => { step--; draw(); });
      $app.querySelector('[data-next]')?.addEventListener('click', () => {
        if (step === 0 && !answers.played) { showError('Tell us which versions you played first.'); return; }
        step++; draw();
      });
      $app.querySelector('[data-submit]')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          const { response: saved } = await api('PUT', '/feedback', { answers });
          try { localStorage.removeItem(KEY); } catch { /* ignore */ }
          confetti({ count: 80, duration: 1800 });
          render(`<div class="narrow"><div class="card fb-done"><div class="big">🙏</div><h2>${saved.updated ? 'Updated. Thank you!' : 'Thank you!'}</h2>
            <p class="muted">Your answers are with the organisers. You can come back and change them while feedback is open.</p>
            <div class="fb-actions"><span class="spacer"></span><a class="btn" href="#/">Back to the leaderboard</a><span class="spacer"></span></div></div></div>`);
        } catch (err) {
          showError(err.message);
          btn.disabled = false;
        }
      });
      function showError(msg) {
        const box = document.getElementById('fb-error');
        box.textContent = msg;
        box.classList.remove('hidden');
      }
    }
    draw();
  };

  // ---------------------------------------------------------------- admin
  const ADMIN_TABS = [
    ['record', 'Record match', 'plus'],
    ['matches', 'Matches', 'list'],
    ['feedback', 'Feedback', 'star'],
    ['points', 'Points', 'adjust'],
    ['players', 'Players', 'users'],
    ['games', 'Games', 'dice'],
    ['settings', 'Settings', 'gear'],
  ];

  views.admin = async (tab = 'record', arg) => {
    if (!me()) { location.hash = '#/login'; return; }
    if (!isAdmin()) { render('<div class="card empty-state"><div class="big">🔒</div><h3>Admins only</h3></div>'); return; }
    if (!ADMIN_TABS.some(([k]) => k === tab)) tab = 'record';
    render(`
      <div class="page-head"><div><div class="eyebrow">Organizer tools</div><h1>Admin</h1></div>
        <a class="btn secondary small" href="#/tv">${ICON.tv} Open TV mode</a></div>
      <nav class="tabs">${ADMIN_TABS.map(([k, label, icon]) => `<a href="#/admin/${k}" class="${k === tab ? 'active' : ''}">${ICON[icon]}${label}</a>`).join('')}</nav>
      <div id="admin-body"><div class="skeleton"></div><div class="skeleton"></div></div>`);
    await adminViews[tab](document.getElementById('admin-body'), arg);
  };

  const adminViews = {};
  const fill = ($el, html) => { $el.innerHTML = html; applyDynamic($el); };
  function bindCopy($el) {
    $el.querySelectorAll('[data-copy-link]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await copyText(joinUrl());
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy link'; }, 1800);
      }));
  }

  // ---- Record / edit match
  adminViews.record = async ($el, editId) => {
    const [{ users }, { games }, { stats }] = await Promise.all([api('GET', '/admin/users'), api('GET', '/admin/games'), api('GET', '/leaderboard')]);
    let editing = null;
    if (editId) {
      const { matches } = await api('GET', '/admin/matches?limit=1000');
      editing = matches.find((m) => String(m.id) === String(editId)) || null;
    }
    const activeUsers = users.filter((u) => u.isActive || (editing && editing.seats.some((s) => s.userId === u.id)));
    const activeGames = games.filter((g) => g.isActive || (editing && editing.game.id === g.id));

    const players = users.filter((u) => u.isActive && !u.isAdmin).length;
    const checklist = editing || stats.matches > 0 ? '' : `
      <div class="card checklist" id="setup-checklist">
        <div class="card-title"><h2>Get ready for tonight</h2><span class="chip">${[activeGames.length > 0, players > 0].filter(Boolean).length + 1}/4</span></div>
        <ol class="steps">
          <li class="done"><span class="step-dot">✓</span><div><strong>Admin account</strong><div class="muted small">You're in.</div></div></li>
          <li class="${activeGames.length ? 'done' : ''}"><span class="step-dot">${activeGames.length ? '✓' : '2'}</span><div><strong>Add tonight's games</strong>
            <div class="muted small">${activeGames.length ? `${activeGames.length} game${activeGames.length === 1 ? '' : 's'} ready.` : 'Physical or digital.'} <a href="#/admin/games">Manage games</a></div></div></li>
          <li class="${players ? 'done' : ''}"><span class="step-dot">${players ? '✓' : '3'}</span><div><strong>Get players registered</strong>
            <div class="muted small">${players ? `${players} player${players === 1 ? '' : 's'} joined.` : 'Share the link below.'}</div>
            <div class="row copy-row"><code>${esc(joinUrl())}</code><button type="button" class="small secondary" data-copy-link>Copy link</button></div></div></li>
          <li><span class="step-dot">4</span><div><strong>Record the first match</strong><div class="muted small">Use the form below when a game ends.</div></div></li>
        </ol>
      </div>`;

    if (activeGames.length === 0) {
      fill($el, `${checklist}<div class="card empty-state"><div class="big">🎲</div><h3>No games yet</h3><p>Add the games you'll play tonight first.</p><a class="btn" href="#/admin/games">${ICON.plus} Add games</a></div>`);
      bindCopy($el);
      return;
    }

    const rules = state.meta.rules;
    const points = rules.pointsByPlace;
    const seatCount = rules.seatsPerMatch;
    const userOptions = (selected) =>
      '<option value="">🤖 Bot / empty</option>' +
      activeUsers.map((u) => `<option value="${u.id}" ${String(selected) === String(u.id) ? 'selected' : ''}>${esc(u.username)}</option>`).join('');

    const seatRows = Array.from({ length: seatCount }, (_, i) => {
      const place = i + 1;
      const current = editing ? editing.seats.find((s) => s.place === place) : null;
      return `
        <div class="seat-row" data-place="${place}">
          <span class="place-label"><span class="pchip">${MEDAL[place] || '🏳️'}</span><span class="ptext">${PLACE_LABEL[place]}</span></span>
          <select name="seat-${place}" aria-label="${PLACE_LABEL[place]} place">${userOptions(current && current.userId)}</select>
          <span class="seat-points">${ptsLabel(points[place] || 0)}</span>
        </div>`;
    }).join('');

    fill($el, `${checklist}
      <div class="grid-2">
        <form class="card" id="match-form">
          <div class="card-title"><h2>${editing ? `Edit match #${editing.id}` : 'Record a match'}</h2>
            ${editing ? '<a class="btn secondary small" href="#/admin/matches">Cancel</a>' : ''}</div>
          <div class="form-error alert error hidden"></div>
          <div class="inline-fields">
            <div class="field"><label for="gameId">Game</label>
              <select id="gameId" name="gameId" required>
                ${editing ? '' : '<option value="">Choose a game…</option>'}
                ${activeGames.map((g) => `<option value="${g.id}" ${editing && editing.game.id === g.id ? 'selected' : ''}>${esc(g.name)} · ${g.kind}</option>`).join('')}
              </select></div>
            <div class="field"><label for="playedAt">Played at</label>
              <input id="playedAt" name="playedAt" type="datetime-local" value="${toLocalInput(editing && editing.playedAt)}"></div>
          </div>
          <label>Final placements</label>
          <div class="seat-grid">${seatRows}</div>
          <div id="seat-warning"></div>
          <div class="field"><label for="notes">Notes <span class="muted">(optional)</span></label>
            <textarea id="notes" name="notes" maxlength="500" placeholder="e.g. Table 2, tie-break by coin flip">${esc(editing ? editing.notes : '')}</textarea></div>
          <button type="submit">${editing ? 'Save changes' : 'Save result'}</button>
        </form>
        <aside class="card">
          <h3>How scoring works</h3>
          <div class="howto">
            <div class="howto-item"><span class="ico">🪑</span><p>Every match has <strong>${seatCount} seats</strong>. Pick who finished in each place.</p></div>
            <div class="howto-item"><span class="ico">🤖</span><p>Empty seats are <strong>bots</strong>. They take places but <strong>never score</strong>. If a bot wins, the best person is 2nd and gets 1 point.</p></div>
            <div class="howto-item"><span class="ico">🎲</span><p><strong>Physical games</strong> need at least <strong>${rules.minHumansPhysical} real people</strong>. Empty seats go last. A 2-person table game doesn't score.</p></div>
            <div class="howto-item"><span class="ico">📱</span><p><strong>Online games</strong> need at least <strong>${rules.minHumansDigital} real people</strong>. One person against bots doesn't score.</p></div>
            <div class="howto-item"><span class="ico">✏️</span><p>Made a mistake? Edit or void it under <a href="#/admin/matches">Matches</a>. The board updates instantly.</p></div>
          </div>
        </aside>
      </div>`);

    bindCopy($el);
    const form = document.getElementById('match-form');
    const warning = document.getElementById('seat-warning');
    const currentGame = () => activeGames.find((g) => String(g.id) === form.elements.gameId.value);

    function readSeats() {
      return Array.from({ length: seatCount }, (_, i) => {
        const v = form.elements[`seat-${i + 1}`].value;
        return { place: i + 1, userId: v ? Number(v) : null };
      });
    }

    function updatePreview() {
      const seats = readSeats();
      const chosen = seats.filter((s) => s.userId);
      const dupes = chosen.filter((s, i) => chosen.findIndex((o) => o.userId === s.userId) !== i);
      const game = currentGame();
      const physical = game && game.kind === 'physical';
      form.querySelectorAll('.seat-row').forEach((row) => {
        const place = Number(row.dataset.place);
        const seat = seats[place - 1];
        row.classList.toggle('is-bot', !seat.userId);
        const ptsEl = row.querySelector('.seat-points');
        const p = seat.userId ? points[place] || 0 : 0;
        ptsEl.textContent = seat.userId ? (p ? `+${ptsLabel(p)}` : '0 pts') : physical ? 'empty' : 'bot';
        ptsEl.classList.toggle('scoring', p > 0);
      });
      const minHumans = physical ? rules.minHumansPhysical : rules.minHumansDigital;
      const lastHuman = Math.max(0, ...chosen.map((s) => s.place));
      const problems = [];
      let note = '';
      if (chosen.length === 0) problems.push('Pick at least one player.');
      if (dupes.length) problems.push('The same player is in more than one seat.');
      if (physical && chosen.length > 0 && chosen.length < minHumans) {
        problems.push(`Physical games need at least ${minHumans} real players to count.`);
      } else if (!physical && game && chosen.length > 0 && chosen.length < minHumans) {
        problems.push(`Online games need at least ${minHumans} real players to count.`);
      } else if (physical && seats.some((s) => !s.userId && s.place < lastHuman)) {
        problems.push('In a physical game, the empty seats must be the last places.');
      } else if (chosen.length > 0 && chosen.length < seatCount) {
        note = physical
          ? `${seatCount - chosen.length} empty seat(s) at the end. Fine for a ${chosen.length}-player table game.`
          : `${seatCount - chosen.length} bot seat(s). Bots get no points, but their places still count.`;
      }
      warning.innerHTML = problems.length
        ? `<div class="alert warn small">${problems.map(esc).join('<br>')}</div>`
        : note ? `<div class="alert ok small">${esc(note)}</div>` : '';
    }

    form.addEventListener('change', updatePreview);
    updatePreview();

    onSubmit(form, async (data) => {
      const body = {
        gameId: Number(data.gameId),
        seats: readSeats(),
        notes: data.notes,
        playedAt: data.playedAt ? new Date(data.playedAt).toISOString() : undefined,
      };
      if (!body.gameId) throw new Error('Pick a game.');
      if (editing) {
        await api('PUT', `/admin/matches/${editing.id}`, body);
        toast('Match updated. Leaderboard recalculated.');
        location.hash = '#/admin/matches';
      } else {
        const { match } = await api('POST', '/admin/matches', body);
        const winners = match.seats.filter((s) => s.points > 0).map((s) => `${s.username} +${s.points}`);
        confetti({ count: 100, duration: 2000 });
        toast(`Saved! ${winners.length ? winners.join(', ') : 'No points awarded.'}`, 'ok', {
          action: {
            label: 'Undo',
            onClick: async () => {
              await api('POST', `/admin/matches/${match.id}/void`, { reason: 'Undone right after recording' });
              toast('Result undone.');
            },
          },
        });
        document.getElementById('setup-checklist')?.remove();
        // Keep the game, clear the players, ready for the next table.
        for (let i = 1; i <= seatCount; i++) form.elements[`seat-${i}`].value = '';
        form.elements.notes.value = '';
        form.elements.playedAt.value = toLocalInput();
        updatePreview();
        // Now ask the players at the table for quick feedback on that match.
        const panel = document.createElement('div');
        form.parentNode.insertBefore(panel, form);
        form.classList.add('hidden');
        const back = () => { panel.remove(); form.classList.remove('hidden'); form.elements.gameId.focus(); };
        try {
          await checkinPanel(panel, match.id, { onDone: back });
          panel.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
        } catch (err) { toast(err.message, 'error'); back(); }
      }
    });
  };

  // ---- Match history
  adminViews.matches = async ($el) => {
    const { matches } = await api('GET', '/admin/matches');
    if (matches.length === 0) {
      fill($el, `<div class="card empty-state"><div class="big">🃏</div><h3>No matches yet</h3><a class="btn" href="#/admin/record">${ICON.plus} Record the first one</a></div>`);
      return;
    }
    const seatText = (m) => m.seats.map((s) => `<div class="small"><span class="muted">${s.place}.</span> ${s.isBot ? '🤖 <span class="muted">Bot</span>' : esc(s.username)}${s.points ? ` <span class="chip good">+${s.points}</span>` : ''}</div>`).join('');
    fill($el, `
      <div class="card"><div class="table-wrap"><table class="plain">
        <thead><tr><th>#</th><th>When</th><th>Game</th><th>Placements</th><th>By</th><th></th></tr></thead>
        <tbody>${matches.map((m) => `
          <tr class="${m.voided ? 'voided' : ''}">
            <td class="muted">${m.id}</td>
            <td class="small">${fmtTime(m.playedAt)}</td>
            <td><strong>${esc(m.game.name)}</strong> <span class="chip ${esc(m.game.kind)}">${esc(m.game.kind)}</span>${m.voided ? ` <span class="chip voided" title="${esc(m.voidReason)}">voided</span>` : ''}
              ${m.notes ? `<div class="muted tiny">${esc(m.notes)}</div>` : ''}</td>
            <td>${seatText(m)}</td>
            <td class="small muted">${m.source === 'integration' ? 'game API' : esc(m.createdBy || 'admin')}${m.updatedAt ? '<br>edited' : ''}</td>
            <td><div class="actions">
              <a class="btn small ${m.feedbackCount ? 'secondary' : 'yellow'}" href="#/admin/feedback/${m.id}" title="Quick check-in with the players">${m.feedbackCount ? `Feedback ✓ ${m.feedbackCount}` : 'Ask feedback'}</a>
              ${m.voided
                ? `<button class="small secondary" data-restore="${m.id}">Restore</button>`
                : `<a class="btn small secondary" href="#/admin/record/${m.id}">Edit</a><button class="small danger" data-void="${m.id}">Void</button>`}
            </div></td>
          </tr>`).join('')}
        </tbody></table></div></div>`);

    $el.querySelector('.card').addEventListener('click', async (e) => {
      const voidBtn = e.target.closest('[data-void]');
      const restoreBtn = e.target.closest('[data-restore]');
      try {
        if (voidBtn) {
          const reason = prompt('Void this match? Its points will be removed.\nReason (optional):', '');
          if (reason === null) return;
          await api('POST', `/admin/matches/${voidBtn.dataset.void}/void`, { reason });
          toast('Match voided.');
          adminViews.matches($el);
        } else if (restoreBtn) {
          await api('POST', `/admin/matches/${restoreBtn.dataset.restore}/restore`);
          toast('Match restored.');
          adminViews.matches($el);
        }
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // ---- Feedback: check-in for one match, or the results dashboard
  const pct = (n) => (n === null || n === undefined ? '–' : `${n}%`);
  const avg = (n, of = 5) => (n === null || n === undefined ? '–' : `${n}<small>/${of}</small>`);

  function distributionHtml(d) {
    const max = Math.max(1, ...d.buckets.map((b) => b.count));
    return `
      <div class="fb-qcard">
        <h4><span>${esc(d.label)}</span>${d.average !== null ? `<span class="avg">${d.average} avg · ${d.answered}</span>` : `<span class="avg">${d.answered} answer${d.answered === 1 ? '' : 's'}</span>`}</h4>
        ${d.answered ? `<div class="fb-dist">${d.buckets.map((b) => `
          <div class="fb-bar"><span class="lbl" title="${esc(b.label)}">${esc(b.label)}</span><span class="track"><span class="fill" data-w="${Math.round((b.count / max) * 100)}"></span></span><span class="cnt">${b.count}</span></div>`).join('')}</div>`
          : '<p class="muted tiny">No answers yet.</p>'}
      </div>`;
  }

  function groupTable(rows, { kindColumn = false } = {}) {
    if (!rows.length) return '<p class="muted small">No check-ins yet.</p>';
    return `<div class="table-wrap"><table class="plain">
      <thead><tr><th>${kindColumn ? 'Game' : 'Version'}</th><th class="num">Asked</th><th class="num">Fun</th><th class="num">Knew what to do</th><th class="num">Too long</th><th class="num">Had a problem</th><th class="num">Again tonight</th></tr></thead>
      <tbody>${rows.map((g) => `<tr>
        <td><strong>${esc(g.label)}</strong>${kindColumn ? ` <span class="chip ${esc(g.kind)}">${esc(g.kind)}</span>` : ''}</td>
        <td class="num">${g.count}</td><td class="num">${g.fun ?? '–'}</td><td class="num">${g.clear ?? '–'}</td>
        <td class="num">${pct(g.tooLong)}</td><td class="num">${pct(g.problems)}</td><td class="num">${pct(g.again)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }

  function quotesHtml(groups, withGame) {
    if (!groups.length) return '<p class="muted small">Nothing written yet.</p>';
    return groups.map((g) => `
      <div class="fb-qcard"><h4><span>${esc(g.label)}</span><span class="avg">${g.items.length}</span></h4>
        <ul class="fb-quotes">${g.items.map((it) => `<li>${esc(it.text)}<span class="by">${esc(it.username)}${withGame && it.game ? ` · ${esc(it.game)} (${esc(it.kind)})` : ''}</span></li>`).join('')}</ul>
      </div>`).join('');
  }

  adminViews.feedback = async ($el, matchId) => {
    if (matchId) {
      await checkinPanel($el, matchId, { backHref: '#/admin/matches', onDone: () => { location.hash = '#/admin/matches'; } });
      return;
    }
    const { summary: s, open, questions } = await api('GET', '/admin/feedback');
    const byId = Object.fromEntries(s.questionnaire.map((d) => [d.id, d]));
    const sectionBlocks = questions.sections.map((sec, i) => {
      const dists = sec.questions.map((q) => byId[q.id]).filter(Boolean);
      const answered = Math.max(0, ...dists.map((d) => d.answered));
      return `<details class="fb-section" ${i === 0 ? 'open' : ''}><summary><span>${esc(sec.title)}</span><span class="muted small">${answered} answer${answered === 1 ? '' : 's'}</span></summary>${dists.map(distributionHtml).join('')}</details>`;
    }).join('');
    const h = s.headline;
    const stat = (label, value, icon = '') => `<div class="stat fb-stat">${icon ? `<div class="icon">${icon}</div>` : ''}<div class="label">${label}</div><div class="value">${value}</div></div>`;
    fill($el, `
      <div class="stats fb-stats">
        ${stat('Check-ins', s.counts.checkins, ICON.list)}
        ${stat('Fun (table)', avg(h.fun))}
        ${stat('Knew what to do', avg(h.clear))}
        ${stat('Again tonight', pct(h.againTonight))}
        ${stat('Had a problem', pct(h.problems))}
        ${stat('Pre-game answers', s.counts.pregame, ICON.users)}
        ${stat('Questionnaires', s.counts.responses, ICON.star)}
        ${stat('Recommend (NPS)', h.nps === null ? '–' : h.nps)}
        ${stat('Would play again', pct(h.playAgain))}
      </div>
      <div class="card">
        <div class="card-title"><h2>Table versus phone</h2><span class="muted small">from the quick check-ins${s.counts.checkinsVoided ? ` · ${s.counts.checkinsVoided} on voided matches excluded` : ''}</span></div>
        ${groupTable(s.byKind)}
        <div class="spacer-18"></div>
        <h3>By game</h3>
        ${groupTable(s.byGame, { kindColumn: true })}
      </div>
      <div class="grid-2">
        <div class="stack">
          <section class="card"><h2>Before the game</h2>
            ${s.counts.pregame ? s.pregame.map(distributionHtml).join('') : '<p class="muted small">No answers yet. New players get these questions right after they sign up.</p>'}
          </section>
          <section class="card"><h2>Quick check-in answers</h2>${s.quick.map(distributionHtml).join('')}</section>
          <section class="card"><h2>Questionnaire answers</h2>
            ${s.counts.responses ? sectionBlocks : '<p class="muted small">No questionnaires yet. Open feedback below and ask players to tap "Give feedback" on their phone.</p>'}
          </section>
        </div>
        <aside class="stack">
          <div class="card">
            <div class="card-title"><h2>Player questionnaire</h2>${open ? '<span class="chip good">Open</span>' : '<span class="chip">Closed</span>'}</div>
            <p class="small">${open ? 'Players see a "Give feedback" button on the leaderboard and can fill in the longer questionnaire on their phone.' : 'Open it at the end of the evening so players can fill in the longer questionnaire on their phone.'}</p>
            <button type="button" class="${open ? 'danger' : ''}" data-toggle-fb="${!open}">${open ? 'Close feedback' : 'Open feedback'}</button>
          </div>
          <div class="card">
            <h2>What people said</h2>
            <h3 class="small muted">At the table</h3>
            ${quotesHtml(s.quickText, true)}
            <div class="spacer-18"></div>
            <h3 class="small muted">In the questionnaire</h3>
            ${quotesHtml(s.questionnaireText, false)}
            <div class="spacer-18"></div>
            <h3 class="small muted">Before the game</h3>
            ${quotesHtml(s.pregameText, false)}
          </div>
          <div class="card">
            <h2>Export</h2>
            <p class="small muted">One row per player per match, and one row per questionnaire.</p>
            <div class="row"><a class="btn secondary small" href="/api/admin/feedback/checkins.csv">Check-ins CSV</a><a class="btn secondary small" href="/api/admin/feedback/responses.csv">Questionnaires CSV</a><a class="btn secondary small" href="/api/admin/feedback/pregame.csv">Pre-game CSV</a></div>
          </div>
          <div class="card">
            <h2>Next test evening</h2>
            <p class="small muted">Download the exports first. This deletes every check-in and questionnaire.</p>
            <button type="button" class="danger small" data-reset-fb>Reset all feedback</button>
          </div>
        </aside>
      </div>`);
    $el.querySelector('[data-toggle-fb]').addEventListener('click', async (e) => {
      try {
        await api('PATCH', '/admin/settings', { feedbackOpen: e.currentTarget.dataset.toggleFb === 'true' });
        await refreshMeta();
        toast('Saved.');
        adminViews.feedback($el);
      } catch (err) { toast(err.message, 'error'); }
    });
    $el.querySelector('[data-reset-fb]').addEventListener('click', async () => {
      if (!confirm('Delete ALL feedback (check-ins and questionnaires)? Export first if you want to keep it.')) return;
      try {
        const { deleted } = await api('DELETE', '/admin/feedback');
        toast(`Deleted ${deleted.checkins} check-ins and ${deleted.responses} questionnaires.`);
        adminViews.feedback($el);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // ---- Point adjustments
  adminViews.points = async ($el) => {
    const [{ users }, { adjustments }, { leaderboard }] = await Promise.all([
      api('GET', '/admin/users'), api('GET', '/admin/adjustments'), api('GET', '/leaderboard'),
    ]);
    const active = users.filter((u) => u.isActive);
    const totals = Object.fromEntries(leaderboard.map((r) => [r.userId, r.points]));
    fill($el, `
      <div class="grid-2">
        <section class="card">
          <h2>Adjustment history</h2>
          ${adjustments.length ? `<div class="table-wrap"><table class="plain">
            <thead><tr><th>Player</th><th class="num">Pts</th><th>Reason</th><th></th></tr></thead>
            <tbody>${adjustments.map((a) => `
              <tr class="${a.voided ? 'voided' : ''}">
                <td><div class="who">${avatar(a.username)}<span class="name">${esc(a.username)}</span></div></td>
                <td class="num"><span class="pts-delta ${a.points > 0 ? 'pos' : 'neg'}">${signed(a.points)}</span></td>
                <td>${esc(a.reason)}<div class="muted tiny">${fmtTime(a.createdAt)} · ${esc(a.createdBy || '')}</div></td>
                <td><div class="actions">${a.voided
                  ? `<button class="small secondary" data-restore="${a.id}">Restore</button>`
                  : `<button class="small danger" data-void="${a.id}">Undo</button>`}</div></td>
              </tr>`).join('')}</tbody></table></div>` : '<div class="empty-state"><div class="big">⚖️</div><p>No manual adjustments yet.</p></div>'}
        </section>
        <form class="card" id="adj-form">
          <h2>Add or remove points</h2>
          <p class="muted small">For bonuses, penalties, corrections, or games you don't record seat by seat.</p>
          <div class="form-error alert error hidden"></div>
          <div class="field"><label for="userId">Player</label>
            <select id="userId" name="userId" required><option value="">Choose a player…</option>
              ${active.map((u) => `<option value="${u.id}">${esc(u.username)} (${totals[u.id] ?? 0} pts)</option>`).join('')}
            </select></div>
          <div class="field"><label for="points">Points</label>
            <input id="points" name="points" type="number" step="1" min="-1000" max="1000" required placeholder="e.g. 2 or -1">
            <div class="quick-points">
              ${[2, 1, -1, -2].map((n) => `<button type="button" class="small secondary" data-quick="${n}">${signed(n)}</button>`).join('')}
            </div></div>
          <div class="field"><label for="reason">Reason</label>
            <input id="reason" name="reason" maxlength="200" required placeholder="e.g. Won Jenga (table 3)"></div>
          <button type="submit" class="btn-full">Save adjustment</button>
        </form>
      </div>`);

    const form = document.getElementById('adj-form');
    form.addEventListener('click', (e) => {
      const q = e.target.closest('[data-quick]');
      if (q) form.elements.points.value = q.dataset.quick;
    });
    onSubmit(form, async (data) => {
      const { adjustment } = await api('POST', '/admin/adjustments', {
        userId: Number(data.userId), points: Number(data.points), reason: data.reason,
      });
      toast(`${signed(adjustment.points)} for ${adjustment.username}.`);
      adminViews.points($el);
    });
    $el.querySelector('section').addEventListener('click', async (e) => {
      const v = e.target.closest('[data-void]');
      const r = e.target.closest('[data-restore]');
      try {
        if (v) {
          if (!confirm('Undo this adjustment?')) return;
          await api('POST', `/admin/adjustments/${v.dataset.void}/void`);
          toast('Adjustment undone.');
          adminViews.points($el);
        } else if (r) {
          await api('POST', `/admin/adjustments/${r.dataset.restore}/restore`);
          toast('Adjustment restored.');
          adminViews.points($el);
        }
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // ---- Players
  adminViews.players = async ($el) => {
    const { users } = await api('GET', '/admin/users');
    const myId = me().id;
    fill($el, `
      <div class="grid-2">
        <section class="card">
          <div class="card-title"><h2>Players</h2><span class="chip">${users.length}</span></div>
          <div class="table-wrap"><table class="plain">
            <thead><tr><th>Name</th><th>Role</th><th></th></tr></thead>
            <tbody>${users.map((u) => `
              <tr class="${u.isActive ? '' : 'voided'}">
                <td><div class="who">${avatar(u.username)}<div><a class="name" href="#/player/${u.id}">${esc(u.username)}</a><div class="muted tiny">joined ${fmtTime(u.createdAt)}</div></div></div></td>
                <td>${u.isAdmin ? '<span class="chip admin">admin</span>' : '<span class="chip">player</span>'}${u.isActive ? '' : ' <span class="chip voided">inactive</span>'}</td>
                <td><div class="actions">
                  <button class="small secondary" data-act="rename" data-id="${u.id}" data-name="${esc(u.username)}">Rename</button>
                  <button class="small secondary" data-act="password" data-id="${u.id}" data-name="${esc(u.username)}">Reset password</button>
                  ${u.id === myId ? '' : `
                    <button class="small secondary" data-act="admin" data-id="${u.id}" data-value="${!u.isAdmin}">${u.isAdmin ? 'Remove admin' : 'Make admin'}</button>
                    <button class="small ${u.isActive ? 'danger' : 'secondary'}" data-act="active" data-id="${u.id}" data-value="${!u.isActive}">${u.isActive ? 'Deactivate' : 'Reactivate'}</button>`}
                </div></td>
              </tr>`).join('')}</tbody>
          </table></div>
        </section>
        <form class="card" id="new-user-form">
          <h2>Add a player</h2>
          <p class="muted small">For people who can't register themselves. Tell them their password.</p>
          <div class="form-error alert error hidden"></div>
          <div class="field"><label for="nu-name">Name</label><input id="nu-name" name="username" required minlength="3" maxlength="24"></div>
          <div class="field"><label for="nu-pw">Password</label><input id="nu-pw" name="password" required minlength="6"></div>
          <div class="field"><label class="check-label"><input type="checkbox" name="isAdmin" value="1"> Make admin</label></div>
          <button type="submit" class="btn-full">Create account</button>
        </form>
      </div>`);

    onSubmit(document.getElementById('new-user-form'), async (data) => {
      await api('POST', '/admin/users', { username: data.username, password: data.password, isAdmin: data.isAdmin === '1' });
      toast(`Created ${data.username}.`);
      adminViews.players($el);
    });

    $el.querySelector('section').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      try {
        let body;
        if (btn.dataset.act === 'rename') {
          const name = prompt(`New name for ${btn.dataset.name}:`, btn.dataset.name);
          if (!name || name === btn.dataset.name) return;
          body = { username: name };
        } else if (btn.dataset.act === 'password') {
          const pw = prompt(`New password for ${btn.dataset.name} (min 6 characters).\nThey will be logged out everywhere.`);
          if (!pw) return;
          body = { password: pw };
        } else if (btn.dataset.act === 'admin') {
          body = { isAdmin: btn.dataset.value === 'true' };
        } else if (btn.dataset.act === 'active') {
          const value = btn.dataset.value === 'true';
          if (!value && !confirm('Deactivate this player? They will be logged out and hidden from the leaderboard. Their results are kept.')) return;
          body = { isActive: value };
        }
        await api('PATCH', `/admin/users/${id}`, body);
        toast('Saved.');
        await refreshMeta();
        adminViews.players($el);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // ---- Games
  adminViews.games = async ($el) => {
    const { games } = await api('GET', '/admin/games');
    fill($el, `
      <div class="grid-2">
        <section class="card">
          <h2>Games</h2>
          ${games.length ? `<div class="table-wrap"><table class="plain">
            <thead><tr><th>Name</th><th>Type</th><th></th></tr></thead>
            <tbody>${games.map((g) => `
              <tr class="${g.isActive ? '' : 'voided'}">
                <td><strong>${esc(g.name)}</strong>${g.isActive ? '' : ' <span class="chip voided">hidden</span>'}</td>
                <td><span class="chip ${esc(g.kind)}">${g.kind === 'physical' ? '🎲 physical' : '🎮 digital'}</span></td>
                <td><div class="actions">
                  <button class="small secondary" data-act="rename" data-id="${g.id}" data-name="${esc(g.name)}">Rename</button>
                  <button class="small secondary" data-act="active" data-id="${g.id}" data-value="${!g.isActive}">${g.isActive ? 'Hide' : 'Show'}</button>
                </div></td>
              </tr>`).join('')}</tbody></table></div>` : '<div class="empty-state"><div class="big">🎲</div><p>No games yet. Add tonight\'s games here.</p></div>'}
        </section>
        <form class="card" id="game-form">
          <h2>Add a game</h2>
          <div class="form-error alert error hidden"></div>
          <div class="field"><label for="g-name">Name</label><input id="g-name" name="name" required maxlength="60" placeholder="e.g. Catan"></div>
          <div class="field"><label>Type</label>
            <div class="choice-group" role="radiogroup" aria-label="Game type">
              <label class="choice"><input type="radio" name="kind" value="physical" checked>${ICON.users}<span><span class="ctitle">At the table</span><span class="csub">Admin enters results, 3+ players</span></span></label>
              <label class="choice"><input type="radio" name="kind" value="digital">${ICON.globe}<span><span class="ctitle">Digital</span><span class="csub">Scores arrive automatically</span></span></label>
            </div></div>
          <button type="submit" class="btn-full">${ICON.plus} Add game</button>
        </form>
      </div>`);
    onSubmit(document.getElementById('game-form'), async (data) => {
      await api('POST', '/admin/games', data);
      toast(`Added ${data.name}.`);
      adminViews.games($el);
    });
    $el.querySelector('section').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      try {
        let body;
        if (btn.dataset.act === 'rename') {
          const name = prompt('New name:', btn.dataset.name);
          if (!name || name === btn.dataset.name) return;
          body = { name };
        } else {
          body = { isActive: btn.dataset.value === 'true' };
        }
        await api('PATCH', `/admin/games/${btn.dataset.id}`, body);
        toast('Saved.');
        adminViews.games($el);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // ---- Settings & audit log
  const AUDIT_LABEL = {
    'user.register': 'registered', 'user.create': 'created player', 'user.update': 'updated player',
    'user.password_change': 'changed own password', 'game.create': 'added game', 'game.update': 'updated game',
    'match.create': 'recorded match', 'match.update': 'edited match', 'match.void': 'voided match', 'match.restore': 'restored match',
    'adjustment.create': 'adjusted points', 'adjustment.void': 'undid adjustment', 'adjustment.restore': 'restored adjustment',
    'settings.update': 'changed settings',
    'feedback.checkin': 'asked the table', 'feedback.submit': 'sent feedback', 'feedback.reset': 'reset feedback', 'feedback.pregame': 'answered pre-game questions',
  };

  function auditDetails(e) {
    const d = e.details || {};
    switch (e.action) {
      case 'match.create': return `#${d.matchId} ${d.game || ''}: ${(d.seats || []).join(', ')}`;
      case 'match.update': return `#${d.matchId}: ${(d.before?.seats || []).join(', ')} → ${(d.after?.seats || []).join(', ')}`;
      case 'match.void': return `#${d.matchId}${d.reason ? ` (${d.reason})` : ''}`;
      case 'match.restore': return `#${d.matchId}`;
      case 'adjustment.create': return `${d.username} ${signed(d.points)}: ${d.reason}`;
      case 'adjustment.void': case 'adjustment.restore': return `${d.username} ${signed(d.points)}`;
      case 'user.register': case 'user.create': return d.username || '';
      case 'game.create': return `${d.name} (${d.kind})`;
      case 'settings.update': return [
        d.registrationOpen !== undefined ? `registration ${d.registrationOpen ? 'opened' : 'closed'}` : '',
        d.feedbackOpen !== undefined ? `feedback ${d.feedbackOpen ? 'opened' : 'closed'}` : '',
        d.eventName !== undefined ? `event name "${d.eventName}"` : '',
        d.onlineGameUrl !== undefined ? `game link ${d.onlineGameUrl}` : '',
      ].filter(Boolean).join(', ');
      case 'feedback.checkin': return `#${d.matchId} ${d.game || ''}: ${d.players} player${d.players === 1 ? '' : 's'}`;
      case 'feedback.submit': return d.updated ? 'updated their answers' : '';
      case 'feedback.reset': return `${d.checkins} check-ins, ${d.responses} questionnaires${d.pregame !== undefined ? `, ${d.pregame} pre-game` : ''}`;
      case 'feedback.pregame': return d.updated ? 'updated their answers' : '';
      default: return JSON.stringify(d);
    }
  }

  adminViews.settings = async ($el) => {
    const [{ settings }, { entries }] = await Promise.all([api('GET', '/admin/settings'), api('GET', '/admin/audit'), loadQr()]);
    fill($el, `
      <div class="grid-2">
        <section class="card">
          <h2>Activity log</h2>
          <div class="table-wrap"><table class="plain">
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>${entries.map((e, i) => `
              <tr class="${i >= 12 ? 'audit-extra hidden' : ''}"><td class="tiny muted">${fmtTime(e.created_at)}</td>
                  <td class="small">${esc(e.actor || (e.action.startsWith('match') ? 'game API' : 'system'))}</td>
                  <td class="small"><strong>${esc(AUDIT_LABEL[e.action] || e.action)}</strong><br><span class="muted">${esc(auditDetails(e))}</span></td></tr>`).join('')}
            </tbody></table></div>
          ${entries.length > 12 ? `<button type="button" class="secondary small btn-full more-btn" data-more-audit>Show all ${entries.length} entries</button>` : ''}
        </section>
        <aside class="stack">
          <form class="card" id="event-form">
            <h2>Event</h2>
            <p class="small muted">Shown on the leaderboard, the TV screen and the browser tab.</p>
            <div class="form-error alert error hidden"></div>
            <div class="field"><label for="ev-name">Event name</label>
              <input id="ev-name" name="eventName" maxlength="60" required value="${esc(settings.eventName)}" placeholder="e.g. Test Evening · 28 Nov"></div>
            <button type="submit" class="btn-full">Save event name</button>
          </form>
          <div class="card">
            <h2>Registration</h2>
            <p class="small">Registration is <strong>${settings.registrationOpen ? 'open' : 'closed'}</strong>.
              ${settings.registrationOpen ? 'Anyone with the link can sign up.' : 'Only admins can create accounts.'}</p>
            <button class="${settings.registrationOpen ? 'danger' : ''}" data-toggle-reg="${!settings.registrationOpen}">
              ${settings.registrationOpen ? 'Close registration' : 'Open registration'}</button>
          </div>
          <div class="card">
            <h2>Player feedback</h2>
            <p class="small">The questionnaire is <strong>${settings.feedbackOpen ? 'open' : 'closed'}</strong>.
              ${settings.feedbackOpen ? 'Players see a "Give feedback" button.' : 'Open it at the end of the evening.'} Results are under <a href="#/admin/feedback">Feedback</a>.</p>
            <button class="${settings.feedbackOpen ? 'danger' : ''}" data-toggle-fb="${!settings.feedbackOpen}">
              ${settings.feedbackOpen ? 'Close feedback' : 'Open feedback'}</button>
          </div>
          <form class="card" id="game-link-form">
            <h2>Online game</h2>
            <p class="small muted">Where the <strong>Play online</strong> button and the TV-screen code send players.</p>
            <div class="form-error alert error hidden"></div>
            <div class="field"><label for="game-url">Game link</label>
              <input id="game-url" name="onlineGameUrl" type="url" maxlength="300" required value="${esc(settings.onlineGameUrl)}" placeholder="https://…"></div>
            <div class="row"><button type="submit">Save link</button><a class="btn secondary small" href="${esc(settings.onlineGameUrl)}" target="_blank" rel="noopener">Test it</a></div>
          </form>
          <div class="card">
            <h2>Share</h2>
            <p class="small muted">Send this link, or let people scan the code:</p>
            <div class="share-qr">${qrSvg(joinUrl(), 'QR code for the registration page')}</div>
            <div class="row copy-row"><code>${esc(joinUrl())}</code><button type="button" class="small secondary" data-copy-link>Copy link</button></div>
          </div>
          <div class="card">
            <div class="card-title"><h2>Automatic scores</h2>
              ${state.meta.gameApiEnabled ? '<span class="chip good">On</span>' : '<span class="chip">Off</span>'}</div>
            <p class="small muted">Online games can report finished matches themselves, so nobody has to type them in.
              ${state.meta.gameApiEnabled ? 'The game sends each result with the secret game key.' : 'Set <code>GAME_API_KEY</code> on the server to switch it on.'}</p>
            <pre>POST ${esc(location.origin)}/api/integration/matches
Authorization: Bearer &lt;GAME_API_KEY&gt;

{ "game": "Mario Kart",
  "externalId": "room-7-round-2",
  "seats": [
    { "place": 1, "username": "Sara" },
    { "place": 2, "bot": true },
    { "place": 3, "username": "Ali" } ] }</pre>
            <p class="tiny muted">Missing seats become bots. Sending the same <code>externalId</code> twice counts once.
              The game must exist under Games and every name must be a registered player. Full guide: <code>docs/GAME_API.md</code>.</p>
          </div>
          <div class="card">
            <h2>Export</h2>
            <p class="small muted">Final standings as a spreadsheet.</p>
            <a class="btn secondary" href="/api/admin/export/leaderboard.csv">Download CSV</a>
          </div>
        </aside>
      </div>`);
    bindCopy($el);
    $el.querySelector('[data-more-audit]')?.addEventListener('click', (e) => {
      $el.querySelectorAll('.audit-extra').forEach((r) => r.classList.remove('hidden'));
      e.currentTarget.remove();
    });
    onSubmit(document.getElementById('game-link-form'), async (data) => {
      await api('PATCH', '/admin/settings', { onlineGameUrl: data.onlineGameUrl });
      await refreshMeta();
      toast('Game link saved.');
      adminViews.settings($el);
    });
    onSubmit(document.getElementById('event-form'), async (data) => {
      await api('PATCH', '/admin/settings', { eventName: data.eventName });
      await refreshMeta();
      toast('Event name saved.');
    });
    $el.querySelector('[data-toggle-reg]').addEventListener('click', async (e) => {
      try {
        await api('PATCH', '/admin/settings', { registrationOpen: e.currentTarget.dataset.toggleReg === 'true' });
        await refreshMeta();
        toast('Saved.');
        adminViews.settings($el);
      } catch (err) { toast(err.message, 'error'); }
    });
    $el.querySelector('[data-toggle-fb]').addEventListener('click', async (e) => {
      try {
        await api('PATCH', '/admin/settings', { feedbackOpen: e.currentTarget.dataset.toggleFb === 'true' });
        await refreshMeta();
        toast('Saved.');
        adminViews.settings($el);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // --------------------------------------------------------------- router
  async function route() {
    clearTimers();
    closeMenu();
    state.lastRender = '';
    document.body.classList.remove('tv');
    const parts = (location.hash.slice(1) || '/').split('/').filter(Boolean);
    renderNav();
    window.scrollTo(0, 0);
    try {
      switch (parts[0]) {
        case undefined: await views.leaderboard(); break;
        case 'tv': await views.tv(); break;
        case 'how': await views.how(); break;
        case 'login': await views.login(); break;
        case 'register': await views.register(); break;
        case 'account': await views.account(); break;
        case 'feedback': await views.feedback(); break;
        case 'play': await views.play(); break;
        case 'welcome': await views.welcome(); break;
        case 'player': await views.player(parts[1]); break;
        case 'admin': await views.admin(parts[1], parts[2]); break;
        default: render('<div class="card empty-state"><div class="big">🧭</div><h3>Page not found</h3><a class="btn" href="#/">Back to the leaderboard</a></div>');
      }
    } catch (err) {
      if (err.status === 401) {
        await refreshMeta().catch(() => {});
        location.hash = '#/login';
        return;
      }
      render(`<div class="card empty-state"><div class="big">😵</div><h3>Something went wrong</h3><p>${esc(err.message)}</p><a class="btn" href="#/">Back to the leaderboard</a></div>`);
    }
  }

  window.addEventListener('hashchange', route);

  (async () => {
    try {
      await refreshMeta();
    } catch (err) {
      render(`<div class="card empty-state"><div class="big">📡</div><h3>Can't reach the server</h3><p>${esc(err.message)}</p><p>Check your connection and reload.</p></div>`);
      return;
    }
    route();
  })();
})();
