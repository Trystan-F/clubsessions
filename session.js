// ── State ──────────────────────────────────────────────────────
let players           = [];
let numCourts         = 0;
let sitOutCnt         = [];
let partnerCnt        = [];
let opponentCnt       = [];
let rounds            = [];
let requestedCourts   = 0;
let lastRoundCourtMap = {};
let fixedMode         = false;
let skillMode         = false;   // optional skill levels (off by default)
let pairs             = [];   // [idA, idB] per fixed pair; only used when fixedMode

// ── Persistence ───────────────────────────────────────────────

const STORAGE_KEY = 'organiser:' + location.pathname;
let restoring = false;

function saveState() {
  if (restoring) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      inSession: document.getElementById('session-view').style.display === 'block',
      players, numCourts, requestedCourts, sitOutCnt, partnerCnt, opponentCnt, rounds, fixedMode, pairs, skillMode,
      setup: {
        courts:  document.getElementById('court-count').value,
        fixed:   isFixedSetup(),
        skills:  isSkillSetup(),
        players: getSetupRows()   // unfiltered so fixed-pair alignment survives a reload
      }
    }));
  } catch (e) { /* storage full or blocked (private mode) — app still works without it */ }
}

function restoreState() {
  let s;
  try { s = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { return; }
  if (!s) return;

  restoring = true;
  try {
    document.getElementById('court-count').value = s.setup.courts;
    document.getElementById('fixed-mode').checked = !!s.setup.fixed;
    document.getElementById('skill-mode').checked = !!s.setup.skills;
    onSkillModeChange();
    onFixedModeChange();
    s.setup.players.forEach(p => addPlayerRow(p.name, p.gender, p.skill));

    if (s.inSession) {
      ({ players, numCourts, requestedCourts, sitOutCnt, partnerCnt, opponentCnt, rounds } = s);
      fixedMode = !!s.fixedMode;
      skillMode = !!s.skillMode;
      pairs     = s.pairs || [];
      renderSessionStats();
      reRenderAllRounds();
      document.getElementById('setup-view').style.display   = 'none';
      document.getElementById('session-view').style.display = 'block';
      updateRoundActions();
    }
  } catch (e) {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  } finally {
    restoring = false;
  }
}

// ── Utilities ─────────────────────────────────────────────────

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
                  .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Setup UI ──────────────────────────────────────────────────

function addPlayerRow(name = '', gender = 'M', skill = 2) {
  const list = document.getElementById('player-list');
  const div  = document.createElement('div');
  div.className = 'player-row';
  div.innerHTML = `
    <input type="text" placeholder="Name" value="${esc(name)}" oninput="onPlayerChange()">
    <button class="gender-btn ${gender === 'M' ? 'male' : 'female'}"
            onclick="toggleGender(this)">${gender}</button>
    ${skillBtnHtml(skill)}
    <button class="remove-btn" onclick="this.closest('.player-row').remove(); onPlayerChange()">✕</button>`;
  list.appendChild(div);
  onPlayerChange();
}

// ── Skill levels (optional) ───────────────────────────────────
// 1 = Developing, 2 = Intermediate, 3 = Strong. Only used when the "Use skill levels" toggle is on.

function isSkillSetup() {
  return document.getElementById('skill-mode').checked;
}

function skillBtnHtml(skill) {
  const v = [1, 2, 3].includes(+skill) ? +skill : 2;
  return `<button class="skill-btn s${v}" title="Skill level (tap to change)" onclick="toggleSkill(this)">${v}</button>`;
}

function toggleSkill(btn) {
  const v = (+btn.textContent.trim() % 3) + 1;
  btn.textContent = v;
  btn.className = 'skill-btn s' + v;
  saveState();
}

function readSkill(row) {
  const b = row.querySelector('.skill-btn');
  return b ? +b.textContent.trim() : 2;
}

function onSkillModeChange() {
  const on = isSkillSetup();
  document.getElementById('player-list').classList.toggle('skills', on);
  document.getElementById('skill-legend').style.display = on ? 'block' : 'none';
  saveState();
}

function toggleGender(btn) {
  if (btn.textContent.trim() === 'M') { btn.textContent = 'W'; btn.className = 'gender-btn female'; }
  else                                 { btn.textContent = 'M'; btn.className = 'gender-btn male';   }
  saveState();
}

function getSetupRows() {
  return Array.from(document.querySelectorAll('#player-list .player-row'))
    .map(r => ({
      name:   r.querySelector('input[type="text"]').value.trim(),
      gender: r.querySelector('.gender-btn').textContent.trim(),
      skill:  readSkill(r)
    }));
}

function getFilledPlayers() {
  return getSetupRows().filter(p => p.name !== '');
}

function isFixedSetup() {
  return document.getElementById('fixed-mode').checked;
}

// Consecutive setup rows form a pair; a pair with one blank name is flagged incomplete.
function getFixedSetup() {
  const rows = getSetupRows();
  const ps = [], pr = [];
  let incomplete = false;
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i], b = rows[i + 1];
    if (!a.name && (!b || !b.name)) continue;
    if (!a.name || !b || !b.name) { incomplete = true; continue; }
    pr.push([ps.length, ps.length + 1]);
    ps.push(a, b);
  }
  return { players: ps, pairs: pr, incomplete };
}

function onFixedModeChange() {
  const fixed = isFixedSetup();
  document.getElementById('player-list').classList.toggle('fixed', fixed);
  document.getElementById('add-player-btn').textContent = fixed ? '+ Add pair' : '+ Add player';
  if (fixed && document.querySelectorAll('#player-list .player-row').length % 2) addPlayerRow();
  onPlayerChange();
}

function addPlayerEntry() {
  addPlayerRow();
  if (isFixedSetup()) addPlayerRow();
}

function onPlayerChange() {
  document.getElementById('player-count').textContent = `(${getFilledPlayers().length})`;
  refreshHints();
}

function refreshHints() {
  saveState();
  const courts = parseInt(document.getElementById('court-count').value) || 0;
  const n      = getFilledPlayers().length;
  const hintEl = document.getElementById('court-hint');
  const warnEl = document.getElementById('court-warn');

  if (courts < 1) {
    hintEl.textContent = '';
    warnEl.innerHTML = '<div class="alert-err">Enter at least 1 court.</div>';
    return;
  }

  if (isFixedSetup()) {
    const { pairs: pr, incomplete } = getFixedSetup();
    const np = pr.length;
    const fw = [];
    if (incomplete) fw.push('Every pair needs two names \u2014 consecutive rows form a pair.');
    if (np < 2) {
      hintEl.textContent = `${courts} court${courts > 1 ? 's' : ''}`;
    } else {
      const actual = Math.min(courts, Math.floor(np / 2));
      const sitOut = np - actual * 2;
      hintEl.textContent = sitOut === 0
        ? `${actual} court${actual > 1 ? 's' : ''} \u2014 every pair plays every round`
        : `${actual} court${actual > 1 ? 's' : ''} \u2014 ${sitOut} pair${sitOut > 1 ? 's' : ''} sit${sitOut === 1 ? 's' : ''} out per round`;
      if (actual < courts)
        fw.push(`Only ${np} pairs available \u2014 ${actual} of ${courts} courts can be used. Add more pairs or reduce the court count.`);
    }
    warnEl.innerHTML = fw.map(w => `<div class="alert-warn">${w}</div>`).join('');
    return;
  }

  const warnings = [];

  if (n < 4) {
    hintEl.textContent = `${courts} court${courts > 1 ? 's' : ''}`;
    warnEl.innerHTML = '';
    return;
  }

  const actual  = Math.min(courts, Math.floor(n / 4));
  const sitOuts = n - actual * 4;

  hintEl.textContent = sitOuts === 0
    ? `${actual} court${actual > 1 ? 's' : ''} — everyone plays every round`
    : `${actual} court${actual > 1 ? 's' : ''} — ${sitOuts} player${sitOuts > 1 ? 's' : ''} sit${sitOuts === 1 ? 's' : ''} out per round`;

  if (actual < courts)
    warnings.push(`Only ${n} players available — ${actual} of ${courts} courts can be used. Add more players or reduce the court count.`);

  const rangeWarn = window.SESSION_CONFIG.playerRangeWarning(n);
  if (rangeWarn) warnings.push(rangeWarn);

  warnEl.innerHTML = warnings.map(w => `<div class="alert-warn">${w}</div>`).join('');
}

