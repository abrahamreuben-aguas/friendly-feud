import { livePublisher, watchRoom } from './live.js';
import { moveRound, strikesForTeam, selectStrikeTeam, bundledAudio, sample, normalize, newRound, start, number, bank, scores } from './game.js';

const key = 'friendly-feud-session-v1';
const app = document.querySelector('#app');
const params = new URLSearchParams(location.search);
const joining = params.has('join');
const remote = params.has('room');
const player = remote || params.has('display');
const channel = !remote && typeof BroadcastChannel === 'function' ? new BroadcastChannel(key) : null;
let session = start(structuredClone(sample));
let draft;
let selected = 0;
let editing = false;
let dirty = false;
let audioContext;
let activeClip;
let activeCue;
const musicClips = new Map();
const fadeTimers = new WeakMap();
const trackLabels = { intro: 'intro', intense: 'suspense' };
let noticeTimer;
let previousBoard;
let lastCelebration;
let strikeTimer;
let showStrike = false;

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.config && saved.rounds?.length === saved.config.rounds.length) {
      session = saved;
      delete session.config.fastMoney;
      delete session.fast;
      delete session.fastComplete;
      session.rounds.forEach((round, index) => {
        if (round.winner !== null && !Number.isFinite(round.awardedPoints)) round.awardedPoints = bank(session, index);
      });
    }
  } catch {
    // The application can run without storage.
  }
}
if (!remote) restore();
const publisher = player ? null : livePublisher(() => session, tell);

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const icons = {
  screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  edit: '<path d="m13 6 5 5M4 20l4-.8L20 7a2 2 0 0 0-3-3L5 16z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m6-1v6H5V8h6"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  sound: '<path d="M11 5 6 9H3v6h3l5 4V5zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  motion: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
  reset: '<path d="M3 12a9 9 0 1 1 3 7m-3-7V5m0 7h7"/>',
  trophy: '<path d="M8 21h8m-4-5v5M7 4h10v6a5 5 0 0 1-10 0zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4"/>',
  star: '<path d="M12 2c0 6 4 10 10 10-6 0-10 4-10 10 0-6-4-10-10-10 6 0 10-4 10-10Z" fill="currentColor" stroke="none"/>',
  eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2"/>',
};
const icon = (name) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
const button = (action, content, css = '', attrs = '') =>
  '<button type="button" data-action="' + action + '" class="' + css + '" ' + attrs + '>' + content + '</button>';

function tell(message) {
  const notice = document.querySelector('#notice');
  notice.textContent = message;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 3200);
}

function trackControls() {
  return Object.entries(trackLabels).map(([cue, label]) =>
    button('track', (activeCue === cue ? 'Pause ' : musicClips.get(cue)?.currentTime > 0 ? 'Resume ' : 'Play ') + label, 'secondary small',
      'data-cue="' + cue + '" aria-pressed="' + (activeCue === cue) + '" ' + (session.preferences.sound ? '' : 'disabled'))
  ).join('');
}

function syncTrackControls() {
  for (const control of app.querySelectorAll('[data-action="track"]')) {
    const cue = control.dataset.cue;
    control.textContent = (activeCue === cue ? 'Pause ' : musicClips.get(cue)?.currentTime > 0 ? 'Resume ' : 'Play ') + trackLabels[cue];
    control.setAttribute('aria-pressed', String(activeCue === cue));
  }
}

function stopClip(immediate = false) {
  if (immediate) {
    for (const music of musicClips.values()) {
      clearInterval(fadeTimers.get(music));
      music.pause();
    }
  }
  const clip = activeClip;
  const music = !!trackLabels[activeCue];
  activeClip = null;
  activeCue = null;
  if (clip) {
    clip.loop = false;
    clearInterval(fadeTimers.get(clip));
    if (music && !immediate && !clip.paused && !clip.ended) {
      const volume = clip.volume;
      const started = performance.now();
      const timer = setInterval(() => {
        const progress = Math.min(1, (performance.now() - started) / 600);
        clip.volume = volume * (1 - progress);
        if (progress === 1) {
          clearInterval(timer);
          fadeTimers.delete(clip);
          clip.pause();
          syncTrackControls();
        }
      }, 20);
      fadeTimers.set(clip, timer);
    } else {
      clip.pause();
      if (!music) clip.remove();
    }
  }
  syncTrackControls();
}

