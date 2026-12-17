/**
 * Battle M-N-J - game logic: maze, hero, ghosts and pacifiers.
 * Grid based: every entity sits on a tile and moves towards a neighbour tile.
 * Drawing is delegated to a renderer object (see renderer3d.js).
 */

// Maze legend: '#' wall, '.' chocolate, ' ' empty floor, 'P' hero start, 'G' ghost start.
const MAZE = [
  '#####################',
  '#.........#.........#',
  '#.###.###.#.###.###.#',
  '#...................#',
  '#.###.#.#####.#.###.#',
  '#.....#...#...#.....#',
  '#####.###.#.###.#####',
  '#........G.G........#',
  '#.###.#.#####.#.###.#',
  '#...#.#...#...#.#...#',
  '###.#.###.#.###.#.###',
  '#.........P.........#',
  '#.#######.#.#######.#',
  '#...................#',
  '#####################',
];

const CHOCOLATE_POINTS = 10;
const LEVEL_BONUS = 200;
const HERO_SPEED = 5;            // tiles per second
const GHOST_BASE_SPEED = 3.4;
const GHOST_SPEED_STEP = 0.3;    // added at every level
const GHOST_MAX_SPEED = 5.2;
const PACIFIER_SPEED = 7;
const SHOOT_RANGE = 9;           // tiles
const INVINCIBLE_TIME = 2.5;     // seconds after a hit
const START_GRACE = 1.5;         // seconds of protection at level start
const GHOST_COLORS = ['#ff7eb6', '#7ee0c3'];

export const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const ALL_DIRS = Object.values(DIRS);

/**
 * Loads an image, resolving to null when the file does not exist.
 * @param {string} src image URL
 * @returns {Promise<HTMLImageElement|null>} the loaded image or null
 */
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Loads the in-game avatars of a player.
 * Normal look: avatars/<id>2.png (face close-up), falling back to the start screen picture avatars/<id>.png.
 * Baby look: avatars/<id>2BB.png; when missing, the renderer adds a bonnet and a pacifier to the normal look.
 * @param {{id: string}} player the player
 * @returns {Promise<{normal: HTMLImageElement|null, baby: HTMLImageElement|null}>} both avatars
 */
export async function loadAvatars(player) {
  const [face, picture, baby] = await Promise.all([
    loadImage(`avatars/${player.id}2.png`),
    loadImage(`avatars/${player.id}.png`),
    loadImage(`avatars/${player.id}2BB.png`),
  ]);
  return { normal: face || picture, baby };
}

/**
 * Creates a grid entity standing still on a tile.
 * @param {{x: number, y: number}} tile start tile
 * @returns {{tx: number, ty: number, dir: object|null, prog: number}} the entity
 */
function makeEntity(tile) {
  return { tx: tile.x, ty: tile.y, dir: null, prog: 0 };
}

/**
 * Tells whether two directions are opposite.
 * @param {object|null} a first direction
 * @param {object|null} b second direction
 * @returns {boolean} true when a and b are opposite
 */
function isOpposite(a, b) {
  return !!a && !!b && a.x === -b.x && a.y === -b.y;
}

export class Game {
  /**
   * @param {{id: string, name: string, color: string}} player current player
   * @param {{onScore: Function, onStateChange: Function, onGameOver: Function}} callbacks UI hooks
   */
  constructor(player, callbacks) {
    this.player = player;
    this.cb = callbacks;
    this.renderer = null;
    this.rows = MAZE.length;
    this.cols = MAZE[0].length;
    this.score = 0;
    this.level = 1;
    this.hits = 0;
    this.paused = false;
    this.over = false;
    this.wantedDir = null;
    this.time = 0;
    this.rafId = null;
    this.lastTime = null;
    this.parseMaze();
    this.resetLevel();
    this.frame = this.frame.bind(this);
  }