function startSession() {
  const courtVal = parseInt(document.getElementById('court-count').value);
  const fixed    = isFixedSetup();
  const fs       = fixed ? getFixedSetup() : null;
  const ps       = fixed ? fs.players : getFilledPlayers();
  const errEl    = document.getElementById('start-err');

  if (!courtVal || courtVal < 1) { errEl.textContent = 'Enter a valid number of courts.'; errEl.style.display = 'block'; return; }
  if (ps.length < 4)             { errEl.textContent = 'Add at least 4 players.';          errEl.style.display = 'block'; return; }
  if (fixed && fs.incomplete) { errEl.textContent = 'Every pair needs two names.'; errEl.style.display = 'block'; return; }
  errEl.style.display = 'none';

  players           = ps.map(p => ({ ...p, active: true, skill: [1, 2, 3].includes(+p.skill) ? +p.skill : 2 }));
  skillMode         = isSkillSetup();
  fixedMode         = fixed;
  pairs             = fixed ? fs.pairs : [];
  requestedCourts   = courtVal;
  numCourts         = getEffectiveCourts();
  const n           = ps.length;

  sitOutCnt         = new Array(n).fill(0);
  partnerCnt        = Array.from({length: n}, () => new Array(n).fill(0));
  opponentCnt       = Array.from({length: n}, () => new Array(n).fill(0));
  rounds            = [];
  lastRoundCourtMap = {};

  renderSessionStats();
  renderLeaderboard();

  document.getElementById('rounds-container').innerHTML        = '';
  document.getElementById('manual-builder').style.display      = 'none';
  document.getElementById('edit-players-panel').style.display  = 'none';
  document.getElementById('setup-view').style.display          = 'none';
  document.getElementById('session-view').style.display        = 'block';
  updateRoundActions();
  saveState();
}

function renderSessionStats() {
  const activeIds = getActiveIds();
  const courts    = getEffectiveCourts();
  const n         = activeIds.length;

  if (fixedMode) {
    const np    = getActivePairs().length;
    const souts = np - courts * 2;
    document.getElementById('session-stats').innerHTML = `
      <div class="stat"><strong>${n}</strong>Players</div>
      <div class="stat"><strong>${np}</strong>Fixed pairs</div>
      <div class="stat"><strong>${courts}</strong>Courts</div>
      <div class="stat"><strong>${souts > 0 ? souts : 'None'}</strong>Pairs sit out / round</div>`;
    return;
  }

  const men       = activeIds.filter(i => players[i].gender === 'M').length;
  const souts     = n - courts * 4;

  document.getElementById('session-stats').innerHTML = `
    <div class="stat"><strong>${n}</strong>Players</div>
    <div class="stat"><strong>${men}M / ${n - men}W</strong>Split</div>
    <div class="stat"><strong>${courts}</strong>Courts</div>
    <div class="stat"><strong>${souts > 0 ? souts : 'None'}</strong>Sit out / round</div>`;
}

function resetSession() {
  if (!confirm('Reset the session? All rounds and player history will be lost.')) return;
  document.getElementById('session-view').style.display        = 'none';
  document.getElementById('setup-view').style.display          = 'block';
  document.getElementById('rounds-container').innerHTML        = '';
  document.getElementById('manual-builder').style.display      = 'none';
  document.getElementById('edit-players-panel').style.display  = 'none';
  players = []; rounds = []; sitOutCnt = []; partnerCnt = []; opponentCnt = [];
  fixedMode = false; pairs = [];
  skillMode = isSkillSetup();
  lastRoundCourtMap = {};
  renderLeaderboard();
  saveState();
}

// ── Round action buttons ──────────────────────────────────────

function updateRoundActions() {
  const el = document.getElementById('round-actions');
  if (rounds.length === 0) {
    el.innerHTML = `
      <div class="round1-choice">
        <button class="btn-primary" onclick="generateNextRound()">Auto-generate Round 1</button>
        <button class="btn-secondary" onclick="showManualBuilder()">✏️ Build Round 1 manually</button>
      </div>`;
  } else {
    el.innerHTML = `
      <button class="btn-primary" onclick="generateNextRound()">Generate Round ${rounds.length + 1}</button>`;
  }
}

// ── Active players ────────────────────────────────────────────

function getActiveIds() {
  return players.map((_, i) => i).filter(i => players[i].active !== false);
}

function getActivePairs() {
  return pairs.filter(([a, b]) => players[a].active !== false && players[b].active !== false);
}

function getEffectiveCourts() {
  return fixedMode
    ? Math.min(requestedCourts, Math.floor(getActivePairs().length / 2))
    : Math.min(requestedCourts, Math.floor(getActiveIds().length / 4));
}

function buildLastRoundCourtMap() {
  lastRoundCourtMap = {};
  if (rounds.length === 0) return;
  const last = rounds[rounds.length - 1];
  last.courts.forEach(([pA, pB], ci) => {
    [...pA, ...pB].forEach(id => { lastRoundCourtMap[id] = ci; });
  });
}

// ── Manual Round Builder ──────────────────────────────────────

function showManualBuilder() {
  document.getElementById('round-actions').style.display      = 'none';
  document.getElementById('edit-players-panel').style.display = 'none';
  document.getElementById('manual-builder').style.display     = 'block';
  document.getElementById('manual-err').style.display         = 'none';
  buildManualCourts();
}

function cancelManualBuilder() {
  document.getElementById('manual-builder').style.display = 'none';
  document.getElementById('round-actions').style.display  = 'block';
}