function sound(type, restart = false) {
  if (!session.preferences.sound) return;
  stopClip();
  const src = session.config.sounds?.[type] || bundledAudio[type];
  if (src) {
    const music = !!trackLabels[type];
    let clip = musicClips.get(type);
    if (!clip) {
      clip = new Audio(src);
      clip.hidden = true;
      clip.dataset.cue = type;
      document.body.append(clip);
      if (music) musicClips.set(type, clip);
    }
    clearInterval(fadeTimers.get(clip));
    fadeTimers.delete(clip);
    clip.volume = 1;
    clip.loop = type === 'intro' && session.finished === true;
    if (restart || clip.ended) clip.currentTime = 0;
    activeCue = type;
    activeClip = clip;
    syncTrackControls();
    clip.onended = () => {
      if (activeClip === clip) stopClip(true);
      if (music) clip.currentTime = 0;
      else clip.remove();
      syncTrackControls();
    };
    clip.play().catch(error => {
      if (activeClip !== clip) return;
      stopClip(true);
      if (error.name === 'NotAllowedError' && type === 'intro' && session.started === false) {
        tell('Select Play intro to enable audio in this browser.');
      } else tell('This browser could not play the selected sound file.');
    });
    return;
  }
  if (!window.AudioContext) return;
  try {
    audioContext ??= new AudioContext();
    audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const time = audioContext.currentTime;
    const duration = .48;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(330, time);
    oscillator.frequency.exponentialRampToValueAtTime(1100, time + duration);
    gain.gain.setValueAtTime(.001, time);
    gain.gain.exponentialRampToValueAtTime(.16, time + .025);
    gain.gain.exponentialRampToValueAtTime(.001, time + duration);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(time);
    oscillator.stop(time + duration);
  } catch {
    // Audio is optional on browsers that restrict playback.
  }
}

function publish(updateView = true) {
  let saved = true;
  try {
    localStorage.setItem(key, JSON.stringify(session));
  } catch {
    saved = false;
    tell('Storage is unavailable or full. Export your configuration to keep a copy.');
  }
  channel?.postMessage(session);
  publisher?.update();
  if (updateView) render();
  return saved;
}

if (channel) channel.onmessage = ({ data }) => {
  session = data;
  if (!session.preferences.sound) stopClip(true);
  if (!editing) render();
};
window.addEventListener('storage', (event) => {
  if (!remote && event.key === key && event.newValue) {
    restore();
    if (!session.preferences.sound) stopClip(true);
    if (!editing) render();
  }
});

function roundLogo(config, mode, css) {
  const src = config.logo || './assets/' + (mode === 'reverse' ? 'reverse' : 'classic') + '-logo.png';
  const alt = config.logo ? config.title : 'Friendly Feud' + (mode === 'reverse' ? ' Reverse' : '');
  return '<img class="' + css + (config.logo ? '' : ' show-badge') + '" alt="' + esc(alt) + '" src="' + esc(src) + '">';
}

function strikeMarks(strikes) {
  const marks = Array.from({ length: 3 }, (_, i) =>
    '<span aria-hidden="true"' + (i < strikes ? ' class="hit"' : '') + '>×</span>'
  ).join('');
  return '<div class="strike-marks" role="img" aria-label="' + strikes + ' of 3 strikes">' + marks + '</div>';
}

function teamScore(total, round, team) {
  return '<div class="team-total"><strong>' + total + '</strong>' + strikeMarks(strikesForTeam(round, team)) + '</div>';
}

function celebrate() {
  const cue = session.celebration;
  if (!cue || cue.id === lastCelebration) return;
  lastCelebration = cue.id;
  if (!session.finished && Date.now() - cue.time > 4000) return;
  if (!session.preferences.motion ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = session.finished ? 'confetti confetti-continuous' : 'confetti';
  layer.dataset.celebration = cue.id;
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('i');
    piece.style.setProperty('--left', Math.random() * 100 + '%');
    piece.style.setProperty('--delay', (session.finished ? -4 * i / 70 : Math.random() * .4) + 's');
    piece.style.setProperty('--drift', (Math.random() - .5) * 180 + 'px');
    piece.style.background = ['#ffd36e', '#83baff', '#ff638e', '#8ce7c3', '#ffffff'][i % 5];
    layer.append(piece);
  }
  app.querySelector('.stage')?.append(layer);
  if (!session.finished) setTimeout(() => layer.remove(), 3300);
}

function screenScores() {
  const totals = scores(session);
  return '<div class="screen-scores">' + session.config.teams.map((team, i) =>
    '<div><span>' + esc(team) + '</span><strong>' + totals[i] + '</strong></div>'
  ).join('') + '</div>';
}

function roundWinnerScreen() {
  const result = session.roundResult;
  return '<div class="winner-screen round-winner" role="status">' +
    roundLogo({ ...session.config, logo: '' }, 'classic', 'winner-logo') + '<div class="winner-content"><p>ROUND ' +
    result.round + ' COMPLETE</p><div class="round-ribbon">ROUND WINNER</div><h2>' +
    esc(session.config.teams[result.team]) + '</h2><div class="round-points"><strong>+' +
    result.points + '</strong><span>POINTS AWARDED</span></div>' +
    (player ? '' : '<div class="actions round-result-actions">' +
      button('hide-result', 'Show Question & Answers', 'secondary') +
      (session.index < session.config.rounds.length - 1 ?
        button('next', 'Next Question', 'primary') :
        button('finish', 'Show Game Winner', 'primary')) + '</div>') + '</div>' + screenScores() + '</div>';
}

