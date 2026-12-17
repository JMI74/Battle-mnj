/**
 * Battle M-N-J - 3D renderer (Three.js).
 * World units: 1 unit = 1 maze tile; tile (x, y) is centred on world (x + 0.5, 0, y + 0.5).
 * The renderer only reads the game state, it never changes it.
 */
import * as THREE from 'three';

const WALL_HEIGHT = 0.6;
const HERO_SIZE = 1.15;          // medallion diameter, in tiles
const HERO_HEIGHT = 0.78;        // medallion centre above the floor
const GHOST_HEIGHT = 0.12;       // ghost floating height
const PACIFIER_HEIGHT = 0.55;
const CAMERA_OFFSET = new THREE.Vector3(0, 8.5, 6);
const CAMERA_FOLLOW = 5;         // higher = camera catches up faster
const BACKGROUND = '#120a1c';

/**
 * Draws a 2D pacifier (front view) on a canvas context, used on the baby medallion.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x centre x
 * @param {number} y centre y
 * @param {number} size overall size
 */
function drawFlatPacifier(ctx, x, y, size) {
  ctx.fillStyle = '#8fd3ff';
  ctx.beginPath();
  ctx.ellipse(x, y, size * 0.6, size * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffd34d';
  ctx.lineWidth = size * 0.14;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, y, size * 0.12, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Builds the round medallion texture of the hero: avatar cropped in a disc with a coloured ring.
 * @param {HTMLImageElement|null} img avatar picture, or null to draw the initial
 * @param {{name: string, color: string}} player player (initial and ring colour)
 * @param {boolean} withPacifier adds a pacifier on the mouth (baby look without baby picture)
 * @returns {THREE.CanvasTexture} the texture
 */
function makeMedallionTexture(img, player, withPacifier) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const r = size / 2 - 16;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    // Centre crop to a square ("cover" fit).
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, side, side, cx - r, cx - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = player.color;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(player.name.charAt(0), cx, cx + 8);
  }
  ctx.restore();

  ctx.strokeStyle = player.color;
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.stroke();

  if (withPacifier) drawFlatPacifier(ctx, cx, cx + r * 0.5, r * 0.6);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a soft round shadow texture, used under every moving object.
 * @returns {THREE.CanvasTexture} the texture
 */
function makeShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * Builds the floor texture: one slightly different shade per tile, like a checkerboard.
 * @param {number} cols maze columns
 * @param {number} rows maze rows
 * @returns {THREE.CanvasTexture} the texture
 */
function makeFloorTexture(cols, rows) {
  const t = 32;
  const c = document.createElement('canvas');
  c.width = cols * t;
  c.height = rows * t;
  const ctx = c.getContext('2d');
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#2b1a44' : '#24153a';
      ctx.fillRect(x * t, y * t, t, t);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Renderer3D {
  /**
   * @param {{container: HTMLElement, banner: HTMLElement, minimap: HTMLCanvasElement}} dom page elements
   * @param {import('./game.js').Game} game game to draw
   * @param {{normal: HTMLImageElement|null, baby: HTMLImageElement|null}} avatars player avatars
   * @param {Array<{player: object, img: HTMLImageElement|null}>} [ghostLooks] per ghost: the opponent
   *        whose avatar it wears; a ghost without picture keeps the classic sheet look
   */
  constructor(dom, game, avatars, ghostLooks = []) {
    this.dom = dom;
    this.game = game;
    this.disposables = [];

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'scene';
    dom.container.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BACKGROUND);
    this.scene.fog = new THREE.Fog(BACKGROUND, 14, 30);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

    this.scene.add(new THREE.HemisphereLight('#ffe9ff', '#2a1640', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(-4, 10, 6);
    this.scene.add(sun);

    this.shadowMaterial = this.track(new THREE.MeshBasicMaterial({
      map: this.track(makeShadowTexture()), transparent: true, depthWrite: false,
    }));
    this.shadowGeometry = this.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

    this.buildMaze();
    this.buildChocolates();
    this.buildHero(avatars);
    this.ghostMeshes = game.ghosts.map((g, i) => {
      const look = ghostLooks[i];
      return look && look.img ? this.buildAvatarGhost(look.player, look.img) : this.buildGhost(g.color);
    });
    this.pacifierMeshes = new Map();
    this.buildMinimapBackground();

    const start = this.world(game.heroStart.x, game.heroStart.y);
    this.cameraTarget = start.clone();
    this.camera.position.copy(start).add(CAMERA_OFFSET);
    this.camera.lookAt(start);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(dom.container);
    this.resize();
  }

  /**
   * Keeps a geometry, material or texture so that dispose() can free it.
   * @template T
   * @param {T} item Three.js object with a dispose() method
   * @returns {T} the same object
   */
  track(item) {
    this.disposables.push(item);
    return item;
  }

  /**
   * Converts a tile position to a world position on the floor.
   * @param {number} x tile column (may be fractional)
   * @param {number} y tile row (may be fractional)
   * @returns {THREE.Vector3} world position
   */
  world(x, y) {
    return new THREE.Vector3(x + 0.5, 0, y + 0.5);
  }

  /**
   * Adds a soft shadow under an object.
   * @param {THREE.Object3D} parent object that carries the shadow
   * @param {number} size shadow diameter in tiles
   */
  addShadow(parent, size) {
    const s = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
    s.scale.set(size, 1, size);
    s.position.y = 0.01;
    s.renderOrder = 1;
    parent.add(s);
  }

  /**
   * Creates the floor and the wall blocks.
   */
  buildMaze() {
    const { cols, rows } = this.game;
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(cols, rows).rotateX(-Math.PI / 2)),
      this.track(new THREE.MeshStandardMaterial({ map: this.track(makeFloorTexture(cols, rows)), roughness: 0.9 })),
    );
    floor.position.set(cols / 2, 0, rows / 2);
    this.scene.add(floor);

    // Box faces: +x, -x, +y (top), -y, +z, -z.
    const side = this.track(new THREE.MeshStandardMaterial({ color: '#7d52c4', roughness: 0.6 }));
    const top = this.track(new THREE.MeshStandardMaterial({ color: '#e2c6ff', roughness: 0.4 }));
    const geo = this.track(new THREE.BoxGeometry(1, WALL_HEIGHT, 1));
    let count = 0;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (this.game.walls[y][x]) count++;
    const walls = new THREE.InstancedMesh(geo, [side, side, top, side, side, side], count);
    const m = new THREE.Matrix4();
    let i = 0;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!this.game.walls[y][x]) continue;
        m.makeTranslation(x + 0.5, WALL_HEIGHT / 2, y + 0.5);
        walls.setMatrixAt(i++, m);
      }
    }
    this.scene.add(walls);
  }

  /**
   * Creates one small spinning chocolate bar per chocolate tile (instanced).
   */
  buildChocolates() {
    this.chocolateKeys = this.game.chocolateTiles();
    const geo = this.track(new THREE.BoxGeometry(0.3, 0.08, 0.22));
    const mat = this.track(new THREE.MeshStandardMaterial({ color: '#6b3a1c', roughness: 0.35, metalness: 0.1 }));
    this.chocolates = new THREE.InstancedMesh(geo, mat, this.chocolateKeys.length);
    this.chocolates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.chocolates);
    this.tmpMatrix = new THREE.Matrix4();
    this.tmpQuat = new THREE.Quaternion();
    this.tmpPos = new THREE.Vector3();
    this.tmpScale = new THREE.Vector3();
    this.yAxis = new THREE.Vector3(0, 1, 0);
  }

  /**
   * Creates the hero: medallion sprite facing the camera, base, shadow and baby bonnet.
   * @param {{normal: HTMLImageElement|null, baby: HTMLImageElement|null}} avatars player avatars
   */
  buildHero(avatars) {
    const player = this.game.player;
    this.heroTextures = {
      normal: this.track(makeMedallionTexture(avatars.normal, player, false)),
      baby: this.track(avatars.baby
        ? makeMedallionTexture(avatars.baby, player, false)
        : makeMedallionTexture(avatars.normal, player, true)),
    };
    this.hasBabyPicture = !!avatars.baby;

    this.hero = new THREE.Group();
    this.addShadow(this.hero, 1.1);

    const base = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.28, 0.34, 0.08, 32)),
      this.track(new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.4 })),
    );
    base.position.y = 0.04;
    this.hero.add(base);

    this.heroMaterial = this.track(new THREE.SpriteMaterial({ map: this.heroTextures.normal }));
    this.heroSprite = new THREE.Sprite(this.heroMaterial);
    this.heroSprite.scale.set(HERO_SIZE, HERO_SIZE, 1);
    this.heroSprite.position.y = HERO_HEIGHT;
    this.hero.add(this.heroSprite);

    // Bonnet shown after the first hit when no baby picture exists.
    this.bonnet = new THREE.Group();
    const pink = this.track(new THREE.MeshStandardMaterial({ color: '#ffb8d6', roughness: 0.7 }));
    const capRadius = HERO_SIZE * 0.36;
    const cap = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(capRadius, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)),
      pink,
    );
    cap.scale.set(1, 0.55, 0.5);
    const pompom = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.09, 16, 12)),
      this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 })),
    );
    pompom.position.y = capRadius * 0.55;
    this.bonnet.add(cap, pompom);
    // The medallion always faces the camera: put the bonnet on its top edge as seen
    // from the camera, i.e. along the camera "up" direction, tilted the same way.
    const toCamera = CAMERA_OFFSET.clone().normalize();
    const screenUp = new THREE.Vector3(0, toCamera.z, -toCamera.y);
    this.bonnet.position.set(0, HERO_HEIGHT, 0).addScaledVector(screenUp, HERO_SIZE * 0.36);
    this.bonnet.rotation.x = -Math.atan2(toCamera.y, toCamera.z);
    this.bonnet.visible = false;
    this.hero.add(this.bonnet);

    this.scene.add(this.hero);
    this.shownHits = 0;
  }

  /**
   * Creates a floating ghost: dome, wavy skirt and eyes looking ahead (+z).
   * @param {string} color body colour
   * @returns {{root: THREE.Group, body: THREE.Group}} root on the floor and floating body
   */
  buildGhost(color) {
    const root = new THREE.Group();
    this.addShadow(root, 0.9);
    const body = new THREE.Group();
    root.add(body);

    const r = 0.4;
    const mat = this.track(new THREE.MeshStandardMaterial({
      color, roughness: 0.35, emissive: color, emissiveIntensity: 0.25, side: THREE.DoubleSide,
    }));
    const dome = new THREE.Mesh(this.track(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)), mat);
    dome.position.y = 0.55;

    const skirtGeo = this.track(new THREE.CylinderGeometry(r, r * 1.1, 0.45, 48, 4, true));
    const pos = skirtGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < -0.2) {
        const a = Math.atan2(pos.getZ(i), pos.getX(i));
        pos.setY(i, pos.getY(i) + Math.sin(a * 6) * 0.07);
      }
    }
    skirtGeo.computeVertexNormals();
    const skirt = new THREE.Mesh(skirtGeo, mat);
    skirt.position.y = 0.55 - 0.225;
    body.add(dome, skirt);

    const white = this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 }));
    const black = this.track(new THREE.MeshStandardMaterial({ color: '#1b1026', roughness: 0.2 }));
    const eyeGeo = this.track(new THREE.SphereGeometry(0.11, 16, 12));
    const pupilGeo = this.track(new THREE.SphereGeometry(0.055, 12, 8));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, white);
      eye.position.set(side * 0.15, 0.62, r * 0.82);
      eye.scale.set(1, 1.25, 0.7);
      const pupil = new THREE.Mesh(pupilGeo, black);
      pupil.position.set(side * 0.15, 0.62, r * 0.82 + 0.08);
      body.add(eye, pupil);
    }

    this.scene.add(root);
    return { root, body, color, facesHero: true };
  }

  /**
   * Builds a wavy, open sheet skirt (the bottom of a ghost).
   * @param {number} radius top radius
   * @param {number} height skirt height
   * @returns {THREE.CylinderGeometry} the geometry
   */
  makeSkirtGeometry(radius, height) {
    const geo = this.track(new THREE.CylinderGeometry(radius, radius * 1.15, height, 48, 4, true));
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < -height / 2 + 0.01) {
        const a = Math.atan2(pos.getZ(i), pos.getX(i));
        pos.setY(i, pos.getY(i) + Math.sin(a * 6) * 0.07);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Creates a ghost wearing an opponent's avatar: a floating medallion facing the camera,
   * ringed with the opponent's colour, above a wavy sheet skirt of the same colour.
   * @param {{name: string, color: string}} player opponent
   * @param {HTMLImageElement} img opponent avatar
   * @returns {{root: THREE.Group, body: THREE.Group, color: string, facesHero: boolean}} ghost parts
   */
  buildAvatarGhost(player, img) {
    const root = new THREE.Group();
    this.addShadow(root, 0.9);
    const body = new THREE.Group();
    root.add(body);

    // Smaller and higher than the hero medallion so that the skirt shows below it.
    const size = HERO_SIZE * 0.8;
    const sprite = new THREE.Sprite(this.track(new THREE.SpriteMaterial({
      map: this.track(makeMedallionTexture(img, player, false)),
    })));
    sprite.scale.set(size, size, 1);
    sprite.position.y = 1.0;

    const mat = this.track(new THREE.MeshStandardMaterial({
      color: player.color, roughness: 0.35, emissive: player.color, emissiveIntensity: 0.3,
      transparent: true, opacity: 0.85, side: THREE.DoubleSide,
    }));
    const skirt = new THREE.Mesh(this.makeSkirtGeometry(0.34, 0.65), mat);
    skirt.position.y = 0.38;
    body.add(skirt, sprite);

    this.scene.add(root);
    return { root, body, color: player.color, facesHero: false };
  }

  /**
   * Creates a flying pacifier: shield, ring and button.
   * @returns {{root: THREE.Group, spin: THREE.Group}} root on the floor and spinning part
   */
  buildPacifier() {
    if (!this.pacifierParts) {
      this.pacifierParts = {
        shieldGeo: this.track(new THREE.SphereGeometry(0.5, 24, 12)),
        ringGeo: this.track(new THREE.TorusGeometry(0.13, 0.035, 12, 32)),
        buttonGeo: this.track(new THREE.SphereGeometry(0.06, 12, 8)),
        blue: this.track(new THREE.MeshStandardMaterial({ color: '#8fd3ff', roughness: 0.3 })),
        yellow: this.track(new THREE.MeshStandardMaterial({ color: '#ffd34d', roughness: 0.3, metalness: 0.2 })),
        white: this.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 })),
      };
    }
    const p = this.pacifierParts;
    const root = new THREE.Group();
    this.addShadow(root, 0.5);
    const spin = new THREE.Group();
    spin.position.y = PACIFIER_HEIGHT;
    const shield = new THREE.Mesh(p.shieldGeo, p.blue);
    shield.scale.set(0.6, 0.38, 0.14);
    const ring = new THREE.Mesh(p.ringGeo, p.yellow);
    ring.position.z = 0.08;
    const button = new THREE.Mesh(p.buttonGeo, p.white);
    button.position.z = 0.07;
    spin.add(shield, ring, button);
    root.add(spin);
    this.scene.add(root);
    return { root, spin };
  }

  /**
   * Pre-draws the walls of the minimap once.
   */
  buildMinimapBackground() {
    const { cols, rows } = this.game;
    const cell = 6;
    const mm = this.dom.minimap;
    mm.width = cols * cell;
    mm.height = rows * cell;
    this.minimapCell = cell;
    const bg = document.createElement('canvas');
    bg.width = mm.width;
    bg.height = mm.height;
    const ctx = bg.getContext('2d');
    ctx.fillStyle = 'rgba(18, 10, 28, 0.85)';
    ctx.fillRect(0, 0, bg.width, bg.height);
    ctx.fillStyle = '#7d52c4';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (this.game.walls[y][x]) ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    this.minimapBackground = bg;
  }

  /**
   * Adapts the canvas and the camera to the container size.
   */
  resize() {
    const w = this.dom.container.clientWidth;
    const h = this.dom.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep a similar part of the maze visible on narrow (portrait) screens.
    this.camera.fov = w / h < 1 ? 60 : 45;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Draws one frame from the current game state.
   * @param {number} dt elapsed seconds since the previous frame
   */
  render(dt) {
    const game = this.game;
    const t = game.time;

    // Chocolates: eaten ones are scaled to zero, the others spin.
    for (let i = 0; i < this.chocolateKeys.length; i++) {
      const key = this.chocolateKeys[i];
      const visible = game.chocolates.has(key);
      const x = key % game.cols;
      const y = Math.floor(key / game.cols);
      this.tmpPos.set(x + 0.5, 0.18 + Math.sin(t * 3 + i) * 0.03, y + 0.5);
      this.tmpQuat.setFromAxisAngle(this.yAxis, t * 1.5 + i * 0.7);
      const s = visible ? 1 : 0;
      this.tmpScale.set(s, s, s);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.chocolates.setMatrixAt(i, this.tmpMatrix);
    }
    this.chocolates.instanceMatrix.needsUpdate = true;

    // Hero.
    const hp = game.pos(game.hero);
    const heroWorld = this.world(hp.x, hp.y);
    this.hero.position.copy(heroWorld);
    this.hero.visible = !(game.invincible > 0 && !game.over && Math.floor(game.invincible * 10) % 2 === 0);
    if (game.hits !== this.shownHits) {
      this.shownHits = game.hits;
      const baby = game.hits >= 1;
      this.heroMaterial.map = baby ? this.heroTextures.baby : this.heroTextures.normal;
      this.heroMaterial.needsUpdate = true;
      this.bonnet.visible = baby && !this.hasBabyPicture;
    }

    // Ghosts float and turn towards the hero.
    game.ghosts.forEach((g, i) => {
      const mesh = this.ghostMeshes[i];
      if (!mesh) return;
      const gp = game.pos(g);
      mesh.root.position.copy(this.world(gp.x, gp.y));
      mesh.body.position.y = GHOST_HEIGHT + Math.sin(t * 4 + i * 2) * 0.06;
      const bodyY = mesh.root.position.y + mesh.body.position.y;
      if (mesh.facesHero && heroWorld.distanceToSquared(mesh.root.position) > 0.001) {
        mesh.body.lookAt(heroWorld.x, bodyY, heroWorld.z);
      }
    });

    // Pacifiers: create meshes for new ones, move them, drop the old ones.
    const alive = new Set(game.pacifiers);
    for (const p of game.pacifiers) {
      let mesh = this.pacifierMeshes.get(p);
      if (!mesh) {
        mesh = this.buildPacifier();
        // Face the flight direction, then spin around it.
        mesh.root.rotation.y = Math.atan2(p.vx, p.vy);
        this.pacifierMeshes.set(p, mesh);
      }
      mesh.root.position.copy(this.world(p.x, p.y));
      mesh.spin.rotation.z = p.angle;
    }
    for (const [p, mesh] of this.pacifierMeshes) {
      if (!alive.has(p)) {
        this.scene.remove(mesh.root);
        this.pacifierMeshes.delete(p);
      }
    }

    // Camera follows the hero smoothly, without showing too much outside the maze.
    const target = heroWorld.clone();
    target.x = THREE.MathUtils.clamp(target.x, 4, game.cols - 4);
    target.z = THREE.MathUtils.clamp(target.z, 3, game.rows - 2);
    const k = 1 - Math.exp(-CAMERA_FOLLOW * dt);
    this.cameraTarget.lerp(target, dt === 0 ? 1 : k);
    this.camera.position.copy(this.cameraTarget).add(CAMERA_OFFSET);
    this.camera.lookAt(this.cameraTarget);

    this.renderer.render(this.scene, this.camera);
    this.drawOverlay();
  }

  /**
   * Updates the HTML banner and the minimap.
   */
  drawOverlay() {
    const game = this.game;
    const text = game.banner ? game.banner.text : (game.paused ? 'Pause' : '');
    if (text !== this.bannerText) {
      this.bannerText = text;
      this.dom.banner.textContent = text;
      this.dom.banner.classList.toggle('hidden', !text);
    }

    const ctx = this.dom.minimap.getContext('2d');
    const c = this.minimapCell;
    ctx.clearRect(0, 0, this.dom.minimap.width, this.dom.minimap.height);
    ctx.drawImage(this.minimapBackground, 0, 0);
    ctx.fillStyle = '#c08552';
    for (const key of game.chocolates) {
      ctx.fillRect((key % game.cols) * c + c / 2 - 1, Math.floor(key / game.cols) * c + c / 2 - 1, 2, 2);
    }
    const dot = (x, y, color, radius) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc((x + 0.5) * c, (y + 0.5) * c, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const p of game.pacifiers) dot(p.x, p.y, '#ffd34d', 1.5);
    game.ghosts.forEach((g, i) => {
      const gp = game.pos(g);
      dot(gp.x, gp.y, this.ghostMeshes[i] ? this.ghostMeshes[i].color : g.color, 3);
    });
    const hp = game.pos(game.hero);
    dot(hp.x, hp.y, '#ffffff', 3.5);
  }

  /**
   * Frees the WebGL resources and removes the canvas.
   */
  dispose() {
    this.resizeObserver.disconnect();
    for (const item of this.disposables) item.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.dom.banner.classList.add('hidden');
  }
}