function buildManualCourts() {
  const container = document.getElementById('manual-courts');
  let html = '';
  for (let c = 0; c < numCourts; c++) {
    html += `
      <div class="manual-court">
        <div class="court-label">Court ${c + 1}</div>
        <div class="manual-match">
          ${manualTeamHtml(c, 0)}
          <span class="vs">vs</span>
          ${manualTeamHtml(c, 1)}
        </div>
      </div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('select').forEach(sel => {
    sel.addEventListener('change', refreshManualSitOut);
  });
  prefillManualBuilder();
}

// Fills the courts in the order people were written in the list: players 1-4 on Court 1 (1&2 v 3&4),
// 5-8 on Court 2 and so on (in fixed-pairs mode, pairs 1-2 on Court 1, 3-4 on Court 2 ...).
// Anyone left over lands in the unassigned / sit-out area. Every slot stays editable.
function prefillManualBuilder() {
  const order = fixedMode
    ? pairs.map((_, k) => k).filter(k => pairs[k].every(id => players[id].active !== false))
    : getActiveIds();
  Array.from(document.querySelectorAll('#manual-courts select')).forEach((sel, i) => {
    sel.value = i < order.length ? String(order[i]) : '';
  });
  refreshManualSitOut();
}

function clearManualBuilder() {
  Array.from(document.querySelectorAll('#manual-courts select')).forEach(sel => { sel.value = ''; });
  refreshManualSitOut();
}

function manualTeamHtml(court, team) {
  if (fixedMode) return `<div class="manual-team">${pairSelect(court, team)}</div>`;
  return `<div class="manual-team">
            ${playerSelect(court, team * 2)} <span class="amp">&amp;</span> ${playerSelect(court, team * 2 + 1)}
          </div>`;
}

function pairLabel(k) {
  const [a, b] = pairs[k];
  return `${players[a].name} & ${players[b].name}`;
}

function pairSelect(court, slot) {
  let opts = '<option value="">\u2014 Select pair \u2014</option>';
  pairs.forEach((_, k) => { opts += `<option value="${k}">${esc(pairLabel(k))}</option>`; });
  return `<select data-court="${court}" data-slot="${slot}">${opts}</select>`;
}

function playerSelect(court, slot) {
  let opts = '<option value="">— Select —</option>';
  players.forEach((p, i) => {
    opts += `<option value="${i}">${esc(p.name)} (${p.gender})</option>`;
  });
  return `<select data-court="${court}" data-slot="${slot}">${opts}</select>`;
}

function getManualSelections() {
  return Array.from(document.querySelectorAll('#manual-courts select'))
    .map(s => s.value === '' ? -1 : parseInt(s.value));
}

function refreshManualSitOut() {
  const assigned = new Set(getManualSelections().filter(v => v >= 0));
  const labels   = fixedMode ? pairs.map((_, k) => pairLabel(k)) : players.map(p => p.name);
  const sitOuts  = labels.map((name, idx) => ({ name, idx }))
                         .filter(p => !assigned.has(p.idx));
  const el     = document.getElementById('manual-sit-out');
  const needed = labels.length - numCourts * (fixedMode ? 2 : 4);

  if (sitOuts.length === 0) {
    el.innerHTML = `<div class="manual-sit-out-info"><strong>All ${fixedMode ? 'pairs' : 'players'} assigned</strong></div>`;
  } else {
    const names     = sitOuts.map(p => esc(p.name)).join(', ');
    const countNote = needed > 0
      ? ` (${needed} need${needed === 1 ? 's' : ''} to sit out)`
      : '';
    el.innerHTML = `<div class="manual-sit-out-info"><strong>Unassigned${countNote}:</strong> ${names}</div>`;
  }
}

function confirmManualRound() {
  const errEl      = document.getElementById('manual-err');
  const selections = getManualSelections();

  if (selections.some(v => v < 0)) {
    errEl.textContent = `Please select a ${fixedMode ? 'pair' : 'player'} for every slot.`;
    errEl.style.display = 'block';
    return;
  }

  const seen = new Set();
  for (const v of selections) {
    if (seen.has(v)) {
      errEl.textContent = `"${fixedMode ? pairLabel(v) : players[v].name}" is assigned more than once. Each ${fixedMode ? 'pair' : 'player'} can only appear in one slot.`;
      errEl.style.display = 'block';
      return;
    }
    seen.add(v);
  }
  errEl.style.display = 'none';

  const ids = fixedMode ? selections.flatMap(k => pairs[k]) : selections;

  const courtsArr = [];
  for (let c = 0; c < numCourts; c++) {
    const base = c * 4;
    courtsArr.push([[ids[base], ids[base + 1]], [ids[base + 2], ids[base + 3]]]);
  }

  const assigned = new Set(ids);
  const sitIds   = players.map((_, i) => i).filter(i => !assigned.has(i));

  applyRoundCounts(sitIds, courtsArr);

  const round = { number: 1, courts: courtsArr, sitOuts: sitIds, scores: courtsArr.map(() => [null, null]) };
  rounds.push(round);
  reRenderAllRounds();
  document.getElementById('manual-builder').style.display = 'none';
  document.getElementById('round-actions').style.display  = 'block';
  updateRoundActions();
  saveState();
}

// ── Edit Players ──────────────────────────────────────────────

function showEditPlayers() {
  document.getElementById('manual-builder').style.display     = 'none';
  document.getElementById('round-actions').style.display      = 'block';
  buildEditPlayerList();
  document.getElementById('edit-players-panel').style.display = 'block';
}

function hideEditPlayers() {
  document.getElementById('edit-players-panel').style.display = 'none';
}

function buildEditPlayerList() {
  const list = document.getElementById('edit-player-list');
  list.innerHTML = '';
  const pairKeyOf = {};
  pairs.forEach(([a, b], k) => { pairKeyOf[a] = pairKeyOf[b] = 'p' + k; });
  players.forEach((p, i) => {
    const inactive = p.active === false;
    const div = document.createElement('div');
    div.className   = 'player-row' + (inactive ? ' left-player' : '');
    div.dataset.idx = i;
    if (fixedMode) div.dataset.pairKey = pairKeyOf[i];    div.innerHTML = `
      <input type="text" value="${esc(p.name)}" placeholder="Name">
      <button class="gender-btn ${p.gender === 'M' ? 'male' : 'female'}"
              onclick="toggleEditGender(this)">${p.gender}</button>
      ${skillMode ? skillBtnHtml(p.skill) : ''}
      <button class="active-toggle ${inactive ? 'inactive' : ''}"
              onclick="toggleActiveStatus(this)">${inactive ? 'Left' : 'Active'}</button>`;
    list.appendChild(div);
  });

  // add player button
  const addBtn = document.createElement('button');
  addBtn.className = 'add-btn edit-add-btn';
  list.parentElement.querySelectorAll('.edit-add-btn').forEach(b => b.remove());
  addBtn.style.marginTop = '10px';
  addBtn.textContent = fixedMode ? '+ Add pair' : '+ Add player';
  addBtn.onclick = addEditPlayerRow;
  list.after(addBtn);
}

let newPairSeq = 0;

function makeNewEditRow(pairKey) {
  const div = document.createElement('div');
  div.className = 'player-row';
  div.dataset.new = 'true';   // no idx — signals a new player
  if (pairKey) div.dataset.pairKey = pairKey;
  div.innerHTML = `
    <input type="text" placeholder="Name">
    <button class="gender-btn male" onclick="toggleEditGender(this)">M</button>
    ${skillMode ? skillBtnHtml(2) : ''}
    <button class="active-toggle" onclick="toggleActiveStatus(this)">Active</button>`;
  return div;
}

function addEditPlayerRow() {
  const list = document.getElementById('edit-player-list');
  if (fixedMode) {
    const key = 'n' + (newPairSeq++);
    list.appendChild(makeNewEditRow(key));
    list.appendChild(makeNewEditRow(key));
  } else {
    list.appendChild(makeNewEditRow());
  }
}

function toggleEditGender(btn) {
  if (btn.textContent.trim() === 'M') { btn.textContent = 'W'; btn.className = 'gender-btn female'; }
  else                                 { btn.textContent = 'M'; btn.className = 'gender-btn male';   }
}

// In fixed mode both partners leave/return together.
function toggleActiveStatus(btn) {
  const row         = btn.closest('.player-row');
  const nowInactive = !btn.classList.contains('inactive');
  const key         = row.dataset.pairKey;
  const rows        = fixedMode && key
    ? document.querySelectorAll(`#edit-player-list .player-row[data-pair-key="${key}"]`)
    : [row];
  rows.forEach(r => {
    const b = r.querySelector('.active-toggle');
    b.classList.toggle('inactive', nowInactive);
    b.textContent = nowInactive ? 'Left' : 'Active';
    r.classList.toggle('left-player', nowInactive);
  });
}

function saveEditPlayers() {
  // Update existing players
  document.querySelectorAll('#edit-player-list .player-row[data-idx]').forEach(row => {
    const idx       = parseInt(row.dataset.idx);
    const newName   = row.querySelector('input[type="text"]').value.trim();
    const newGender = row.querySelector('.gender-btn').textContent.trim();
    const isLeft    = row.querySelector('.active-toggle').classList.contains('inactive');
    if (newName) players[idx].name = newName;
    players[idx].gender = newGender;
    if (skillMode) players[idx].skill = readSkill(row);
    players[idx].active = !isLeft;
  });

  // Add new players
  const addPlayer = (name, gender, skill = 2) => {
    players.push({ name, gender, active: true, skill: [1, 2, 3].includes(+skill) ? +skill : 2 });
    sitOutCnt.push(0);
    partnerCnt.forEach(r => r.push(0));
    partnerCnt.push(new Array(players.length).fill(0));
    opponentCnt.forEach(r => r.push(0));
    opponentCnt.push(new Array(players.length).fill(0));
    return players.length - 1;
  };
  const readRow = row => ({
    name:   row.querySelector('input[type="text"]').value.trim(),
    gender: row.querySelector('.gender-btn').textContent.trim(),
    skill:  readSkill(row)
  });
  const newRows = Array.from(document.querySelectorAll('#edit-player-list .player-row[data-new]'));

  if (fixedMode) {
    const groups = {};
    newRows.forEach(r => { (groups[r.dataset.pairKey] = groups[r.dataset.pairKey] || []).push(r); });
    Object.values(groups).forEach(([r1, r2]) => {
      const a = readRow(r1), b = readRow(r2);
      if (!a.name || !b.name) return;
      pairs.push([addPlayer(a.name, a.gender, a.skill), addPlayer(b.name, b.gender, b.skill)]);
    });
  } else {
    newRows.forEach(row => {
      const { name, gender, skill } = readRow(row);
      if (name) addPlayer(name, gender, skill);
    });
  }

  renderSessionStats();
  reRenderAllRounds();
  hideEditPlayers();
  updateRoundActions();
  saveState();
}

// ── Algorithm ─────────────────────────────────────────────────
//
// Each round is chosen in three coupled steps that are optimised together:
//   1. Sit-outs   – fair rotation first: whoever has played most sits next, and nobody sits twice in
//                   a row unless unavoidable. Only players tied at the cut line are left to the optimiser.
//   2. Partners   – never partner someone you've already partnered (hard-weighted; only breaks when the
//                   history makes a fresh pairing impossible).
//   3. Courts     – group the pairs into foursomes so players meet as few already-met players as possible,
//                   with the gender-mix preference as a soft weight.

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const sq = n => n * n;

// Any prior meeting (as partners or opponents) counts and outranks the gender penalty (1000);
// partnering the same person again is effectively forbidden: it outweighs every other term combined.
const REPEAT_MEET_W    = 1500;
const REPEAT_PARTNER_W = 1000000;
const GENDER_W         = 1000;     // 3-1 split, or men's team vs women's team
const SAME_SEX_W       = 250;      // MM v MM / WW v WW: fine, but mixed v mixed is preferred
const LAST_CLUSTER_W   = 500;
const SKILL_W          = 300;      // per squared point of team-strength gap, only when skill levels are on

function splitRepeatScore(a, b, c, d) {
  const met = (x, y) => partnerCnt[x][y] + opponentCnt[x][y];
  return REPEAT_MEET_W * (sq(met(a, b)) + sq(met(c, d)) + sq(met(a, c)) +
                          sq(met(a, d)) + sq(met(b, c)) + sq(met(b, d))) +
         REPEAT_PARTNER_W * (sq(partnerCnt[a][b]) + sq(partnerCnt[c][d]));
}

function lastCourtClusterScore(four) {
  const c = four.map(id => lastRoundCourtMap[id]);
  for (let i = 0; i < 4; i++) {
    if (c[i] === undefined) continue;
    let same = 0;
    for (let j = 0; j < 4; j++) if (c[j] === c[i]) same++;
    if (same >= 3) return LAST_CLUSTER_W;   // 3 or 4 of them shared a court last round
  }
  return 0;
}

// Skill levels only matter when switched on and not everyone has the same level; otherwise this is 0 and
// every score is exactly what it was without skill levels.
function skillActive() {
  if (!skillMode) return false;
  const ids = getActiveIds();
  return ids.some(i => skillOf(i) !== skillOf(ids[0]));
}
const skillOf = id => (players[id] && [1, 2, 3].includes(+players[id].skill) ? +players[id].skill : 2);

// Lopsided teams: |(sA + sB) - (sC + sD)|. 0 when balanced, 1 light, 2 clear, 4 = two strong v two weak.
function splitSkillScore(a, b, c, d) {
  if (!skillActive()) return 0;
  return SKILL_W * sq((skillOf(a) + skillOf(b)) - (skillOf(c) + skillOf(d)));
}

function splitGenderScore(a, b, c, d) {
  const teamAMixed = players[a].gender !== players[b].gender;
  const teamBMixed = players[c].gender !== players[d].gender;
  if (teamAMixed && teamBMixed) return 0;                                             // mixed pair vs mixed pair
  if (!teamAMixed && !teamBMixed && players[a].gender === players[c].gender) return SAME_SEX_W; // all one gender
  return GENDER_W;                                                                    // 3-1 split, or men-team vs women-team
}

function bestFoursomeSplit(four) {
  const [a, b, c, d] = four;
  const options = [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]];
  let best = null, bestScore = Infinity;
  for (const [pA, pB] of options) {
    const s = splitRepeatScore(pA[0], pA[1], pB[0], pB[1]) + splitGenderScore(pA[0], pA[1], pB[0], pB[1]) +
              splitSkillScore(pA[0], pA[1], pB[0], pB[1]);
    if (s < bestScore) { bestScore = s; best = [pA, pB]; }
  }
  return { court: best, score: bestScore };
}