function winnerScreen() {
  const totals = scores(session);
  const tied = totals[0] === totals[1];
  const name = session.config.teams[totals[0] > totals[1] ? 0 : 1];
  return '<div class="winner-screen overall-winner" role="status">' +
    roundLogo({ ...session.config, logo: '' }, 'classic', 'winner-logo') + '<div class="winner-content"><div class="winner-trophy">' + icon('trophy') +
    '</div><p>' + (tied ? 'GAME COMPLETE' : 'GAME CHAMPIONS') + '</p><h2>' +
    (tied ? 'It’s a tie!' : esc(name)) + '</h2><div class="final-scores">' +
    session.config.teams.map((team, i) => '<div><span>' + esc(team) + '</span><strong>' + totals[i] + '</strong></div>').join('') +
    '</div>' + (player ? '' : button('play-again', 'Play Again', 'primary play-again')) + '</div></div>';
}

function board() {
  const { config, index } = session;
  const round = config.rounds[index];
  const state = session.rounds[index];
  const reverse = round.mode === 'reverse';
  const prior = previousBoard?.index === (session.roundNumber ?? index) ? previousBoard : null;
  const activeTeam = state.activeTeam ?? 0;
  const teamName = esc(config.teams[activeTeam]);
  const counts = config.teams.map((_, team) => strikesForTeam(state, team));
  if (!prior || state.strikes < prior.counts[activeTeam] || (activeTeam !== prior.team && state.strikes === prior.counts[activeTeam])) {
    clearTimeout(strikeTimer);
    showStrike = false;
  } else if (state.strikes > prior.counts[activeTeam]) {
    clearTimeout(strikeTimer);
    showStrike = true;
    strikeTimer = setTimeout(() => {
      showStrike = false;
      app.querySelector('.strike-overlay')?.remove();
    }, 2200);
  }
  previousBoard = { index: session.roundNumber ?? index, team: activeTeam, counts,
    revealed: [...state.revealed], question: state.question };
  const totals = scores(session);
  const boardScores = config.teams.map((name, i) =>
    '<div class="board-team"><span data-board-team="' + i + '">' + esc(name) + '</span>' + teamScore(totals[i], state, i) + '</div>'
  ).join('');
  const overlay = showStrike ? '<div class="strike-overlay" role="status">' + strikeMarks(state.strikes) +
    '<strong>' + teamName + '</strong></div>' : '';
  const answers = round.answers.map((answer, i) => {
    const visible = reverse || state.revealed.includes(i);
    const content = '<span class="slot">' + String(i + 1).padStart(2, '0') + '</span><span class="answer-text">' +
      (visible ? esc(answer.text) : '<span class="concealed" aria-hidden="true"></span>') + '</span>' +
      (visible ? '<span class="answer-points">' + answer.points + '</span>' : '');
    const fresh = prior && !reverse && visible && !prior.revealed.includes(i);
    const css = 'answer-tile' + (visible ? ' revealed' : '') + (fresh ? ' reveal-now' : '');
    return player || reverse ? '<div class="' + css + '">' + content + '</div>' :
      button('answer', content, css, 'data-index="' + i + '" aria-label="' + (visible ? 'Hide' : 'Reveal') + ' answer ' + (i + 1) + '"');
  }).join('');
  return '<section class="stage ' + (round.answers.length > 6 ? 'dense' : '') + '" aria-label="Game board">' +
    '<div class="stage-top"><span>ROUND ' + String(session.roundNumber ?? index + 1).padStart(2, '0') + '</span><span>' +
    roundLogo(config, round.mode, 'stage-logo') + (config.title !== sample.title ? '<span>' + esc(config.title) + '</span>' : '') +
    '</span><span>' + round.multiplier + '× POINTS</span></div>' +
    '<div class="stage-question"><div class="mode-tag">' + (reverse ? 'REVERSE' : 'CLASSIC') + ' ROUND</div><h2 class="' + (reverse && state.question && prior && !prior.question ? 'reveal-now' : '') + '">' +
    esc(reverse && !state.question ? 'What was the survey question?' : round.question) + '</h2></div>' +
    '<div class="answer-grid" style="--answer-rows: ' + Math.ceil(round.answers.length / 2) + '">' + answers + '</div><footer class="stage-footer">' +
    boardScores +
    (player ? '' : '<span class="host-round-info">ROUND BANK <strong>' + bank(session) + '</strong></span>' +
      '<span class="host-round-info">' + (reverse ? (state.question ? 'QUESTION REVEALED' : 'QUESTION HIDDEN') : state.revealed.length + ' / ' + round.answers.length + ' REVEALED') + '</span>') +
    '</footer>' + (session.started === false ? '<div class="winner-screen opening-screen">' +
      roundLogo(config, 'classic', 'opening-logo') + '<p class="ready-message">GET READY TO PLAY!</p>' +
      (player ? '' : '<div class="actions">' + button('opening-intro', 'Play intro', 'secondary') +
        button('start-game', 'Start game', 'primary') + '</div>') + screenScores() + '</div>' : session.finished ? winnerScreen() : session.roundResult ? roundWinnerScreen() : overlay) + '</section>';
}

function strikeControls(round, team) {
  const strikes = strikesForTeam(round, team);
  const target = 'data-team="' + team + '" ';
  return '<div class="card-strike-actions">' +
    button('strike', '− Strike', 'secondary small', target + 'data-delta="-1" aria-label="Remove strike from team ' + (team + 1) + '" ' + (strikes === 0 ? 'disabled' : '')) +
    button('strike', '+ Strike', 'danger small', target + 'data-delta="1" aria-label="Add strike to team ' + (team + 1) + '" ' + (strikes === 3 ? 'disabled' : '')) +
    '</div>';
}

