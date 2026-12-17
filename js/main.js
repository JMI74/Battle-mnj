/**
 * Battle M-N-J - screens, controls and score flow.
 */
import { Game, loadAvatars } from './game.js';
import { Renderer3D } from './renderer3d.js';
import { unlockAudio, playSound, isMuted, setMuted } from './sounds.js';
import { isConfigured, saveScore, loadTop10 } from './scores.js';

// The ids must match firestore.rules; names and colours are free.
const PLAYERS = [
  { id: 'M', name: 'Mathor', color: '#ff6f91' },
  { id: 'N', name: 'Nohack', color: '#4fb3ff' },
  { id: 'J', name: 'Julkan', color: '#6fdc8c' },
];

const KEY_TO_DIR = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  // Physical key codes: ZQSD on AZERTY, WASD on QWERTY.
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
};

const $ = (id) => document.getElementById(id);
let game = null;
let renderer = null;

/**
 * Shows one screen and hides the others.
 * @param {string} id id of the screen to show
 */
function showScreen(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
}

/**
 * Finds a player by id.
 * @param {string} id player id
 * @returns {object|undefined} the player
 */
function playerById(id) {
  return PLAYERS.find((p) => p.id === id);
}

/**
 * Fills a top 10 table.
 * @param {HTMLTableElement} table target table
 * @param {Array} rows scores from loadTop10
 * @param {string} [highlightId] id of the score to highlight
 */
function renderTop10(table, rows, highlightId) {
  const fmt = new Intl.DateTimeFormat('fr-CH', { dateStyle: 'short', timeStyle: 'short' });
  table.innerHTML = '';
  const head = table.insertRow();
  for (const label of ['#', 'Score', 'Joueur', 'Date / heure']) {
    const th = document.createElement('th');
    th.textContent = label;
    head.appendChild(th);
  }
  rows.forEach((r, i) => {
    const tr = table.insertRow();
    if (r.id === highlightId) tr.className = 'mine';
    const cells = [String(i + 1), String(r.score), playerById(r.player)?.name ?? r.player, r.playedAt ? fmt.format(r.playedAt) : ''];
    cells.forEach((text, c) => {
      const td = tr.insertCell();
      td.textContent = text;
      if (c < 2) td.className = 'num';
    });
  });
  if (rows.length === 0) {
    const td = table.insertRow().insertCell();
    td.colSpan = 4;
    td.textContent = 'Aucun score pour l’instant.';
  }
}

/**
 * Loads the top 10 into a table, with a status line for errors.
 * @param {HTMLTableElement} table target table
 * @param {HTMLElement} status status element
 * @param {string} [highlightId] id of the score to highlight
 */
async function refreshTop10(table, status, highlightId) {
  if (!isConfigured()) {
    status.textContent = 'Base de scores non configurée (voir README).';
    table.innerHTML = '';
    return;
  }
  try {
    renderTop10(table, await loadTop10(), highlightId);
  } catch (err) {
    console.error(err);
    status.textContent = `Impossible de lire les scores : ${err.message}`;
  }
}

/**
 * Builds the player choice buttons, with the avatar or the initial as fallback.
 */
function buildPlayerButtons() {
  const box = $('player-buttons');
  for (const p of PLAYERS) {
    const btn = document.createElement('button');
    btn.className = 'player-btn';
    btn.style.setProperty('--c', p.color);
    const img = document.createElement('img');
    img.alt = '';
    img.src = `avatars/${p.id}.png`;
    img.onerror = () => {
      const span = document.createElement('span');
      span.className = 'initial';
      span.textContent = p.name.charAt(0);
      img.replaceWith(span);
    };
    btn.append(img, document.createTextNode(p.name));
    btn.addEventListener('click', () => startGame(p));
    box.appendChild(btn);
  }
}

/**
 * Starts a game for the chosen player.
 * @param {object} player chosen player
 */
async function startGame(player) {
  // The click on the player button is the user gesture browsers require for sound.
  unlockAudio();
  showScreen('screen-game');
  $('hud-player').textContent = player.name;
  // Ghosts wear the avatars of the two other players (null when missing).
  const opponents = PLAYERS.filter((p) => p.id !== player.id);
  const [avatars, ...opponentAvatars] = await Promise.all([player, ...opponents].map(loadAvatars));
  const ghostLooks = opponents.map((p, i) => ({ player: p, img: opponentAvatars[i].normal }));
  game = new Game(player, {
    onScore: (score, level) => {
      $('hud-score').textContent = `Score : ${score}`;
      $('hud-level').textContent = `Niveau ${level}`;
    },
    onStateChange: (hits) => {
      $('hud-state').textContent = hits === 0 ? '❤️❤️' : hits === 1 ? '🍼 bébé !' : '';
    },
    onGameOver: (score) => endGame(player, score),
    onSound: playSound,
  });
  renderer = new Renderer3D({ container: $('stage'), banner: $('banner'), minimap: $('minimap') }, game, avatars, ghostLooks);
  game.renderer = renderer;
  game.start();
}

/**
 * Shows the final score, saves it and displays the updated top 10.
 * @param {object} player player who just played
 * @param {number} score final score
 */
async function endGame(player, score) {
  game = null;
  if (renderer) renderer.dispose();
  renderer = null;
  showScreen('screen-over');
  $('final-score').textContent = `${player.name} : ${score} points`;
  const status = $('save-status');
  const table = $('top10-over');
  table.innerHTML = '';
  if (!isConfigured()) {
    status.textContent = 'Score non enregistré : base non configurée (voir README).';
    return;
  }
  status.textContent = 'Enregistrement du score…';
  let id;
  try {
    id = await saveScore(player.id, score);
    status.textContent = 'Score enregistré.';
  } catch (err) {
    console.error(err);
    status.textContent = `Score non enregistré : ${err.message}`;
  }
  await refreshTop10(table, status, id);
}

document.addEventListener('keydown', (e) => {
  if (!game) return;
  const dir = KEY_TO_DIR[e.code] ?? KEY_TO_DIR[e.key];
  if (dir) {
    e.preventDefault();
    game.setDirection(dir);
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    game.togglePause();
  } else if (e.key.toLowerCase() === 'm') {
    toggleSound();
  }
});

/**
 * Shows the sound state on the sound button.
 */
function refreshSoundButton() {
  $('btn-sound').textContent = isMuted() ? '🔇' : '🔊';
}

/**
 * Mutes or unmutes the sound.
 */
function toggleSound() {
  unlockAudio();
  setMuted(!isMuted());
  refreshSoundButton();
}

$('btn-sound').addEventListener('click', (e) => {
  toggleSound();
  // Give the focus back so that arrow keys keep driving the game.
  e.currentTarget.blur();
});
refreshSoundButton();

document.addEventListener('visibilitychange', () => {
  if (game && document.hidden) game.togglePause(true);
});

// Swipe controls: a direction is sent as soon as the finger has moved far enough.
let touchStart = null;
const canvas = $('stage');
canvas.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  touchStart = { x: t.clientX, y: t.clientY };
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  if (!game || !touchStart) return;
  const t = e.touches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  game.setDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  touchStart = { x: t.clientX, y: t.clientY };
  e.preventDefault();
}, { passive: false });

$('btn-replay').addEventListener('click', () => {
  showScreen('screen-select');
  refreshTop10($('top10-select'), $('top10-select-status'));
});

buildPlayerButtons();
refreshTop10($('top10-select'), $('top10-select-status'));