function scoreFoursome(four) {
  const { court, score } = bestFoursomeSplit(four);
  return { court, score: score + lastCourtClusterScore(four) };
}

// Allocation-free equivalent of scoreFoursome(four).score – this is the optimiser's inner loop.
function foursomeScore(four) {
  const a = four[0], b = four[1], c = four[2], d = four[3];
  const pa = partnerCnt[a], pb = partnerCnt[b], pc = partnerCnt[c];
  const oa = opponentCnt[a], ob = opponentCnt[b], oc = opponentCnt[c];
  const mab = pa[b] + oa[b], mac = pa[c] + oa[c], mad = pa[d] + oa[d];
  const mbc = pb[c] + ob[c], mbd = pb[d] + ob[d], mcd = pc[d] + oc[d];
  const meets = REPEAT_MEET_W * (mab * mab + mac * mac + mad * mad + mbc * mbc + mbd * mbd + mcd * mcd);
  const ga = players[a].gender, gb = players[b].gender, gc = players[c].gender, gd = players[d].gender;
  const gender = (x, y, z, w) => {                 // same rule as splitGenderScore
    const xm = x !== y, zm = z !== w;
    return xm && zm ? 0 : (!xm && !zm && x === z ? SAME_SEX_W : GENDER_W);
  };
  const skill = (x, y, z, w) => skillActive() ? SKILL_W * sq((skillOf(x) + skillOf(y)) - (skillOf(z) + skillOf(w))) : 0;
  const s1 = REPEAT_PARTNER_W * (pa[b] * pa[b] + pc[d] * pc[d]) + gender(ga, gb, gc, gd) + skill(a, b, c, d);   // ab | cd
  const s2 = REPEAT_PARTNER_W * (pa[c] * pa[c] + pb[d] * pb[d]) + gender(ga, gc, gb, gd) + skill(a, c, b, d);   // ac | bd
  const s3 = REPEAT_PARTNER_W * (pa[d] * pa[d] + pb[c] * pb[c]) + gender(ga, gd, gb, gc) + skill(a, d, b, c);   // ad | bc
  return meets + Math.min(s1, s2, s3) + lastCourtClusterScore(four);
}

function courtsScore(courts) {
  return courts.reduce((s, [[a, b], [c, d]]) =>
    s + splitRepeatScore(a, b, c, d) + splitGenderScore(a, b, c, d) + splitSkillScore(a, b, c, d), 0);
}

function applyRoundCounts(sitIds, courtsArr) {
  sitIds.forEach(id => sitOutCnt[id]++);
  courtsArr.forEach(([pA, pB]) => {
    const [a1, a2] = pA, [b1, b2] = pB;
    partnerCnt[a1][a2]++; partnerCnt[a2][a1]++;
    partnerCnt[b1][b2]++; partnerCnt[b2][b1]++;
    opponentCnt[a1][b1]++; opponentCnt[b1][a1]++;
    opponentCnt[a1][b2]++; opponentCnt[b2][a1]++;
    opponentCnt[a2][b1]++; opponentCnt[b1][a2]++;
    opponentCnt[a2][b2]++; opponentCnt[b2][a2]++;
  });
}

// The counters are pure functions of the rounds, so after any edit (swap, regenerate) they are rebuilt from
// scratch rather than patched – nothing can drift or be double counted.
function rebuildHistory() {
  const n = players.length;
  sitOutCnt   = new Array(n).fill(0);
  partnerCnt  = Array.from({ length: n }, () => new Array(n).fill(0));
  opponentCnt = Array.from({ length: n }, () => new Array(n).fill(0));
  rounds.forEach(r => applyRoundCounts(r.sitOuts, r.courts));
}

// What a round "looks like", for Regenerate: its partnerships, its matches, and a key for exact equality.
function layoutSignature(courts, sitIds) {
  const pk = ([x, y]) => (x < y ? x + '-' + y : y + '-' + x);
  const partners = new Set(), matches = new Set();
  courts.forEach(([pA, pB]) => {
    const a = pk(pA), b = pk(pB);
    partners.add(a); partners.add(b);
    matches.add(a < b ? a + '|' + b : b + '|' + a);
  });
  const key = [...matches].sort().join(';') + '#' + [...sitIds].sort((x, y) => x - y).join(',');
  return { partners, matches, key };
}

// How many partnerships / matches a candidate shares with the round being replaced.
function layoutOverlap(sig, avoid) {
  let n = 0;
  sig.partners.forEach(p => { if (avoid.partners.has(p)) n++; });
  sig.matches.forEach(m => { if (avoid.matches.has(m)) n++; });
  return n;
}