function host() {
  const { config, index, preferences } = session;
  const round = config.rounds[index];
  const live = session.rounds[index];
  const totals = scores(session);
  const scorecards = config.teams.map((team, i) => '<div class="scorecard team-' + i + '">' +
    '<label class="team-name"><i></i><span>Team ' + (i + 1) + ' name</span><input aria-label="Team ' + (i + 1) + ' name" data-team="' + i + '" value="' + esc(team) + '" maxlength="40">' + icon('edit') + '</label>' +
    '<div class="scoreline">' + teamScore(totals[i], live, i) + '<div class="score-adjust">' +
    button('adjust', '−', '', 'data-team="' + i + '" data-delta="-1" aria-label="Subtract one point from team ' + (i + 1) + '"') +
    button('adjust', '+', '', 'data-team="' + i + '" data-delta="1" aria-label="Add one point to team ' + (i + 1) + '"') +
    '</div></div>' + strikeControls(live, i) + '</div>').join('');
  return '<main class="workspace"><div class="page-heading"><div><h1>Host console</h1><p>Run your game and manage the live board.</p></div>' +
    '<div class="actions">' + button('share', icon('screen') + ' Create / invite room', 'secondary') + button('display', icon('external') + ' Open player display', 'primary') + '</div></div>' +
    '<div class="scoreboard">' + scorecards + '<div class="scorecard bank"><span>' + icon('trophy') + ' Round bank</span><strong>' + bank(session) + '</strong></div></div>' +
    '<div class="console-grid"><div class="board-column"><div class="section-heading"><h2>Game board</h2>' +
    button('fullscreen', icon('expand') + ' Fullscreen', 'quiet small') + '</div>' + board() +
    '<div class="board-caption">' + icon('eye') + (round.mode === 'reverse' ? 'Keep the survey question hidden until the team guesses it.' : 'Select a tile on the board or an answer in the controls to reveal it.') + '</div></div>' +
    '<aside class="panel controls"><div class="control-heading"><h2>Round controls</h2><span class="pill">' + (index + 1) + ' / ' + config.rounds.length + '</span></div>' +
    '<div class="control-section round-nav">' + button('previous', '‹ Previous', 'secondary', index === 0 ? 'disabled' : '') +
    button('next', 'Next ›', 'secondary', index === config.rounds.length - 1 ? 'disabled' : '') + '</div>' +
    '<div class="control-section"><h3>' + (round.mode === 'reverse' ? 'Survey question' : 'Reveal answers') + '</h3><div class="control-answers' + (round.mode === 'classic' ? ' answer-control-grid' : '') + '" style="--answer-rows: ' + Math.ceil(round.answers.length / 2) + '">' +
    (round.mode === 'reverse' ? '<p class="secret">' + esc(round.question) + '</p>' +
      button('question', icon('eye') + (live.question ? ' Hide question' : ' Reveal question'), 'secondary full') :
      round.answers.map((answer, i) => button('answer',
        '<span class="answer-index">' + (i + 1) + '</span><span>' + esc(answer.text) + '</span><b>' + answer.points + '</b>',
        'control-answer ' + (live.revealed.includes(i) ? 'active' : ''), 'data-index="' + i + '" aria-pressed="' + live.revealed.includes(i) + '"')).join('')) +
    '</div></div>' +
    '<div class="control-section award-control"><h3>Award round</h3><div class="award-buttons">' +
    config.teams.map((team, i) => button('award', esc(team), 'team-award team-' + i + (live.winner === i ? ' awarded' : ''),
      'data-team="' + i + '" aria-pressed="' + (live.winner === i) + '"')).join('') +
    '</div>' + (live.winner !== null ? button('unaward', 'Clear round award', 'quiet small') : '') +
    '</div><div class="control-section">' + button('restart-round', 'Restart round', 'secondary full') + '</div></aside></div>' +
    (index === config.rounds.length - 1 || session.finished ? '<div class="finish-controls">' +
      button(session.finished ? 'resume' : 'finish', session.finished ? 'Back to game' : icon('trophy') + ' Finish game · Show winner', 'primary') + '</div>' : '') +
    '<div class="utility"><div>' +
    button('sound', icon('sound') + ' Sound ' + (preferences.sound ? 'on' : 'off'), 'quiet', 'aria-pressed="' + preferences.sound + '"') +
    trackControls() +
    button('motion', icon('motion') + ' Animations ' + (preferences.motion ? 'on' : 'off'), 'quiet', 'aria-pressed="' + preferences.motion + '"') +
    '</div><div class="actions">' + button('opening', 'Opening screen', 'quiet') + button('reset', icon('reset') + ' Restart game', 'quiet') + '</div></div></main>';
}

