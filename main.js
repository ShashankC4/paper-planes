(() => {
  'use strict';

  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('hint');
  const soundButton = document.getElementById('sound');
  const musicButton = document.getElementById('music');

  function syncAudioButtons() {
    const sfx = window.PaperSound.isEnabled();
    const music = window.PaperSound.isMusicEnabled();
    soundButton.classList.toggle('muted', !sfx);
    soundButton.setAttribute('aria-pressed', String(sfx));
    musicButton.classList.toggle('muted', !music);
    musicButton.setAttribute('aria-pressed', String(music));
  }
  syncAudioButtons();

  const TAU = Math.PI * 2;

  // Day -> afternoon -> evening -> night, looping smoothly.
  const PHASE_SECONDS = 26;
  const DAY_PHASES = [
    {
      name: 'day',
      sky: ['#85bde8', '#bcdcf3', '#e4f0f8', '#f5eee4'],
      sun: [0.16, 0.12], sunColor: [255, 247, 225], sunAlpha: 0.55,
      cloudTint: [255, 255, 255], cloudAlpha: 1.0,
      paper: [252, 249, 241], paperLight: 1.0, shadowAlpha: 0.075,
      stars: 0, moon: 0, lightAngle: -2.30,
    },
    {
      name: 'afternoon',
      sky: ['#6ba9e0', '#a9cfe9', '#e9d8bb', '#f5cfa5'],
      sun: [0.72, 0.20], sunColor: [255, 224, 160], sunAlpha: 0.62,
      cloudTint: [255, 244, 226], cloudAlpha: 0.9,
      paper: [253, 246, 232], paperLight: 1.0, shadowAlpha: 0.09,
      stars: 0, moon: 0, lightAngle: -0.90,
    },
    {
      name: 'evening',
      sky: ['#3d4d80', '#8b648d', '#d98a72', '#f2b184'],
      sun: [0.84, 0.50], sunColor: [255, 170, 110], sunAlpha: 0.58,
      cloudTint: [255, 208, 185], cloudAlpha: 0.78,
      paper: [246, 225, 212], paperLight: 0.93, shadowAlpha: 0.11,
      stars: 0.3, moon: 0.1, lightAngle: 0.05,
    },
    {
      name: 'night',
      sky: ['#0a1330', '#16244a', '#23345e', '#2d3c63'],
      sun: [0.78, 0.18], sunColor: [205, 222, 255], sunAlpha: 0.30,
      cloudTint: [140, 165, 215], cloudAlpha: 0.28,
      paper: [216, 228, 246], paperLight: 0.86, shadowAlpha: 0.14,
      stars: 1.0, moon: 1.0, lightAngle: -0.85,
    },
  ];

  // Each personality has its own flight dynamics and relationship with the flock.
  const TRAITS = {
    calm: {
      weight: 0.50,
      minSpeed: 52, maxSpeed: 76, maxForce: 118,
      personalSpace: 34, perception: 96,
      wSeparation: 1.65, wAlignment: 1.00, wCohesion: 0.78, wWander: 0.32,
      fireFear: 188, fireStrength: 1.05, panicBoost: 0.62,
      sizeRange: [0.94, 1.07],
    },
    aggressive: {
      weight: 0.22,
      minSpeed: 88, maxSpeed: 130, maxForce: 270,
      personalSpace: 33, perception: 108,
      wSeparation: 2.00, wAlignment: 0.45, wCohesion: 0.12, wWander: 0.65,
      fireFear: 128, fireStrength: 0.90, panicBoost: 0.52,
      sizeRange: [0.93, 1.05],
    },
    introvert: {
      weight: 0.28,
      minSpeed: 42, maxSpeed: 62, maxForce: 108,
      personalSpace: 58, perception: 78,
      wSeparation: 2.20, wAlignment: 0.22, wCohesion: 0.00, wWander: 0.55,
      fireFear: 242, fireStrength: 1.55, panicBoost: 0.92,
      sizeRange: [0.90, 1.01],
    },
  };

  const GRID_CELL = 120;
  const COLLISION_PASSES = 4;
  const BURN_DURATION = 0.85;
  const FLAME_RADIUS = 26;
  const MAX_PARTICLES = 280;

  let W = 0;
  let H = 0;
  let dpr = 1;
  let time = 0;
  let lastFrame = 0;
  let planes = [];
  let particles = [];
  let clouds = [];
  let cloudSprites = null;
  let stars = [];
  let env = null;

  const pointer = { x: -999, y: -999, active: false };
  let fireOn = false;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const lerp = (a, b, f) => a + (b - a) * f;
  const lerpRGB = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
  const rgbStr = (c, a) => a === undefined
    ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
    : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const hexToRgb = (hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  for (const phase of DAY_PHASES) phase.skyRGB = phase.sky.map(hexToRgb);

  function buildStars() {
    stars = [];
    for (let i = 0; i < 95; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random() * 0.78,
        r: rand(0.5, 1.5),
        phase: rand(0, TAU),
        speed: rand(0.7, 2.2),
      });
    }
  }

  function computeEnvironment(t) {
    const pos = (t / PHASE_SECONDS) % DAY_PHASES.length;
    const i = Math.floor(pos);
    const j = (i + 1) % DAY_PHASES.length;
    const raw = pos - i;
    const f = raw * raw * (3 - 2 * raw); // ease in/out so each mood lingers
    const a = DAY_PHASES[i];
    const b = DAY_PHASES[j];
    return {
      i, j, f,
      sky: a.skyRGB.map((c, k) => lerpRGB(c, b.skyRGB[k], f)),
      sun: [lerp(a.sun[0], b.sun[0], f), lerp(a.sun[1], b.sun[1], f)],
      sunColor: lerpRGB(a.sunColor, b.sunColor, f),
      sunAlpha: lerp(a.sunAlpha, b.sunAlpha, f),
      cloudAlpha: lerp(a.cloudAlpha, b.cloudAlpha, f),
      paper: lerpRGB(a.paper, b.paper, f),
      paperLight: lerp(a.paperLight, b.paperLight, f),
      shadowAlpha: lerp(a.shadowAlpha, b.shadowAlpha, f),
      stars: lerp(a.stars, b.stars, f),
      moon: lerp(a.moon, b.moon, f),
      lightAngle: lerp(a.lightAngle, b.lightAngle, f),
    };
  }

  function targetPopulation() {
    // Enough to feel alive without crowding the sky.
    return Math.round(clamp((W * H) / 23500, 26, 76));
  }

  function targetCounts(total) {
    const aggressive = Math.max(2, Math.round(total * TRAITS.aggressive.weight));
    const introvert = Math.max(2, Math.round(total * TRAITS.introvert.weight));
    return { calm: Math.max(1, total - aggressive - introvert), aggressive, introvert };
  }

  function shuffledRoster(total) {
    const counts = targetCounts(total);
    const bag = [];
    for (const [kind, n] of Object.entries(counts)) {
      for (let i = 0; i < n; i++) bag.push(kind);
    }
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return bag;
  }

  function respawnKind() {
    const counts = { calm: 0, aggressive: 0, introvert: 0 };
    for (const p of planes) if (!p.burning) counts[p.kind]++;
    const total = Math.max(planes.length, targetPopulation());
    const targets = targetCounts(total);
    let best = 'calm';
    let bestDeficit = -Infinity;
    for (const kind of ['calm', 'aggressive', 'introvert']) {
      const deficit = targets[kind] - counts[kind] + Math.random() * 0.5;
      if (deficit > bestDeficit) { bestDeficit = deficit; best = kind; }
    }
    return best;
  }

  function makePlane(edgeSpawn = false, kind = respawnKind()) {
    const t = TRAITS[kind];
    const size = rand(t.sizeRange[0], t.sizeRange[1]);
    const margin = 18 * size;

    let x, y, angle;
    if (edgeSpawn) {
      const side = Math.floor(Math.random() * 4);
      if (side === 0) { x = rand(margin, W - margin); y = -margin; angle = Math.PI / 2 + rand(-0.5, 0.5); }
      else if (side === 1) { x = W + margin; y = rand(margin, H - margin); angle = Math.PI + rand(-0.5, 0.5); }
      else if (side === 2) { x = rand(margin, W - margin); y = H + margin; angle = -Math.PI / 2 + rand(-0.5, 0.5); }
      else { x = -margin; y = rand(margin, H - margin); angle = rand(-0.5, 0.5); }
    } else {
      x = rand(margin, W - margin);
      y = rand(margin, H - margin);
      angle = rand(0, TAU);
    }

    const speed = rand(t.minSpeed, t.maxSpeed);
    return {
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      heading: angle,
      speed,
      baseSpeed: rand(t.minSpeed + 4, t.maxSpeed - 4),
      kind,
      traits: t,
      size,
      radius: 16 * size, // bounding circle: guarantees no visual overlap
      bank: 0,
      panic: 0,
      burn: 0,
      burning: false,
      seed: rand(0, 1000),
      dashPhase: rand(0, TAU),
      swerveSide: Math.random() < 0.5 ? 1 : -1,
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const target = targetPopulation();
    if (planes.length < target) {
      const roster = shuffledRoster(target - planes.length);
      for (const kind of roster) planes.push(makePlane(false, kind));
    }
    if (planes.length > target) planes.length = target;

    // Separate any planes that ended up too close after a shrink.
    const grid = buildGrid();
    for (let i = 0; i < 12; i++) {
      resolveCollisions(grid);
      clampPlanes();
    }
    buildClouds();
  }

  function makeCloudSprite(tint) {
    const c = document.createElement('canvas');
    c.width = 440;
    c.height = 170;
    const g = c.getContext('2d');
    const puffs = [
      [110, 105, 78, 0.55], [175, 82, 92, 0.62], [245, 92, 84, 0.55],
      [310, 108, 68, 0.45], [150, 118, 65, 0.42], [270, 120, 60, 0.40],
      [205, 62, 56, 0.42],
    ];
    for (const [px, py, r, alpha] of puffs) {
      const grad = g.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, rgbStr(tint, alpha));
      grad.addColorStop(0.55, rgbStr(tint, alpha * 0.5));
      grad.addColorStop(1, rgbStr(tint, 0));
      g.fillStyle = grad;
      g.beginPath();
      g.arc(px, py, r, 0, TAU);
      g.fill();
    }
    return c;
  }

  function buildClouds() {
    if (!cloudSprites) cloudSprites = DAY_PHASES.map((p) => makeCloudSprite(p.cloudTint));
    const count = clamp(Math.round((W * H) / 340000), 3, 8);
    clouds = [];
    for (let i = 0; i < count; i++) {
      clouds.push({
        x: rand(-200, W + 200),
        y: rand(H * 0.04, H * 0.72),
        scale: rand(0.65, 1.5),
        speed: rand(2.5, 7),
        alpha: rand(0.4, 0.82),
      });
    }
  }

  // Spatial hash so neighbour queries stay O(n) as the flock grows.
  function buildGrid() {
    const grid = new Map();
    for (let i = 0; i < planes.length; i++) {
      const p = planes[i];
      const key = Math.floor(p.x / GRID_CELL) + Math.floor(p.y / GRID_CELL) * 10000;
      let bucket = grid.get(key);
      if (!bucket) { bucket = []; grid.set(key, bucket); }
      bucket.push(i);
    }
    return grid;
  }

  function forEachNeighbor(grid, selfIndex, fn) {
    const p = planes[selfIndex];
    const cx = Math.floor(p.x / GRID_CELL);
    const cy = Math.floor(p.y / GRID_CELL);
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const bucket = grid.get(cx + ox + (cy + oy) * 10000);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (j !== selfIndex) fn(planes[j]);
        }
      }
    }
  }

  function pointSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function update(dt) {
    time += dt;
    const grid = buildGrid();

    for (let i = 0; i < planes.length; i++) {
      const p = planes[i];
      if (p.burning) {
        p.burn += dt / BURN_DURATION;
        p.vx *= 1 - 0.9 * dt;
        p.vy *= 1 - 0.9 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.heading += (1.2 + 2.5 * p.burn) * (p.seed % 2 < 1 ? 1 : -1) * dt;
        if (Math.random() < dt * 34) {
          spawnSmoke(p.x, p.y, 1);
          if (Math.random() < 0.45) spawnEmber(p.x, p.y);
        }
        continue;
      }

      const t = p.traits;
      let sepX = 0, sepY = 0;
      let aliX = 0, aliY = 0, aliN = 0;
      let cohX = 0, cohY = 0, cohN = 0;

      forEachNeighbor(grid, i, (q) => {
        if (q.burning) return;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 0.01 || d2 > t.perception * t.perception) return;
        const d = Math.sqrt(d2);

        if (d < t.personalSpace) {
          const push = (t.personalSpace - d) / (t.personalSpace * d);
          sepX += dx * push;
          sepY += dy * push;
        }
        if (d < t.perception) {
          aliX += q.vx; aliY += q.vy; aliN++;
          cohX += q.x; cohY += q.y; cohN++;
        }
      });

      let ax = 0, ay = 0;

      // Separation
      const sepLen = Math.hypot(sepX, sepY);
      if (sepLen > 0) {
        ax += (sepX / sepLen) * t.maxForce * t.wSeparation;
        ay += (sepY / sepLen) * t.maxForce * t.wSeparation;
      }

      // Alignment
      if (aliN > 0) {
        const dvx = aliX / aliN - p.vx;
        const dvy = aliY / aliN - p.vy;
        const l = Math.hypot(dvx, dvy);
        if (l > 0) {
          ax += (dvx / l) * t.maxForce * t.wAlignment;
          ay += (dvy / l) * t.maxForce * t.wAlignment;
        }
      }

      // Cohesion (calm), crowd-shyness / open-space seeking (aggressive & introvert)
      if (cohN > 0) {
        const cx = cohX / cohN - p.x;
        const cy = cohY / cohN - p.y;
        const l = Math.hypot(cx, cy);
        if (l > 0) {
          if (p.kind === 'calm') {
            ax += (cx / l) * t.maxForce * t.wCohesion;
            ay += (cy / l) * t.maxForce * t.wCohesion;
          } else {
            const avoid = p.kind === 'introvert' ? 0.65 : 0.35;
            ax -= (cx / l) * t.maxForce * avoid;
            ay -= (cy / l) * t.maxForce * avoid;
          }
        }
      }

      // Smooth organic wandering (two slow sine waves instead of jitter)
      const wanderAngle = p.heading
        + Math.sin(time * 0.62 + p.seed) * 0.5
        + Math.sin(time * 0.23 + p.seed * 1.7) * 0.35;
      ax += Math.cos(wanderAngle) * t.maxForce * t.wWander;
      ay += Math.sin(wanderAngle) * t.maxForce * t.wWander;

      // Introverts drift toward the quieter outskirts of the sky
      if (p.kind === 'introvert') {
        const edgeDist = Math.min(p.x, W - p.x, p.y, H - p.y);
        if (edgeDist > Math.min(W, H) * 0.28) {
          const toLeft = p.x < W / 2 ? -1 : 1;
          const toTop = p.y < H / 2 ? -1 : 1;
          if (Math.abs(W / 2 - p.x) > Math.abs(H / 2 - p.y)) ax += toLeft * t.maxForce * 0.35;
          else ay += toTop * t.maxForce * 0.35;
        }
      }

      // Aggressive planes periodically dart forward in short bursts
      if (p.kind === 'aggressive') {
        const burst = Math.max(0, Math.sin(time * 1.4 + p.dashPhase));
        ax += Math.cos(p.heading) * t.maxForce * 0.35 * burst;
        ay += Math.sin(p.heading) * t.maxForce * 0.35 * burst;
      }

      // Gentle inward steering near the screen edges
      const margin = 92;
      if (p.x < margin) ax += (1 - p.x / margin) * t.maxForce * 1.3;
      if (p.x > W - margin) ax -= (1 - (W - p.x) / margin) * t.maxForce * 1.3;
      if (p.y < margin) ay += (1 - p.y / margin) * t.maxForce * 1.3;
      if (p.y > H - margin) ay -= (1 - (H - p.y) / margin) * t.maxForce * 1.3;

      // Predictive fire avoidance: react to both current and near-future position,
      // and swerve tangentially around the flame instead of stalling in front of it.
      let panic = 0;
      if (fireOn && pointer.active) {
        const lead = 0.34;
        const aheadX = p.x + p.vx * lead;
        const aheadY = p.y + p.vy * lead;
        const dNow = Math.hypot(p.x - pointer.x, p.y - pointer.y);
        const dAhead = Math.hypot(aheadX - pointer.x, aheadY - pointer.y);
        const d = Math.min(dNow, dAhead);
        if (d < t.fireFear) {
          panic = 1 - d / t.fireFear;
          let awayX = (p.x + aheadX) * 0.5 - pointer.x;
          let awayY = (p.y + aheadY) * 0.5 - pointer.y;
          const l = Math.hypot(awayX, awayY) || 1;
          awayX /= l; awayY /= l;
          const tangX = -awayY * p.swerveSide;
          const tangY = awayX * p.swerveSide;
          const strength = t.maxForce * t.fireStrength * (panic * panic * 4.6 + panic * 0.7);
          ax += (awayX + tangX * 0.55) * strength;
          ay += (awayY + tangY * 0.55) * strength;
        }
      }
      if (panic > 0.4 && p.panic < 0.2) window.PaperSound.whoosh(panic);
      p.panic += (panic - p.panic) * Math.min(1, dt * 11);

      const aLen = Math.hypot(ax, ay);
      const maxA = t.maxForce * (1 + p.panic * 1.0);
      if (aLen > maxA) {
        ax = (ax / aLen) * maxA;
        ay = (ay / aLen) * maxA;
      }

      const prevHeading = p.heading;
      p.vx += ax * dt;
      p.vy += ay * dt;

      let vLen = Math.hypot(p.vx, p.vy);
      if (vLen < 0.001) {
        p.vx = Math.cos(p.heading);
        p.vy = Math.sin(p.heading);
        vLen = 1;
      }
      let speed = vLen;
      const desired = p.baseSpeed * (1 + p.panic * t.panicBoost);
      speed += (desired - speed) * Math.min(1, dt * 2.5);
      speed = clamp(speed, t.minSpeed, t.maxSpeed * (1 + p.panic * t.panicBoost));
      p.vx = (p.vx / vLen) * speed;
      p.vy = (p.vy / vLen) * speed;
      p.speed = speed;
      p.heading = Math.atan2(p.vy, p.vx);

      let turn = p.heading - prevHeading;
      while (turn > Math.PI) turn -= TAU;
      while (turn < -Math.PI) turn += TAU;
      const targetBank = dt > 0 ? clamp(turn / (dt * 2.8), -1, 1) : 0;
      p.bank += (targetBank - p.bank) * Math.min(1, dt * 7);

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Ignition: touching any part of the plane's silhouette with the flame core.
      if (fireOn && pointer.active) {
        const noseX = p.x + Math.cos(p.heading) * 15 * p.size;
        const noseY = p.y + Math.sin(p.heading) * 15 * p.size;
        const tailX = p.x - Math.cos(p.heading) * 13 * p.size;
        const tailY = p.y - Math.sin(p.heading) * 13 * p.size;
        if (pointSegmentDist(pointer.x, pointer.y, noseX, noseY, tailX, tailY) < FLAME_RADIUS + 4 * p.size) {
          p.burning = true;
          p.burn = 0;
          window.PaperSound.planeBurn();
          for (let i = 0; i < 8; i++) spawnEmber(p.x, p.y);
        }
      }
    }

    // Hard non-overlap constraint: soft boids forces alone can still allow contact.
    // Clamp inside each pass so wall constraints cannot push planes back into overlap.
    clampPlanes();
    for (let pass = 0; pass < COLLISION_PASSES; pass++) {
      resolveCollisions(grid);
      clampPlanes();
    }

    // Retire burnt planes and replenish from off-screen edges.
    for (let i = planes.length - 1; i >= 0; i--) {
      if (planes[i].burning && planes[i].burn >= 1) {
        planes.splice(i, 1);
        planes.push(makePlane(true));
      }
    }

    updateParticles(dt);
    updateClouds(dt);
    window.PaperSound.tick(dt, fireOn && pointer.active);
  }

  function clampPlanes() {
    for (const p of planes) {
      const m = p.radius;
      if (p.x < m) { p.x = m; p.vx = Math.abs(p.vx); }
      if (p.x > W - m) { p.x = W - m; p.vx = -Math.abs(p.vx); }
      if (p.y < m) { p.y = m; p.vy = Math.abs(p.vy); }
      if (p.y > H - m) { p.y = H - m; p.vy = -Math.abs(p.vy); }
    }
  }

  function resolveCollisions(grid) {
    for (let i = 0; i < planes.length; i++) {
      const p = planes[i];
      const cx = Math.floor(p.x / GRID_CELL);
      const cy = Math.floor(p.y / GRID_CELL);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const bucket = grid.get(cx + ox + (cy + oy) * 10000);
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const j = bucket[k];
            if (j <= i) continue; // handle each pair once
            const q = planes[j];
            const minDist = p.radius + q.radius + 0.5;
            let dx = q.x - p.x;
            let dy = q.y - p.y;
            let d = Math.hypot(dx, dy);
            if (d >= minDist) continue;
            if (d < 0.001) { dx = 1; dy = 0; d = 1; }
            const nx = dx / d;
            const ny = dy / d;
            const overlap = minDist - d;
            const wP = q.radius / (p.radius + q.radius);
            const wQ = p.radius / (p.radius + q.radius);

            p.x -= nx * overlap * wP;
            p.y -= ny * overlap * wP;
            q.x += nx * overlap * wQ;
            q.y += ny * overlap * wQ;

            const vn = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
            if (vn < 0) {
              const impulse = -vn * 0.6;
              p.vx -= nx * impulse * wP;
              p.vy -= ny * impulse * wP;
              q.vx += nx * impulse * wQ;
              q.vy += ny * impulse * wQ;
            }
          }
        }
      }
    }
  }

  function spawnEmber(x, y) {
    if (particles.length >= MAX_PARTICLES) return;
    particles.push({
      kind: 'ember',
      x: x + rand(-6, 6), y: y + rand(-6, 6),
      vx: rand(-22, 22), vy: rand(-68, -22),
      life: 0, maxLife: rand(0.35, 0.9),
      size: rand(1, 2.4),
    });
  }

  function spawnSmoke(x, y, count = 1) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) return;
      particles.push({
        kind: 'smoke',
        x: x + rand(-5, 5), y: y + rand(-5, 5),
        vx: rand(-14, 14), vy: rand(-36, -14),
        life: 0, maxLife: rand(0.7, 1.5),
        size: rand(5, 11),
      });
    }
  }

  function updateParticles(dt) {
    if (fireOn && pointer.active) {
      const rate = 46 * dt;
      const n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) spawnEmber(pointer.x, pointer.y + 2);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'ember') {
        p.vx += Math.sin(time * 6 + p.y * 0.05) * 16 * dt;
        p.vy -= 12 * dt;
      } else {
        p.vx *= 1 - 1.1 * dt;
        p.size += 12 * dt;
      }
    }
  }

  function updateClouds(dt) {
    for (const c of clouds) {
      c.x += c.speed * dt;
      if (c.x - 220 * c.scale > W) c.x = -220 * c.scale;
    }
  }

  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgbStr(env.sky[0]));
    g.addColorStop(0.55, rgbStr(env.sky[1]));
    g.addColorStop(0.88, rgbStr(env.sky[2]));
    g.addColorStop(1, rgbStr(env.sky[3]));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (env.stars > 0.01) {
      for (const s of stars) {
        const twinkle = 0.45 + 0.55 * Math.sin(time * s.speed + s.phase);
        ctx.fillStyle = `rgba(235,242,255,${(env.stars * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, TAU);
        ctx.fill();
      }
    }

    const sx = env.sun[0] * W;
    const sy = env.sun[1] * H;
    const sun = ctx.createRadialGradient(sx, sy, 8, sx, sy, Math.max(W, H) * 0.62);
    sun.addColorStop(0, rgbStr(env.sunColor, env.sunAlpha));
    sun.addColorStop(0.45, rgbStr(env.sunColor, env.sunAlpha * 0.26));
    sun.addColorStop(1, rgbStr(env.sunColor, 0));
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, W, H);

    if (env.moon > 0.01) {
      const halo = ctx.createRadialGradient(sx, sy, 6, sx, sy, 46);
      halo.addColorStop(0, `rgba(235,242,255,${(env.moon * 0.4).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(235,242,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, 46, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(244,248,255,${(env.moon * 0.95).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 14, 0, TAU);
      ctx.fill();
    }

    if (cloudSprites) {
      const a = cloudSprites[env.i];
      const b = cloudSprites[env.j];
      for (const c of clouds) {
        const dx = c.x - 220 * c.scale;
        const dy = c.y - 85 * c.scale;
        const dw = 440 * c.scale;
        const dh = 170 * c.scale;
        if (env.f < 1) {
          ctx.globalAlpha = c.alpha * env.cloudAlpha * (1 - env.f);
          ctx.drawImage(a, dx, dy, dw, dh);
        }
        if (env.f > 0) {
          ctx.globalAlpha = c.alpha * env.cloudAlpha * env.f;
          ctx.drawImage(b, dx, dy, dw, dh);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  // Builds the folded-dart silhouette in local coordinates (nose pointing +x).
  function planePoints(p) {
    const s = p.size;
    const burnCurl = p.burning ? p.burn * 0.35 : 0;
    const bank = clamp(p.bank, -1, 1);
    const lScale = (1 - 0.20 * bank) * (1 - burnCurl);
    const rScale = (1 + 0.20 * bank) * (1 - burnCurl);

    const nose = [15 * s, 0];
    const leftTip = [-9.5 * s, -10.5 * s * lScale];
    const rightTip = [-9.5 * s, 10.5 * s * rScale];
    const leftFold = [-12 * s, -2.5 * s * lScale];
    const rightFold = [-12 * s, 2.5 * s * rScale];
    const tail = [-13.2 * s, 0];
    return { nose, leftTip, rightTip, leftFold, rightFold, tail };
  }

  function tracePoly(points) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
  }

  function shade(base, brightness, char, warmth, charAmount) {
    let r = base[0] * brightness;
    let g = base[1] * brightness;
    let b = base[2] * brightness;
    r += warmth * 46; g += warmth * 14; b -= warmth * 18;
    r = r + (char[0] - r) * charAmount;
    g = g + (char[1] - g) * charAmount;
    b = b + (char[2] - b) * charAmount;
    return `rgb(${clamp(r, 0, 255) | 0},${clamp(g, 0, 255) | 0},${clamp(b, 0, 255) | 0})`;
  }

  function drawPlaneShadow(p, pts) {
    const silhouette = [pts.nose, pts.rightTip, pts.rightFold, pts.tail, pts.leftFold, pts.leftTip];
    ctx.save();
    ctx.translate(p.x + 4, p.y + 7);
    ctx.rotate(p.heading);
    ctx.fillStyle = `rgba(16,28,56,${env.shadowAlpha.toFixed(3)})`;
    tracePoly(silhouette);
    ctx.fill();
    ctx.restore();
  }

  function drawPlane(p) {
    const pts = planePoints(p);
    const bank = clamp(p.bank, -1, 1);
    const lit = clamp(0.5 + 0.5 * Math.cos(p.heading - env.lightAngle), 0, 1);

    let warmth = 0;
    if (fireOn && pointer.active && !p.burning) {
      const d = Math.hypot(p.x - pointer.x, p.y - pointer.y);
      warmth = clamp(1 - d / 165, 0, 1) * 0.75;
    }

    const paper = env.paper;
    const char = [36, 30, 28];
    const charAmount = p.burning ? clamp(p.burn * 1.35, 0, 1) : 0;
    const pl = env.paperLight;
    const leftBright = (0.88 + 0.14 * lit + 0.05 * bank) * pl;
    const rightBright = (0.88 + 0.14 * (1 - lit) - 0.05 * bank) * pl;
    const keelLeftBright = (0.66 + 0.08 * lit) * pl;
    const keelRightBright = (0.62 + 0.08 * (1 - lit)) * pl;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    if (p.burning) {
      const sc = 1 - p.burn * 0.18;
      ctx.scale(sc, sc);
    }

    // Left wing
    const lg = ctx.createLinearGradient(pts.nose[0], 0, pts.leftTip[0], pts.leftTip[1]);
    lg.addColorStop(0, shade(paper, leftBright + 0.05, char, warmth, charAmount));
    lg.addColorStop(1, shade(paper, leftBright - 0.07, char, warmth, charAmount));
    ctx.fillStyle = lg;
    tracePoly([pts.nose, pts.leftTip, pts.leftFold]);
    ctx.fill();

    // Right wing
    const rg = ctx.createLinearGradient(pts.nose[0], 0, pts.rightTip[0], pts.rightTip[1]);
    rg.addColorStop(0, shade(paper, rightBright + 0.04, char, warmth, charAmount));
    rg.addColorStop(1, shade(paper, rightBright - 0.08, char, warmth, charAmount));
    ctx.fillStyle = rg;
    tracePoly([pts.nose, pts.rightFold, pts.rightTip]);
    ctx.fill();

    // Folded central keel (two narrow shaded facets)
    ctx.fillStyle = shade(paper, keelLeftBright, char, warmth, charAmount);
    tracePoly([pts.nose, pts.leftFold, pts.tail]);
    ctx.fill();
    ctx.fillStyle = shade(paper, keelRightBright, char, warmth, charAmount);
    tracePoly([pts.nose, pts.tail, pts.rightFold]);
    ctx.fill();

    // Fine fold creases and leading-edge highlight
    ctx.lineWidth = 0.65 * p.size;
    ctx.strokeStyle = p.burning
      ? `rgba(255,120,40,${0.55 * (1 - p.burn * 0.4)})`
      : 'rgba(112,116,122,0.34)';
    ctx.beginPath();
    ctx.moveTo(pts.nose[0], pts.nose[1]); ctx.lineTo(pts.leftFold[0], pts.leftFold[1]);
    ctx.moveTo(pts.nose[0], pts.nose[1]); ctx.lineTo(pts.rightFold[0], pts.rightFold[1]);
    ctx.moveTo(pts.nose[0], pts.nose[1]); ctx.lineTo(pts.tail[0], pts.tail[1]);
    ctx.moveTo(pts.leftTip[0], pts.leftTip[1]); ctx.lineTo(pts.leftFold[0], pts.leftFold[1]);
    ctx.moveTo(pts.rightTip[0], pts.rightTip[1]); ctx.lineTo(pts.rightFold[0], pts.rightFold[1]);
    ctx.stroke();

    if (!p.burning) {
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = 0.8 * p.size;
      ctx.beginPath();
      ctx.moveTo(pts.leftTip[0], pts.leftTip[1]); ctx.lineTo(pts.nose[0], pts.nose[1]);
      ctx.lineTo(pts.rightTip[0], pts.rightTip[1]);
      ctx.stroke();
    }

    // Outer silhouette edge
    ctx.strokeStyle = p.burning ? 'rgba(70,45,30,0.6)' : 'rgba(105,115,128,0.38)';
    ctx.lineWidth = 0.6 * p.size;
    tracePoly([pts.nose, pts.rightTip, pts.rightFold, pts.tail, pts.leftFold, pts.leftTip]);
    ctx.stroke();

    // Glowing ember along the burning edge
    if (p.burning) {
      const glow = ctx.createRadialGradient(pts.tail[0], 0, 1, pts.tail[0], 0, 16 * p.size);
      glow.addColorStop(0, 'rgba(255,190,70,0.75)');
      glow.addColorStop(0.5, 'rgba(255,90,20,0.35)');
      glow.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pts.tail[0], 0, 16 * p.size, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const k = 1 - p.life / p.maxLife;
      if (p.kind === 'ember') {
        ctx.fillStyle = `rgba(255,${(120 + 120 * k) | 0},50,${(0.9 * k).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(82,80,78,${(0.24 * k).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      }
    }
  }

  function drawFlame() {
    if (!pointer.active) return;
    const x = pointer.x;
    const y = pointer.y;

    if (!fireOn) {
      // Quiet cursor marker when the fire is off; lightens against the night sky
      const tone = env.moon > 0.4 ? '235,242,255' : '96,116,138';
      ctx.strokeStyle = `rgba(${tone},0.55)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = `rgba(${tone},0.65)`;
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, TAU);
      ctx.fill();
      return;
    }

    const flick = Math.sin(time * 21) * 0.5 + Math.sin(time * 13.7 + 1.2) * 0.5;

    ctx.save();
    ctx.translate(x, y);

    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 74 + flick * 5);
    glow.addColorStop(0, 'rgba(255,176,72,0.42)');
    glow.addColorStop(0.4, 'rgba(255,112,36,0.16)');
    glow.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 74 + flick * 5, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    const tongues = [
      { w: 13, h: 34 + flick * 4, sway: Math.sin(time * 9.3) * 4, colors: ['rgba(255,110,25,0.82)', 'rgba(255,62,12,0.55)', 'rgba(255,40,0,0)'] },
      { w: 9.5, h: 30 - flick * 3, sway: Math.sin(time * 11.1 + 2) * 3.5, colors: ['rgba(255,175,45,0.92)', 'rgba(255,105,18,0.70)', 'rgba(255,55,0,0)'] },
      { w: 5.5, h: 21 + flick * 2, sway: Math.sin(time * 14.5 + 4) * 2, colors: ['rgba(255,248,205,0.98)', 'rgba(255,210,95,0.85)', 'rgba(255,140,25,0)'] },
    ];

    for (const t of tongues) {
      const g = ctx.createLinearGradient(0, 6, t.sway, -t.h);
      g.addColorStop(0, t.colors[0]);
      g.addColorStop(0.55, t.colors[1]);
      g.addColorStop(1, t.colors[2]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-t.w, 4);
      ctx.quadraticCurveTo(-t.w * 0.8, -t.h * 0.5, t.sway, -t.h);
      ctx.quadraticCurveTo(t.w * 0.8, -t.h * 0.5, t.w, 4);
      ctx.quadraticCurveTo(0, 9, -t.w, 4);
      ctx.closePath();
      ctx.fill();
    }

    const core = ctx.createRadialGradient(0, 1, 1, 0, 1, 9);
    core.addColorStop(0, 'rgba(255,255,235,0.95)');
    core.addColorStop(1, 'rgba(255,180,60,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 1, 9, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function render() {
    env = computeEnvironment(time);
    drawSky();

    // Fire halo sits behind the planes so nearby paper catches the light.
    for (const p of planes) drawPlaneShadow(p, planePoints(p));
    for (const p of planes) drawPlane(p);
    drawParticles();
    drawFlame();
  }

  function frame(now) {
    if (!lastFrame) {
      lastFrame = now;
      requestAnimationFrame(frame);
      return;
    }
    const dt = clamp((now - lastFrame) / 1000, 0.001, 0.033);
    lastFrame = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  function toggleFire() {
    window.PaperSound.unlock();
    fireOn = !fireOn;
    hint.classList.toggle('burning', fireOn);
    if (fireOn) window.PaperSound.fireOn();
    else window.PaperSound.fireOff();
  }

  canvas.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
    toggleFire();
    hint.classList.add('dim');
  });

  canvas.addEventListener('pointerleave', () => {
    pointer.active = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  soundButton.addEventListener('click', () => {
    window.PaperSound.unlock();
    window.PaperSound.toggle();
    syncAudioButtons();
  });

  musicButton.addEventListener('click', () => {
    window.PaperSound.unlock();
    window.PaperSound.toggleMusic();
    syncAudioButtons();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (!pointer.active) {
        pointer.x = W / 2;
        pointer.y = H / 2;
        pointer.active = true;
      }
      toggleFire();
    } else if (e.code === 'KeyM') {
      window.PaperSound.unlock();
      window.PaperSound.toggle();
      syncAudioButtons();
    } else if (e.code === 'KeyN') {
      window.PaperSound.unlock();
      window.PaperSound.toggleMusic();
      syncAudioButtons();
    }
  });

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { lastFrame = 0; });
  setTimeout(() => hint.classList.add('dim'), 9000);

  buildStars();
  resize();
  requestAnimationFrame(frame);
})();