// Fair sit-out rotation. Whoever has played the most rounds sits next (so a late joiner, who has played
// none, is never benched first), and last round's sit-outs go to the back of the queue. Players strictly
// ahead of the cut line must sit; those tied exactly at it are "free" – the optimiser picks which
// `need` of them sit, so fairness is never traded away but the pairing still gets a choice.
function sitOutTiers(activeIds, numSit) {
  if (numSit <= 0) return { forced: [], free: [], need: 0, mustPlay: [...activeIds] };
  const played = new Array(players.length).fill(0);
  rounds.forEach(r => r.courts.forEach(([pA, pB]) => { [...pA, ...pB].forEach(id => { played[id]++; }); }));
  const lastSit = rounds.length > 0 ? new Set(rounds[rounds.length - 1].sitOuts) : new Set();
  const key = id => played[id] * 2 + (lastSit.has(id) ? 0 : 1);   // higher key sits first
  const order = [...activeIds].sort((a, b) => key(b) - key(a));
  const cut   = key(order[numSit - 1]);
  const forced   = order.filter(id => key(id) > cut);
  const free     = order.filter(id => key(id) === cut);
  const mustPlay = order.filter(id => key(id) < cut);
  return { forced, free, need: numSit - forced.length, mustPlay };
}

// Randomised-restart simulated annealing over swaps (court slot <-> court slot, court slot <-> bench),
// each restart finished with a steepest-descent pass so it always ends in a true local optimum.
// `fours` holds the players on court (each foursome later takes its best split into pairs);
// `bench` holds the free-tier players currently sitting out.
function optimiseRound(mustPlay, free, need, restarts = 12, iters = 1500, stopAtZero = false) {
  const freeSet = new Set(free);
  const nf      = Math.floor((mustPlay.length + free.length - need) / 4);
  const results = [];
  let bestTotal = Infinity;

  for (let rs = 0; rs < restarts && !(stopAtZero && bestTotal === 0); rs++) {
    const pool  = shuffle([...free]);
    const bench = pool.slice(0, need);
    const flat  = shuffle([...mustPlay, ...pool.slice(need)]);
    const fours = [];
    for (let i = 0; i < nf; i++) fours.push(flat.slice(i * 4, i * 4 + 4));
    const sc    = fours.map(foursomeScore);
    let cur     = sc.reduce((a, b) => a + b, 0);
    let rsBest  = fours.map(f => [...f]), rsBenchBest = [...bench], rsTotal = cur;

    const trySwap = (i, pi, j, pj, temp) => {          // j === -1 means "swap with bench slot pj"
      const x = fours[i][pi];
      if (j < 0) {
        const y = bench[pj];
        fours[i][pi] = y;
        const ni = foursomeScore(fours[i]);
        const delta = ni - sc[i];
        if (delta <= 0 || Math.random() < Math.exp(-delta / temp)) { sc[i] = ni; bench[pj] = x; cur += delta; return true; }
        fours[i][pi] = x;
        return false;
      }
      const y = fours[j][pj];
      fours[i][pi] = y; fours[j][pj] = x;
      const ni = foursomeScore(fours[i]), nj = foursomeScore(fours[j]);
      const delta = ni + nj - sc[i] - sc[j];
      if (delta <= 0 || Math.random() < Math.exp(-delta / temp)) { sc[i] = ni; sc[j] = nj; cur += delta; return true; }
      fours[i][pi] = x; fours[j][pj] = y;
      return false;
    };
    const snapshot = () => {
      if (cur < rsTotal) { rsTotal = cur; rsBest = fours.map(f => [...f]); rsBenchBest = [...bench]; }
    };

    for (let it = 0; it < iters && rsTotal > 0; it++) {
      const temp = 1500 * (1 - it / iters) + 20;
      const i = Math.floor(Math.random() * nf), pi = Math.floor(Math.random() * 4);
      if (need > 0 && Math.random() < 0.25) {
        if (freeSet.has(fours[i][pi])) trySwap(i, pi, -1, Math.floor(Math.random() * need), temp);
      } else if (nf > 1) {
        let j = Math.floor(Math.random() * (nf - 1)); if (j >= i) j++;
        trySwap(i, pi, j, Math.floor(Math.random() * 4), temp);
      }
      snapshot();
    }

    // steepest-descent polish from the best state this restart found
    for (let i = 0; i < nf; i++) fours[i] = [...rsBest[i]];
    bench.length = 0; rsBenchBest.forEach(b => bench.push(b));
    sc.length = 0; fours.forEach(f => sc.push(foursomeScore(f))); cur = sc.reduce((a, b) => a + b, 0);
    for (let improved = true, guard = 0; improved && guard < 50; guard++) {
      improved = false;
      for (let i = 0; i < nf; i++) for (let pi = 0; pi < 4; pi++) {
        for (let j = i + 1; j < nf; j++) for (let pj = 0; pj < 4; pj++) {
          const x = fours[i][pi], y = fours[j][pj];
          fours[i][pi] = y; fours[j][pj] = x;
          const ni = foursomeScore(fours[i]), nj = foursomeScore(fours[j]);
          if (ni + nj < sc[i] + sc[j]) { cur += ni + nj - sc[i] - sc[j]; sc[i] = ni; sc[j] = nj; improved = true; }
          else { fours[i][pi] = x; fours[j][pj] = y; }
        }
        if (freeSet.has(fours[i][pi])) for (let k = 0; k < need; k++) {
          const x = fours[i][pi], y = bench[k];
          fours[i][pi] = y;
          const ni = foursomeScore(fours[i]);
          if (ni < sc[i]) { cur += ni - sc[i]; sc[i] = ni; bench[k] = x; improved = true; }
          else fours[i][pi] = x;
        }
      }
    }
    results.push({ fours: fours.map(f => [...f]), bench: [...bench], score: cur });
    bestTotal = Math.min(bestTotal, cur);
  }
  return results.sort((a, b) => a.score - b.score);
}

// Temporarily swaps the global history so the real counts are untouched.
function rolloutRounds(sitIds, courts, future) {
  const saved = { sitOutCnt, partnerCnt, opponentCnt, rounds, lastRoundCourtMap };
  try {
    sitOutCnt   = [...sitOutCnt];
    partnerCnt  = partnerCnt.map(r => [...r]);
    opponentCnt = opponentCnt.map(r => [...r]);
    rounds      = [...rounds];
    applyRoundCounts(sitIds, courts);
    rounds.push({ courts, sitOuts: sitIds });

    let total = 0;
    for (let f = 0; f < future; f++) {
      buildLastRoundCourtMap();
      const ids   = getActiveIds();
      const tiers = sitOutTiers(ids, ids.length - getEffectiveCourts() * 4);
      const opt   = optimiseRound(tiers.mustPlay, tiers.free, tiers.need, ROLLOUT_RESTARTS, ROLLOUT_ITERS, true)[0];
      const c     = opt.fours.map(f4 => scoreFoursome(f4).court);
      const sit   = [...tiers.forced, ...opt.bench];
      total += courtsScore(c);
      applyRoundCounts(sit, c);
      rounds.push({ courts: c, sitOuts: sit });
    }
    return total;
  } finally {
    ({ sitOutCnt, partnerCnt, opponentCnt, rounds, lastRoundCourtMap } = saved);
  }
}

// Many different rounds are equally good right now, but they leave different futures: some strand
// later rounds with forced repeats. So the best few candidates are each scored by how well
// quick playouts of the next few rounds go.
const LOOKAHEAD_CANDIDATES = 12;
const LOOKAHEAD_ROUNDS     = 4;
const LOOKAHEAD_ROLLS      = 3;
const ROLLOUT_RESTARTS     = 1;
const ROLLOUT_ITERS        = 800;

const REGEN_OVERLAP_W = 250;   // per partnership/match reused when regenerating (below a repeat meeting, 1500)