function editor() {
  const round = draft.rounds[selected];
  const input = (field, value, attrs = '') => '<input data-field="' + field + '" value="' + esc(value) + '" ' + attrs + '>';
  const asset = (field, title) => '<div class="asset"><label>' + title +
    '<input type="file" data-asset="' + field + '" accept="image/png,image/jpeg,image/webp,image/gif"></label>' +
    (draft[field] ? button('remove-asset', 'Remove', 'quiet small', 'data-field="' + field + '"') : '') + '</div>';
  return '<main class="workspace"><div class="page-heading"><div><h1>Game editor</h1><p>Build your rounds and customize the player display.</p></div>' +
    '<div class="actions">' + button('import', 'Import JSON', 'secondary') + '<input type="file" id="import-file" accept=".json,application/json" hidden>' +
    button('export', 'Export JSON', 'secondary') + button('save', 'Save configuration', 'primary') + '</div></div>' +
    '<div class="editor-grid"><aside class="panel editor-panel"><div class="section-heading"><h2>Rounds</h2>' +
    button('add-round', '+ Add round', 'secondary small', draft.rounds.length >= 100 ? 'disabled' : '') + '</div><div class="round-list">' +
    draft.rounds.map((entry, i) => button('edit-round', '<span>' + (i + 1) + '</span><span>' + esc(entry.question || 'Untitled question') + '</span>',
      'round-select' + (i === selected ? ' active' : ''), 'data-index="' + i + '" aria-pressed="' + (i === selected) + '"')).join('') +
    '</div></aside><section class="panel editor-panel"><div class="section-heading"><h2>Round ' + (selected + 1) + '</h2><div class="actions">' +
    button('move-round', '↑', 'secondary small', 'data-delta="-1" aria-label="Move round up" ' + (selected === 0 ? 'disabled' : '')) +
    button('move-round', '↓', 'secondary small', 'data-delta="1" aria-label="Move round down" ' + (selected === draft.rounds.length - 1 ? 'disabled' : '')) +
    button('delete-round', 'Delete', 'danger small', draft.rounds.length === 1 ? 'disabled' : '') + '</div></div>' +
    '<label>Survey question' + input('question', round.question) + '</label><div class="form-row"><label>Mode<select data-field="mode">' +
    '<option value="classic"' + (round.mode === 'classic' ? ' selected' : '') + '>Classic</option><option value="reverse"' +
    (round.mode === 'reverse' ? ' selected' : '') + '>Reverse</option></select></label><label>Multiplier' +
    input('multiplier', round.multiplier, 'type="number" min="1" max="99"') + '</label></div>' +
    '<div class="section-heading"><h3>Answers</h3>' + button('add-answer', '+ Add answer', 'secondary small', round.answers.length >= 12 ? 'disabled' : '') + '</div>' +
    '<div class="answer-editor">' + round.answers.map((answer, i) => '<div><span>' + (i + 1) + '</span>' +
      input('answer-text', answer.text, 'data-index="' + i + '" aria-label="Answer ' + (i + 1) + '"') +
      input('answer-points', answer.points, 'type="number" min="0" max="9999" data-index="' + i + '" aria-label="Points for answer ' + (i + 1) + '"') +
      button('delete-answer', '×', 'quiet', 'data-index="' + i + '" aria-label="Delete answer ' + (i + 1) + '" ' + (round.answers.length === 1 ? 'disabled' : '')) + '</div>').join('') +
    '</section><section class="panel editor-panel appearance"><div class="section-heading"><h2>Appearance</h2></div><div class="form-row"><label>Game title' +
    input('title', draft.title) + '</label><label>Gold accent' + input('accent', draft.accent, 'type="color"') +
    '</label><label>Board color' + input('blue', draft.blue, 'type="color"') + '</label></div><div class="form-row">' +
    asset('logo', 'Logo') + asset('background', 'Board background') + '</div><h3>Sound effects</h3><div class="form-row">' +
    Object.entries({ correct: 'Correct answer', wrong: 'Strike', victory: 'Round victory' }).map(([cue, label]) =>
      '<div class="asset"><label>' + label + ' · ' + (draft.sounds?.[cue] ? 'Custom' : 'Built-in') +
      '<input type="file" data-sound="' + cue + '" accept="audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4"></label>' +
      (draft.sounds?.[cue] ? button('remove-sound', 'Restore built-in', 'quiet small', 'data-field="' + cue + '"') : '') + '</div>'
    ).join('') + '</div></section></div></main>';
}

// Keep decoded logos and their painted ancestors mounted during live updates.
function syncChildren(parent, nextParent) {
  let current = parent.firstChild;
  for (const next of [...nextParent.childNodes]) {
    const following = current?.nextSibling;
    if (!current) {
      parent.append(next);
    } else if (current.nodeName !== next.nodeName || current.namespaceURI !== next.namespaceURI) {
      current.replaceWith(next);
    } else if (!current.isEqualNode(next)) {
      if (current.nodeType === Node.ELEMENT_NODE) {
        for (const name of current.getAttributeNames()) {
          if (!next.hasAttribute(name)) current.removeAttribute(name);
        }
        for (const name of next.getAttributeNames()) {
          const value = next.getAttribute(name);
          if (current.getAttribute(name) !== value) {
            current.setAttribute(name, value);
            if (current instanceof HTMLInputElement && name === 'value') current.value = value;
          }
        }
        syncChildren(current, next);
      } else {
        current.nodeValue = next.nodeValue;
      }
    }
    current = following;
  }
  while (current) {
    const following = current.nextSibling;
    if (!current.dataset?.celebration || current.dataset.celebration !== session.celebration?.id) current.remove();
    current = following;
  }
}

