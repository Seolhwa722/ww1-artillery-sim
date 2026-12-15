(() => {
  const WORLD_W = 3560;
  const WORLD_H = 1120;
  const MIN_FIRE_X = 285;
  const TRENCH_DIRECT_HIT_HALF_W = 14;
  const PILLBOX_DIRECT_HIT_RADIUS = 28;
  const ARMY_CAP_PER_SIDE = 100;
  const ASSAULT_BONUS_TROOPS = 20; // +20 bonus mobilization when staging an offensive (total 120: 80 assault + 40 defense)
  let nextUnitId = 1;

  const canvasWrap = document.getElementById('canvas-wrap');
  const canvas = document.getElementById('battlefield');
  const ctx = canvas.getContext('2d', { alpha: false });

  const minimapCanvas = document.getElementById('minimap');
  const mctx = minimapCanvas.getContext('2d', { alpha: false });

  let viewW = 1280;
  let viewH = 640;
  let canvasRect = null;
  let minimapRect = null;
  let gunCardRefs = [];
  let terrainCanvas = null;
  let tctx = null;

  // Helper: only mutate DOM textContent/className when value actually changed (zero style thrashing!)
  function setText(el, val) {
    const s = String(val);
    if (el.textContent !== s) el.textContent = s;
  }
  function setClass(el, cls) {
    if (el.className !== cls) el.className = cls;
  }
  // O(1) swap-and-pop removal for unordered pools (bullets, particles)
  function swapPop(arr, idx) {
    const last = arr.length - 1;
    if (idx !== last) arr[idx] = arr[last];
    arr.pop();
  }

  // 5-Tier Artillery Caliber System (Unified HE Shell — refined ~15% tighter radius so heavy shells stay punchy without wiping entire 80-man pushes)
  const CALIBERS = {
    1: {
      tier: 1,
      mm: '37mm',
      name: '37mm 보병포',
      baseReload: 4.0,
      radius: 44,
      scatter: 46,
      infantryDmg: 98,
      mgDmg: 72,
      pillboxDmg: 0, // Requires 105mm+ direct hit!
      trenchDmg: 30,
      craterR: 13,
      outsideBleed: 0.0, // Zero damage to entrenched troops from outside misses!
      shake: 2.8,
      color: '#ffce66',
      upgradeCost: 95,
    },
    2: {
      tier: 2,
      mm: '57mm',
      name: '57mm 야포',
      baseReload: 5.5,
      radius: 64,
      scatter: 54,
      infantryDmg: 130,
      mgDmg: 118,
      pillboxDmg: 0,
      trenchDmg: 55,
      craterR: 19,
      outsideBleed: 0.0,
      shake: 4.5,
      color: '#ffb14a',
      upgradeCost: 175,
    },
    3: {
      tier: 3,
      mm: '75mm',
      name: '75mm 야포',
      baseReload: 7.4,
      radius: 86,
      scatter: 62,
      infantryDmg: 172,
      mgDmg: 185,
      pillboxDmg: 0,
      trenchDmg: 95,
      craterR: 25,
      outsideBleed: 0.0,
      shake: 6.5,
      color: '#ff943b',
      upgradeCost: 290,
    },
    4: {
      tier: 4,
      mm: '105mm',
      name: '105mm 곡사포',
      baseReload: 10.0,
      radius: 112,
      scatter: 72,
      infantryDmg: 230,
      mgDmg: 270,
      pillboxDmg: 100, // Exact 10 direct hits to destroy 1000 HP Pillbox!
      trenchDmg: 160,
      craterR: 33,
      outsideBleed: 0.03, // Mild concussion only outside trench
      shake: 9.5,
      color: '#ff7033',
      upgradeCost: 460,
    },
    5: {
      tier: 5,
      mm: '155mm',
      name: '155mm 중포',
      baseReload: 13.5,
      radius: 145,
      scatter: 84,
      infantryDmg: 320,
      mgDmg: 420,
      pillboxDmg: 340, // Exact 3 direct hits to destroy 1000 HP Pillbox!
      trenchDmg: 280,
      craterR: 43,
      outsideBleed: 0.06, // Heavy shockwave only; cannot one-shot entrenched troops from outside!
      shake: 13.5,
      color: '#ff492e',
      upgradeCost: null,
    },
  };

  const GUN_UNLOCK_COSTS = { 2: 160, 3: 300 };
  const RELOAD_SKILL_COSTS = [80, 150, 240, 360, 500]; // Lv 0->1..5 (10% each -> 50% max!)
  const ACC_SKILL_COSTS = [80, 150, 240, 360, 500]; // Lv 0->1..5 (10% each -> 50% max!, matches reload cost)

  // Game Modes: Weapon dmg fixed at MG/Pillbox=20, LMG=10, Rifle=10
  // Standard Mode (HP 40): MG 2-shot, LMG/Rifle 4-shot | Mobilization 1.5/sec
  // Hell Mode (HP 20): MG 1-shot, LMG/Rifle 2-shot | Mobilization 2/sec
  const GAME_MODES = {
    standard: {
      id: 'standard',
      label: '표준',
      unitHp: 40,
      mobilizationPerSec: 1.5,
      meleeScale: 1.0,
    },
    hell: {
      id: 'hell',
      label: '🔥 지옥',
      unitHp: 20,
      mobilizationPerSec: 2.0,
      meleeScale: 0.72,
    },
  };
  const DMG_MG = 20;
  const DMG_LMG = 10;
  const DMG_RIFLE = 10;
  const RIFLE_CD_GARRISON = 1.5;
  const RIFLE_CD_ASSAULT = 2.8;

  // DOM References
  const elScore = document.getElementById('score-val');
  const elReq = document.getElementById('req-val');
  const elAllyAlive = document.getElementById('ally-alive');
  const elAllyKia = document.getElementById('ally-kia');
  const elEnemyAlive = document.getElementById('enemy-alive');
  const elEnemyKia = document.getElementById('enemy-kia');
  const elModePill = document.getElementById('mode-pill');
  const elKiaARifle = document.getElementById('kia-a-rifle');
  const elKiaAMg = document.getElementById('kia-a-mg');
  const elKiaAArty = document.getElementById('kia-a-arty');
  const elKiaERifle = document.getElementById('kia-e-rifle');
  const elKiaEMg = document.getElementById('kia-e-mg');
  const elKiaEArty = document.getElementById('kia-e-arty');
  const elPhaseBanner = document.getElementById('phase-banner');
  const elPhaseTitle = document.getElementById('phase-title');
  const elPhaseTimer = document.getElementById('phase-timer');
  const elFrontStatus = document.getElementById('frontline-status');
  const elGunCards = document.getElementById('gun-cards');
  const btnUpgReload = document.getElementById('upg-reload');
  const elLvlReload = document.getElementById('lvl-reload');
  const elDescReload = document.getElementById('desc-reload');
  const elCostReload = document.getElementById('cost-reload');
  const btnUpgAcc = document.getElementById('upg-acc');
  const elLvlAcc = document.getElementById('lvl-acc');
  const elDescAcc = document.getElementById('desc-acc');
  const elCostAcc = document.getElementById('cost-acc');
  const elOverlay = document.getElementById('overlay');
  const elOverlayKicker = document.getElementById('overlay-kicker');
  const elOverlayTitle = document.getElementById('overlay-title');
  const elOverlayDesc = document.getElementById('overlay-desc');
  const elOverlayStats = document.getElementById('overlay-stats');
  const btnStart = document.getElementById('btn-start');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');
  const btnFrontline = document.getElementById('btn-frontline');
  const tpDots = [0, 1, 2, 3, 4, 5].map((i) => document.getElementById(`dot-${i}`));

  // Utility
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

  // Camera
  const cam = {
    x: 900,
    y: 120,
    zoom: 0.72,
    dragging: false,
    dragStartScreenX: 0,
    dragStartScreenY: 0,
    dragStartCamX: 0,
    dragStartCamY: 0,
  };

  const keys = {};

  // Game State
  const state = {
    running: false,
    paused: false,
    gameOver: false,
    victory: false,
    mode: 'standard',
    time: 0,
    score: 0,
    req: 70,
    selectedGunId: 1,
    reloadSkillLv: 0, // 0..5 -> 0% to -50% reload time
    accSkillLv: 0, // 0..5 -> 0% to -50% scatter
    mouseScreenX: 600,
    mouseScreenY: 320,
    mouseWorldX: 1780,
    mouseWorldY: 560,
    mouseInCanvas: false,
    leftMouseDown: false,
    minimapDragging: false,
    shake: 0,
    hudTimer: 0,
    minimapTimer: 0,
    fpsFrames: 0,
    fpsAccum: 0,
    displayFps: 60,

    // Strictly 1 soldier / sec rear mobilization accumulators
    recruitAccumAlly: 0,
    recruitAccumEnemy: 0,
    cascadeTimer: 0,

    // Off-map enemy 57mm artillery timer
    offMapArtyTimer: 7.5,

    stats: {
      shellsFired: 0,
      allyKia: 0,
      enemyKia: 0,
      kiaByCause: {
        ally: { rifle: 0, mg: 0, arty: 0 },
        enemy: { rifle: 0, mg: 0, arty: 0 },
      },
      mgDestroyed: 0,
      pillboxesDestroyed: 0,
      breakthroughs: 0,
    },

    phase: 'staging', // 'staging' | 'assault' | 'defense'
    nextCombatPhase: 'assault', // Which side is currently staging/attacking next ('assault' = ally, 'defense' = enemy)
    phaseTimer: 16,
    spearheadY: 560,
    spearheadName: '중앙',
    lastSpearheadIdx: -1,
    stagingReadyCount: 0,
    stagingTotalCount: 0,
    waveNum: 1,
    breakthroughStreak: 0,

    guns: [],
    trenches: [],
    capByIdx: [30, 30, 40, 40, 30, 30],
    units: [],
    corpses: [],
    bullets: [],
    shells: [],
    particles: [],
    popups: [],
    wireSegments: [],
  };

  function resizeCanvas() {
    const rect = canvasWrap.getBoundingClientRect();
    viewW = Math.max(320, Math.floor(rect.width));
    viewH = Math.max(240, Math.floor(rect.height));
    // Cap DPR at 1.25 to prevent 4x HiDPI Canvas2D fill-rate burn on CPU
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    canvasRect = canvas.getBoundingClientRect();
    minimapRect = minimapCanvas.getBoundingClientRect();
    clampCamera();
  }

  function getMinZoom() {
    return Math.max(0.35, Math.min(viewW / WORLD_W, viewH / WORLD_H));
  }

  function clampCamera() {
    cam.zoom = clamp(cam.zoom, getMinZoom(), 1.45);
    const visW = viewW / cam.zoom;
    const visH = viewH / cam.zoom;
    if (visW >= WORLD_W) cam.x = (WORLD_W - visW) / 2;
    else cam.x = clamp(cam.x, 0, WORLD_W - visW);
    if (visH >= WORLD_H) cam.y = (WORLD_H - visH) / 2;
    else cam.y = clamp(cam.y, 0, WORLD_H - visH);
  }

  function screenToWorld(sx, sy) {
    return {
      x: cam.x + sx / cam.zoom,
      y: cam.y + sy / cam.zoom,
    };
  }

  function centerCameraOn(wx, wy) {
    cam.x = wx - viewW / (2 * cam.zoom);
    cam.y = wy - viewH / (2 * cam.zoom);
    clampCamera();
  }

  function focusFrontline() {
    const { frontAlly, frontEnemy } = getFrontIndices();
    const ax = frontAlly >= 0 ? state.trenches[frontAlly].x : 420;
    const ex = frontEnemy >= 0 ? state.trenches[frontEnemy].x : 3140;
    centerCameraOn((ax + ex) * 0.5, WORLD_H * 0.5);
  }

  // Skill multipliers (Reload: -10% per lv -> -50% at Lv.5; Accuracy: -10% per lv -> -50% at Lv.5)
  function getReloadMultiplier() {
    return 1 - state.reloadSkillLv * 0.1;
  }

  function getScatterMultiplier() {
    return 1 - state.accSkillLv * 0.1;
  }

  function getReloadSkillCost() {
    if (state.reloadSkillLv >= 5) return null;
    return RELOAD_SKILL_COSTS[state.reloadSkillLv];
  }

  function getAccSkillCost() {
    if (state.accSkillLv >= 5) return null;
    return ACC_SKILL_COSTS[state.accSkillLv];
  }

  function getEffectiveReload(tier) {
    return CALIBERS[tier].baseReload * getReloadMultiplier();
  }

  function getEffectiveScatter(tier) {
    return CALIBERS[tier].scatter * getScatterMultiplier();
  }

  function getFrontIndices() {
    let frontAlly = -1;
    let frontEnemy = -1;
    for (let i = 0; i < state.trenches.length; i++) {
      if (state.trenches[i].owner === 'ally') frontAlly = i;
      else if (frontEnemy === -1) frontEnemy = i;
    }
    return { frontAlly, frontEnemy };
  }

  // Dynamic echelon caps: 3+ lines -> [40, 30, 30, 0...], 2 lines -> [60, 40], 1 line -> [100]
  function getDynamicCapsForSide(ownedCount) {
    if (ownedCount <= 0) return [];
    if (ownedCount === 1) return [100];
    if (ownedCount === 2) return [60, 40];
    const caps = [40, 30, 30];
    while (caps.length < ownedCount) caps.push(0);
    return caps;
  }

  function getOrderedSideTrenches(side) {
    const owned = state.trenches.filter((t) => t.owner === side);
    if (side === 'ally') owned.sort((a, b) => b.idx - a.idx);
    else owned.sort((a, b) => a.idx - b.idx);
    return owned;
  }

  // Recompute cached trench capByIdx ONLY when trench ownership changes (zero per-frame allocs!)
  function recomputeTrenchCaps() {
    const capsOut = [0, 0, 0, 0, 0, 0];
    const sides = ['ally', 'enemy'];
    for (let s = 0; s < 2; s++) {
      const ord = getOrderedSideTrenches(sides[s]);
      const caps = getDynamicCapsForSide(ord.length);
      for (let e = 0; e < ord.length; e++) {
        capsOut[ord[e].idx] = caps[e] || 0;
      }
    }
    state.capByIdx = capsOut;
  }

  // Native emplacements (ONLY on originalOwner trenches)
  function createNativeEmplacements(idx, x, originalOwner, hpRatio = 1.0) {
    const list = [];
    if (originalOwner === 'ally') {
      const ys = idx === 0 ? [220, 560, 900] : [260, 560, 860];
      ys.forEach((y) => {
        const maxHp = idx === 0 ? 280 : 260;
        list.push({
          type: 'mg',
          owner: 'ally',
          x: x + 22,
          y,
          hp: maxHp * hpRatio,
          maxHp,
          fireCd: rand(0.15, 0.5),
          muzzleFlash: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
      return list;
    }

    if (idx === 3) {
      [185, 435, 685, 935].forEach((y) => {
        list.push({
          type: 'mg',
          owner: 'enemy',
          x: x - 22,
          y,
          hp: 260 * hpRatio,
          maxHp: 260,
          fireCd: rand(0.2, 0.5),
          muzzleFlash: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
    } else if (idx === 4) {
      [175, 560, 945].forEach((y) => {
        list.push({
          type: 'mg',
          owner: 'enemy',
          x: x - 22,
          y,
          hp: 260 * hpRatio,
          maxHp: 260,
          fireCd: rand(0.2, 0.5),
          muzzleFlash: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
      [365, 755].forEach((y) => {
        list.push({
          type: 'pillbox',
          owner: 'enemy',
          x: x - 26,
          y,
          hp: 1000 * hpRatio,
          maxHp: 1000,
          fireCd: rand(0.1, 0.3),
          muzzleFlash: 0,
          lastBarrel: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
    } else if (idx === 5) {
      [285, 560, 835].forEach((y) => {
        list.push({
          type: 'mg',
          owner: 'enemy',
          x: x - 22,
          y,
          hp: 260 * hpRatio,
          maxHp: 260,
          fireCd: rand(0.2, 0.5),
          muzzleFlash: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
      [160, 420, 700, 960].forEach((y) => {
        list.push({
          type: 'pillbox',
          owner: 'enemy',
          x: x - 26,
          y,
          hp: 1000 * hpRatio,
          maxHp: 1000,
          fireCd: rand(0.1, 0.3),
          muzzleFlash: 0,
          lastBarrel: 0,
          destroyed: false,
          rebuildTimer: 0,
        });
      });
    }
    return list;
  }

  // Improvised LMG posts installed when capturing a reverse-facing enemy trench!
  function createCapturedLmgEmplacements(x, newOwner) {
    const dir = newOwner === 'ally' ? 1 : -1;
    return [240, 560, 880].map((y) => ({
      type: 'lmg',
      owner: newOwner,
      x: x + dir * 20,
      y,
      hp: 120,
      maxHp: 120,
      fireCd: rand(0.15, 0.45),
      muzzleFlash: 0,
      destroyed: false,
      rebuildTimer: 0,
    }));
  }

  function spawnSoldier({ side, role, trenchIdx, x, y, slotY }) {
    const isAlly = side === 'ally';
    const baseHp = GAME_MODES[state.mode].unitHp;
    const uid = nextUnitId++;
    state.units.push({
      id: uid,
      side,
      role, // 'garrison' | 'staging' | 'assault' | 'reinforce'
      trenchIdx,
      x,
      y,
      slotY: slotY !== undefined ? slotY : y,
      targetY: slotY !== undefined ? slotY : y,
      hp: baseHp,
      maxHp: baseHp,
      // Restored crisp infantry speed
      speed: isAlly ? rand(62, 74) : rand(59, 71),
      facing: isAlly ? 0 : Math.PI,
      walkCycle: rand(0, Math.PI * 2),
      moving: role !== 'garrison',
      // Deterministic initial stagger so squads don't spike on the same frame
      fireCd: (uid % 10) * 0.15,
      shootPause: 0,
      launchDelay: 0,
      muzzleFlash: 0,
      inMelee: false,
    });
  }

  // Check if soldier is physically sheltered inside ANY friendly-owned trench pit (grants full trench cover even while moving vertically!)
  function isUnitInsideFriendlyTrench(u) {
    for (let i = 0; i < state.trenches.length; i++) {
      const tr = state.trenches[i];
      if (tr.owner === u.side && Math.abs(u.x - tr.x) <= 26) {
        return tr;
      }
    }
    return null;
  }

  function populateInitialGarrisons() {
    ['ally', 'enemy'].forEach((side) => {
      const ordered = getOrderedSideTrenches(side);
      const caps = getDynamicCapsForSide(ordered.length); // [40, 30, 30]
      ordered.forEach((tr, echelon) => {
        const cap = caps[echelon] || 0;
        const span = WORLD_H - 170;
        for (let i = 0; i < cap; i++) {
          const sy = 85 + ((i + 0.5) / Math.max(1, cap)) * span + rand(-9, 9);
          spawnSoldier({
            side,
            role: 'garrison',
            trenchIdx: tr.idx,
            x: tr.x + rand(-5, 5),
            y: clamp(sy, 78, WORLD_H - 78),
            slotY: clamp(sy, 78, WORLD_H - 78),
          });
        }
      });
    });
  }

  // Rear mobilization rate based on selected mode (Standard: 1.5/sec, Hell: 2/sec)
  function updateMobilization(dt) {
    let allyTotal = 0;
    let enemyTotal = 0;
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (u.side === 'ally') allyTotal++;
      else enemyTotal++;
    }

    const rate = GAME_MODES[state.mode].mobilizationPerSec;

    // Allied mobilization
    state.recruitAccumAlly += dt * rate;
    while (state.recruitAccumAlly >= 1.0) {
      state.recruitAccumAlly -= 1.0;
      if (allyTotal < ARMY_CAP_PER_SIDE) {
        const ordered = getOrderedSideTrenches('ally');
        if (ordered.length > 0) {
          const caps = getDynamicCapsForSide(ordered.length);
          let rearActiveIdx = ordered.length - 1;
          while (rearActiveIdx > 0 && caps[rearActiveIdx] === 0) rearActiveIdx--;
          const destTr = ordered[rearActiveIdx];
          const sy = rand(88, WORLD_H - 88);
          spawnSoldier({
            side: 'ally',
            role: 'reinforce',
            trenchIdx: destTr.idx,
            x: 270 + rand(-18, 18),
            y: clamp(sy + rand(-35, 35), 78, WORLD_H - 78),
            slotY: sy,
          });
          allyTotal++;
        }
      }
    }

    // Enemy mobilization
    state.recruitAccumEnemy += dt * rate;
    while (state.recruitAccumEnemy >= 1.0) {
      state.recruitAccumEnemy -= 1.0;
      if (enemyTotal < ARMY_CAP_PER_SIDE) {
        const ordered = getOrderedSideTrenches('enemy');
        if (ordered.length > 0) {
          const caps = getDynamicCapsForSide(ordered.length);
          let rearActiveIdx = ordered.length - 1;
          while (rearActiveIdx > 0 && caps[rearActiveIdx] === 0) rearActiveIdx--;
          const destTr = ordered[rearActiveIdx];
          const sy = rand(88, WORLD_H - 88);
          spawnSoldier({
            side: 'enemy',
            role: 'reinforce',
            trenchIdx: destTr.idx,
            x: WORLD_W - 40 + rand(-18, 18),
            y: clamp(sy + rand(-35, 35), 78, WORLD_H - 78),
            slotY: sy,
          });
          enemyTotal++;
        }
      }
    }
  }

  // Organic 3선 -> 2선 -> 1선 cascading forward (skipped for a side currently staging its 80/30/10 offensive split!)
  function runOrganicCascade(maxMovePerStep = 4) {
    const stagingSide = state.phase === 'staging' ? (state.nextCombatPhase === 'assault' ? 'ally' : 'enemy') : null;

    ['ally', 'enemy'].forEach((side) => {
      if (side === stagingSide) return;
      const ordered = getOrderedSideTrenches(side);
      if (ordered.length < 2) return;
      const caps = getDynamicCapsForSide(ordered.length);

      for (let e = 0; e < ordered.length - 1; e++) {
        const frontTr = ordered[e];
        const targetCap = caps[e] || 0;
        if (targetCap <= 0) continue;

        const assignedToFront = state.units.filter(
          (u) =>
            u.hp > 0 &&
            u.side === side &&
            u.trenchIdx === frontTr.idx &&
            (u.role === 'garrison' || u.role === 'reinforce')
        ).length;

        let deficit = targetCap - assignedToFront;
        if (deficit <= 0) continue;

        for (let r = e + 1; r < ordered.length && deficit > 0; r++) {
          const rearTr = ordered[r];
          const rearGarrison = state.units.filter(
            (u) => u.hp > 0 && u.side === side && u.trenchIdx === rearTr.idx && u.role === 'garrison'
          );
          if (rearGarrison.length === 0) continue;
          const moveCount = Math.min(deficit, maxMovePerStep, rearGarrison.length);
          for (let m = 0; m < moveCount; m++) {
            const soldier = rearGarrison[m];
            soldier.role = 'reinforce';
            soldier.trenchIdx = frontTr.idx;
            soldier.slotY = clamp(soldier.slotY + rand(-55, 55), 80, WORLD_H - 80);
            soldier.moving = true;
          }
          deficit -= moveCount;
          break;
        }
      }
    });
  }

  function initGame() {
    terrainCanvas = window.WW1Renderer.createTerrainBuffer(WORLD_W, WORLD_H);
    tctx = terrainCanvas.getContext('2d');

    state.running = true;
    state.paused = false;
    state.gameOver = false;
    state.victory = false;
    state.time = 0;
    state.score = 0;
    state.req = 70;
    state.selectedGunId = 1;
    state.reloadSkillLv = 0;
    state.accSkillLv = 0;
    state.shake = 0;
    state.waveNum = 1;
    state.breakthroughStreak = 0;
    state.recruitAccumAlly = 0;
    state.recruitAccumEnemy = 0;
    state.cascadeTimer = 0.8;
    state.offMapArtyTimer = 8.0;

    state.stats = {
      shellsFired: 0,
      allyKia: 0,
      enemyKia: 0,
      kiaByCause: {
        ally: { rifle: 0, mg: 0, arty: 0 },
        enemy: { rifle: 0, mg: 0, arty: 0 },
      },
      mgDestroyed: 0,
      pillboxesDestroyed: 0,
      breakthroughs: 0,
    };

    // 3 Allied Field Guns (Start with Gun 1 at Tier 1 37mm)
    state.guns = [
      { id: 1, x: 135, y: 560, unlocked: true, tier: 1, reload: 0, maxReload: CALIBERS[1].baseReload, recoil: 0, angle: 0 },
      { id: 2, x: 135, y: 300, unlocked: false, tier: 1, reload: 0, maxReload: CALIBERS[1].baseReload, recoil: 0, angle: 0 },
      { id: 3, x: 135, y: 820, unlocked: false, tier: 1, reload: 0, maxReload: CALIBERS[1].baseReload, recoil: 0, angle: 0 },
    ];

    // 6 Trench Lines: Wider No Man's Land (1220..2340 = 1120px!), 400px between Line 1 & Line 2!
    const specs = [
      { idx: 0, name: '아군 3차 본진', x: 420, originalOwner: 'ally', owner: 'ally', maxFort: 420 },
      { idx: 1, name: '아군 2차 참호', x: 820, originalOwner: 'ally', owner: 'ally', maxFort: 350 },
      { idx: 2, name: '아군 1차 최전선', x: 1220, originalOwner: 'ally', owner: 'ally', maxFort: 320 },
      { idx: 3, name: '적 1차 참호', x: 2340, originalOwner: 'enemy', owner: 'enemy', maxFort: 320 },
      { idx: 4, name: '적 2차 참호', x: 2740, originalOwner: 'enemy', owner: 'enemy', maxFort: 420 },
      { idx: 5, name: '적 3차 최종 참호', x: 3140, originalOwner: 'enemy', owner: 'enemy', maxFort: 520 },
    ];

    state.trenches = specs.map((s) => ({
      ...s,
      fortHp: s.maxFort,
      capture: s.owner === 'ally' ? 100 : -100,
      emplacements: createNativeEmplacements(s.idx, s.x, s.originalOwner, 1.0),
    }));

    // Barbed wire belts
    state.wireSegments = [];
    state.trenches.forEach((tr) => {
      const dir = tr.originalOwner === 'ally' ? 1 : -1;
      const wx = tr.x + dir * 56;
      for (let y = 90; y < WORLD_H - 90; y += 64) {
        state.wireSegments.push({ x: wx + rand(-6, 6), y, trenchIdx: tr.idx });
      }
    });

    state.units = [];
    state.corpses = [];
    state.bullets = [];
    state.shells = [];
    state.particles = [];
    state.popups = [];

    populateInitialGarrisons();
    recomputeTrenchCaps();

    cam.zoom = clamp(viewW / 1850, getMinZoom(), 0.9);
    focusFrontline();

    // Begin Wave 1 by staging Allied 80-man offensive (1선+2선 assembly + 20 bonus troops!)
    startStaging('assault', false);
    buildGunCardsUI();
    updateHUD();
    elOverlay.classList.add('hidden');
  }

  // Pick a Main Effort (일점돌파 주공) sector: Upper / Center / Lower
  function chooseSpearheadSector(attackSide) {
    const sectors = [
      { idx: 0, name: '상단', y: 265 },
      { idx: 1, name: '중앙', y: 560 },
      { idx: 2, name: '하단', y: 855 },
    ];
    const { frontAlly, frontEnemy } = getFrontIndices();
    const targetTr = attackSide === 'ally' ? state.trenches[frontEnemy] : state.trenches[frontAlly];

    // Weight sectors slightly toward weaker enemy emplacements (rewarding player artillery!)
    let bestPool = sectors;
    if (targetTr && targetTr.emplacements.length > 0) {
      const scored = sectors.map((s) => {
        let threat = 0;
        for (const emp of targetTr.emplacements) {
          if (!emp.destroyed && Math.abs(emp.y - s.y) < 220) {
            threat += emp.type === 'pillbox' ? 2 : 1;
          }
        }
        return { s, threat };
      });
      const minThreat = Math.min(...scored.map((x) => x.threat));
      const weakest = scored.filter((x) => x.threat === minThreat).map((x) => x.s);
      if (weakest.length > 0 && Math.random() < 0.72) bestPool = weakest;
    }

    // Avoid repeating identical sector twice if multiple options exist
    const filtered = bestPool.filter((s) => s.idx !== state.lastSpearheadIdx);
    const pool = filtered.length > 0 ? filtered : bestPool;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    state.lastSpearheadIdx = chosen.idx;
    state.spearheadY = chosen.y;
    state.spearheadName = chosen.name;
  }

  // Prepare a 120-man offensive staging: +20 bonus mobilization -> 80 staging at 1선 spearhead, 30 defending 1선, 10 defending 2선!
  function prepareOffensiveStaging(attackSide) {
    const ordered = getOrderedSideTrenches(attackSide);
    if (ordered.length === 0) return;

    const frontTr = ordered[0];
    const supportTr = ordered.length >= 2 ? ordered[1] : ordered[0];
    const isAlly = attackSide === 'ally';

    // 1. Immediately mobilize +20 bonus offensive troops (up to 120 total!) at Support Line so they march up to Line 1!
    const currentAlive = state.units.filter((u) => u.hp > 0 && u.side === attackSide);
    const maxTotal = ARMY_CAP_PER_SIDE + ASSAULT_BONUS_TROOPS; // 120
    const bonusToSpawn = Math.min(ASSAULT_BONUS_TROOPS, Math.max(0, maxTotal - currentAlive.length));

    for (let i = 0; i < bonusToSpawn; i++) {
      const sy = clamp(state.spearheadY + rand(-185, 185), 85, WORLD_H - 85);
      spawnSoldier({
        side: attackSide,
        role: 'garrison',
        trenchIdx: supportTr.idx,
        x: supportTr.x + (isAlly ? -rand(8, 55) : rand(8, 55)),
        y: sy,
        slotY: sy,
      });
    }

    // 2. Gather ALL alive units of attacking side and divide cleanly:
    //    80명 -> 'staging' (converge onto Line 1 spearhead!), 30명 -> Line 1 defense, 10명 -> Line 2 defense
    const allUnits = state.units.filter((u) => u.hp > 0 && u.side === attackSide);
    // Sort: closest to frontline X first, then closest to spearheadY
    allUnits.sort((a, b) => {
      const da = Math.abs(a.x - frontTr.x) + Math.abs(a.y - state.spearheadY) * 0.35;
      const db = Math.abs(b.x - frontTr.x) + Math.abs(b.y - state.spearheadY) * 0.35;
      return da - db;
    });

    // If total <= 120, keep 40 for defense (30 on Line 1, 10 on Line 2) and send up to 80 (or 2/3 if depleted) to assault!
    const assaultQuota = Math.min(80, Math.max(Math.floor(allUnits.length * 0.67), allUnits.length - 40));
    const line1DefQuota = Math.min(30, Math.max(0, allUnits.length - assaultQuota));

    let def1Idx = 0;
    let def2Idx = 0;
    const def2Count = Math.max(1, allUnits.length - assaultQuota - line1DefQuota);

    allUnits.forEach((u, idx) => {
      if (idx < assaultQuota) {
        // 80-man Offensive Staging Force: 60% concentrate in 420px spearhead corridor, 40% screen/flank across entire front!
        u.role = 'staging';
        u.trenchIdx = frontTr.idx;
        u.launchDelay = 0;
        const isCore = idx < Math.ceil(assaultQuota * 0.6);
        u.slotY = isCore
          ? clamp(state.spearheadY + rand(-200, 200), 85, WORLD_H - 85)
          : clamp(85 + Math.random() * (WORLD_H - 170), 85, WORLD_H - 85);
        u.targetY = u.slotY;
        u.moving = true;
      } else if (idx < assaultQuota + line1DefQuota) {
        // 30-man Line 1 Defensive Garrison spread evenly across Line 1
        u.role = 'reinforce';
        u.trenchIdx = frontTr.idx;
        u.slotY = clamp(85 + ((def1Idx + 0.5) / Math.max(1, line1DefQuota)) * (WORLD_H - 170), 80, WORLD_H - 80);
        u.moving = true;
        def1Idx++;
      } else {
        // 10-man Line 2 Defensive Garrison spread across Line 2
        u.role = 'reinforce';
        u.trenchIdx = supportTr.idx;
        u.slotY = clamp(95 + ((def2Idx + 0.5) / def2Count) * (WORLD_H - 190), 80, WORLD_H - 80);
        u.moving = true;
        def2Idx++;
      }
    });
  }

  // Enter Staging Phase: gather 2선 into 1선 spearhead -> launch all 80 simultaneously once arrived!
  function startStaging(upcomingPhase, isBreakthrough = false) {
    state.phase = 'staging';
    state.nextCombatPhase = upcomingPhase; // 'assault' (Ally) or 'defense' (Enemy)
    state.phaseTimer = isBreakthrough ? 7.5 : 16.0; // Max wait time; launches immediately as soon as 2선 reaches 1선!

    const { frontAlly, frontEnemy } = getFrontIndices();
    const atkSide = upcomingPhase === 'assault' ? 'ally' : 'enemy';
    const defSide = upcomingPhase === 'assault' ? 'enemy' : 'ally';

    // Pull back any lingering old attackers of the defending side back to their frontline
    for (const u of state.units) {
      if (u.hp > 0 && u.side === defSide && (u.role === 'assault' || u.role === 'staging')) {
        u.role = 'reinforce';
        u.trenchIdx = defSide === 'ally' ? Math.max(0, frontAlly) : Math.max(0, frontEnemy);
        u.moving = true;
      }
    }

    chooseSpearheadSector(atkSide);
    prepareOffensiveStaging(atkSide);
    runOrganicCascade(12);

    const midX =
      frontAlly >= 0 && frontEnemy >= 0
        ? (state.trenches[frontAlly].x + state.trenches[frontEnemy].x) * 0.5
        : WORLD_W * 0.5;

    if (isBreakthrough) {
      addPopup(
        midX,
        175,
        atkSide === 'ally'
          ? `아군 돌파 성공! ${state.spearheadName} 집결 (+20명 증원)`
          : '적군 돌파 성공! 후속 공세 집결 중 (+20명 증원)',
        atkSide === 'ally' ? '#80e5ff' : '#ff8a7a',
        2.3
      );
    } else {
      addPopup(
        midX,
        175,
        atkSide === 'ally'
          ? `아군 ${state.spearheadName} 공세 집결 중 (+20명 동원 · 80명 집결)`
          : '적군 공세 집결 감지! (+20명 동원 · 돌파 방향 불명)',
        '#f5d273',
        2.3
      );
    }
    updateHUD();
  }

  // Launch staged 80 troops in 3 tight staggered WWI waves (0s / 2.8s / 5.6s) so 1 shell can't wipe all 80 at once!
  function launchStagedOffensive(combatPhase, isBreakthrough = false) {
    state.phase = combatPhase;
    state.phaseTimer = isBreakthrough ? 46 : 48;
    const atkSide = combatPhase === 'assault' ? 'ally' : 'enemy';
    state.nextCombatPhase = combatPhase === 'assault' ? 'defense' : 'assault';
    if (!isBreakthrough) state.breakthroughStreak = 0;

    const staged = state.units.filter((u) => u.hp > 0 && u.side === atkSide && u.role === 'staging');
    // Shuffle order across 3 staggered waves (each wave ~27 soldiers with ~180px depth spacing!)
    for (let i = 0; i < staged.length; i++) {
      const u = staged[i];
      const waveIdx = i % 3; // 0, 1, 2
      u.role = 'assault';
      u.launchDelay = waveIdx * 2.8 + rand(0, 0.45);
      u.targetY = clamp(u.slotY + rand(-30, 30), 82, WORLD_H - 82);
      u.moving = waveIdx === 0;
    }
    const launched = staged.length;

    const { frontAlly, frontEnemy } = getFrontIndices();
    const midX =
      frontAlly >= 0 && frontEnemy >= 0
        ? (state.trenches[frontAlly].x + state.trenches[frontEnemy].x) * 0.5
        : WORLD_W * 0.5;

    if (combatPhase === 'assault') {
      if (isBreakthrough) window.soundEngine.playBreakthrough(true);
      else window.soundEngine.playWhistle(true);
      addPopup(midX, 175, `호루라기! 아군 ${launched}명 ${state.spearheadName} 일제 돌파!`, '#7ec8ff', 2.4);
    } else {
      if (isBreakthrough) window.soundEngine.playBreakthrough(false);
      else window.soundEngine.playWhistle(false);
      addPopup(midX, 175, `경보! 적군 ${launched}명 일제 돌격!`, '#ff7d6e', 2.4);
    }
    updateHUD();
  }

  // Spawn real moving physical bullet (tracks last 2 skipped unit IDs so 25%/12.5% hit chance rolls EXACTLY ONCE per soldier!)
  function spawnBullet(x, y, tx, ty, side, damage, isMg, spreadRad) {
    if (state.bullets.length >= 360) return;
    const baseAngle = Math.atan2(ty - y, tx - x);
    const angle = baseAngle + rand(-spreadRad, spreadRad);
    const speed = isMg ? rand(940, 1080) : rand(780, 900);
    const maxDist = isMg ? 800 : 640; // Allows 1선 <-> 2선 (400px apart) direct rifle fire!
    state.bullets.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      distLeft: maxDist,
      side,
      damage,
      isMg,
      s1: 0,
      s2: 0,
    });
  }

  function fireSpecificGun(gun, targetX, targetY) {
    if (!gun || !gun.unlocked || gun.reload > 0) return false;
    if (targetX < MIN_FIRE_X || targetX > WORLD_W - 15 || targetY < 20 || targetY > WORLD_H - 20) return false;

    window.soundEngine.init();
    const spec = CALIBERS[gun.tier];
    const scatter = getEffectiveScatter(gun.tier);
    const angle = rand(0, Math.PI * 2);
    const r = Math.sqrt(Math.random()) * scatter;
    const landX = clamp(targetX + Math.cos(angle) * r, MIN_FIRE_X, WORLD_W - 20);
    const landY = clamp(targetY + Math.sin(angle) * r, 30, WORLD_H - 30);

    const d = dist(gun.x, gun.y, landX, landY);
    const flightTime = clamp(0.65 + d / 1900 + gun.tier * 0.08, 0.72, 2.4);

    gun.maxReload = getEffectiveReload(gun.tier);
    gun.reload = gun.maxReload;
    gun.recoil = 1;
    gun.angle = Math.atan2(landY - gun.y, landX - gun.x);

    state.shells.push({
      side: 'ally',
      tier: gun.tier,
      spec,
      color: spec.color,
      startX: gun.x + 36,
      startY: gun.y,
      targetX: landX,
      targetY: landY,
      elapsed: 0,
      flightTime,
      whistlePlayed: false,
    });

    state.stats.shellsFired++;
    window.soundEngine.playCannonFire();

    const pCnt = 12 + gun.tier * 4;
    for (let i = 0; i < pCnt; i++) {
      const a = gun.angle + rand(-0.45, 0.45);
      const spd = rand(50, 170 + gun.tier * 30);
      state.particles.push({
        x: gun.x + Math.cos(gun.angle) * (32 + gun.tier * 4),
        y: gun.y + Math.sin(gun.angle) * (32 + gun.tier * 4),
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: rand(0.22, 0.55),
        maxLife: 0.55,
        size: rand(3.5, 7 + gun.tier * 1.4),
        color: i < 7 ? '#ffcf70' : 'rgba(205, 200, 190, 0.6)',
      });
    }
    return true;
  }

  function fireSelectedGun(targetX, targetY) {
    if (!state.running || state.paused || state.gameOver) return;
    const gun = state.guns.find((g) => g.id === state.selectedGunId);
    fireSpecificGun(gun, targetX, targetY);
  }

  function fireSalvoAllReady(targetX, targetY) {
    if (!state.running || state.paused || state.gameOver) return;
    for (const g of state.guns) {
      if (g.unlocked && g.reload <= 0) {
        fireSpecificGun(g, targetX, targetY);
      }
    }
  }

  // Off-Map Enemy Artillery: Fixed 57mm HE caliber firing from beyond right map edge!
  function updateOffMapEnemyArtillery(dt) {
    const { frontAlly } = getFrontIndices();
    if (frontAlly < 0) return;

    state.offMapArtyTimer -= dt;
    if (state.offMapArtyTimer > 0) return;

    const interval = Math.max(5.5, 8.2 - state.waveNum * 0.25);
    state.offMapArtyTimer = interval + rand(-1.2, 1.8);

    const spec57 = CALIBERS[2]; // Fixed 57mm firepower!
    let targetX = null;
    let targetY = null;

    const chargingAllies = state.units.filter((u) => u.hp > 0 && u.side === 'ally' && u.role === 'assault');
    if (chargingAllies.length >= 4 && Math.random() < 0.72) {
      const pick = chargingAllies[Math.floor(Math.random() * chargingAllies.length)];
      targetX = pick.x + 95;
      targetY = pick.y;
    } else {
      const allyTr = state.trenches[frontAlly];
      targetX = allyTr.x + rand(-48, 48);
      targetY = rand(120, WORLD_H - 120);
    }

    const scatter = 64;
    const a = rand(0, Math.PI * 2);
    const r = Math.sqrt(Math.random()) * scatter;
    const landX = clamp(targetX + Math.cos(a) * r, 340, WORLD_W - 220);
    const landY = clamp(targetY + Math.sin(a) * r, 45, WORLD_H - 45);

    const startX = WORLD_W + 240;
    const startY = rand(160, WORLD_H - 160);
    const d = dist(startX, startY, landX, landY);
    const flightTime = clamp(0.95 + d / 1950, 1.0, 2.35);

    state.shells.push({
      side: 'enemy',
      tier: 2,
      spec: spec57,
      color: '#ff523b',
      startX,
      startY,
      targetX: landX,
      targetY: landY,
      elapsed: 0,
      flightTime,
      whistlePlayed: false,
    });
  }

  function killUnit(u, cause = 'rifle', byPlayerArtillery = false) {
    u.hp = 0;
    const bucket = u.side === 'ally' ? state.stats.kiaByCause.ally : state.stats.kiaByCause.enemy;
    if (cause === 'mg') bucket.mg++;
    else if (cause === 'arty') bucket.arty++;
    else bucket.rifle++;

    if (u.side === 'ally') {
      state.stats.allyKia++;
    } else {
      state.stats.enemyKia++;
      if (byPlayerArtillery) {
        addScore(15, 11);
      }
    }
    state.corpses.push({
      x: u.x,
      y: u.y,
      side: u.side,
      angle: rand(0, Math.PI * 2),
      life: 22,
    });
    if (state.corpses.length > 180) state.corpses.shift();
  }

  function detonateShell(shell) {
    const x = shell.targetX;
    const y = shell.targetY;
    const isAllyShell = shell.side === 'ally';
    const spec = shell.spec;

    const rad = spec.radius;
    const infDmg = spec.infantryDmg;
    const outsideBleed = spec.outsideBleed;
    const craterR = spec.craterR;
    const shakeAmt = isAllyShell ? spec.shake : 4.2;
    const soundType = shell.tier >= 4 ? 'siege' : 'he';

    window.soundEngine.playExplosion(soundType);
    state.shake = Math.min(16, state.shake + shakeAmt);
    window.WW1Renderer.stampCrater(tctx, x, y, craterR, false, false);

    state.particles.push({
      ring: true,
      x,
      y,
      r: 10,
      maxR: rad,
      life: 0.32,
      maxLife: 0.32,
      color: shell.color,
    });

    if (state.particles.length < 440) {
      const pCount = 18 + (shell.tier || 2) * 5;
      for (let i = 0; i < pCount; i++) {
        const a = rand(0, Math.PI * 2);
        const spd = rand(35, 140 + (shell.tier || 2) * 38);
        state.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: rand(0.25, 0.75),
          maxLife: 0.75,
          size: rand(3, 6 + (shell.tier || 2) * 1.4),
          color: i % 3 === 0 ? '#ffe588' : i % 3 === 1 ? shell.color : '#382e23',
        });
      }
    }

    const victimSide = isAllyShell ? 'enemy' : 'ally';
    let killCount = 0;
    let directTrenchHit = false;
    let blockedByTrenchCount = 0;

    // 1. Infantry damage with true trench cover physics
    for (const u of state.units) {
      if (u.side !== victimSide || u.hp <= 0) continue;
      const d = dist(x, y, u.x, u.y);
      if (d > rad) continue;

      const falloff = 1 - (d / rad) * 0.72; // Sharper outer falloff so fringe troops can survive wounded
      let dmg = infDmg * falloff;

      const shelteredTr = isUnitInsideFriendlyTrench(u);
      if (shelteredTr) {
        const isDirectInsideTrench = Math.abs(x - shelteredTr.x) <= TRENCH_DIRECT_HIT_HALF_W;
        if (isDirectInsideTrench) {
          directTrenchHit = true;
          dmg *= 0.94;
        } else {
          const isCaptured = shelteredTr.owner !== shelteredTr.originalOwner;
          const bleed = isCaptured ? outsideBleed * 1.3 : outsideBleed;
          dmg *= bleed;
          if (dmg < 10) blockedByTrenchCount++;
        }
      }

      u.hp -= dmg;
      if (u.hp <= 0) {
        killUnit(u, 'arty', isAllyShell);
        killCount++;
      }
    }

    if (isAllyShell) {
      if (killCount > 0) {
        const tag = directTrenchHit ? `참호 직격! +${killCount * 15} (${killCount}명)` : `+${killCount * 15} (${killCount}명 제압)`;
        addPopup(x, y - 20, tag, directTrenchHit ? '#ff9f66' : '#ffd77a', 1.25);
      } else if (blockedByTrenchCount >= 2) {
        addPopup(x, y - 16, '참호 엄폐 (참호 내부 직격 필요)', '#b8b09c', 0.95);
      }
    }

    // 2. Emplacements & Trenches (Pillbox PERMANENT destruction -> rebuilds as MG only!)
    for (const tr of state.trenches) {
      if (tr.owner !== victimSide) continue;

      for (const emp of tr.emplacements) {
        if (emp.destroyed) continue;
        const d = dist(x, y, emp.x, emp.y);

        if (emp.type === 'pillbox') {
          // Pillbox STRICTLY requires a DIRECT HIT (<= 28px) from 105mm (10 hits) or 155mm (3 hits)!
          if (d <= PILLBOX_DIRECT_HIT_RADIUS) {
            if (spec.pillboxDmg <= 0) {
              if (isAllyShell) {
                addPopup(emp.x, emp.y - 26, '콘크리트 방호 (105mm+ 직격 필요!)', '#d8cfc0', 1.2);
              }
              continue;
            }
            emp.hp -= spec.pillboxDmg;
            if (isAllyShell && emp.hp > 0) {
              addPopup(emp.x, emp.y - 24, `토치카 직격! (-${spec.pillboxDmg})`, '#ffa559', 1.0);
            }
          } else {
            if (isAllyShell && d <= Math.min(82, rad * 0.65)) {
              addPopup(emp.x, emp.y - 26, '토치카 빗나감 (직격 필요)', '#b8b09c', 0.95);
            }
            continue;
          }
        } else {
          // MG & LMG: tighter splash envelope (rad * 0.72 + 16)
          const empHitRad = rad * 0.72 + 16;
          if (d > empHitRad) continue;
          const falloff = 1 - clamp(d / empHitRad, 0, 1) * 0.55;
          emp.hp -= spec.mgDmg * falloff;
        }

        if (emp.hp <= 0) {
          const wasPillbox = emp.type === 'pillbox';
          emp.destroyed = true;
          emp.hp = 0;

          if (wasPillbox) {
            // PERMANENT: Pillboxes NEVER respawn as pillboxes! Converted to MG for future rebuild!
            emp.type = 'mg';
            emp.maxHp = 260;
            emp.rebuildTimer = 50;
            if (isAllyShell) {
              state.stats.pillboxesDestroyed++;
              addScore(140, 105);
              addPopup(emp.x, emp.y - 24, '토치카 영구 격파! +140', '#ff8e53', 1.7);
            }
          } else {
            emp.rebuildTimer = 42;
            if (isAllyShell) {
              state.stats.mgDestroyed++;
              addScore(75, 55);
              addPopup(emp.x, emp.y - 24, `${emp.type === 'lmg' ? 'LMG' : '기관총'} 격파! +75`, '#ffc453', 1.45);
            }
          }
        }
      }

      if (Math.abs(x - tr.x) <= Math.max(TRENCH_DIRECT_HIT_HALF_W + 10, rad * 0.45) && tr.fortHp > 0) {
        tr.fortHp = Math.max(0, tr.fortHp - spec.trenchDmg);
        if (isAllyShell) {
          addScore(10, 8);
          if (tr.fortHp === 0) {
            addPopup(tr.x, y - 30, '참호 방어선 파괴! +65', '#9ae28a', 1.5);
            addScore(65, 45);
          }
        }
      }
    }
  }

  function addScore(scoreAmt, reqAmt) {
    state.score += scoreAmt;
    state.req += reqAmt;
  }

  function addPopup(x, y, text, color = '#fff', life = 1.2) {
    state.popups.push({ x, y, text, color, life, maxLife: life });
  }

  // Trench Capture & CONTINUOUS BREAKTHROUGH!
  function flipTrench(tr, newOwner) {
    tr.owner = newOwner;
    tr.capture = newOwner === 'ally' ? 100 : -100;
    recomputeTrenchCaps();

    if (newOwner === tr.originalOwner) {
      // Recapturing own native trench does NOT instantly spawn live MGs!
      // All native positions start destroyed/unmanned and must be rebuilt gradually during staging.
      tr.fortHp = tr.maxFort * 0.45;
      tr.emplacements = createNativeEmplacements(tr.idx, tr.x, tr.originalOwner, 0).map((e) => ({
        ...e,
        type: 'mg', // Destroyed pillboxes never return as pillboxes
        maxHp: 260,
        hp: 0,
        destroyed: true,
        rebuildTimer: 42 + rand(0, 18),
      }));
    } else {
      // Capturing enemy-built reverse trench -> installs LMG posts (fast fire rate, lower damage)!
      tr.fortHp = tr.maxFort * 0.45;
      tr.emplacements = createCapturedLmgEmplacements(tr.x, newOwner);
    }

    // Surviving old defenders retreat to the line directly behind them
    for (const u of state.units) {
      if (u.hp > 0 && u.side !== newOwner && u.trenchIdx === tr.idx && u.role === 'garrison') {
        const fallbackIdx = newOwner === 'ally' ? Math.min(5, tr.idx + 1) : Math.max(0, tr.idx - 1);
        if (fallbackIdx !== tr.idx && state.trenches[fallbackIdx].owner === u.side) {
          u.role = 'reinforce';
          u.trenchIdx = fallbackIdx;
          u.moving = true;
        } else {
          killUnit(u, 'rifle', false);
        }
      }
    }

    // Leave ~10 victorious attackers to garrison the captured line; rest continue pushing!
    let leftToHold = 0;
    for (const u of state.units) {
      if (u.hp > 0 && u.side === newOwner && u.role === 'assault' && Math.abs(u.x - tr.x) < 120) {
        if (leftToHold < 10) {
          u.role = 'garrison';
          u.trenchIdx = tr.idx;
          u.slotY = clamp(u.y, 82, WORLD_H - 82);
          u.moving = false;
          leftToHold++;
        }
      }
    }

    if (newOwner === 'ally') {
      const bonus = tr.idx === 5 ? 700 : tr.idx === 4 ? 360 : 220;
      addScore(bonus, Math.round(bonus * 0.75));
      addPopup(tr.x, 140, `${tr.name} 점령! LMG 방어선 구축 +${bonus}`, '#79e3ff', 2.4);

      if (tr.idx === 5) {
        window.soundEngine.playBreakthrough(true);
        endGame(true);
        return;
      }

      state.stats.breakthroughs++;
      state.breakthroughStreak++;
      // Continuous Breakthrough: quickly rally & launch next line push without switching to defense!
      startStaging('assault', true);
    } else {
      addPopup(tr.x, 140, `${tr.name} 함락!`, '#ff6b5e', 2.4);

      if (tr.idx === 0) {
        window.soundEngine.playBreakthrough(false);
        endGame(false);
        return;
      }

      state.breakthroughStreak++;
      startStaging('defense', true);
    }
    updateHUD();
  }

  function endGame(victory) {
    state.gameOver = true;
    state.victory = victory;
    state.running = false;

    elOverlayKicker.textContent = victory ? 'VICTORY · 1917' : 'DEFEAT · 1917';
    elOverlayTitle.textContent = victory ? '적 3차 최종 참호 완전 점령!' : '아군 최후 본진 함락...';
    elOverlayDesc.innerHTML = victory
      ? '정확한 참호 직격과 대구경 포병 화력으로 적의 3단계 방어선을 모두 돌파했습니다!'
      : '적의 공세를 막지 못해 아군 3차 본진 참호까지 함락되었습니다.<br/>재장전·정밀 사격 훈련과 야포 구경 조합을 조정해 다시 도전해 보세요.';

    const ka = state.stats.kiaByCause.ally;
    const ke = state.stats.kiaByCause.enemy;
    const modeLabel = GAME_MODES[state.mode].label;
    elOverlayStats.innerHTML = `
      <strong>모드:</strong> ${modeLabel} &nbsp;|&nbsp;
      <strong>최종 점수:</strong> ${state.score.toLocaleString()}점 &nbsp;|&nbsp;
      <strong>발사 포탄:</strong> ${state.stats.shellsFired}발 &nbsp;|&nbsp;
      <strong>연속 돌파:</strong> ${state.stats.breakthroughs}회<br/>
      <strong>아군 전사 ${state.stats.allyKia}명</strong> (소총 ${ka.rifle} · MG/LMG ${ka.mg} · 포격 ${ka.arty})<br/>
      <strong>적군 전사 ${state.stats.enemyKia}명</strong> (소총 ${ke.rifle} · MG/LMG ${ke.mg} · 포격 ${ke.arty})<br/>
      <strong>MG/토치카 격파:</strong> ${state.stats.mgDestroyed} / ${state.stats.pillboxesDestroyed}
    `;
    elOverlayStats.classList.remove('hidden');
    btnStart.textContent = '다시 전투하기';
    elOverlay.classList.remove('hidden');
  }

  // Main Simulation Step
  function update(dt) {
    const panSpeed = (820 / cam.zoom) * dt;
    if (keys['KeyA'] || keys['ArrowLeft']) cam.x -= panSpeed;
    if (keys['KeyD'] || keys['ArrowRight']) cam.x += panSpeed;
    if (keys['KeyW'] || keys['ArrowUp']) cam.y -= panSpeed;
    if (keys['KeyS'] || keys['ArrowDown']) cam.y += panSpeed;
    clampCamera();

    if (state.mouseInCanvas) {
      const wp = screenToWorld(state.mouseScreenX, state.mouseScreenY);
      state.mouseWorldX = wp.x;
      state.mouseWorldY = wp.y;
    }

    if (!state.running || state.paused || state.gameOver) return;

    state.time += dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 28);

    if (state.leftMouseDown && state.mouseInCanvas && !cam.dragging) {
      fireSelectedGun(state.mouseWorldX, state.mouseWorldY);
    }
    if (keys['Space'] && state.mouseInCanvas && !cam.dragging) {
      fireSalvoAllReady(state.mouseWorldX, state.mouseWorldY);
    }

    // 1. Allied Guns
    for (const g of state.guns) {
      if (!g.unlocked) continue;
      if (g.reload > 0) g.reload = Math.max(0, g.reload - dt);
      if (g.recoil > 0) g.recoil = Math.max(0, g.recoil - dt * 3.8);
      if (g.id === state.selectedGunId && state.mouseInCanvas && state.mouseWorldX >= MIN_FIRE_X) {
        g.angle = Math.atan2(state.mouseWorldY - g.y, state.mouseWorldX - g.x);
      }
    }

    // 2. Off-Map 57mm Enemy Artillery
    updateOffMapEnemyArtillery(dt);

    // 3. Strictly mode-based Mobilization + Organic Line-to-Line Cascade
    updateMobilization(dt);
    state.cascadeTimer -= dt;
    if (state.cascadeTimer <= 0) {
      const isStaging = state.phase === 'staging';
      state.cascadeTimer = isStaging ? 0.85 : 1.5;
      runOrganicCascade(isStaging ? 7 : 4);
    }

    // 4. Staging Arrival Trigger -> Simultaneous 80-Man Launch!
    const { frontAlly, frontEnemy } = getFrontIndices();
    state.phaseTimer -= dt;

    if (state.phase === 'staging') {
      const atkSide = state.nextCombatPhase === 'assault' ? 'ally' : 'enemy';
      const frontIdx = atkSide === 'ally' ? frontAlly : frontEnemy;
      const frontX = frontIdx >= 0 ? state.trenches[frontIdx].x : WORLD_W * 0.5;
      let totalStaged = 0;
      let arrivedStaged = 0;
      for (let i = 0; i < state.units.length; i++) {
        const u = state.units[i];
        if (u.hp > 0 && u.side === atkSide && u.role === 'staging') {
          totalStaged++;
          if (Math.abs(u.x - frontX) <= 36 && Math.abs(u.y - u.slotY) <= 55) arrivedStaged++;
        }
      }
      state.stagingTotalCount = totalStaged;
      state.stagingReadyCount = arrivedStaged;

      // Launch ALL 80 simultaneously the moment 2선 arrives at 1선 (>= 90% arrived) or timer expires!
      const allArrived = totalStaged > 0 && arrivedStaged >= Math.ceil(totalStaged * 0.9);
      if (allArrived || state.phaseTimer <= 0) {
        const isBt = state.breakthroughStreak > 0;
        launchStagedOffensive(state.nextCombatPhase, isBt);
      }
    } else {
      // Combat Phase ('assault' or 'defense')
      if (state.phase === 'assault' && state.phaseTimer < 40) {
        const aliveAttackers = state.units.some((u) => u.hp > 0 && u.side === 'ally' && u.role === 'assault');
        if (!aliveAttackers) {
          addPopup(state.trenches[frontEnemy]?.x || WORLD_W * 0.5, 220, '아군 돌격 저지됨 — 적군 공세 집결!', '#f0b860', 1.9);
          state.waveNum++;
          startStaging('defense', false);
        }
      } else if (state.phase === 'defense' && state.phaseTimer < 40) {
        const aliveAttackers = state.units.some((u) => u.hp > 0 && u.side === 'enemy' && u.role === 'assault');
        if (!aliveAttackers) {
          addPopup(state.trenches[frontAlly]?.x || WORLD_W * 0.5, 220, '적군 공세 격퇴! 아군 반격 집결!', '#8ce08e', 1.9);
          state.waveNum++;
          startStaging('assault', false);
        }
      }

      if (state.phaseTimer <= 0) {
        state.waveNum++;
        startStaging(state.nextCombatPhase, false);
      }
    }

    // 5. Flying Shells
    for (let i = state.shells.length - 1; i >= 0; i--) {
      const s = state.shells[i];
      s.elapsed += dt;
      if (!s.whistlePlayed && s.flightTime - s.elapsed <= 0.55) {
        s.whistlePlayed = true;
        window.soundEngine.playShellWhistle(Math.max(0.25, s.flightTime - s.elapsed));
      }
      if (s.elapsed >= s.flightTime) {
        detonateShell(s);
        state.shells.splice(i, 1);
      }
    }

    // Active side buckets
    const allyUnits = [];
    const enemyUnits = [];
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (u.side === 'ally') allyUnits.push(u);
      else enemyUnits.push(u);
    }

    // 6. Emplacements (MG, Pillbox, LMG)
    // Attacking side's MG/LMG/Pillboxes HOLD FIRE so they don't shoot through their own charging troops!
    const attackingSide = state.phase === 'assault' ? 'ally' : state.phase === 'defense' ? 'enemy' : null;

    for (const tr of state.trenches) {
      const isFront = tr.idx === frontAlly || tr.idx === frontEnemy;
      for (const emp of tr.emplacements) {
        if (emp.muzzleFlash > 0) emp.muzzleFlash = Math.max(0, emp.muzzleFlash - dt);
        if (emp.destroyed) {
          if (state.phase === 'staging') {
            emp.rebuildTimer -= dt * 1.35;
            if (emp.rebuildTimer <= 0) {
              emp.destroyed = false;
              emp.hp = emp.maxHp * 0.65;
            }
          }
          continue;
        }
        if (!isFront) continue;
        if (emp.owner === attackingSide) continue; // Hold fire while friendly troops are assaulting ahead!

        emp.fireCd -= dt;
        if (emp.fireCd <= 0) {
          const targets = emp.owner === 'ally' ? enemyUnits : allyUnits;
          // Pillbox & MG now share exact same range (660px) and spread (0.165 rad)!
          const range = emp.type === 'lmg' ? 540 : 660;
          // Firing arc limits: Pillbox 90° (±45°), MG 90° (±45°), LMG 120° (±60°)
          const halfArc = emp.type === 'lmg' ? Math.PI / 3 : Math.PI / 4;
          const forwardAng = emp.owner === 'ally' ? 0 : Math.PI;
          let best = null;
          let bestScore = Infinity;

          for (const u of targets) {
            const dx = u.x - emp.x;
            const dy = u.y - emp.y;
            const d = Math.hypot(dx, dy);
            if (d >= range || d < 14) continue;
            const ang = Math.atan2(dy, dx);
            const angDiff = Math.abs(Math.atan2(Math.sin(ang - forwardAng), Math.cos(ang - forwardAng)));
            if (angDiff > halfArc) continue;

            const prio = d - (u.role === 'assault' ? 240 : 0);
            if (prio < bestScore) {
              bestScore = prio;
              best = u;
            }
          }

          if (best) {
            // Pillbox = Twin MG: SAME damage (20), range (660), spread (0.165) as MG, 2x fire rate (0.075s)!
            // LMG = Same fire rate as MG (0.15s), damage (10), wider 120° arc!
            emp.fireCd = emp.type === 'pillbox' ? 0.075 : 0.15;
            emp.muzzleFlash = 0.055;
            const spread = emp.type === 'lmg' ? 0.195 : 0.165;
            const dmg = emp.type === 'lmg' ? DMG_LMG : DMG_MG;
            const dir = emp.owner === 'ally' ? 1 : -1;
            let barrelOffsetY = 0;
            if (emp.type === 'pillbox') {
              emp.lastBarrel = emp.lastBarrel === 0 ? 1 : 0;
              barrelOffsetY = emp.lastBarrel === 0 ? -7 : 7;
            }
            spawnBullet(emp.x + dir * 24, emp.y + barrelOffsetY, best.x, best.y, emp.owner, dmg, true, spread);
            window.soundEngine.playMgBurst();
          } else {
            emp.fireCd = 0.22;
          }
        }
      }
    }

    // 7. Infantry Movement & Rifle Fire (including 1선 <-> 2선 400px direct rifle exchange!)
    const targetEnemyTrench = frontEnemy >= 0 ? state.trenches[frontEnemy] : null;
    const targetAllyTrench = frontAlly >= 0 ? state.trenches[frontAlly] : null;

    let allyAttackersAtTrench = 0;
    let enemyAttackersAtTrench = 0;

    for (let i = state.units.length - 1; i >= 0; i--) {
      const u = state.units[i];
      if (u.hp <= 0) {
        state.units.splice(i, 1);
        continue;
      }

      if (u.muzzleFlash > 0) u.muzzleFlash = Math.max(0, u.muzzleFlash - dt);
      if (u.shootPause > 0) u.shootPause = Math.max(0, u.shootPause - dt);
      const isAlly = u.side === 'ally';

      if (u.role === 'garrison') {
        const myTrench = state.trenches[u.trenchIdx];
        if (!myTrench || myTrench.owner !== u.side) {
          u.role = 'reinforce';
          u.trenchIdx = isAlly ? Math.max(0, frontAlly) : Math.max(0, frontEnemy);
        } else {
          const desiredX = myTrench.x + (isAlly ? 4 : -4);
          const dx = desiredX - u.x;
          const dy = u.slotY - u.y;
          const d = Math.hypot(dx, dy);
          if (d > 5 && u.shootPause <= 0) {
            u.x += (dx / d) * u.speed * 0.8 * dt;
            u.y += (dy / d) * u.speed * 0.8 * dt;
            u.moving = true;
            u.walkCycle += dt * 8;
          } else {
            u.moving = false;
          }
          if (u.shootPause <= 0) u.facing = isAlly ? 0 : Math.PI;
          u.inMelee = false;
        }
      } else if (u.role === 'staging') {
        // Trench-safe staging movement:
        // 1. If already at destination trench X (within 26px), walk STRICTLY VERTICALLY INSIDE THE TRENCH PIT!
        // 2. If moving from rear trench to front trench, move straight horizontally on X into the front trench first, THEN shift vertically inside the trench!
        const dest = state.trenches[u.trenchIdx];
        if (!dest || dest.owner !== u.side) {
          u.trenchIdx = isAlly ? Math.max(0, frontAlly) : Math.max(0, frontEnemy);
        } else {
          const tx = dest.x + (isAlly ? -2 : 2);
          const dx = tx - u.x;
          const dy = u.slotY - u.y;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);

          if (absDx <= 26) {
            // INSIDE THE TRENCH: hug trench X tightly and walk strictly along Y under full trench cover!
            u.x += clamp(dx, -u.speed * dt, u.speed * dt);
            if (absDy > 10) {
              const stepY = Math.sign(dy) * Math.min(absDy, u.speed * 1.45 * dt);
              u.y += stepY;
              u.facing = stepY > 0 ? Math.PI / 2 : -Math.PI / 2;
              u.moving = true;
              u.walkCycle += dt * 11;
            } else {
              u.moving = false;
              u.facing = isAlly ? 0 : Math.PI;
            }
          } else {
            // Approaching from rear trench -> march straight into the front trench pit first (minimal exposure)
            const spd = u.speed * 1.4;
            const stepX = Math.sign(dx) * Math.min(absDx, spd * dt);
            u.x += stepX;
            u.facing = stepX > 0 ? 0 : Math.PI;
            u.moving = true;
            u.walkCycle += dt * 11;
          }
        }
        u.inMelee = false;
      } else if (u.role === 'reinforce') {
        const dest = state.trenches[u.trenchIdx];
        if (!dest || dest.owner !== u.side) {
          u.trenchIdx = isAlly ? Math.max(0, frontAlly) : Math.max(0, frontEnemy);
        } else {
          const tx = dest.x + (isAlly ? 2 : -2);
          const dx = tx - u.x;
          const dy = u.slotY - u.y;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);

          if (absDx <= 26) {
            // Inside destination trench -> move strictly vertically inside trench to assigned slot!
            u.x += clamp(dx, -u.speed * dt, u.speed * dt);
            if (absDy > 10) {
              const stepY = Math.sign(dy) * Math.min(absDy, u.speed * 1.25 * dt);
              u.y += stepY;
              u.facing = stepY > 0 ? Math.PI / 2 : -Math.PI / 2;
              u.moving = true;
              u.walkCycle += dt * 10;
            } else {
              u.role = 'garrison';
              u.moving = false;
              u.facing = isAlly ? 0 : Math.PI;
            }
          } else {
            const stepX = Math.sign(dx) * Math.min(absDx, u.speed * 1.25 * dt);
            u.x += stepX;
            u.facing = stepX > 0 ? 0 : Math.PI;
            u.moving = true;
            u.walkCycle += dt * 10;
          }
        }
        u.inMelee = false;
      } else if (u.role === 'assault') {
        const goalTrench = isAlly ? targetEnemyTrench : targetAllyTrench;
        if (u.launchDelay > 0) {
          // Waiting inside trench for Wave 2 / Wave 3 staggered whistle!
          u.launchDelay = Math.max(0, u.launchDelay - dt);
          u.moving = false;
          u.facing = isAlly ? 0 : Math.PI;
          u.inMelee = false;
        } else if (goalTrench) {
          const distX = isAlly ? goalTrench.x - u.x : u.x - goalTrench.x;
          if (distX > 24) {
            // Stop completely while firing bolt-action rifle!
            if (u.shootPause > 0) {
              u.moving = false;
            } else {
              const dir = isAlly ? 1 : -1;
              const nearWire =
                distX < 75 && distX > 36 && goalTrench.fortHp > 70 && goalTrench.owner === goalTrench.originalOwner;
              const spd = u.speed * (nearWire ? 0.68 : 1.0);
              const dy = (u.targetY !== undefined ? u.targetY : u.y) - u.y;
              const steerY = Math.abs(dy) > 8 ? clamp(dy * 0.9, -spd * 0.62, spd * 0.62) : Math.sin(u.walkCycle * 0.5) * 8;
              const vx = dir * Math.sqrt(Math.max(100, spd * spd - steerY * steerY * 0.45));
              u.x += vx * dt;
              u.y = clamp(u.y + steerY * dt, 75, WORLD_H - 75);
              u.facing = Math.atan2(steerY, vx);
              u.moving = true;
              u.walkCycle += dt * 8.5;
            }
            u.inMelee = false;
          } else {
            u.inMelee = true;
            u.moving = false;
            if (isAlly) allyAttackersAtTrench++;
            else enemyAttackersAtTrench++;

            const aliveEmps = goalTrench.emplacements.filter((e) => !e.destroyed).length;
            const enemyList = isAlly ? enemyUnits : allyUnits;
            let defendersHere = 0;
            for (const dUnit of enemyList) {
              if (Math.abs(dUnit.x - goalTrench.x) < 60 && Math.abs(dUnit.y - u.y) < 180) defendersHere++;
            }
            const attrition = (1.9 + aliveEmps * 1.3 + Math.min(20, defendersHere) * 0.28) * GAME_MODES[state.mode].meleeScale;
            u.hp -= attrition * dt;
            if (u.hp <= 0) {
              killUnit(u, 'rifle', false);
              state.units.splice(i, 1);
              continue;
            }
          }
        }
      }

      // Infantry Rifle Fire: Assaulting soldiers halt for 0.55s to fire a volley, then resume!
      u.fireCd -= dt;
      const isFrontlineUnit =
        u.role === 'assault' ||
        ((u.role === 'garrison' || (u.role === 'staging' && !u.moving)) &&
          (u.trenchIdx === frontAlly || u.trenchIdx === frontEnemy));

      if (u.fireCd <= 0 && isFrontlineUnit && !u.inMelee) {
        u.fireCd = u.role === 'assault' ? RIFLE_CD_ASSAULT : RIFLE_CD_GARRISON;
        const range = u.role === 'garrison' ? 540 : 420;
        const rangeSq = range * range;
        const opponents = isAlly ? enemyUnits : allyUnits;
        let target = null;
        let bestScore = Infinity;

        for (let k = 0; k < opponents.length; k++) {
          const other = opponents[k];
          if (other.hp <= 0) continue;
          const dx = other.x - u.x;
          if (dx > range || dx < -range) continue;
          const dy = other.y - u.y;
          if (dy > range || dy < -range) continue;
          const dSq = dx * dx + dy * dy;
          if (dSq < rangeSq) {
            // Fast squared-distance heuristic prioritizing charging targets
            const prio = dSq - (other.role === 'assault' ? 90000 : 0);
            if (prio < bestScore) {
              bestScore = prio;
              target = other;
            }
          }
        }

        if (target) {
          const spread = u.role === 'garrison' ? 0.095 : 0.135;
          u.facing = Math.atan2(target.y - u.y, target.x - u.x);
          u.muzzleFlash = 0.065;
          // Halt to aim & cycle rifle!
          if (u.role === 'assault') {
            u.shootPause = 0.55;
            u.moving = false;
          }
          spawnBullet(
            u.x + Math.cos(u.facing) * 16,
            u.y + Math.sin(u.facing) * 16,
            target.x,
            target.y,
            u.side,
            DMG_RIFLE,
            false,
            spread
          );
          window.soundEngine.playRifleShot();
        }
      }
    }

    // 8. Physical Bullets & Cover (fast squared-distance check!)
    const hitRadSq = 11.5 * 11.5;
    for (let i = state.bullets.length - 1; i >= 0; i--) {
      const b = state.bullets[i];
      const stepX = b.vx * dt;
      const stepY = b.vy * dt;
      b.x += stepX;
      b.y += stepY;
      b.distLeft -= b.speed * dt;

      const candidates = b.side === 'ally' ? enemyUnits : allyUnits;
      let hit = false;

      for (let j = 0; j < candidates.length; j++) {
        const u = candidates[j];
        if (u.hp <= 0) continue;
        if (u.id === b.s1 || u.id === b.s2) continue; // Already rolled miss on this soldier!
        const dx = u.x - b.x;
        if (dx > 12 || dx < -12) continue;
        const dy = u.y - b.y;
        if (dy > 12 || dy < -12) continue;
        if (dx * dx + dy * dy <= hitRadSq) {
          // Exact posture-based hit probabilities:
          // - Physically inside ANY friendly trench (even while shifting vertically Upper<->Lower!): 12.5% (1/8) hit chance!
          // - Stopped to shoot rifle in the open (shootPause > 0): 25% (1/4) hit chance!
          // - Standing/running in the open: 100% hit chance!
          const inTrenchPosture = isUnitInsideFriendlyTrench(u) !== null;
          let hitChance = 1.0;
          if (inTrenchPosture) hitChance = 0.125;
          else if (u.role === 'assault' && u.shootPause > 0) hitChance = 0.25;

          if (hitChance < 1.0 && Math.random() >= hitChance) {
            // Whizzed past crouching/entrenched soldier — remember so this bullet only rolls once!
            b.s2 = b.s1;
            b.s1 = u.id;
            continue;
          }

          u.hp -= b.damage;
          hit = true;
          if (state.particles.length < 320) {
            state.particles.push({
              x: b.x,
              y: b.y,
              vx: rand(-28, 28),
              vy: rand(-28, 28),
              life: 0.18,
              maxLife: 0.18,
              size: 2.3,
              color: '#d96c5a',
            });
          }
          if (u.hp <= 0) killUnit(u, b.isMg ? 'mg' : 'rifle', false);
          break;
        }
      }

      if (hit || b.distLeft <= 0 || b.x < 0 || b.x > WORLD_W || b.y < 0 || b.y > WORLD_H) {
        if (!hit && b.distLeft <= 0 && Math.random() < 0.38 && state.particles.length < 340) {
          state.particles.push({
            x: b.x,
            y: b.y,
            vx: rand(-18, 18),
            vy: rand(-18, 18),
            life: 0.2,
            maxLife: 0.2,
            size: 2.2,
            color: '#7a6a50',
          });
        }
        swapPop(state.bullets, i);
      }
    }

    // 9. Trench Capture Mechanics
    if (targetEnemyTrench) {
      let defenders = 0;
      for (const u of enemyUnits) {
        if (u.hp > 0 && Math.abs(u.x - targetEnemyTrench.x) < 70) defenders++;
      }
      if (allyAttackersAtTrench > 0) {
        const aliveEmps = targetEnemyTrench.emplacements.filter((e) => !e.destroyed).length;
        const fortPenalty =
          1 + (targetEnemyTrench.fortHp / targetEnemyTrench.maxFort) * 0.65 + aliveEmps * 0.45 + defenders * 0.075;
        const rate = (allyAttackersAtTrench * 13.0) / fortPenalty;
        targetEnemyTrench.capture = Math.min(100, targetEnemyTrench.capture + rate * dt);
        if (targetEnemyTrench.capture >= 100) {
          flipTrench(targetEnemyTrench, 'ally');
        }
      } else if (targetEnemyTrench.capture > -100) {
        targetEnemyTrench.capture = Math.max(-100, targetEnemyTrench.capture - 4.2 * dt);
      }
    }

    if (targetAllyTrench) {
      let defenders = 0;
      for (const u of allyUnits) {
        if (u.hp > 0 && Math.abs(u.x - targetAllyTrench.x) < 70) defenders++;
      }
      if (enemyAttackersAtTrench > 0) {
        const aliveEmps = targetAllyTrench.emplacements.filter((e) => !e.destroyed).length;
        const isCaptured = targetAllyTrench.owner !== targetAllyTrench.originalOwner;
        const penalty = 1 + aliveEmps * (isCaptured ? 0.35 : 0.48) + defenders * (isCaptured ? 0.065 : 0.095);
        const rate = (enemyAttackersAtTrench * (isCaptured ? 11.8 : 9.8)) / penalty;
        targetAllyTrench.capture = Math.max(-100, targetAllyTrench.capture - rate * dt);
        if (targetAllyTrench.capture <= -100) {
          flipTrench(targetAllyTrench, 'enemy');
        }
      } else if (targetAllyTrench.capture < 100) {
        targetAllyTrench.capture = Math.min(100, targetAllyTrench.capture + 4.8 * dt);
      }
    }

    // 10. Corpses, Particles, Popups
    for (let i = state.corpses.length - 1; i >= 0; i--) {
      state.corpses[i].life -= dt;
      if (state.corpses[i].life <= 0) state.corpses.splice(i, 1);
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        swapPop(state.particles, i);
        continue;
      }
      if (p.ring) {
        p.r = p.maxR * (1 - p.life / p.maxLife);
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.life -= dt;
      pop.y -= 26 * dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    state.hudTimer -= dt;
    if (state.hudTimer <= 0) {
      state.hudTimer = 0.12;
      updateHUD();
    }
  }

  // Render World (with Cropped Terrain Blit + Frustum Culling + 10Hz Minimap)
  function draw(dt) {
    ctx.save();
    ctx.fillStyle = '#15130f';
    ctx.fillRect(0, 0, viewW, viewH);

    const shakeX = state.shake > 0.2 ? rand(-state.shake, state.shake) : 0;
    const shakeY = state.shake > 0.2 ? rand(-state.shake, state.shake) : 0;

    // Visible world bounds for frustum culling
    const pad = 80;
    const visLeft = cam.x - pad;
    const visTop = cam.y - pad;
    const visRight = cam.x + viewW / cam.zoom + pad;
    const visBottom = cam.y + viewH / cam.zoom + pad;

    ctx.save();
    ctx.translate(shakeX, shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Cropped Terrain Blit (ONLY visible camera rectangle!)
    if (terrainCanvas) {
      const sx = Math.max(0, Math.floor(cam.x - 16));
      const sy = Math.max(0, Math.floor(cam.y - 16));
      const ex = Math.min(WORLD_W, Math.ceil(cam.x + viewW / cam.zoom + 16));
      const ey = Math.min(WORLD_H, Math.ceil(cam.y + viewH / cam.zoom + 16));
      const sw = ex - sx;
      const sh = ey - sy;
      if (sw > 0 && sh > 0) {
        ctx.drawImage(terrainCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
      }
    }

    // 2. Barbed wire (batched single path, frustum culled!)
    ctx.strokeStyle = 'rgba(182, 175, 155, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let anyWire = false;
    for (let i = 0; i < state.wireSegments.length; i++) {
      const w = state.wireSegments[i];
      if (w.x < visLeft || w.x > visRight || w.y < visTop || w.y > visBottom) continue;
      const tr = state.trenches[w.trenchIdx];
      if (!tr || tr.owner !== tr.originalOwner || tr.fortHp <= 50) continue;
      ctx.moveTo(w.x - 8, w.y - 18);
      ctx.lineTo(w.x + 8, w.y + 18);
      ctx.moveTo(w.x + 8, w.y - 18);
      ctx.lineTo(w.x - 8, w.y + 18);
      anyWire = true;
    }
    if (anyWire) ctx.stroke();

    // 3. Corpses (frustum culled)
    for (let i = 0; i < state.corpses.length; i++) {
      const c = state.corpses[i];
      if (c.x < visLeft || c.x > visRight || c.y < visTop || c.y > visBottom) continue;
      window.WW1Renderer.drawCorpse(ctx, c);
    }

    // Count soldiers currently inside each trench (garrison + arrived staging)
    const garCounts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp > 0 && (u.role === 'garrison' || (u.role === 'staging' && !u.moving)) && u.trenchIdx >= 0 && u.trenchIdx < 6) {
        garCounts[u.trenchIdx]++;
      }
    }

    const capByIdx = state.capByIdx;
    const { frontAlly, frontEnemy } = getFrontIndices();

    // Tactical Spearhead Arrow across active frontline (Allied pushes ONLY — enemy breakthrough sector stays hidden!)
    if (frontAlly >= 0 && frontEnemy >= 0) {
      const isStaging = state.phase === 'staging';
      const isAllyPush = isStaging ? state.nextCombatPhase === 'assault' : state.phase === 'assault';
      if (isAllyPush) {
        const fromX = state.trenches[frontAlly].x;
        const toX = state.trenches[frontEnemy].x;
        const label = isStaging
          ? `▶ 아군 ${state.spearheadName} 공세 집결 (${state.stagingReadyCount}/${state.stagingTotalCount})`
          : `▶ 아군 주공: ${state.spearheadName} 일점돌파`;
        window.WW1Renderer.drawSpearheadArrow(ctx, fromX, toX, state.spearheadY, true, label, state.time, isStaging);
      }
    }

    const attackingSideDraw = state.phase === 'assault' ? 'ally' : state.phase === 'defense' ? 'enemy' : null;
    for (let i = 0; i < state.trenches.length; i++) {
      const tr = state.trenches[i];
      const isFront = tr.idx === frontAlly || tr.idx === frontEnemy;
      // Show firing cones only on active frontline trenches that are NOT holding fire during their own assault!
      const showCones = isFront && tr.owner !== attackingSideDraw;
      const margin = showCones ? 720 : 120;
      if (tr.x < visLeft - margin || tr.x > visRight + margin) continue;
      const countText = capByIdx[tr.idx] > 0 ? `${garCounts[tr.idx]}/${capByIdx[tr.idx]}` : `${garCounts[tr.idx]}`;
      window.WW1Renderer.drawTrench(ctx, tr, WORLD_H, state.time, cam, countText, showCones, visTop, visBottom);
    }

    // 5. Allied Artillery Guns (culled)
    if (visLeft < 260) {
      for (let i = 0; i < state.guns.length; i++) {
        const g = state.guns[i];
        if (g.y < visTop || g.y > visBottom) continue;
        window.WW1Renderer.drawArtilleryGun(ctx, g, g.id === state.selectedGunId, CALIBERS[g.tier]);
      }
    }

    // 6. Cached Soldier Sprites (frustum culled!)
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.x < visLeft || u.x > visRight || u.y < visTop || u.y > visBottom) continue;
      window.WW1Renderer.drawSoldier(ctx, u);
    }

    // 7. Batched Zero-Gradient Bullets (frustum culled!)
    window.WW1Renderer.drawBulletsBatched(ctx, state.bullets, visLeft, visTop, visRight, visBottom);

    // 8. Flying Shells
    for (let i = 0; i < state.shells.length; i++) {
      window.WW1Renderer.drawShellInFlight(ctx, state.shells[i]);
    }

    // 9. Particles & Shockwaves (frustum culled)
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      if (p.x < visLeft - 180 || p.x > visRight + 180 || p.y < visTop - 180 || p.y > visBottom + 180) continue;
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      if (p.ring) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 4 * alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      }
    }
    ctx.globalAlpha = 1;

    // 10. Popups (frustum culled)
    ctx.textAlign = 'center';
    ctx.font = 'bold 17px "Malgun Gothic", sans-serif';
    for (let i = 0; i < state.popups.length; i++) {
      const pop = state.popups[i];
      if (pop.x < visLeft - 140 || pop.x > visRight + 140 || pop.y < visTop - 60 || pop.y > visBottom + 60) continue;
      const alpha = clamp(pop.life / Math.min(0.65, pop.maxLife), 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(0,0,0,0.82)';
      ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    if (state.running && !state.paused && state.mouseInCanvas) {
      drawReticle();
    }

    ctx.restore();

    // Subtle 60 FPS indicator in top-left corner
    ctx.fillStyle = 'rgba(18, 16, 12, 0.65)';
    ctx.fillRect(10, 10, 62, 20);
    ctx.fillStyle = state.displayFps >= 55 ? '#9ce09e' : '#f2c15a';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${state.displayFps} FPS`, 18, 24);

    if (state.paused && state.running) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.fillStyle = '#f2ead6';
      ctx.font = 'bold 34px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('일시정지 (P로 재개)', viewW / 2, viewH / 2);
    }

    ctx.restore();

    // Throttle Minimap redraw to 10 FPS (saves ~83% minimap CPU!)
    state.minimapTimer -= dt;
    if (state.minimapTimer <= 0 && state.trenches.length > 0) {
      state.minimapTimer = 0.1;
      window.WW1Renderer.drawMinimap(
        mctx,
        minimapCanvas.width,
        minimapCanvas.height,
        state,
        WORLD_W,
        WORLD_H,
        cam,
        viewW,
        viewH
      );
    }
  }

  function drawReticle() {
    const gun = state.guns.find((g) => g.id === state.selectedGunId);
    if (!gun || !gun.unlocked) return;

    const spec = CALIBERS[gun.tier];
    const scatter = getEffectiveScatter(gun.tier);
    const x = state.mouseWorldX;
    const y = state.mouseWorldY;
    const valid = x >= MIN_FIRE_X && x <= WORLD_W - 15;
    const ready = gun.reload <= 0;

    ctx.save();
    if (!valid) {
      ctx.strokeStyle = 'rgba(225, 80, 70, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 14, y - 14);
      ctx.lineTo(x + 14, y + 14);
      ctx.moveTo(x + 14, y - 14);
      ctx.lineTo(x - 14, y + 14);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.strokeStyle = ready ? 'rgba(255, 240, 200, 0.28)' : 'rgba(180, 170, 150, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, spec.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = ready ? spec.color : '#8c8370';
    ctx.lineWidth = 2.1;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.arc(x, y, scatter, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = ready ? '#fff3d1' : '#a89f8c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x - 14, y);
    ctx.lineTo(x - 4, y);
    ctx.moveTo(x + 4, y);
    ctx.lineTo(x + 14, y);
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x, y - 4);
    ctx.moveTo(x, y + 4);
    ctx.lineTo(x, y + 14);
    ctx.stroke();

    const label = ready
      ? `[${gun.id}번] ${spec.mm} 준비`
      : `[${gun.id}번] ${spec.mm} ${gun.reload.toFixed(1)}s`;
    ctx.font = 'bold 13px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(label, x + scatter + 8, y + 5);
    ctx.fillStyle = ready ? '#ffe49e' : '#c7bfa9';
    ctx.fillText(label, x + scatter + 7, y + 4);

    ctx.restore();
  }

  function buildGunCardsUI() {
    elGunCards.innerHTML = state.guns
      .map(
        (g) => `
      <div class="gun-card" id="gun-card-${g.id}" data-gun="${g.id}">
        <div class="gc-head">
          <span class="gc-title"><span class="gc-key">${g.id}</span><span>야포 ${g.id}</span></span>
          <span class="gc-status" id="gc-status-${g.id}">준비</span>
        </div>
        <div class="gc-caliber">
          <strong id="gc-mm-${g.id}">37mm 보병포</strong>
          <span id="gc-rld-${g.id}">4.0s</span>
        </div>
        <div class="reload-track"><div class="reload-fill" id="gc-bar-${g.id}" style="width:100%"></div></div>
        <button class="gc-action-btn" id="gc-btn-${g.id}" data-gun-upg="${g.id}">
          <span id="gc-btn-lbl-${g.id}">강화 → 57mm</span>
          <span class="cost-tag" id="gc-btn-cost-${g.id}">95 REQ</span>
        </button>
      </div>`
      )
      .join('');

    gunCardRefs = state.guns.map((g) => {
      const card = document.getElementById(`gun-card-${g.id}`);
      const btn = document.getElementById(`gc-btn-${g.id}`);
      card.addEventListener('click', () => selectGun(g.id));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        upgradeOrUnlockGun(g.id);
      });
      return {
        id: g.id,
        card,
        btn,
        statusEl: document.getElementById(`gc-status-${g.id}`),
        mmEl: document.getElementById(`gc-mm-${g.id}`),
        rldEl: document.getElementById(`gc-rld-${g.id}`),
        barEl: document.getElementById(`gc-bar-${g.id}`),
        lblEl: document.getElementById(`gc-btn-lbl-${g.id}`),
        costEl: document.getElementById(`gc-btn-cost-${g.id}`),
        lastBarWidth: '',
      };
    });
  }

  function selectGun(id) {
    const gun = state.guns.find((g) => g.id === id);
    if (!gun || !gun.unlocked) return;
    state.selectedGunId = id;
    updateHUD();
  }

  function upgradeOrUnlockGun(id) {
    if (!state.running || state.gameOver) return;
    const gun = state.guns.find((g) => g.id === id);
    if (!gun) return;

    if (!gun.unlocked) {
      const cost = GUN_UNLOCK_COSTS[id];
      if (state.req < cost) return;
      state.req -= cost;
      gun.unlocked = true;
      gun.tier = 1;
      gun.reload = 0;
      gun.maxReload = getEffectiveReload(1);
      state.selectedGunId = id;
      window.soundEngine.playUpgrade();
      addPopup(gun.x + 80, gun.y - 24, `${id}번 야포(37mm) 배치 완료!`, '#90ee90', 1.6);
      updateHUD();
      return;
    }

    const spec = CALIBERS[gun.tier];
    if (spec.upgradeCost === null || state.req < spec.upgradeCost) return;
    state.req -= spec.upgradeCost;
    gun.tier++;
    gun.maxReload = getEffectiveReload(gun.tier);
    gun.reload = Math.min(gun.reload, gun.maxReload);
    window.soundEngine.playUpgrade();
    const nextSpec = CALIBERS[gun.tier];
    addPopup(gun.x + 90, gun.y - 24, `${id}번 포 → ${nextSpec.name} 강화!`, '#ffd77a', 1.7);
    updateHUD();
  }

  function upgradeReloadSkill() {
    if (!state.running || state.gameOver) return;
    const cost = getReloadSkillCost();
    if (cost === null || state.req < cost) return;
    state.req -= cost;
    state.reloadSkillLv++;
    window.soundEngine.playUpgrade();
    for (const g of state.guns) {
      g.maxReload = getEffectiveReload(g.tier);
      g.reload = Math.min(g.reload, g.maxReload);
    }
    const redPct = state.reloadSkillLv * 10;
    addPopup(cam.x + viewW / (2 * cam.zoom), cam.y + 130, `재장전 숙련 Lv.${state.reloadSkillLv} (-${redPct}%)`, '#ffd77a', 1.5);
    updateHUD();
  }

  function upgradeAccSkill() {
    if (!state.running || state.gameOver) return;
    const cost = getAccSkillCost();
    if (cost === null || state.req < cost) return;
    state.req -= cost;
    state.accSkillLv++;
    window.soundEngine.playUpgrade();
    const redPct = state.accSkillLv * 10;
    addPopup(cam.x + viewW / (2 * cam.zoom), cam.y + 130, `정밀 사격 Lv.${state.accSkillLv} (오차 -${redPct}%)`, '#88e0ff', 1.5);
    updateHUD();
  }

  function updateHUD() {
    setText(elScore, state.score.toLocaleString());
    setText(elReq, state.req.toLocaleString());

    let allyAlive = 0;
    let enemyAlive = 0;
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp <= 0) continue;
      if (u.side === 'ally') allyAlive++;
      else enemyAlive++;
    }
    setText(elAllyAlive, allyAlive);
    setText(elAllyKia, state.stats.allyKia);
    setText(elEnemyAlive, enemyAlive);
    setText(elEnemyKia, state.stats.enemyKia);

    // 3-category casualty breakdown (Rifle / MG+LMG / Artillery)
    const ka = state.stats.kiaByCause.ally;
    const ke = state.stats.kiaByCause.enemy;
    setText(elKiaARifle, ka.rifle);
    setText(elKiaAMg, ka.mg);
    setText(elKiaAArty, ka.arty);
    setText(elKiaERifle, ke.rifle);
    setText(elKiaEMg, ke.mg);
    setText(elKiaEArty, ke.arty);
    setText(elModePill, GAME_MODES[state.mode].label);
    setClass(elModePill, `mode-pill ${state.mode}`);

    const { frontEnemy } = getFrontIndices();
    setClass(
      elPhaseBanner,
      'phase-banner ' +
        (state.phase === 'assault'
          ? 'phase-assault'
          : state.phase === 'defense'
          ? 'phase-defense'
          : 'phase-regroup')
    );

    if (state.phase === 'assault') {
      setText(
        elPhaseTitle,
        state.breakthroughStreak > 0
          ? `아군 연속 돌파! (${state.spearheadName} 주공)`
          : `아군 일제 돌파 · ${state.spearheadName} (Wave ${state.waveNum})`
      );
    } else if (state.phase === 'defense') {
      setText(
        elPhaseTitle,
        state.breakthroughStreak > 0
          ? '적군 연속 돌파 경보!'
          : `적군 일제 반격 (Wave ${state.waveNum})`
      );
    } else {
      if (state.nextCombatPhase === 'assault') {
        setText(elPhaseTitle, `아군 ${state.spearheadName} 공세 집결 (${state.stagingReadyCount}/${state.stagingTotalCount})`);
      } else {
        setText(elPhaseTitle, `적군 공세 집결 감지 (${state.stagingReadyCount}/${state.stagingTotalCount})`);
      }
    }

    setText(elPhaseTimer, `${Math.ceil(Math.max(0, state.phaseTimer))}초`);
    setText(elFrontStatus, frontEnemy >= 0 ? `목표: ${state.trenches[frontEnemy].name}` : '전 참호 점령 완료!');

    for (let idx = 0; idx < state.trenches.length; idx++) {
      const tr = state.trenches[idx];
      const dot = tpDots[idx];
      if (!dot) continue;
      const warn = tr.owner !== tr.originalOwner ? ' captured-warn' : '';
      setClass(dot, `tp-dot ${tr.owner === 'ally' ? 'ally' : 'enemy'}${warn}`);
    }

    // 3 Cached Gun Cards (zero getElementById calls!)
    for (let i = 0; i < gunCardRefs.length; i++) {
      const ref = gunCardRefs[i];
      const g = state.guns[i];
      if (!g) continue;

      setClass(
        ref.card,
        `gun-card${!g.unlocked ? ' locked' : ''}${g.unlocked && g.id === state.selectedGunId ? ' selected' : ''}`
      );

      if (!g.unlocked) {
        const unlockCost = GUN_UNLOCK_COSTS[g.id];
        setText(ref.statusEl, '미배치');
        setClass(ref.statusEl, 'gc-status locked-txt');
        setText(ref.mmEl, '37mm 배치 가능');
        setText(ref.rldEl, `${getEffectiveReload(1).toFixed(1)}s`);
        if (ref.lastBarWidth !== '0%') {
          ref.barEl.style.width = '0%';
          ref.lastBarWidth = '0%';
        }
        setText(ref.lblEl, '야포 배치');
        setText(ref.costEl, `${unlockCost} REQ`);
        const canBuy = state.running && !state.gameOver && state.req >= unlockCost;
        if (ref.btn.disabled !== !canBuy) ref.btn.disabled = !canBuy;
        ref.btn.classList.toggle('affordable', canBuy);
      } else {
        const spec = CALIBERS[g.tier];
        const effReload = getEffectiveReload(g.tier);
        const ready = g.reload <= 0;
        setText(ref.statusEl, ready ? '발사 준비' : `${g.reload.toFixed(1)}s`);
        setClass(ref.statusEl, `gc-status${ready ? '' : ' reloading'}`);
        setText(ref.mmEl, spec.name);
        setText(ref.rldEl, `${effReload.toFixed(1)}s`);
        const pctStr = `${ready ? 100 : Math.round((1 - g.reload / g.maxReload) * 100)}%`;
        if (ref.lastBarWidth !== pctStr) {
          ref.barEl.style.width = pctStr;
          ref.lastBarWidth = pctStr;
        }

        if (spec.upgradeCost === null) {
          setText(ref.lblEl, '최고 구경 (155mm)');
          setText(ref.costEl, 'MAX');
          if (!ref.btn.disabled) ref.btn.disabled = true;
          ref.btn.classList.remove('affordable');
        } else {
          const nextSpec = CALIBERS[g.tier + 1];
          setText(ref.lblEl, `강화 → ${nextSpec.mm}`);
          setText(ref.costEl, `${spec.upgradeCost} REQ`);
          const canBuy = state.running && !state.gameOver && state.req >= spec.upgradeCost;
          if (ref.btn.disabled !== !canBuy) ref.btn.disabled = !canBuy;
          ref.btn.classList.toggle('affordable', canBuy);
        }
      }
    }

    // Global Reload Skill (-10% per Lv -> -50% at Lv.5)
    const rCost = getReloadSkillCost();
    const rRed = state.reloadSkillLv * 10;
    setText(elLvlReload, `Lv.${state.reloadSkillLv}/5`);
    setText(elDescReload, `재장전 시간 -${rRed}% (최대 -50%)`);
    if (rCost === null) {
      setText(elCostReload, 'MAX');
      if (!btnUpgReload.disabled) btnUpgReload.disabled = true;
      btnUpgReload.classList.remove('affordable');
    } else {
      setText(elCostReload, `${rCost} REQ`);
      const canBuy = state.running && !state.gameOver && state.req >= rCost;
      if (btnUpgReload.disabled !== !canBuy) btnUpgReload.disabled = !canBuy;
      btnUpgReload.classList.toggle('affordable', canBuy);
    }

    // Global Accuracy Skill (-10% per Lv -> -50% at Lv.5)
    const aCost = getAccSkillCost();
    const aRed = state.accSkillLv * 10;
    setText(elLvlAcc, `Lv.${state.accSkillLv}/5`);
    setText(elDescAcc, `탄착 오차 -${aRed}% (최대 -50%)`);
    if (aCost === null) {
      setText(elCostAcc, 'MAX');
      if (!btnUpgAcc.disabled) btnUpgAcc.disabled = true;
      btnUpgAcc.classList.remove('affordable');
    } else {
      setText(elCostAcc, `${aCost} REQ`);
      const canBuy = state.running && !state.gameOver && state.req >= aCost;
      if (btnUpgAcc.disabled !== !canBuy) btnUpgAcc.disabled = !canBuy;
      btnUpgAcc.classList.toggle('affordable', canBuy);
    }
  }

  // Input Handling (uses cached canvasRect/minimapRect -> zero layout thrashing on mousemove!)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvasRect || (canvasRect = canvas.getBoundingClientRect());
    state.mouseScreenX = e.clientX - rect.left;
    state.mouseScreenY = e.clientY - rect.top;
    state.mouseInCanvas = true;

    if (cam.dragging) {
      const dx = (e.clientX - cam.dragStartScreenX) / cam.zoom;
      const dy = (e.clientY - cam.dragStartScreenY) / cam.zoom;
      cam.x = cam.dragStartCamX - dx;
      cam.y = cam.dragStartCamY - dy;
      clampCamera();
    }

    const wp = screenToWorld(state.mouseScreenX, state.mouseScreenY);
    state.mouseWorldX = wp.x;
    state.mouseWorldY = wp.y;
  });

  canvas.addEventListener('mouseleave', () => {
    state.mouseInCanvas = false;
    state.leftMouseDown = false;
  });

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvasRect || (canvasRect = canvas.getBoundingClientRect());
    state.mouseScreenX = e.clientX - rect.left;
    state.mouseScreenY = e.clientY - rect.top;
    const wp = screenToWorld(state.mouseScreenX, state.mouseScreenY);
    state.mouseWorldX = wp.x;
    state.mouseWorldY = wp.y;

    if (e.button === 2 || e.button === 1) {
      e.preventDefault();
      cam.dragging = true;
      cam.dragStartScreenX = e.clientX;
      cam.dragStartScreenY = e.clientY;
      cam.dragStartCamX = cam.x;
      cam.dragStartCamY = cam.y;
      return;
    }

    if (e.button === 0) {
      state.leftMouseDown = true;
      fireSelectedGun(wp.x, wp.y);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) state.leftMouseDown = false;
    if (e.button === 2 || e.button === 1) cam.dragging = false;
    state.minimapDragging = false;
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = canvasRect || (canvasRect = canvas.getBoundingClientRect());
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const before = screenToWorld(sx, sy);

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      cam.zoom = clamp(cam.zoom * factor, getMinZoom(), 1.45);
      cam.x = before.x - sx / cam.zoom;
      cam.y = before.y - sy / cam.zoom;
      clampCamera();
    },
    { passive: false }
  );

  function moveCameraFromMinimap(e) {
    const rect = minimapRect || (minimapRect = minimapCanvas.getBoundingClientRect());
    const mx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const my = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    centerCameraOn(mx * WORLD_W, my * WORLD_H);
    state.minimapTimer = 0;
  }

  minimapCanvas.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    state.minimapDragging = true;
    moveCameraFromMinimap(e);
  });

  window.addEventListener('mousemove', (e) => {
    if (state.minimapDragging) moveCameraFromMinimap(e);
  });

  btnUpgReload.addEventListener('click', upgradeReloadSkill);
  btnUpgAcc.addEventListener('click', upgradeAccSkill);

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      if (!GAME_MODES[m]) return;
      state.mode = m;
      document.querySelectorAll('.mode-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.mode === m);
      });
    });
  });

  btnStart.addEventListener('click', () => {
    window.soundEngine.init();
    initGame();
  });

  btnMute.addEventListener('click', () => {
    const muted = window.soundEngine.toggleMute();
    btnMute.textContent = muted ? '🔇' : '🔊';
  });

  function togglePause() {
    if (!state.running || state.gameOver) return;
    state.paused = !state.paused;
    btnPause.textContent = state.paused ? '▶' : '⏸';
  }

  btnPause.addEventListener('click', togglePause);
  btnFrontline.addEventListener('click', focusFrontline);

  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Digit1') selectGun(1);
    else if (e.code === 'Digit2') selectGun(2);
    else if (e.code === 'Digit3') selectGun(3);
    else if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && state.mouseInCanvas) fireSalvoAllReady(state.mouseWorldX, state.mouseWorldY);
    } else if (e.code === 'KeyR') upgradeReloadSkill();
    else if (e.code === 'KeyT') upgradeAccSkill();
    else if (e.code === 'KeyF') focusFrontline();
    else if (e.code === 'KeyH') centerCameraOn(280, WORLD_H * 0.5);
    else if (e.code === 'KeyP') togglePause();
  });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  function clearInputs() {
    for (const k in keys) keys[k] = false;
    state.leftMouseDown = false;
    cam.dragging = false;
    state.minimapDragging = false;
  }

  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInputs();
  });
  window.addEventListener('resize', resizeCanvas);

  // Boot with 60 FPS Frame Pacer (prevents 144Hz/240Hz over-rendering!)
  resizeCanvas();
  terrainCanvas = window.WW1Renderer.createTerrainBuffer(WORLD_W, WORLD_H);
  tctx = terrainCanvas.getContext('2d');

  const TARGET_FRAME_MS = 1000 / 60;
  let lastRenderTime = performance.now();

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) {
      lastRenderTime = now;
      return;
    }

    const elapsedMs = now - lastRenderTime;
    if (elapsedMs < TARGET_FRAME_MS - 0.8) return;

    const dt = Math.min(0.05, elapsedMs / 1000);
    lastRenderTime = now - (elapsedMs % TARGET_FRAME_MS);

    state.fpsFrames++;
    state.fpsAccum += elapsedMs;
    if (state.fpsAccum >= 500) {
      state.displayFps = Math.min(60, Math.round((state.fpsFrames * 1000) / state.fpsAccum));
      state.fpsFrames = 0;
      state.fpsAccum = 0;
    }

    update(dt);
    draw(dt);
  }
  requestAnimationFrame(loop);
})();