function planRound(effectiveCourts, avoid = null) {
  const activeIds = getActiveIds();
  const numSit    = activeIds.length - effectiveCourts * 4;
  const tiers     = sitOutTiers(activeIds, numSit);
  let cands       = optimiseRound(tiers.mustPlay, tiers.free, tiers.need, avoid ? 30 : 12);
  // Still forced to repeat a partnership? Search much harder before accepting that it's genuinely impossible.
  if (cands[0].score >= REPEAT_PARTNER_W) cands = optimiseRound(tiers.mustPlay, tiers.free, tiers.need, 80, 3000);

  // Regenerating: drop candidates identical to the round being replaced and nudge away from reusing its
  // partnerships/matches (only when nothing else exists do we fall back to the same line-up).
  let pool = cands.map(c => {
    const courts = c.fours.map(f => scoreFoursome(f).court);
    const sitIds = [...tiers.forced, ...c.bench];
    const sig    = avoid ? layoutSignature(courts, sitIds) : null;
    return { ...c, courts, sitIds, sig, adj: c.score + (avoid ? REGEN_OVERLAP_W * layoutOverlap(sig, avoid) : 0) };
  });
  if (avoid) {
    const fresh = pool.filter(c => c.sig.key !== avoid.key);
    if (fresh.length) pool = fresh;
  }
  pool.sort((a, b) => a.adj - b.adj);
  const floor = pool[0].adj;

  let best = null, bestScore = Infinity;
  for (const cand of pool.slice(0, LOOKAHEAD_CANDIDATES)) {
    if (cand.adj > floor + 3 * GENDER_W) break;
    const courts = cand.courts;
    const sitIds = cand.sitIds;
    let score = cand.adj * 2;
    if (LOOKAHEAD_ROUNDS > 0) {
      let min = Infinity, sum = 0;
      for (let k = 0; k < LOOKAHEAD_ROLLS; k++) {
        const c = rolloutRounds(sitIds, courts, LOOKAHEAD_ROUNDS);
        min = Math.min(min, c); sum += c;
      }
      score += min + 0.1 * (sum / LOOKAHEAD_ROLLS);
    }
    if (score < bestScore) { bestScore = score; best = { sitIds, courts }; }
  }
  return { sitIds: best.sitIds, courts: assignCourts(best.courts) };
}

// ── Court rotation ────────────────────────────────────────────

function courtOf(round, id) {
  return round.courts.findIndex(([pA, pB]) => pA.includes(id) || pB.includes(id));
}

function courtStreak(id, court) {
  let s = 0;
  for (let r = rounds.length - 1; r >= 0; r--) {
    if (courtOf(rounds[r], id) !== court) break;
    s++;
  }
  return s;
}

function courtTotal(id, court) {
  return rounds.filter(r => courtOf(r, id) === court).length;
}

// Two in a row is free; the penalty grows quickly after that.
function courtCost(four, court) {
  return four.reduce((sum, id) => {
    const s = courtStreak(id, court);
    return sum + (s >= 2 ? 100 * sq(s - 1) : 0) + 10 * courtTotal(id, court);
  }, 0);
}

// Brute-force over court orderings; fine for the handful of courts a club has.
function assignCourts(courts) {
  const n     = courts.length;
  const fours = courts.map(([pA, pB]) => [...pA, ...pB]);
  let bestPerm = null, bestCost = Infinity;
  (function permute(perm, used) {
    if (perm.length === n) {
      const cost = perm.reduce((s, c, f) => s + courtCost(fours[f], c), 0);
      if (cost < bestCost) { bestCost = cost; bestPerm = [...perm]; }
      return;
    }
    for (let c = 0; c < n; c++) {
      if (used.has(c)) continue;
      used.add(c); perm.push(c);
      permute(perm, used);
      perm.pop(); used.delete(c);
    }
  })([], new Set());
  const out = new Array(n);
  bestPerm.forEach((c, f) => { out[c] = courts[f]; });
  return out;
}

// ── Fixed pairs ────────────────────────────────────────────────

// The planner works on pair indices (0..n-1) with opp[i][j] = times pair i has faced pair j.

// Same fairness rule as individual mode: the pair that has played most sits next (so a late-joining pair
// is never benched first), and last round's sit-outs go to the back of the queue.
function pickSitPairs(n, numSit, played, lastSit) {
  if (numSit <= 0) return [];
  const score = u => -2 * played[u] + (lastSit.has(u) ? 1 : 0);   // lowest score sits
  return shuffle([...Array(n).keys()]).sort((a, b) => score(a) - score(b)).slice(0, numSit);
}

// Most-constrained-first greedy: the pair with the fewest unplayed opponents left picks first.
function matchUnits(units, opp, tries) {
  let best = null, bestCost = Infinity;
  for (let t = 0; t < tries && bestCost > 0; t++) {
    const left = shuffle([...units]);
    const matches = [];
    let cost = 0;
    while (left.length) {
      let ui = 0, fewest = Infinity;
      left.forEach((u, k) => {
        const fresh = left.filter(v => v !== u && opp[u][v] === 0).length;
        if (fresh < fewest) { fewest = fresh; ui = k; }
      });
      const [u] = left.splice(ui, 1);
      let vi = 0;
      for (let k = 1; k < left.length; k++) if (opp[u][left[k]] < opp[u][left[vi]]) vi = k;
      const [v] = left.splice(vi, 1);
      matches.push([u, v]);
      cost += sq(opp[u][v]);
    }
    if (cost < bestCost) { bestCost = cost; best = matches; }
  }
  return { matches: best, cost: bestCost };
}

function applyPlanRound(opp, played, matches) {
  matches.forEach(([u, v]) => { opp[u][v]++; opp[v][u]++; played[u]++; played[v]++; });
}

// Plays out `future` more rounds greedily and returns the repeat matchups they accumulate.
function rolloutCost(n, courts, opp, played, lastSit, future) {
  opp  = opp.map(r => [...r]);
  played = [...played];
  let total = 0;
  for (let r = 0; r < future; r++) {
    const sit     = pickSitPairs(n, n - courts * 2, played, lastSit);
    const sitSet  = new Set(sit);
    const playing = [...Array(n).keys()].filter(u => !sitSet.has(u));
    const { matches, cost } = matchUnits(playing, opp, 3);
    total += cost;
    applyPlanRound(opp, played, matches);
    lastSit = sitSet;
  }
  return total;
}

// Greedy round-by-round matching can strand the last rounds with forced repeats, so each
// candidate round is scored by how well random playouts of the remaining rounds go.
function planFixedRound(activePairs, courts, avoid = null) {
  const n        = activePairs.length;
  const opp0     = activePairs.map(p => activePairs.map(q => opponentCnt[p[0]][q[0]]));
  const played0    = activePairs.map(p => rounds.filter(r => r.courts.some(([pA, pB]) => pA.includes(p[0]) || pB.includes(p[0]))).length);   // games played; partners always play together
  const lastIds  = rounds.length > 0 ? new Set(rounds[rounds.length - 1].sitOuts) : new Set();
  const lastSit0 = new Set(activePairs.map((p, i) => i).filter(i => lastIds.has(activePairs[i][0])));
  const future   = Math.min(8, Math.max(0, n - rounds.length - 1));   // aim for one round-robin's worth
  const trials   = n <= 12 ? 60 : 15;
  const rolls    = n <= 12 ? 8 : 3;

  let best = null, bestScore = Infinity, fallback = null;
  for (let t = 0; t < (avoid ? trials * 2 : trials); t++) {
    const sit     = pickSitPairs(n, n - courts * 2, played0, lastSit0);
    const sitSet  = new Set(sit);
    const playing = [...Array(n).keys()].filter(u => !sitSet.has(u));
    const { matches, cost } = matchUnits(playing, opp0, 6);
    let pen = 0;
    if (avoid) {   // regenerating: skip the identical line-up, lightly penalise re-using its matches
      const sig = layoutSignature(matches.map(([u, v]) => [[...activePairs[u]], [...activePairs[v]]]), sit.flatMap(u => activePairs[u]));
      if (sig.key === avoid.key) { if (!fallback) fallback = { matches, sit }; continue; }
      pen = 4 * layoutOverlap(sig, avoid);
    }
    if (cost * 10 + pen > bestScore) continue;

    let score = cost * 10 + pen;
    if (future > 0) {
      const opp  = opp0.map(r => [...r]);
      const played = [...played0];
      applyPlanRound(opp, played, matches);
      let min = Infinity, sum = 0;
      for (let k = 0; k < rolls; k++) {
        const c = rolloutCost(n, courts, opp, played, sitSet, future);
        min = Math.min(min, c); sum += c;
      }
      score += min + 0.1 * (sum / rolls);
    }
    if (score < bestScore) { bestScore = score; best = { matches, sit }; }
  }

  if (!best) best = fallback;
  return {
    courts:   best.matches.map(([u, v]) => [[...activePairs[u]], [...activePairs[v]]]),
    sitPairs: best.sit.map(u => activePairs[u])
  };
}