function paintView(markup) {
  if (editing || !app.querySelector('.stage')) {
    app.innerHTML = markup;
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = markup;
  syncChildren(app, template.content);
}

function fitText(element, width, height = Infinity) {
  element.style.removeProperty('font-size');
  const maximum = parseFloat(getComputedStyle(element).fontSize);
  let low = 1;
  let high = maximum;
  for (let step = 0; step < 10; step++) {
    const size = (low + high) / 2;
    element.style.fontSize = size + 'px';
    if (element.scrollWidth <= width + 1 && element.getBoundingClientRect().height <= height + 1) low = size;
    else high = size;
  }
  element.style.fontSize = Math.floor(low * 10) / 10 + 'px';
}

function fitWinnerText() {
  const screen = app.querySelector('.overall-winner');
  if (!screen) return;
  for (const label of screen.querySelectorAll('.final-scores span, .screen-scores > div > span, .winner-content h2')) {
    fitText(label, label.clientWidth);
  }
}

function render(focusTarget) {
  const { config, preferences } = session;
  document.title = config.title + (player ? ' · Player display' : '');
  document.body.classList.toggle('presentation', player);
  document.body.classList.toggle('no-motion', !preferences.motion);
  document.body.style.setProperty('--accent', config.accent);
  document.body.style.setProperty('--board', config.blue);
  document.body.style.setProperty('--background-image', config.background ? 'url("' + config.background + '")' : 'none');
  if (player) {
    paintView('<main class="player-wrap">' + board() +
      button('fullscreen', icon('expand'), 'player-full quiet', 'aria-label="Toggle fullscreen"') + '</main>');
    fitWinnerText();
    celebrate();
    return;
  }
  paintView('<header class="topbar"><div class="topbar-inner"><div class="brand"><span class="brand-icon">' +
    roundLogo(config, config.rounds[session.index].mode, 'header-logo') + '</span><span>' +
    esc(config.title) + '</span></div><nav aria-label="Workspace">' +
    button('host', icon('grid') + ' Host console', editing ? '' : 'current', editing ? '' : 'aria-current="page"') +
    button('editor', icon('edit') + ' Game editor', editing ? 'current' : '', editing ? 'aria-current="page"' : '') +
    '</nav><span class="live"><i></i> Host workspace</span></div></header>' + (editing ? editor() : host()));
  if (!editing) { fitWinnerText(); celebrate(); }
  if (focusTarget) {
    const { action, index, team, delta } = focusTarget;
    const replacement = [...app.querySelectorAll('button[data-action]')].find((entry) =>
      entry.dataset.action === action && entry.dataset.index === index &&
      entry.dataset.team === team && entry.dataset.delta === delta && !entry.disabled);
    replacement?.focus({ preventScroll: true });
  }
}

function exportConfig() {
  const blob = new Blob([JSON.stringify(normalize(draft), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'friendly-feud.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

app.addEventListener('input', ({ target }) => {
  if (!editing || !target.dataset.field) return;
  const { field, index } = target.dataset;
  const round = draft.rounds[selected];
  const value = target.value;
  switch (field) {
    case 'answer-text': round.answers[index].text = value; break;
    case 'answer-points': round.answers[index].points = number(value, 0, 9999); break;
    case 'multiplier': round.multiplier = number(value, 1, 99); break;
    case 'question':
      round.question = value;
      app.querySelector('.round-select.active span:last-child').textContent = value || 'Untitled question';
      break;
    case 'mode': round.mode = value; break;
    default: draft[field] = value;
  }
  dirty = true;
});

app.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches('input[data-team]')) {
    event.preventDefault();
    event.target.blur();
  }
});

app.addEventListener('change', async ({ target }) => {
  if (target.matches('input[data-team]')) {
    const index = Number(target.dataset.team);
    session.config.teams[index] = target.value.trim() || sample.teams[index];
    target.value = session.config.teams[index];
    const award = app.querySelector('[data-action="award"][data-team="' + index + '"]');
    if (award) award.textContent = target.value;
    app.querySelector('[data-board-team="' + index + '"]').textContent = target.value;
    if (publish(false)) tell('Team name saved.');
  }
  const file = target.files?.[0];
  if (!file) return;
  const originalDraft = draft;
  try {
    if (target.id === 'import-file') {
      const imported = normalize(JSON.parse(await file.text()));
      if (!editing || draft !== originalDraft) return;
      draft = imported;
      selected = 0;
      dirty = true;
      tell('Configuration imported. Save to use it in your game.');
    } else if (target.dataset.asset || target.dataset.sound) {
      const cue = target.dataset.sound;
      if (cue && (!/^audio\/(mpeg|wav|x-wav|wave|ogg|mp4)$/.test(file.type) || file.size > 512 * 1024)) throw new Error('Choose an MP3, WAV, Ogg, or M4A up to 512 KB.');
      if (!cue && (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 1024 * 1024)) {
        throw new Error('Choose a PNG, JPEG, WebP, or GIF up to 1 MB.');
      }
      const source = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Unable to read image.'));
        reader.readAsDataURL(file);
      });
      if (!editing || draft !== originalDraft) return;
      if (cue) {
        draft.sounds ??= {};
        draft.sounds[cue] = source;
      } else draft[target.dataset.asset] = source;
      dirty = true;
    }
    render();
  } catch (error) {
    target.value = '';
    tell(error.message);
  }
});