  /**
   * Reads the maze template: walls, hero start and ghost starts.
   */
  parseMaze() {
    this.walls = [];
    this.ghostStarts = [];
    for (let y = 0; y < this.rows; y++) {
      const row = [];
      for (let x = 0; x < this.cols; x++) {
        const ch = MAZE[y][x];
        row.push(ch === '#');
        if (ch === 'P') this.heroStart = { x, y };
        if (ch === 'G') this.ghostStarts.push({ x, y });
      }
      this.walls.push(row);
    }
  }

  /**
   * Tells whether a tile is a wall (outside the maze counts as wall).
   * @param {number} x tile column
   * @param {number} y tile row
   * @returns {boolean} true for a wall
   */
  isWall(x, y) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return true;
    return this.walls[y][x];
  }

  /**
   * Lists every tile holding a chocolate at level start, as y * cols + x keys.
   * @returns {number[]} chocolate keys
   */
  chocolateTiles() {
    const keys = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (MAZE[y][x] === '.') keys.push(y * this.cols + x);
      }
    }
    return keys;
  }

  /**
   * Refills chocolates and puts hero and ghosts back on their start tiles.
   */
  resetLevel() {
    this.chocolates = new Set(this.chocolateTiles());
    this.hero = makeEntity(this.heroStart);
    this.wantedDir = null;
    this.resetGhosts();
    this.invincible = START_GRACE;
    this.ghostSpeed = Math.min(GHOST_MAX_SPEED, GHOST_BASE_SPEED + (this.level - 1) * GHOST_SPEED_STEP);
    this.chaseProbability = Math.min(0.9, 0.7 + (this.level - 1) * 0.04);
    this.banner = { text: `Niveau ${this.level}`, time: 1.5 };
  }

  /**
   * Puts the ghosts back on their start tiles and clears flying pacifiers.
   */
  resetGhosts() {
    this.ghosts = this.ghostStarts.map((s, i) => ({
      ...makeEntity(s),
      color: GHOST_COLORS[i % GHOST_COLORS.length],
      cooldown: 2 + i * 1.5,
    }));
    this.pacifiers = [];
  }

  /**
   * Starts the animation loop.
   */
  start() {
    this.cb.onScore(this.score, this.level);
    this.cb.onStateChange(this.hits);
    this.rafId = requestAnimationFrame(this.frame);
  }

  /**
   * Stops the animation loop for good.
   */
  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.over = true;
  }

  /**
   * Records the direction asked by the player.
   * @param {string} name one of up, down, left, right
   */
  setDirection(name) {
    if (DIRS[name]) this.wantedDir = DIRS[name];
  }

  /**
   * Pauses or resumes the game.
   * @param {boolean} [value] forced value; toggles when omitted
   */
  togglePause(value) {
    if (this.over) return;
    this.paused = value === undefined ? !this.paused : value;
  }

  /**
   * Animation frame: updates the logic then asks the renderer to draw.
   * @param {number} t timestamp from requestAnimationFrame
   */
  frame(t) {
    if (!this.rafId) return;
    const dt = this.lastTime === null ? 0 : Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;
    if (!this.paused && !this.over) this.update(dt);
    if (this.renderer) this.renderer.render(dt);
    if (this.rafId) this.rafId = requestAnimationFrame(this.frame);
  }

  /**
   * Current position of an entity, in tiles (fractional while moving).
   * @param {{tx: number, ty: number, dir: object|null, prog: number}} e entity
   * @returns {{x: number, y: number}} position
   */
  pos(e) {
    return {
      x: e.tx + (e.dir ? e.dir.x * e.prog : 0),
      y: e.ty + (e.dir ? e.dir.y * e.prog : 0),
    };
  }

  /**
   * Moves an entity along the grid, choosing a new direction at every tile centre.
   * @param {object} e entity to move
   * @param {number} speed speed in tiles per second
   * @param {number} dt elapsed seconds
   * @param {Function} chooseDir (entity, previousDir) => next direction or null
   */
  advance(e, speed, dt, chooseDir) {
    let dist = speed * dt;
    if (!e.dir) {
      e.dir = chooseDir(e, null);
      e.prog = 0;
      if (!e.dir) return;
    }
    while (dist > 0) {
      const remain = 1 - e.prog;
      if (dist < remain) {
        e.prog += dist;
        return;
      }
      dist -= remain;
      e.tx += e.dir.x;
      e.ty += e.dir.y;
      e.prog = 0;
      e.dir = chooseDir(e, e.dir);
      if (!e.dir) return;
    }
  }

  /**
   * Hero direction choice: wanted direction first, otherwise keep going.
   * @param {object} e hero
   * @param {object|null} prev direction the hero arrived with
   * @returns {object|null} next direction or null to stop
   */
  chooseHeroDir(e, prev) {
    const w = this.wantedDir;
    if (w && !this.isWall(e.tx + w.x, e.ty + w.y)) return w;
    if (prev && !this.isWall(e.tx + prev.x, e.ty + prev.y)) return prev;
    return null;
  }

  /**
   * Ghost direction choice: mostly the shortest path to the hero, sometimes random.
   * Ghosts never turn back unless they are in a dead end.
   * @param {object} g ghost
   * @param {object|null} prev direction the ghost arrived with
   * @returns {object|null} next direction
   */
  chooseGhostDir(g, prev) {
    const free = ALL_DIRS.filter((d) => !this.isWall(g.tx + d.x, g.ty + d.y));
    let options = free.filter((d) => !isOpposite(d, prev));
    if (options.length === 0) options = free;
    if (options.length === 0) return null;
    if (Math.random() < this.chaseProbability) {
      let best = options[0];
      let bestDist = Infinity;
      for (const d of options) {
        const dist = this.distances[(g.ty + d.y) * this.cols + g.tx + d.x];
        if (dist < bestDist) {
          bestDist = dist;
          best = d;
        }
      }
      return best;
    }
    return options[Math.floor(Math.random() * options.length)];
  }

  /**
   * Breadth-first distances from a tile to every reachable tile.
   * @param {number} sx start column
   * @param {number} sy start row
   * @returns {number[]} distances indexed by y * cols + x
   */
  computeDistances(sx, sy) {
    const dist = new Array(this.rows * this.cols).fill(Infinity);
    const queue = [[sx, sy]];
    dist[sy * this.cols + sx] = 0;
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      const base = dist[y * this.cols + x];
      for (const d of ALL_DIRS) {
        const nx = x + d.x;
        const ny = y + d.y;
        if (this.isWall(nx, ny)) continue;
        const k = ny * this.cols + nx;
        if (dist[k] !== Infinity) continue;
        dist[k] = base + 1;
        queue.push([nx, ny]);
      }
    }
    return dist;
  }

  /**
   * Tells whether nothing but floor lies between two tiles of the same row or column.
   * @param {number} x1 first column
   * @param {number} y1 first row
   * @param {number} x2 second column
   * @param {number} y2 second row
   * @returns {boolean} true when the line is clear
   */
  clearLine(x1, y1, x2, y2) {
    const sx = Math.sign(x2 - x1);
    const sy = Math.sign(y2 - y1);
    let x = x1;
    let y = y1;
    while (x !== x2 || y !== y2) {
      x += sx;
      y += sy;
      if (this.isWall(x, y)) return false;
    }
    return true;
  }

  /**
   * Game logic for one step.
   * @param {number} dt elapsed seconds
   */
  update(dt) {
    this.time += dt;
    if (this.banner) {
      this.banner.time -= dt;
      if (this.banner.time <= 0) this.banner = null;
    }
    if (this.invincible > 0) this.invincible -= dt;

    // Hero: instant U-turn between two tiles, otherwise grid movement.
    const h = this.hero;
    if (h.dir && isOpposite(this.wantedDir, h.dir)) {
      h.tx += h.dir.x;
      h.ty += h.dir.y;
      h.prog = 1 - h.prog;
      h.dir = this.wantedDir;
    }
    this.advance(h, HERO_SPEED, dt, (e, prev) => this.chooseHeroDir(e, prev));

    const hp = this.pos(h);
    const heroTile = { x: Math.round(hp.x), y: Math.round(hp.y) };
    const key = heroTile.y * this.cols + heroTile.x;
    if (this.chocolates.delete(key)) {
      this.score += CHOCOLATE_POINTS;
      this.cb.onScore(this.score, this.level);
      this.sound('chocolate');
    }

    // Ghosts chase the hero and throw pacifiers when they see him.
    this.distances = this.computeDistances(heroTile.x, heroTile.y);
    for (const g of this.ghosts) {
      this.advance(g, this.ghostSpeed, dt, (e, prev) => this.chooseGhostDir(e, prev));
      g.cooldown -= dt;
      if (g.cooldown <= 0) this.tryShoot(g, heroTile);
    }

    // Pacifiers fly straight until they hit a wall.
    for (const p of this.pacifiers) {
      p.x += p.vx * PACIFIER_SPEED * dt;
      p.y += p.vy * PACIFIER_SPEED * dt;
      p.angle += dt * 10;
      if (this.isWall(Math.round(p.x), Math.round(p.y))) p.dead = true;
    }

    // Collisions.
    if (this.invincible <= 0) {
      let hit = this.ghosts.some((g) => {
        const gp = this.pos(g);
        return Math.hypot(gp.x - hp.x, gp.y - hp.y) < 0.7;
      });
      for (const p of this.pacifiers) {
        if (!p.dead && Math.hypot(p.x - hp.x, p.y - hp.y) < 0.55) {
          p.dead = true;
          hit = true;
        }
      }
      if (hit) this.onHit();
    }
    this.pacifiers = this.pacifiers.filter((p) => !p.dead);

    if (!this.over && this.chocolates.size === 0) {
      this.score += LEVEL_BONUS * this.level;
      this.level += 1;
      this.cb.onScore(this.score, this.level);
      this.sound('level');
      this.resetLevel();
    }
  }

  /**
   * Fires a pacifier when the hero is in sight on the same row or column.
   * @param {object} g shooting ghost
   * @param {{x: number, y: number}} heroTile hero tile
   */
  tryShoot(g, heroTile) {
    const gp = this.pos(g);
    const gx = Math.round(gp.x);
    const gy = Math.round(gp.y);
    const aligned = gx === heroTile.x || gy === heroTile.y;
    const range = Math.abs(gx - heroTile.x) + Math.abs(gy - heroTile.y);
    if (!aligned || range === 0 || range > SHOOT_RANGE || !this.clearLine(gx, gy, heroTile.x, heroTile.y)) {
      g.cooldown = 0.2;
      return;
    }
    this.pacifiers.push({
      x: gx,
      y: gy,
      vx: Math.sign(heroTile.x - gx),
      vy: Math.sign(heroTile.y - gy),
      angle: 0,
    });
    this.sound('shoot');
    g.cooldown = (2.2 + Math.random() * 1.8) / (1 + 0.1 * (this.level - 1));
  }

  /**
   * First hit turns the hero into a baby, second hit ends the game.
   */
  onHit() {
    this.hits += 1;
    this.cb.onStateChange(this.hits);
    if (this.hits >= 2) {
      this.sound('gameover');
      this.over = true;
      this.banner = { text: 'Perdu !', time: 99 };
      setTimeout(() => {
        this.stop();
        this.cb.onGameOver(this.score);
      }, 1500);
      return;
    }
    this.sound('hit');
    this.invincible = INVINCIBLE_TIME;
    this.resetGhosts();
    this.banner = { text: 'Ouin ouin !', time: 1.2 };
  }

  /**
   * Asks the UI to play a sound effect, when a sound callback is provided.
   * @param {string} name sound name (chocolate, shoot, hit, gameover, level)
   */
  sound(name) {
    if (this.cb.onSound) this.cb.onSound(name);
  }
}