// Fixed pairs with skill levels: pair strength = sum of its two players. Hill-climb by swapping whole pairs
// between courts, or a playing pair with a sitting pair of the same sit-out tier (so sit-out fairness is kept),
// as long as repeat meetings don't get worse and the strength gaps shrink. No-op when skill levels are off.
function balanceFixedPairs(courtsArr, sitIds) {
  if (!skillActive() || courtsArr.length === 0) return { courts: courtsArr, sitIds };
  const key = pr => pr.join('-');
  const courts = courtsArr.map(([a, b]) => [key(a), key(b)]);
  const byKey = {};
  courtsArr.flat().forEach(pr => { byKey[key(pr)] = pr; });
  let bench = [];
  for (let i = 0; i < sitIds.length; i += 2) { const pr = [sitIds[i], sitIds[i + 1]]; bench.push(key(pr)); byKey[key(pr)] = pr; }
  const strength = k => skillOf(byKey[k][0]) + skillOf(byKey[k][1]);
  const met = (x, y) => opponentCnt[byKey[x][0]][byKey[y][0]];
  const cost = () => {
    let rep = 0, sk = 0;
    courts.forEach(([x, y]) => { rep += sq(met(x, y)); sk += SKILL_W * sq(strength(x) - strength(y)); });
    return { rep, sk };
  };
  // same tier = same games played and same "sat last round" status, i.e. interchangeable for fairness
  const playedOf = k => rounds.filter(r => r.courts.flat(2).includes(byKey[k][0])).length;
  const lastSit = rounds.length ? new Set(rounds[rounds.length - 1].sitOuts) : new Set();
  const tier = k => playedOf(k) * 2 + (lastSit.has(byKey[k][0]) ? 0 : 1);

  for (let improved = true, guard = 0; improved && guard < 30; guard++) {
    improved = false;
    const slots = [];
    courts.forEach((c, ci) => c.forEach((_, pi) => slots.push([ci, pi])));
    const get = ([ci, pi]) => courts[ci][pi];
    const set = ([ci, pi], v) => { courts[ci][pi] = v; };
    const better = before => { const now = cost(); return now.rep < before.rep || (now.rep === before.rep && now.sk < before.sk); };
    for (let i = 0; i < slots.length && !improved; i++) for (let j = i + 1; j < slots.length && !improved; j++) {
      if (slots[i][0] === slots[j][0]) continue;
      const before = cost(), a = get(slots[i]), b = get(slots[j]);
      set(slots[i], b); set(slots[j], a);
      if (better(before)) improved = true; else { set(slots[i], a); set(slots[j], b); }
    }
    for (let i = 0; i < slots.length && !improved; i++) for (let k = 0; k < bench.length && !improved; k++) {
      const a = get(slots[i]);
      if (tier(a) !== tier(bench[k])) continue;
      const before = cost(), b = bench[k];
      set(slots[i], b); bench[k] = a;
      if (better(before)) improved = true; else { set(slots[i], a); bench[k] = b; }
    }
  }
  return { courts: courts.map(([x, y]) => [byKey[x], byKey[y]]), sitIds: bench.flatMap(k => byKey[k]) };
}

function generateNextRound(avoid = null) {
  const effectiveCourts = getEffectiveCourts();
  let sitIds, courtsArr;

  buildLastRoundCourtMap();
  if (fixedMode) {
    const plan = planFixedRound(getActivePairs(), effectiveCourts, avoid);
    sitIds    = plan.sitPairs.flat();
    courtsArr = assignCourts(plan.courts);
    if (skillActive()) ({ courts: courtsArr, sitIds } = balanceFixedPairs(courtsArr, sitIds));
  } else {
    const plan = planRound(effectiveCourts, avoid);
    sitIds    = plan.sitIds;
    courtsArr = plan.courts;
  }

  applyRoundCounts(sitIds, courtsArr);

  const round = { number: rounds.length + 1, courts: courtsArr, sitOuts: sitIds, scores: courtsArr.map(() => [null, null]) };
  rounds.push(round);
  reRenderAllRounds();
  updateRoundActions();
  saveState();
}

// Only the latest round can be regenerated: nothing later depends on it, so discarding it and rebuilding
// the history from the remaining rounds keeps every count, sit-out and score consistent.
function hasScores(round, ci) {
  const list = ci === undefined ? (round.scores || []) : [round.scores && round.scores[ci]];
  return list.some(s => s && (s[0] != null || s[1] != null));
}

function regenerateLatestRound() {
  if (rounds.length === 0) return;
  const last = rounds[rounds.length - 1];
  if (hasScores(last) && !confirm('Regenerating will discard the scores entered for this round. Continue?')) return;
  const avoid = layoutSignature(last.courts, last.sitOuts);
  rounds.pop();
  rebuildHistory();
  generateNextRound(avoid);
}

// Cycles one match through its three possible partnerships: (A+B v C+D) -> (A+C v B+D) -> (A+D v B+C).
function nextPairing([pA, pB]) {
  const [w, x, y, z] = [...pA, ...pB].sort((p, q) => p - q);
  const options = [[[w, x], [y, z]], [[w, y], [x, z]], [[w, z], [x, y]]];
  const wTeam   = pA.includes(w) ? pA : pB;
  const partner = wTeam[0] === w ? wTeam[1] : wTeam[0];
  const idx     = partner === x ? 0 : partner === y ? 1 : 2;
  return options[(idx + 1) % 3];
}

function swapPartners(roundNumber, ci) {
  if (fixedMode) return;   // pairs are fixed in this mode
  const round = rounds.find(r => r.number === roundNumber);
  if (!round || !round.courts[ci]) return;
  if (hasScores(round, ci) && !confirm('Swapping partners will clear the score for this match. Continue?')) return;
  round.courts[ci] = nextPairing(round.courts[ci]);
  if (round.scores) round.scores[ci] = [null, null];
  rebuildHistory();
  reRenderAllRounds();
  saveState();
}

// ── Tap-to-swap players across courts / sit-outs ───────────────
// Tap a player chip to select it, then tap another chip in the same round (another court, the same court, or
// the sitting-out list) to swap the two. In fixed-pairs mode whole pairs are swapped instead.
let swapSel = null;   // { round, id }

function tapSwap(roundNumber, id) {
  if (!swapSel || swapSel.round !== roundNumber) { swapSel = { round: roundNumber, id }; reRenderAllRounds(); return; }
  if (swapSel.id === id) { swapSel = null; reRenderAllRounds(); return; }
  const first = swapSel.id;
  swapSel = null;
  swapPlayersInRound(roundNumber, first, id);
}

function cancelSwapSelection() {
  if (!swapSel) return;
  swapSel = null;
  reRenderAllRounds();
}

// Where a player is in a round: { court, team, pos } or { sit: index } (or null).
function locateInRound(round, id) {
  for (let ci = 0; ci < round.courts.length; ci++)
    for (let t = 0; t < 2; t++) {
      const pos = round.courts[ci][t].indexOf(id);
      if (pos >= 0) return { court: ci, team: t, pos };
    }
  const si = round.sitOuts.indexOf(id);
  return si >= 0 ? { sit: si } : null;
}

function swapPlayersInRound(roundNumber, a, b) {
  const round = rounds.find(r => r.number === roundNumber);
  if (!round || a === b) { reRenderAllRounds(); return false; }
  const la = locateInRound(round, a), lb = locateInRound(round, b);
  if (!la || !lb) { reRenderAllRounds(); return false; }

  // fixed pairs: swap whole pairs, so both partners move together
  let moves;
  if (fixedMode) {
    const pairOf = id => pairs.find(p => p.includes(id));
    const pa = pairOf(a), pb = pairOf(b);
    if (!pa || !pb || pa === pb) { reRenderAllRounds(); return false; }
    moves = pa.map((id, k) => [id, pb[k]]);
  } else {
    moves = [[a, b]];
  }

  const affected = new Set();
  moves.flat().forEach(id => { const l = locateInRound(round, id); if (l && l.court !== undefined) affected.add(l.court); });
  const scored = [...affected].some(ci => hasScores(round, ci));
  if (scored && !confirm('Swapping will clear the score of the affected match' + (affected.size > 1 ? 'es' : '') + '. Continue?')) {
    reRenderAllRounds(); return false;
  }

  const put = (loc, id) => { if (loc.court !== undefined) round.courts[loc.court][loc.team][loc.pos] = id; else round.sitOuts[loc.sit] = id; };
  moves.forEach(([x, y]) => {
    const lx = locateInRound(round, x), ly = locateInRound(round, y);
    put(lx, y); put(ly, x);
  });
  if (scored) affected.forEach(ci => { round.scores[ci] = [null, null]; });
  rebuildHistory();
  renderSessionStats();
  reRenderAllRounds();
  saveState();
  return true;
}