app.addEventListener('click', async (event) => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const { action, index, team, delta, field } = control.dataset;
  if (action === 'fullscreen') {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        if (!player) document.body.classList.add('board-fullscreen');
      }
    } catch {
      tell('Fullscreen is unavailable in this browser window.');
    }
    return;
  }
  if (action === 'share') {
    control.disabled = true;
    try {
      const links = await publisher.share();
      const dialog = document.querySelector('#share-dialog');
      const list = dialog.querySelector('.link-list');
      list.replaceChildren();
      for (const url of links) {
        const row = document.createElement('div');
        const input = document.createElement('input');
        input.readOnly = true;
        input.value = url;
        input.setAttribute('aria-label', 'Player link');
        input.onclick = () => input.select();
        const copy = document.createElement('button');
        copy.className = 'primary';
        copy.textContent = 'Copy';
        copy.onclick = async () => {
          input.select();
          try {
            if (navigator.clipboard) await navigator.clipboard.writeText(url);
            else if (!document.execCommand('copy')) throw Error();
            copy.textContent = 'Copied';
          } catch { copy.textContent = 'Select and copy'; }
        };
        row.append(input, copy);
        list.append(row);
      }
      const playerLink = new URL(links[0]);
      playerLink.search = '?join=' + new URL(links[0]).searchParams.get('room');
      dialog.querySelector('.join-link').value = playerLink.href;
      dialog.querySelector('.copy-join').onclick = async event => {
        try { await navigator.clipboard.writeText(playerLink.href); event.currentTarget.textContent = 'Copied'; }
        catch { dialog.querySelector('.join-link').select(); event.currentTarget.textContent = 'Select and copy'; }
      };
      const roomId = new URL(links[0]).searchParams.get('room');
      const secret = sessionStorage.getItem('friendly-feud-share-key');
      const refreshPlayers = async () => {
        if (!dialog.open) return;
        const response = await fetch('./api/live/' + roomId + '/players', { headers: { Authorization: 'Bearer ' + secret } });
        if (!response.ok) return;
        const { players } = await response.json();
        dialog.querySelector('.player-list').textContent = players.length ? players.map(p => p.name).join(' · ') : 'No players joined yet';
      };
      dialog.addEventListener('close', () => clearInterval(dialog.playerTimer), { once: true });
      clearInterval(dialog.playerTimer);
      dialog.playerTimer = setInterval(refreshPlayers, 3000);
      dialog.showModal();
      refreshPlayers();
    } catch (error) { tell(error.message); }
    finally { control.disabled = false; }
    return;
  }
  if (action === 'display') {
    const url = new URL(location.href);
    url.search = '?display=1';
    if (!window.open(url, 'friendly-feud-display')) tell('Allow pop-ups to open the player display.');
    return;
  }
  if (action === 'host' || action === 'editor') {
    if (editing === (action === 'editor')) return;
    if (editing && dirty && !confirm('Discard unsaved editor changes?')) return;
    stopClip();
    editing = action === 'editor';
    if (editing) {
      draft = structuredClone(session.config);
      selected = session.index;
      dirty = false;
    }
    render(control.dataset);
    return;
  }
  if (editing) {
    const round = draft.rounds[selected];
    switch (action) {
      case 'edit-round': selected = Number(index); render(control.dataset); return;
      case 'add-round': draft.rounds.push(newRound()); selected = draft.rounds.length - 1; break;
      case 'delete-round': draft.rounds.splice(selected, 1); selected = Math.min(selected, draft.rounds.length - 1); break;
      case 'move-round': {
        const next = selected + Number(delta);
        [draft.rounds[selected], draft.rounds[next]] = [draft.rounds[next], draft.rounds[selected]];
        selected = next;
        break;
      }
      case 'add-answer': round.answers.push({ text: '', points: 0 }); break;
      case 'delete-answer': round.answers.splice(Number(index), 1); break;
      case 'remove-sound': delete draft.sounds[field]; break;
      case 'remove-asset': draft[field] = ''; break;
      case 'import': document.querySelector('#import-file').click(); return;
      case 'export': exportConfig(); return;
      case 'save': {
        if (!dirty) { tell('Configuration is already saved.'); return; }
        const config = normalize(draft);
        const roundsChanged = JSON.stringify(config.rounds) !== JSON.stringify(session.config.rounds);
        if (roundsChanged) {
          const hasProgress = session.index > 0 || session.adjustments.some(Boolean) ||
            session.rounds.some((entry) => entry.revealed.length || entry.question || entry.strikes || entry.teamStrikes?.some(Boolean) || entry.winner !== null);
          if (hasProgress && !confirm('Saving these round changes will restart the current game. Continue?')) return;
          session = start(config, session.preferences);
        } else {
          session.config = config;
        }
        draft = structuredClone(config);
        dirty = false;
        if (publish()) tell('Configuration saved.');
        return;
      }
      default: return;
    }
    dirty = true;
    render(control.dataset);
    return;
  }

  if (action === 'opening-intro') { sound('intro', true); return; }
  if (action === 'start-game') {
    session.started = true;
    sound('intense', true);
    publish();
    return;
  }
  const state = session.rounds[session.index];
  switch (action) {
    case 'answer': {
      const slot = Number(index);
      if (state.revealed.includes(slot)) state.revealed = state.revealed.filter((item) => item !== slot);
      else { state.revealed.push(slot); sound('correct'); }
      break;
    }
    case 'question': state.question = !state.question; if (state.question) sound('correct'); break;
    case 'strike': {
      const targetTeam = Number(team);
      const before = strikesForTeam(state, targetTeam);
      const after = number(before + Number(delta), 0, 3);
      if (after === before) return;
      selectStrikeTeam(state, targetTeam);
      state.strikes = after;
      if (after > before) sound('wrong');
      break;
    }
    case 'restart-round':
      if (!confirm('Restart this round? Its reveals, strikes and award will be cleared.')) return;
      session.rounds[session.index] = { revealed: [], strikes: 0, winner: null, question: false };
      session.roundResult = null; session.celebration = null; session.finished = false;
      break;
    case 'award':
      if (state.winner === null || !Number.isFinite(state.awardedPoints)) state.awardedPoints = bank(session);
      state.winner = Number(team);
      session.celebration = { id: String(Date.now()) + Math.random(), time: Date.now(), team: Number(team) };
      session.roundResult = { team: Number(team), round: session.index + 1, points: state.awardedPoints };
      sound('intro', true);
      break;
    case 'finish':
      session.finished = true;
      session.celebration = { id: String(Date.now()) + Math.random(), time: Date.now() };
      sound('intro', true);
      break;
    case 'resume': stopClip(); session.finished = false; session.roundResult = null; session.celebration = null; break;
    case 'hide-result': session.roundResult = null; session.celebration = null; break;
    case 'unaward': session.roundResult = null; session.celebration = null; state.winner = null; delete state.awardedPoints; break;
    case 'adjust': session.adjustments[team] += Number(delta); break;
    case 'previous':
    case 'next':
      if (!moveRound(session, action === 'next' ? 1 : -1)) return;
      stopClip();
      if (action === 'next') sound('intense', true);
      break;
    case 'track':
      if (activeCue === control.dataset.cue) stopClip();
      else sound(control.dataset.cue);
      return;
    case 'sound':
      session.preferences.sound = !session.preferences.sound;
      if (!session.preferences.sound) stopClip(true);
      break;
    case 'motion': session.preferences.motion = !session.preferences.motion; break;
    case 'opening': session.started = false; session.finished = false; sound('intro', true); break;
    case 'play-again':
    case 'reset':
      if (action === 'reset' && !confirm('Restart the game and clear all scores, strikes, and reveals?')) return;
      stopClip();
      session = start(session.config, session.preferences);
      sound('intro', true);
      break;
    default: return;
  }
  publish();
  if (event.detail === 0) {
    const selector = ['action', 'index', 'team', 'delta']
      .filter((name) => control.dataset[name] !== undefined)
      .map((name) => '[data-' + name + '="' + control.dataset[name] + '"]').join('');
    [...app.querySelectorAll(selector)].find((entry) => !entry.disabled && entry.classList.contains('answer-tile') === control.classList.contains('answer-tile'))?.focus();
  }
});

