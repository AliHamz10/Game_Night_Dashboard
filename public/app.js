'use strict';

/* Game Night Dashboard: single-page frontend, no build step.
 * Routing is hash-based (#/, #/login, #/admin/record, ...).
 * All user-provided text goes through esc() before reaching innerHTML. */

(() => {
  const $app = document.getElementById('app');
  const $nav = document.getElementById('nav');
  const $toasts = document.getElementById('toasts');

  const state = { meta: null, timers: [] };

  // ---------------------------------------------------------------- utils
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const PLACE_LABEL = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' };
  const MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

  function fmtTime(iso) {
    const d = new Date(iso);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return sameDay ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
  }

  function toLocalInput(iso) {
    const d = iso ? new Date(iso) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const signed = (n) => (n > 0 ? `+${n}` : String(n));
  const ptsLabel = (n) => `${n} pt${Math.abs(n) === 1 ? '' : 's'}`;

  function toast(message, type = 'ok') {
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : ''}`;
    el.textContent = message;
    $toasts.appendChild(el);
    setTimeout(() => el.remove(), type === 'error' ? 6000 : 3500);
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

  const me = () => state.meta && state.meta.user;
  const isAdmin = () => !!(me() && me().isAdmin);

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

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

  async function refreshMeta() {
    state.meta = await api('GET', '/meta');
    renderNav();
  }

  // ------------------------------------------------------------------ nav
  function renderNav() {
    const route = location.hash.slice(1) || '/';
    const link = (href, label) =>
      `<a href="#${href}" class="${route === href || (href !== '/' && route.startsWith(href)) ? 'active' : ''}">${label}</a>`;
    const u = me();
    let html = link('/', 'Leaderboard') + link('/tv', 'TV mode');
    if (u) {
      if (u.isAdmin) html += link('/admin', 'Admin');
      html += link(`/player/${u.id}`, `<span class="user-chip">${esc(u.username)}</span>`);
      html += link('/account', 'Account');
      html += `<button type="button" class="linklike" data-action="logout">Log out</button>`;
    } else {
      html += link('/login', 'Log in');
      if (state.meta && state.meta.registrationOpen) html += link('/register', 'Register');
    }
    $nav.innerHTML = html;
  }

  $nav.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="logout"]')) {
      await api('POST', '/auth/logout').catch(() => {});
      await refreshMeta();
      toast('Logged out.');
      location.hash = '#/';
    }
  });

  // --------------------------------------------------------- shared views
  function matchHtml(m, { showVoided = false } = {}) {
    const seats = m.seats
      .map((s) => {
        const who = s.isBot
          ? `<span class="who bot">🤖 Bot</span>`
          : `<a class="who" href="#/player/${s.userId}">${esc(s.username)}</a>`;
        const pts = s.points ? `<span class="pts">+${s.points}</span>` : '';
        return `<li><span class="place">${s.place}.</span>${who}${pts}</li>`;
      })
      .join('');
    return `
      <div class="match">
        <div class="match-head">
          <span class="match-game">${esc(m.game.name)} <span class="badge ${esc(m.game.kind)}">${esc(m.game.kind)}</span>
            ${showVoided && m.voided ? '<span class="badge voided">voided</span>' : ''}</span>
          <span class="muted small">${fmtTime(m.playedAt)}</span>
        </div>
        <ul class="seats">${seats}</ul>
        ${m.notes ? `<div class="muted small">${esc(m.notes)}</div>` : ''}
      </div>`;
  }

  function podiumHtml(rows) {
    const spot = (place) => {
      const r = rows[place - 1];
      if (!r || r.points <= 0) {
        return `<div class="podium-spot p${place} empty"><div class="medal">${MEDAL[place]}</div><div class="name">—</div><div class="pts">0</div></div>`;
      }
      return `
        <div class="podium-spot p${place}">
          <div class="medal">${MEDAL[r.rank] || MEDAL[place]}</div>
          <div class="name"><a href="#/player/${r.userId}">${esc(r.username)}</a></div>
          <div class="pts">${r.points}</div>
          <div class="muted small">${r.firsts}× 1st · ${r.seconds}× 2nd</div>
        </div>`;
    };
    return `<div class="podium">${spot(2)}${spot(1)}${spot(3)}</div>`;
  }

  function leaderboardTable(rows, { compact = false } = {}) {
    if (rows.length === 0) {
      return `<div class="empty-state"><div class="big">🎲</div><p>No players yet. ${state.meta && state.meta.registrationOpen ? '<a href="#/register">Register</a> to get on the board.' : ''}</p></div>`;
    }
    const myId = me() && me().id;
    const body = rows
      .map((r) => `
        <tr class="${r.userId === myId ? 'me' : ''}">
          <td class="rank rank-${r.rank}">${r.rank}</td>
          <td><a href="#/player/${r.userId}">${esc(r.username)}</a></td>
          <td class="num points-cell">${r.points}</td>
          <td class="num">${r.firsts}</td>
          <td class="num">${r.seconds}</td>
          ${compact ? '' : `<td class="num">${r.played}</td>`}
          ${compact ? '' : `<td class="num muted">${r.adjustmentPoints ? signed(r.adjustmentPoints) : ''}</td>`}
        </tr>`)
      .join('');
    return `
      <div class="table-wrap"><table>
        <thead><tr>
          <th>#</th><th>Player</th><th class="num">Points</th><th class="num">1st</th><th class="num">2nd</th>
          ${compact ? '' : '<th class="num">Played</th><th class="num" title="Manual adjustments by admins">Adj.</th>'}
        </tr></thead>
        <tbody>${body}</tbody>
      </table></div>`;
  }

  function rulesHtml() {
    const rules = state.meta.rules;
    const pts = Object.entries(rules.pointsByPlace)
      .map(([place, p]) => `<span class="badge">${PLACE_LABEL[place]} = ${ptsLabel(p)}</span>`)
      .join('');
    return `<div class="rules">${pts}<span class="badge" title="Seats without a player are filled with bots. Bots take placements but never get points.">🤖 Every match has ${rules.seatsPerMatch} seats. Empty seats are bots.</span><span class="badge physical">Physical games: ${rules.minHumansPhysical}+ players</span></div>`;
  }

  // ---------------------------------------------------------------- views
  const views = {};

  views.leaderboard = async () => {
    const draw = async () => {
      const [{ leaderboard }, { matches }] = await Promise.all([api('GET', '/leaderboard'), api('GET', '/matches/recent?limit=12')]);
      $app.innerHTML = `
        <div class="row between"><h1>Leaderboard</h1><span class="muted small">Updates automatically</span></div>
        ${rulesHtml()}
        <div class="grid-2">
          <section>
            ${leaderboard.length ? podiumHtml(leaderboard) : ''}
            <div class="card">${leaderboardTable(leaderboard)}</div>
          </section>
          <aside class="card">
            <h2>Recent results</h2>
            ${matches.length ? matches.map((m) => matchHtml(m)).join('') : '<p class="muted">No matches played yet.</p>'}
          </aside>
        </div>`;
    };
    await draw();
    every(15000, () => draw().catch(() => {}));
  };

  views.tv = async () => {
    document.body.classList.add('tv');
    const draw = async () => {
      const { leaderboard } = await api('GET', '/leaderboard');
      $app.innerHTML = `
        <a class="btn secondary small tv-exit" href="#/">Exit TV mode</a>
        <div class="tv-title">🎲 Game Night</div>
        <div class="tv-sub">1st place = 2 pts · 2nd place = 1 pt · Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
        ${leaderboard.length ? podiumHtml(leaderboard) : ''}
        <div class="card">${leaderboardTable(leaderboard.slice(0, 15), { compact: true })}</div>`;
    };
    await draw();
    every(10000, () => draw().catch(() => {}));
  };

  views.login = async () => {
    if (me()) { location.hash = '#/'; return; }
    $app.innerHTML = `
      <div class="narrow card">
        <h1>Log in</h1>
        <form id="login-form" autocomplete="on">
          <div class="form-error error-box hidden"></div>
          <div class="field"><label for="username">Name</label><input id="username" name="username" autocomplete="username" required autofocus></div>
          <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
          <button type="submit" class="btn-full">Log in</button>
        </form>
        ${state.meta.registrationOpen ? '<p class="muted small">New here? <a href="#/register">Create an account</a>.</p>' : ''}
      </div>`;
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
      $app.innerHTML = `<div class="narrow card"><h1>Registration closed</h1><p class="muted">Ask an organizer to create an account for you.</p></div>`;
      return;
    }
    $app.innerHTML = `
      <div class="narrow card">
        <h1>Join game night</h1>
        <p class="muted">Pick a name. It's what everyone will see on the leaderboard.</p>
        <form id="register-form">
          <div class="form-error error-box hidden"></div>
          <div class="field"><label for="username">Name</label>
            <input id="username" name="username" autocomplete="username" required minlength="3" maxlength="24" autofocus>
            <div class="hint">3–24 characters. Letters, numbers, spaces, - _ .</div></div>
          <div class="field"><label for="password">Password</label>
            <input id="password" name="password" type="password" autocomplete="new-password" required minlength="6">
            <div class="hint">At least 6 characters.</div></div>
          <div class="field"><label for="password2">Repeat password</label>
            <input id="password2" name="password2" type="password" autocomplete="new-password" required minlength="6"></div>
          <button type="submit" class="btn-full">Create account</button>
        </form>
        <p class="muted small">Already have an account? <a href="#/login">Log in</a>.</p>
      </div>`;
    onSubmit(document.getElementById('register-form'), async (data) => {
      if (data.password !== data.password2) throw new Error('Passwords do not match.');
      await api('POST', '/auth/register', { username: data.username, password: data.password });
      await refreshMeta();
      toast(`Welcome, ${me().username}!`);
      location.hash = '#/';
    });
  };

  views.account = async () => {
    if (!me()) { location.hash = '#/login'; return; }
    $app.innerHTML = `
      <div class="narrow">
        <div class="card">
          <h1>Account</h1>
          <p>Logged in as <strong>${esc(me().username)}</strong> ${me().isAdmin ? '<span class="badge admin">admin</span>' : ''}</p>
          <p><a href="#/player/${me().id}">View my stats →</a></p>
        </div>
        <div class="card">
          <h2>Change password</h2>
          <form id="pw-form">
            <div class="form-error error-box hidden"></div>
            <div class="field"><label for="cur">Current password</label><input id="cur" name="currentPassword" type="password" autocomplete="current-password" required></div>
            <div class="field"><label for="new">New password</label><input id="new" name="newPassword" type="password" autocomplete="new-password" minlength="6" required></div>
            <button type="submit">Update password</button>
          </form>
          <p class="muted small">This logs you out on your other devices.</p>
        </div>
      </div>`;
    const form = document.getElementById('pw-form');
    onSubmit(form, async (data) => {
      await api('POST', '/auth/password', data);
      form.reset();
      toast('Password updated.');
    });
  };

  views.player = async (id) => {
    const { standing: s, matches, adjustments } = await api('GET', `/players/${encodeURIComponent(id)}`);
    $app.innerHTML = `
      <div class="row between"><h1>${esc(s.username)}</h1><a href="#/">← Leaderboard</a></div>
      <div class="stats">
        <div class="stat"><div class="label">Rank</div><div class="value">${s.rank ? '#' + s.rank : '—'}</div></div>
        <div class="stat"><div class="label">Points</div><div class="value">${s.points}</div></div>
        <div class="stat"><div class="label">Played</div><div class="value">${s.played}</div></div>
        <div class="stat"><div class="label">1st</div><div class="value">${s.firsts}</div></div>
        <div class="stat"><div class="label">2nd</div><div class="value">${s.seconds}</div></div>
        <div class="stat"><div class="label">3rd / 4th</div><div class="value">${s.thirds} / ${s.fourths}</div></div>
      </div>
      <div class="grid-2">
        <section class="card">
          <h2>Matches</h2>
          ${matches.length ? matches.map((m) => matchHtml(m)).join('') : '<p class="muted">No matches yet.</p>'}
        </section>
        <aside class="card">
          <h2>Point adjustments</h2>
          ${adjustments.length
            ? `<table><tbody>${adjustments.map((a) => `<tr><td class="num points-cell">${signed(a.points)}</td><td>${esc(a.reason)}<div class="muted small">${fmtTime(a.createdAt)}</div></td></tr>`).join('')}</tbody></table>`
            : '<p class="muted">None.</p>'}
        </aside>
      </div>`;
  };

  // ---------------------------------------------------------------- admin
  const ADMIN_TABS = [
    ['record', 'Record match'],
    ['matches', 'Matches'],
    ['points', 'Points'],
    ['players', 'Players'],
    ['games', 'Games'],
    ['settings', 'Settings & log'],
  ];

  views.admin = async (tab = 'record', arg) => {
    if (!me()) { location.hash = '#/login'; return; }
    if (!isAdmin()) { $app.innerHTML = '<div class="card"><h1>Admins only</h1></div>'; return; }
    if (!ADMIN_TABS.some(([k]) => k === tab)) tab = 'record';
    $app.innerHTML = `
      <h1>Admin</h1>
      <nav class="tabs">${ADMIN_TABS.map(([k, label]) => `<a href="#/admin/${k}" class="${k === tab ? 'active' : ''}">${label}</a>`).join('')}</nav>
      <div id="admin-body"><p class="muted">Loading…</p></div>`;
    await adminViews[tab](document.getElementById('admin-body'), arg);
  };

  const adminViews = {};

  // ---- Record / edit match
  adminViews.record = async ($el, editId) => {
    const [{ users }, { games }] = await Promise.all([api('GET', '/admin/users'), api('GET', '/admin/games')]);
    let editing = null;
    if (editId) {
      const { matches } = await api('GET', '/admin/matches?limit=1000');
      editing = matches.find((m) => String(m.id) === String(editId)) || null;
    }
    const activeUsers = users.filter((u) => u.isActive || (editing && editing.seats.some((s) => s.userId === u.id)));
    const activeGames = games.filter((g) => g.isActive || (editing && editing.game.id === g.id));

    if (activeGames.length === 0) {
      $el.innerHTML = `<div class="card"><h2>No games yet</h2><p>Add the games you'll play tonight first.</p><a class="btn" href="#/admin/games">Add games</a></div>`;
      return;
    }

    const points = state.meta.rules.pointsByPlace;
    const seatCount = state.meta.rules.seatsPerMatch;
    const userOptions = (selected) =>
      `<option value="">🤖 Bot / empty seat</option>` +
      activeUsers.map((u) => `<option value="${u.id}" ${String(selected) === String(u.id) ? 'selected' : ''}>${esc(u.username)}</option>`).join('');

    const seatRows = Array.from({ length: seatCount }, (_, i) => {
      const place = i + 1;
      const current = editing ? editing.seats.find((s) => s.place === place) : null;
      return `
        <div class="seat-row" data-place="${place}">
          <span class="place-label p${place}">${MEDAL[place] || ''} ${PLACE_LABEL[place]}</span>
          <select name="seat-${place}" aria-label="${PLACE_LABEL[place]} place">${userOptions(current && current.userId)}</select>
          <span class="seat-points">${ptsLabel(points[place] || 0)}</span>
        </div>`;
    }).join('');

    $el.innerHTML = `
      <div class="grid-2">
        <form class="card" id="match-form">
          <div class="card-title"><h2>${editing ? `Edit match #${editing.id}` : 'Record a match'}</h2>
            ${editing ? '<a class="btn secondary small" href="#/admin/matches">Cancel</a>' : ''}</div>
          <div class="form-error error-box hidden"></div>
          <div class="inline-fields">
            <div class="field"><label for="gameId">Game</label>
              <select id="gameId" name="gameId" required>
                ${editing ? '' : '<option value="">Choose…</option>'}
                ${activeGames.map((g) => `<option value="${g.id}" ${editing && editing.game.id === g.id ? 'selected' : ''}>${esc(g.name)} (${g.kind})</option>`).join('')}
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
          <p class="small">Each match has <strong>${seatCount} seats</strong>. Pick who finished in each place.
          Any seat without a player is a <strong>bot</strong>.</p>
          <p class="small">Bots take up places but <strong>never get points</strong>. If 2 people play with 2 bots and a bot wins,
          the best human is 2nd and gets 1 point.</p>
          <p class="small"><strong>Physical games</strong> have no bots. They need at least
          <strong>${state.meta.rules.minHumansPhysical} real people</strong>, and empty seats must be the last places.
          With 3 people: 1st = 2, 2nd = 1, 3rd = 0. A 2-person physical game doesn't score.</p>
        </aside>
      </div>`;

    const form = document.getElementById('match-form');
    const warning = document.getElementById('seat-warning');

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
      form.querySelectorAll('.seat-row').forEach((row) => {
        const place = Number(row.dataset.place);
        const seat = seats[place - 1];
        row.classList.toggle('is-bot', !seat.userId);
        const ptsEl = row.querySelector('.seat-points');
        const p = seat.userId ? points[place] || 0 : 0;
        const isPhysical = (activeGames.find((g) => String(g.id) === form.elements.gameId.value) || {}).kind === 'physical';
        ptsEl.textContent = seat.userId ? ptsLabel(p) : isPhysical ? 'empty' : 'bot · 0';
        ptsEl.classList.toggle('scoring', p > 0);
      });
      const game = activeGames.find((g) => String(g.id) === form.elements.gameId.value);
      const physical = game && game.kind === 'physical';
      const minHumans = state.meta.rules.minHumansPhysical;
      const lastHuman = Math.max(0, ...chosen.map((s) => s.place));
      const msgs = [];
      if (chosen.length === 0) msgs.push('Pick at least one player.');
      if (dupes.length) msgs.push('The same player is in more than one seat.');
      if (physical && chosen.length > 0 && chosen.length < minHumans) {
        msgs.push(`Physical games need at least ${minHumans} real players to count.`);
      } else if (physical && seats.some((s) => !s.userId && s.place < lastHuman)) {
        msgs.push('In a physical game, the empty seats must be the last places.');
      } else if (physical && chosen.length > 0 && chosen.length < seatCount) {
        msgs.push(`${seatCount - chosen.length} empty seat(s) at the end. That's fine for a physical game.`);
      } else if (chosen.length > 0 && chosen.length < seatCount) {
        msgs.push(`${seatCount - chosen.length} seat(s) are bots. Bots get no points, but the places they finish in still count.`);
      }
      warning.innerHTML = msgs.length ? `<div class="warn-box small">${msgs.map(esc).join('<br>')}</div>` : '';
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
        toast(`Saved! ${winners.length ? winners.join(', ') : 'No points awarded.'}`);
        // Keep the game, clear the players, ready for the next table.
        Array.from({ length: seatCount }, (_, i) => { form.elements[`seat-${i + 1}`].value = ''; });
        form.elements.notes.value = '';
        form.elements.playedAt.value = toLocalInput();
        updatePreview();
      }
    });
  };

  // ---- Match history
  adminViews.matches = async ($el) => {
    const { matches } = await api('GET', '/admin/matches');
    if (matches.length === 0) {
      $el.innerHTML = `<div class="card empty-state"><div class="big">🃏</div><p>No matches yet.</p><a class="btn" href="#/admin/record">Record the first one</a></div>`;
      return;
    }
    const seatText = (m) => m.seats.map((s) => `${s.place}. ${s.isBot ? '🤖' : esc(s.username)}${s.points ? ` <span class="badge good">+${s.points}</span>` : ''}`).join('<br>');
    $el.innerHTML = `
      <div class="card"><div class="table-wrap"><table>
        <thead><tr><th>#</th><th>When</th><th>Game</th><th>Placements</th><th>Source</th><th></th></tr></thead>
        <tbody>${matches.map((m) => `
          <tr class="${m.voided ? 'voided' : ''}">
            <td>${m.id}</td>
            <td class="small">${fmtTime(m.playedAt)}</td>
            <td>${esc(m.game.name)}${m.voided ? ` <span class="badge voided" title="${esc(m.voidReason)}">voided</span>` : ''}
              ${m.notes ? `<div class="muted small">${esc(m.notes)}</div>` : ''}</td>
            <td class="small">${seatText(m)}</td>
            <td class="small muted">${m.source === 'integration' ? 'game API' : esc(m.createdBy || 'admin')}${m.updatedAt ? '<br>edited' : ''}</td>
            <td><div class="actions">
              ${m.voided
                ? `<button class="small secondary" data-restore="${m.id}">Restore</button>`
                : `<a class="btn small secondary" href="#/admin/record/${m.id}">Edit</a><button class="small danger" data-void="${m.id}">Void</button>`}
            </div></td>
          </tr>`).join('')}
        </tbody></table></div></div>`;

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

  // ---- Point adjustments
  adminViews.points = async ($el) => {
    const [{ users }, { adjustments }, { leaderboard }] = await Promise.all([
      api('GET', '/admin/users'), api('GET', '/admin/adjustments'), api('GET', '/leaderboard'),
    ]);
    const active = users.filter((u) => u.isActive);
    const totals = Object.fromEntries(leaderboard.map((r) => [r.userId, r.points]));
    $el.innerHTML = `
      <div class="grid-2">
        <section class="card">
          <h2>Adjustment history</h2>
          ${adjustments.length ? `<div class="table-wrap"><table>
            <thead><tr><th>Player</th><th class="num">Pts</th><th>Reason</th><th>By</th><th></th></tr></thead>
            <tbody>${adjustments.map((a) => `
              <tr class="${a.voided ? 'voided' : ''}">
                <td>${esc(a.username)}</td>
                <td class="num points-cell">${signed(a.points)}</td>
                <td>${esc(a.reason)}<div class="muted small">${fmtTime(a.createdAt)}</div></td>
                <td class="small muted">${esc(a.createdBy || '')}</td>
                <td><div class="actions">${a.voided
                  ? `<button class="small secondary" data-restore="${a.id}">Restore</button>`
                  : `<button class="small danger" data-void="${a.id}">Undo</button>`}</div></td>
              </tr>`).join('')}</tbody></table></div>` : '<p class="muted">No manual adjustments yet.</p>'}
        </section>
        <form class="card" id="adj-form">
          <h2>Add or remove points</h2>
          <p class="muted small">Use this for physical games you don't want to record seat by seat, bonuses, penalties or corrections.</p>
          <div class="form-error error-box hidden"></div>
          <div class="field"><label for="userId">Player</label>
            <select id="userId" name="userId" required><option value="">Choose…</option>
              ${active.map((u) => `<option value="${u.id}">${esc(u.username)} (${totals[u.id] ?? 0} pts)</option>`).join('')}
            </select></div>
          <div class="field"><label for="points">Points</label>
            <input id="points" name="points" type="number" step="1" min="-1000" max="1000" required placeholder="e.g. 2 or -1">
            <div class="quick-points">
              ${[2, 1, -1, -2].map((n) => `<button type="button" class="small secondary" data-quick="${n}">${signed(n)}</button>`).join('')}
            </div></div>
          <div class="field"><label for="reason">Reason</label>
            <input id="reason" name="reason" maxlength="200" required placeholder="e.g. Won Jenga (table 3)"></div>
          <button type="submit">Save adjustment</button>
        </form>
      </div>`;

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
    $el.innerHTML = `
      <div class="grid-2">
        <section class="card">
          <h2>Players (${users.length})</h2>
          <div class="table-wrap"><table>
            <thead><tr><th>Name</th><th>Role</th><th>Joined</th><th></th></tr></thead>
            <tbody>${users.map((u) => `
              <tr class="${u.isActive ? '' : 'voided'}">
                <td><a href="#/player/${u.id}">${esc(u.username)}</a>${u.isActive ? '' : ' <span class="badge voided">inactive</span>'}</td>
                <td>${u.isAdmin ? '<span class="badge admin">admin</span>' : '<span class="muted small">player</span>'}</td>
                <td class="small muted">${fmtTime(u.createdAt)}</td>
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
          <div class="form-error error-box hidden"></div>
          <div class="field"><label for="nu-name">Name</label><input id="nu-name" name="username" required minlength="3" maxlength="24"></div>
          <div class="field"><label for="nu-pw">Password</label><input id="nu-pw" name="password" required minlength="6"></div>
          <div class="field"><label><input type="checkbox" name="isAdmin" value="1"> Admin</label></div>
          <button type="submit">Create account</button>
        </form>
      </div>`;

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
    $el.innerHTML = `
      <div class="grid-2">
        <section class="card">
          <h2>Games</h2>
          ${games.length ? `<div class="table-wrap"><table>
            <thead><tr><th>Name</th><th>Type</th><th></th></tr></thead>
            <tbody>${games.map((g) => `
              <tr class="${g.isActive ? '' : 'voided'}">
                <td>${esc(g.name)}${g.isActive ? '' : ' <span class="badge voided">hidden</span>'}</td>
                <td><span class="badge ${esc(g.kind)}">${esc(g.kind)}</span></td>
                <td><div class="actions">
                  <button class="small secondary" data-act="rename" data-id="${g.id}" data-name="${esc(g.name)}">Rename</button>
                  <button class="small secondary" data-act="active" data-id="${g.id}" data-value="${!g.isActive}">${g.isActive ? 'Hide' : 'Show'}</button>
                </div></td>
              </tr>`).join('')}</tbody></table></div>` : '<p class="muted">No games yet.</p>'}
        </section>
        <form class="card" id="game-form">
          <h2>Add a game</h2>
          <div class="form-error error-box hidden"></div>
          <div class="field"><label for="g-name">Name</label><input id="g-name" name="name" required maxlength="60" placeholder="e.g. Catan"></div>
          <div class="field"><label for="g-kind">Type</label>
            <select id="g-kind" name="kind"><option value="physical">Physical (table game)</option><option value="digital">Digital</option></select></div>
          <button type="submit">Add game</button>
          <p class="muted small">Digital games reporting through the game API must use this exact name.</p>
        </form>
      </div>`;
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
      default: return JSON.stringify(d);
    }
  }

  adminViews.settings = async ($el) => {
    const [{ settings }, { entries }] = await Promise.all([api('GET', '/admin/settings'), api('GET', '/admin/audit')]);
    const origin = location.origin;
    $el.innerHTML = `
      <div class="grid-2">
        <section class="card">
          <h2>Activity log</h2>
          <div class="table-wrap"><table>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>${entries.map((e) => `
              <tr><td class="small muted">${fmtTime(e.created_at)}</td>
                  <td class="small">${esc(e.actor || (e.action.startsWith('match') ? 'game API' : 'system'))}</td>
                  <td class="small"><strong>${esc(AUDIT_LABEL[e.action] || e.action)}</strong><br><span class="muted">${esc(auditDetails(e))}</span></td></tr>`).join('')}
            </tbody></table></div>
        </section>
        <aside>
          <div class="card">
            <h2>Registration</h2>
            <p class="small">Registration is <strong>${settings.registrationOpen ? 'open' : 'closed'}</strong>.</p>
            <button class="${settings.registrationOpen ? 'danger' : ''}" data-toggle-reg="${!settings.registrationOpen}">
              ${settings.registrationOpen ? 'Close registration' : 'Open registration'}</button>
          </div>
          <div class="card">
            <h2>Export</h2>
            <a class="btn secondary" href="/api/admin/export/leaderboard.csv">Download leaderboard (CSV)</a>
          </div>
          <div class="card">
            <h2>Game API</h2>
            <p class="small">Digital games can report finished matches automatically. Missing seats are filled with bots.</p>
            <pre>POST ${esc(origin)}/api/integration/matches
Authorization: Bearer $GAME_API_KEY
Content-Type: application/json

{
  "game": "Uno Online",
  "externalId": "room-7-round-2",
  "seats": [
    { "place": 1, "username": "Ali" },
    { "place": 2, "bot": true },
    { "place": 3, "username": "Sara" },
    { "place": 4, "bot": true }
  ]
}</pre>
          </div>
        </aside>
      </div>`;
    $el.querySelector('[data-toggle-reg]').addEventListener('click', async (e) => {
      try {
        await api('PATCH', '/admin/settings', { registrationOpen: e.currentTarget.dataset.toggleReg === 'true' });
        await refreshMeta();
        toast('Saved.');
        adminViews.settings($el);
      } catch (err) { toast(err.message, 'error'); }
    });
  };

  // --------------------------------------------------------------- router
  async function route() {
    clearTimers();
    document.body.classList.remove('tv');
    const parts = (location.hash.slice(1) || '/').split('/').filter(Boolean);
    renderNav();
    try {
      switch (parts[0]) {
        case undefined: await views.leaderboard(); break;
        case 'tv': await views.tv(); break;
        case 'login': await views.login(); break;
        case 'register': await views.register(); break;
        case 'account': await views.account(); break;
        case 'player': await views.player(parts[1]); break;
        case 'admin': await views.admin(parts[1], parts[2]); break;
        default: $app.innerHTML = '<div class="card"><h1>Not found</h1><p><a href="#/">Back to the leaderboard</a></p></div>';
      }
    } catch (err) {
      if (err.status === 401) {
        await refreshMeta().catch(() => {});
        location.hash = '#/login';
        return;
      }
      $app.innerHTML = `<div class="card"><h1>Something went wrong</h1><p class="muted">${esc(err.message)}</p><p><a href="#/">Back to the leaderboard</a></p></div>`;
    }
  }

  window.addEventListener('hashchange', route);

  (async () => {
    try {
      await refreshMeta();
    } catch {
      $app.innerHTML = '<div class="card"><h1>Can’t reach the server</h1><p class="muted">Check your connection and reload.</p></div>';
      return;
    }
    route();
  })();
})();