// ── Render ────────────────────────────────────────────────────

// With roundNumber, the chip can be tapped to swap players (see tapSwap).
function chip(id, roundNumber) {
  const p = players[id];
  const tag = skillMode ? `<sup class="skill-tag">${skillOf(id)}</sup>` : '';
  if (roundNumber === undefined) return `<span class="player-chip ${p.gender === 'M' ? 'm' : 'f'}">${esc(p.name)}${tag}</span>`;
  const sel = swapSel && swapSel.round === roundNumber && swapSel.id === id ? ' swap-selected' : '';
  return `<span class="player-chip tappable ${p.gender === 'M' ? 'm' : 'f'}${sel}" role="button"
        title="Tap, then tap another player in this round to swap them" onclick="tapSwap(${roundNumber}, ${id})">${esc(p.name)}${tag}</span>`;
}

// Meeting counts as they stood at the end of round `upTo`, so a round only warns about repeats that
// had already happened by then (the global counters include every later round too).
function historyThrough(upTo) {
  const key = (x, y) => (x < y ? x + '-' + y : y + '-' + x);
  const partner = {}, opp = {};
  const bump = (m, x, y) => { m[key(x, y)] = (m[key(x, y)] || 0) + 1; };
  rounds.filter(r => r.number <= upTo).forEach(r => r.courts.forEach(([[a1, a2], [b1, b2]]) => {
    bump(partner, a1, a2); bump(partner, b1, b2);
    [[a1, b1], [a1, b2], [a2, b1], [a2, b2]].forEach(([x, y]) => bump(opp, x, y));
  }));
  return { partner: (x, y) => partner[key(x, y)] || 0, opp: (x, y) => opp[key(x, y)] || 0 };
}

function badge(a, b, hist) {
  if (fixedMode)                              return '<span class="pair-badge badge-same">Fixed pair</span>';
  if (hist.partner(a, b) > 1)                 return '<span class="pair-badge badge-repeat">⚠ Repeat</span>';
  if (players[a].gender !== players[b].gender) return '<span class="pair-badge badge-mixed">Mixed</span>';
  return '<span class="pair-badge badge-same">Same sex</span>';
}

function matchHasRepeat(pA, pB, hist) {
  const [a1, a2] = pA, [b1, b2] = pB;
  if (fixedMode) return hist.opp(a1, b1) > 1;
  const ids = [a1, a2, b1, b2];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (hist.partner(ids[i], ids[j]) + hist.opp(ids[i], ids[j]) > 1) return true;
    }
  }
  return false;
}

function roundHtml(round) {
  const hist = historyThrough(round.number);
  let courtsHtml = '';
  round.courts.forEach(([pA, pB], ci) => {
    const [a1, a2] = pA, [b1, b2] = pB;
    const repeatWarn = matchHasRepeat(pA, pB, hist)
    ? `<div class="match-repeat-warn">⚠ ${fixedMode ? 'These pairs have' : 'Some players in this match have'} played ${fixedMode ? 'each other' : 'together or against each other'} before</div>`
    : '';
    const sc = (round.scores && round.scores[ci]) || [null, null];
    const scoreInput = team => `<input type="number" min="0" inputmode="numeric" class="score-input" value="${sc[team] ?? ''}"
             data-round="${round.number}" data-court="${ci}" data-team="${team}" oninput="onScoreInput(this)">`;
    courtsHtml += `
      <div class="court-block">
        <div class="court-head">
          <div class="court-label">Court ${ci + 1}</div>
          ${fixedMode ? '' : `<button class="swap-btn no-print" title="Change who partners whom (cycles through the 3 pairings)"
                  onclick="swapPartners(${round.number}, ${ci})">&#8644; Swap partners</button>`}
        </div>
        <div class="match-line">
          ${chip(a1, round.number)} <span class="amp">&amp;</span> ${chip(a2, round.number)} ${badge(a1, a2, hist)}
          <span class="vs">vs</span>
          ${chip(b1, round.number)} <span class="amp">&amp;</span> ${chip(b2, round.number)} ${badge(b1, b2, hist)}
        </div>
        ${repeatWarn}
        <div class="score-row">Score ${scoreInput(0)} <span>&ndash;</span> ${scoreInput(1)}</div>
      </div>`;
  });
  const sitHtml = round.sitOuts.length
    ? `<div class="sit-out-bar"><strong>Sitting out:</strong> ${round.sitOuts.map(id => chip(id, round.number)).join(' ')}</div>`
    : '';
  const isLatest = round.number === rounds[rounds.length - 1].number;
  return `
    <div class="round-header"><span>ROUND ${round.number}</span>${isLatest
      ? '<button class="regen-btn no-print" title="Get a different line-up for this round" onclick="regenerateLatestRound()">&#8635; Regenerate</button>'
      : ''}</div>
    ${swapSel && swapSel.round === round.number
      ? `<div class="swap-hint no-print">Swapping <strong>${esc(players[swapSel.id].name)}</strong>${fixedMode ? ' (and their partner)' : ''} &ndash; tap another ${fixedMode ? 'pair' : 'player'} in this round, or tap them again to cancel.</div>`
      : ''}
    <div class="round-body">${courtsHtml}${sitHtml}</div>`;
}

function createRoundElement(round) {
  const div = document.createElement('div');
  div.className = 'round-card';
  div.innerHTML = roundHtml(round);
  return div;
}

function onScoreInput(input) {
  const round = rounds.find(r => r.number === parseInt(input.dataset.round));
  const ci    = parseInt(input.dataset.court);
  const v     = parseInt(input.value);
  round.scores = round.scores || [];
  const cur   = round.scores[ci] || [null, null];
  cur[parseInt(input.dataset.team)] = Number.isNaN(v) ? null : Math.max(0, v);
  round.scores[ci] = cur;
  renderLeaderboard();
  saveState();
}

function computeStandings() {
  const st = players.map((p, id) => ({ name: p.name, w: 0, d: 0, l: 0, gf: 0, ga: 0, played: false }));
  const tally = (p, gf, ga) => {
    p.played = true;
    p.gf += gf; p.ga += ga;
    if (gf > ga) p.w++; else if (gf < ga) p.l++; else p.d++;
  };
  rounds.forEach(r => r.courts.forEach(([pA, pB], ci) => {
    const s = r.scores && r.scores[ci];
    if (!s || s[0] == null || s[1] == null) return;
    pA.forEach(id => tally(st[id], s[0], s[1]));
    pB.forEach(id => tally(st[id], s[1], s[0]));
  }));
  const pts = p => p.w * 3 + p.d;
  return st.filter(p => p.played).sort((a, b) =>
    pts(b) - pts(a) || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.name.localeCompare(b.name));
}

function renderLeaderboard() {
  const el = document.getElementById('leaderboard');
  const st = computeStandings();
  if (st.length === 0) { el.innerHTML = ''; return; }
  const rows = st.map((p, i) => {
    const diff = p.gf - p.ga;
    return `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.w + p.d + p.l}</td>
      <td>${p.w}</td><td>${p.d}</td><td>${p.l}</td><td>${p.gf}</td><td>${p.ga}</td>
      <td>${diff > 0 ? '+' : ''}${diff}</td><td><strong>${p.w * 3 + p.d}</strong></td></tr>`;
  }).join('');
  el.innerHTML = `
    <div class="card">
      <div class="card-title">Leaderboard</div>
      <div class="lb-scroll">
        <table class="lb-table">
          <thead><tr><th>#</th><th>Player</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function reRenderAllRounds() {
  const c = document.getElementById('rounds-container');
  c.innerHTML = '';
  rounds.forEach(r => c.insertBefore(createRoundElement(r), c.firstChild));
  renderLeaderboard();
}

// ── Init ──────────────────────────────────────────────────────
(function () {
  const cfg = window.SESSION_CONFIG;
  restoreState();
  if (getSetupRows().length === 0)
    for (let i = 0; i < cfg.defaultPlayers; i++) addPlayerRow();
  refreshHints();
  // tapping anywhere that isn't a player chip cancels a pending swap selection
  if (typeof document.addEventListener === 'function')
    document.addEventListener('click', e => {
      if (swapSel && !(e.target && e.target.closest && e.target.closest('.player-chip.tappable'))) cancelSwapSelection();
    });
})();