document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) document.body.classList.remove('board-fullscreen');
});

if (joining) {
  const id = params.get('join');
  app.innerHTML = '<main class="join-room"><div class="join-card">' + roundLogo(sample, 'classic', 'join-logo') +
    '<h1>Join the game</h1><p>Enter your name to watch the live board.</p><form id="join-form"><label>Your name<input name="name" required maxlength="32" autocomplete="name"></label><button class="primary">Join room</button></form><p id="join-error" role="alert"></p></div></main>';
  document.querySelector('#join-form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    const response = await fetch('./api/live/' + encodeURIComponent(id) + '/players', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
    });
    if (!response.ok) { document.querySelector('#join-error').textContent = 'Room unavailable. Ask the host for a new link.'; return; }
    const next = new URL(location.href);
    next.search = '?room=' + id;
    location.replace(next.href);
  });
} else if (remote) {
  const status = document.querySelector('#connection');
  status.textContent = 'Connecting to the host…';
  document.body.classList.add('presentation');
  watchRoom(params.get('room'), data => { session = data; render(); }, message => { status.textContent = message; });
} else {
  render();
  publisher?.update();
  if (!player && session.started === false) sound('intro', true);
}

window.addEventListener('resize', fitWinnerText);
document.fonts.ready.then(fitWinnerText);
