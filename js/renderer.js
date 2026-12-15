// Optimized High-Detail Top-Down WWI Battlefield Renderer & Minimap
window.WW1Renderer = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  // Pre-rendered Sprite Caches (massive CPU reduction with identical visual detail!)
  const SPRITE_SIZE = 52;
  const SPRITE_HALF = SPRITE_SIZE / 2;
  const soldierSprites = { ally: [], enemy: [] };
  const corpseSprites = { ally: null, enemy: null };
  const trenchStripCache = { ally: null, enemy: null };
  let spritesReady = false;

  function renderSoldierToCanvas(isAlly, stride) {
    const c = document.createElement('canvas');
    c.width = SPRITE_SIZE;
    c.height = SPRITE_SIZE;
    const ctx = c.getContext('2d');
    ctx.translate(SPRITE_HALF, SPRITE_HALF);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(2, 3, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Boots
    ctx.fillStyle = '#251e16';
    ctx.beginPath();
    ctx.ellipse(stride, -3.5, 3.2, 1.8, 0, 0, Math.PI * 2);
    ctx.ellipse(-stride, 3.5, 3.2, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Backpack
    ctx.fillStyle = isAlly ? '#6c5d41' : '#4a4337';
    ctx.strokeStyle = '#1f1a14';
    ctx.lineWidth = 1;
    ctx.fillRect(-7.5, -4.8, 5, 9.6);
    ctx.strokeRect(-7.5, -4.8, 5, 9.6);

    // Greatcoat torso
    ctx.fillStyle = isAlly ? '#497399' : '#635c50';
    ctx.strokeStyle = '#1b1712';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(-1, 0, 5.2, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Shoulder insignia
    ctx.fillStyle = isAlly ? '#7ab8f0' : '#d65245';
    ctx.fillRect(-2.5, -7, 3, 2.2);
    ctx.fillRect(-2.5, 4.8, 3, 2.2);

    // Arms
    ctx.strokeStyle = isAlly ? '#3f6485' : '#534d43';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 5.5);
    ctx.lineTo(6.5, 3);
    ctx.moveTo(0, -5.5);
    ctx.lineTo(8.5, 1.5);
    ctx.stroke();

    // Rifle + Bayonet
    ctx.strokeStyle = '#5c3c22';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(0, 3.2);
    ctx.lineTo(11, 1.8);
    ctx.stroke();

    ctx.strokeStyle = '#252626';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(10, 1.8);
    ctx.lineTo(17, 1.2);
    ctx.stroke();

    ctx.strokeStyle = '#cdd4d8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(16.5, 1.2);
    ctx.lineTo(21.5, 0.8);
    ctx.stroke();

    // Helmet
    if (isAlly) {
      ctx.fillStyle = '#5d8ab0';
      ctx.strokeStyle = '#1b1b18';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0.5, 0, 5.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#80afd4';
      ctx.beginPath();
      ctx.arc(1.2, -0.8, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#4e524a';
      ctx.strokeStyle = '#181815';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(-0.3, 0, 5.4, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d45144';
      ctx.beginPath();
      ctx.arc(0.5, 0, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  function renderCorpseToCanvas(isAlly) {
    const c = document.createElement('canvas');
    c.width = 28;
    c.height = 18;
    const ctx = c.getContext('2d');
    ctx.translate(14, 9);
    ctx.fillStyle = isAlly ? '#364d61' : '#4a4339';
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isAlly ? '#4d6f8a' : '#5e403b';
    ctx.beginPath();
    ctx.arc(6, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  function ensureSprites(worldH) {
    if (!spritesReady) {
      const strides = [0, 3.0, 0, -3.0];
      soldierSprites.ally = strides.map((s) => renderSoldierToCanvas(true, s));
      soldierSprites.enemy = strides.map((s) => renderSoldierToCanvas(false, s));
      corpseSprites.ally = renderCorpseToCanvas(true);
      corpseSprites.enemy = renderCorpseToCanvas(false);
      spritesReady = true;
    }
    if (!trenchStripCache.ally || trenchStripCache.ally.height !== worldH) {
      trenchStripCache.ally = buildTrenchStrip('ally', worldH);
      trenchStripCache.enemy = buildTrenchStrip('enemy', worldH);
    }
  }

  const TRENCH_STRIP_W = 120;
  const TRENCH_STRIP_CX = 60;

  function traceTrenchPath(ctx, x, worldH) {
    ctx.beginPath();
    let y = 70;
    let bay = 0;
    ctx.moveTo(x, y);
    while (y < worldH - 70) {
      const nextY = Math.min(worldH - 70, y + 76);
      const offset = bay % 2 === 0 ? 11 : -4;
      ctx.lineTo(x + offset, y + 16);
      ctx.lineTo(x + offset, nextY - 10);
      ctx.lineTo(x, nextY);
      y = nextY;
      bay++;
    }
  }

  function buildTrenchStrip(originalOwner, worldH) {
    const c = document.createElement('canvas');
    c.width = TRENCH_STRIP_W;
    c.height = worldH;
    const ctx = c.getContext('2d');
    const x = TRENCH_STRIP_CX;
    const origDir = originalOwner === 'ally' ? 1 : -1;

    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    ctx.strokeStyle = 'rgba(42, 34, 24, 0.78)';
    ctx.lineWidth = 46;
    traceTrenchPath(ctx, x, worldH);
    ctx.stroke();

    ctx.strokeStyle = originalOwner === 'ally' ? '#7d7357' : '#6e604f';
    ctx.lineWidth = 30;
    traceTrenchPath(ctx, x + origDir * 4, worldH);
    ctx.stroke();

    ctx.strokeStyle = '#18140e';
    ctx.lineWidth = 20;
    traceTrenchPath(ctx, x, worldH);
    ctx.stroke();

    ctx.strokeStyle = '#5c4933';
    ctx.lineWidth = 7;
    ctx.setLineDash([4, 6]);
    traceTrenchPath(ctx, x, worldH);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let dy = 175; dy < worldH - 130; dy += 245) {
      ctx.fillStyle = '#473c2d';
      ctx.strokeStyle = '#251e16';
      ctx.lineWidth = 2;
      ctx.fillRect(x - origDir * 25 - 9, dy - 14, 18, 28);
      ctx.strokeRect(x - origDir * 25 - 9, dy - 14, 18, 28);
    }

    return c;
  }

  function createTerrainBuffer(worldW, worldH) {
    ensureSprites(worldH);
    const c = document.createElement('canvas');
    c.width = worldW;
    c.height = worldH;
    const tctx = c.getContext('2d');

    const grad = tctx.createLinearGradient(0, 0, worldW, 0);
    grad.addColorStop(0.0, '#3a3d2d');
    grad.addColorStop(0.14, '#44412f');
    grad.addColorStop(0.34, '#4a4130');
    grad.addColorStop(0.5, '#3f3527');
    grad.addColorStop(0.66, '#44392b');
    grad.addColorStop(0.86, '#393226');
    grad.addColorStop(1.0, '#2e271f');
    tctx.fillStyle = grad;
    tctx.fillRect(0, 0, worldW, worldH);

    for (let i = 0; i < 720; i++) {
      const x = rand(0, worldW);
      const y = rand(0, worldH);
      const rx = rand(22, 110);
      const ry = rx * rand(0.45, 0.95);
      const inNoMansLand = x > 1220 && x < 2340;
      if (inNoMansLand) {
        tctx.fillStyle = Math.random() > 0.45 ? 'rgba(30, 24, 17, 0.2)' : 'rgba(84, 71, 52, 0.14)';
      } else {
        tctx.fillStyle = Math.random() > 0.5 ? 'rgba(54, 62, 38, 0.16)' : 'rgba(34, 28, 20, 0.15)';
      }
      tctx.beginPath();
      tctx.ellipse(x, y, rx, ry, rand(0, Math.PI), 0, Math.PI * 2);
      tctx.fill();
    }

    tctx.strokeStyle = 'rgba(28, 22, 16, 0.36)';
    tctx.lineWidth = 10;
    [worldH * 0.34, worldH * 0.66].forEach((ry) => {
      tctx.beginPath();
      tctx.moveTo(0, ry);
      tctx.bezierCurveTo(180, ry - 20, 290, ry + 25, 420, ry);
      tctx.stroke();

      tctx.beginPath();
      tctx.moveTo(worldW, ry);
      tctx.bezierCurveTo(worldW - 140, ry + 20, worldW - 260, ry - 25, 3140, ry);
      tctx.stroke();
    });

    for (let i = 0; i < 155; i++) {
      const x = rand(460, worldW - 220);
      const y = rand(50, worldH - 50);
      const inCenter = x > 1260 && x < 2300;
      if (!inCenter && Math.random() < 0.6) continue;
      const r = rand(12, inCenter ? 38 : 22);
      stampCrater(tctx, x, y, r, true, inCenter && Math.random() < 0.32);
    }

    for (let i = 0; i < 58; i++) {
      const x = rand(1290, 2270);
      const y = rand(70, worldH - 70);
      tctx.save();
      tctx.translate(x, y);
      tctx.rotate(rand(0, Math.PI * 2));
      tctx.fillStyle = 'rgba(0,0,0,0.32)';
      tctx.beginPath();
      tctx.ellipse(4, 3, 14, 4, 0, 0, Math.PI * 2);
      tctx.fill();
      tctx.strokeStyle = '#3b2e21';
      tctx.lineWidth = rand(3, 5.5);
      tctx.beginPath();
      tctx.moveTo(-10, 0);
      tctx.lineTo(12, 0);
      tctx.stroke();
      tctx.fillStyle = '#5c4a36';
      tctx.beginPath();
      tctx.arc(-8, 0, 4.5, 0, Math.PI * 2);
      tctx.fill();
      tctx.restore();
    }

    tctx.fillStyle = 'rgba(24, 22, 17, 0.42)';
    tctx.fillRect(0, 0, 260, worldH);
    tctx.strokeStyle = 'rgba(228, 182, 86, 0.25)';
    tctx.lineWidth = 2;
    tctx.setLineDash([10, 10]);
    tctx.beginPath();
    tctx.moveTo(260, 0);
    tctx.lineTo(260, worldH);
    tctx.stroke();
    tctx.setLineDash([]);

    tctx.strokeStyle = 'rgba(255, 245, 215, 0.035)';
    tctx.lineWidth = 1;
    for (let gx = 200; gx < worldW; gx += 200) {
      tctx.beginPath();
      tctx.moveTo(gx, 0);
      tctx.lineTo(gx, worldH);
      tctx.stroke();
    }
    for (let gy = 200; gy < worldH; gy += 200) {
      tctx.beginPath();
      tctx.moveTo(0, gy);
      tctx.lineTo(worldW, gy);
      tctx.stroke();
    }

    return c;
  }

  function stampCrater(tctx, x, y, r, old = false, puddle = false) {
    tctx.save();
    tctx.fillStyle = old ? 'rgba(78, 66, 48, 0.28)' : 'rgba(84, 70, 49, 0.46)';
    tctx.beginPath();
    tctx.arc(x, y, r * 1.24, 0, Math.PI * 2);
    tctx.fill();

    const g = tctx.createRadialGradient(x, y, r * 0.12, x, y, r);
    g.addColorStop(0, old ? 'rgba(22, 18, 13, 0.62)' : 'rgba(13, 11, 9, 0.88)');
    g.addColorStop(0.68, old ? 'rgba(38, 30, 21, 0.38)' : 'rgba(34, 25, 17, 0.58)');
    g.addColorStop(1, 'rgba(34, 25, 17, 0)');
    tctx.fillStyle = g;
    tctx.beginPath();
    tctx.arc(x, y, r, 0, Math.PI * 2);
    tctx.fill();

    if (puddle) {
      tctx.fillStyle = 'rgba(72, 86, 94, 0.42)';
      tctx.beginPath();
      tctx.ellipse(x + 2, y + 1, r * 0.52, r * 0.4, rand(0, 1), 0, Math.PI * 2);
      tctx.fill();
    }
    tctx.restore();
  }

  function drawTrench(ctx, tr, worldH, time, cam, garrisonCount, isFront, visTop, visBottom) {
    ensureSprites(worldH);
    const x = tr.x;
    const isAlly = tr.owner === 'ally';
    const isCapturedDisadvantage = tr.owner !== tr.originalOwner;

    // 1. Blit ONLY visible Y portion of cached zig-zag trench strip!
    const strip = tr.originalOwner === 'ally' ? trenchStripCache.ally : trenchStripCache.enemy;
    const sy = Math.max(0, Math.floor(visTop));
    const ey = Math.min(worldH, Math.ceil(visBottom));
    const sh = ey - sy;
    if (sh > 0) {
      ctx.drawImage(strip, 0, sy, TRENCH_STRIP_W, sh, x - TRENCH_STRIP_CX, sy, TRENCH_STRIP_W, sh);
    }

    // 2. Emplacements
    for (const emp of tr.emplacements) {
      drawEmplacement(ctx, emp, isFront);
    }

    // 3. Ownership Flags (only if vertically in view)
    const wave = Math.sin(time * 5 + tr.idx) * 2.5;
    for (let f = 0; f < 2; f++) {
      const fy = f === 0 ? 105 : worldH - 105;
      if (fy < visTop - 40 || fy > visBottom + 40) continue;
      ctx.strokeStyle = '#2d261c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, fy);
      ctx.lineTo(x, fy - 26);
      ctx.stroke();

      ctx.fillStyle = isAlly ? '#4c8bc2' : '#c94c3e';
      ctx.beginPath();
      ctx.moveTo(x, fy - 26);
      ctx.lineTo(x + 19, fy - 21 + wave);
      ctx.lineTo(x, fy - 14);
      ctx.closePath();
      ctx.fill();
    }

    // 4. Pinned Tactical Trench Header Banner
    const badgeW = isCapturedDisadvantage ? 160 : 142;
    const badgeH = isCapturedDisadvantage ? 56 : 44;
    const bx = x - badgeW / 2;
    const by = cam ? clamp(cam.y + 12 / cam.zoom, 14, worldH - badgeH - 14) : 14;

    ctx.fillStyle = 'rgba(17, 15, 11, 0.88)';
    ctx.strokeStyle = isAlly ? 'rgba(76, 139, 194, 0.92)' : 'rgba(201, 76, 62, 0.92)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, badgeW, badgeH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isAlly ? '#b8e0ff' : '#ffc2bb';
    ctx.font = 'bold 12px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${tr.name} (${garrisonCount})`, x, by + 16);

    const capPct = (tr.capture + 100) / 200;
    const barX = bx + 8;
    const barY = by + 23;
    const barW = badgeW - 16;
    ctx.fillStyle = '#c94c3e';
    ctx.fillRect(barX, barY, barW, 6);
    ctx.fillStyle = '#4c8bc2';
    ctx.fillRect(barX, barY, barW * capPct, 6);

    const fortPct = tr.fortHp / tr.maxFort;
    ctx.fillStyle = '#2d2820';
    ctx.fillRect(barX, barY + 9, barW, 3.5);
    ctx.fillStyle = '#e4b656';
    ctx.fillRect(barX, barY + 9, barW * fortPct, 3.5);

    if (isCapturedDisadvantage) {
      ctx.fillStyle = '#f2c15a';
      ctx.font = 'bold 10px "Malgun Gothic", sans-serif';
      ctx.fillText('⚠ 역방향 참호 · LMG 방어', x, by + 49);
    }
  }

  function drawEmplacement(ctx, emp, showCone = true) {
    ctx.save();
    ctx.translate(emp.x, emp.y);

    if (emp.destroyed) {
      ctx.fillStyle = 'rgba(22, 18, 14, 0.88)';
      ctx.beginPath();
      ctx.arc(0, 0, emp.type === 'pillbox' ? 20 : 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5a4d3d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, -8);
      ctx.lineTo(10, 8);
      ctx.moveTo(9, -10);
      ctx.lineTo(-9, 10);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const dir = emp.owner === 'ally' ? 1 : -1;

    // 90° / 120° Firing-Arc Cone on active defending frontline trenches (Pillbox & MG share exact 660px range!)
    if (showCone) {
      const halfArc = emp.type === 'lmg' ? Math.PI / 3 : Math.PI / 4;
      const range = emp.type === 'lmg' ? 540 : 660;
      const baseAng = dir > 0 ? 0 : Math.PI;
      ctx.fillStyle =
        emp.owner === 'ally'
          ? emp.type === 'lmg'
            ? 'rgba(110, 195, 255, 0.045)'
            : 'rgba(86, 165, 230, 0.05)'
          : emp.type === 'pillbox'
          ? 'rgba(235, 92, 68, 0.065)'
          : 'rgba(220, 95, 72, 0.048)';
      ctx.strokeStyle = emp.owner === 'ally' ? 'rgba(120, 200, 255, 0.18)' : 'rgba(235, 105, 82, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, range, baseAng - halfArc, baseAng + halfArc);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    if (emp.type === 'pillbox') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(3, 4, 24, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#808078';
      ctx.strokeStyle = '#2d2c28';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = Math.cos(a) * 22;
        const py = Math.sin(a) * 22;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#6c6c64';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();

      // Twin embrasures + barrels
      ctx.fillStyle = '#181714';
      ctx.fillRect(dir > 0 ? 10 : -19, -11, 9, 8);
      ctx.fillRect(dir > 0 ? 10 : -19, 3, 9, 8);

      ctx.strokeStyle = '#252522';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(dir * 12, -7);
      ctx.lineTo(dir * 27, -7);
      ctx.moveTo(dir * 12, 7);
      ctx.lineTo(dir * 27, 7);
      ctx.stroke();

      if (emp.hp < emp.maxHp * 0.7) {
        ctx.strokeStyle = '#26231d';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-8, -12);
        ctx.lineTo(2, -2);
        ctx.lineTo(-4, 9);
        ctx.stroke();
      }
      if (emp.hp < emp.maxHp * 0.38) {
        ctx.strokeStyle = '#1b1814';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-12, 5);
        ctx.lineTo(4, 1);
        ctx.lineTo(9, 11);
        ctx.stroke();
      }

      if (emp.muzzleFlash > 0) {
        const fy = emp.lastBarrel === 0 ? -7 : 7;
        drawMuzzleFlash(ctx, dir * 29, fy, dir > 0 ? 0 : Math.PI, 1.15);
      }

      ctx.fillStyle = '#f2ead8';
      ctx.font = 'bold 10px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('토치카 (쌍열)', 0, 34);
    } else if (emp.type === 'lmg') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.arc(1.5, 1.5, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#7e7152';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      if (dir > 0) ctx.arc(0, 0, 10, -Math.PI * 0.55, Math.PI * 0.55);
      else ctx.arc(0, 0, 10, Math.PI * 0.45, Math.PI * 1.55);
      ctx.stroke();

      ctx.fillStyle = '#2e271d';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();

      const helmetCol = emp.owner === 'ally' ? '#63a2d6' : '#c95a4e';
      ctx.fillStyle = helmetCol;
      ctx.strokeStyle = '#1d1914';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(-dir * 4.5, 0, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#242523';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-dir * 1, 0);
      ctx.lineTo(dir * 17, 0);
      ctx.stroke();

      if (emp.muzzleFlash > 0) {
        drawMuzzleFlash(ctx, dir * 19, 0, dir > 0 ? 0 : Math.PI, 0.9);
      }

      ctx.fillStyle = '#d9e8ff';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LMG', 0, 24);
    } else {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.arc(2, 2, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#92835e';
      ctx.lineWidth = 7;
      ctx.beginPath();
      if (dir > 0) ctx.arc(0, 0, 14, -Math.PI * 0.6, Math.PI * 0.6);
      else ctx.arc(0, 0, 14, Math.PI * 0.4, Math.PI * 1.6);
      ctx.stroke();

      ctx.fillStyle = '#332b20';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#5a633d';
      ctx.fillRect(-dir * 2, 4, 7, 5);

      const helmetCol = emp.owner === 'ally' ? '#5894c7' : '#be4f43';
      ctx.fillStyle = helmetCol;
      ctx.strokeStyle = '#1d1914';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(-dir * 6, -3, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-dir * 7, 5, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#1f201e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-dir * 2, -1);
      ctx.lineTo(dir * 21, -1);
      ctx.stroke();

      if (emp.muzzleFlash > 0) {
        drawMuzzleFlash(ctx, dir * 23, -1, dir > 0 ? 0 : Math.PI, 1.15);
      }

      ctx.fillStyle = '#ede3cc';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MG', 0, 29);
    }

    if (emp.hp < emp.maxHp) {
      const w = emp.type === 'pillbox' ? 42 : 30;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillRect(-w / 2, -30, w, 5);
      ctx.fillStyle = emp.owner === 'ally' ? '#6cc2ff' : '#ff6859';
      ctx.fillRect(-w / 2, -30, w * (emp.hp / emp.maxHp), 5);
    }

    ctx.restore();
  }

  // Ultra-fast Cached Sprite Draw for Soldiers (1 drawImage instead of 16 canvas path ops!)
  function drawSoldier(ctx, u) {
    const sprites = u.side === 'ally' ? soldierSprites.ally : soldierSprites.enemy;
    const frame = u.moving ? ((u.walkCycle * 1.3) | 0) & 3 : 0;

    ctx.save();
    ctx.translate(u.x, u.y);
    ctx.rotate(u.facing);
    ctx.drawImage(sprites[frame], -SPRITE_HALF, -SPRITE_HALF);
    if (u.muzzleFlash > 0) {
      drawMuzzleFlash(ctx, 19, 1.2, 0, 0.85);
    }
    ctx.restore();

    if (u.hp < u.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(u.x - 8, u.y - 13, 16, 3);
      ctx.fillStyle = u.side === 'ally' ? '#6dc2ff' : '#ff6b5c';
      ctx.fillRect(u.x - 8, u.y - 13, 16 * clamp(u.hp / u.maxHp, 0, 1), 3);
    }
  }

  function drawCorpse(ctx, c) {
    const sprite = c.side === 'ally' ? corpseSprites.ally : corpseSprites.enemy;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);
    ctx.globalAlpha = clamp(c.life / 8, 0, 0.72);
    ctx.drawImage(sprite, -14, -9);
    ctx.restore();
  }

  function drawMuzzleFlash(ctx, x, y, angle, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(11 * scale, -3.5 * scale);
    ctx.lineTo(15 * scale, 0);
    ctx.lineTo(11 * scale, 3.5 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawArtilleryGun(ctx, g, isSelected, caliberSpec) {
    ctx.save();
    ctx.translate(g.x, g.y);

    const tier = g.tier || 1;

    if (g.unlocked && isSelected) {
      ctx.strokeStyle = 'rgba(228, 182, 86, 0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = 'rgba(28, 24, 18, 0.58)';
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = g.unlocked ? 'rgba(156, 140, 102, 0.88)' : 'rgba(120, 110, 88, 0.25)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, 36, -Math.PI * 0.72, Math.PI * 0.72);
    ctx.stroke();

    if (!g.unlocked) {
      ctx.fillStyle = 'rgba(215, 205, 178, 0.35)';
      ctx.font = 'bold 12px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`예비 포좌 ${g.id}`, 0, 4);
      ctx.restore();
      return;
    }

    ctx.fillStyle = '#5c4e35';
    ctx.fillRect(-30, -27, 16, 10);
    ctx.fillStyle = '#d4a648';
    ctx.fillRect(-28, -25, 3, 6);
    ctx.fillRect(-23, -25, 3, 6);
    ctx.fillRect(-18, -25, 3, 6);

    ctx.fillStyle = '#4e7ea6';
    ctx.strokeStyle = '#1b1813';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-16, -16, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-16, 16, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.rotate(clamp(g.angle, -0.5, 0.5));
    const kick = -g.recoil * (8 + tier * 2.2);

    const wheelW = 14 + tier * 2;
    const wheelOff = 13 + tier * 1.4;
    ctx.fillStyle = '#362d21';
    ctx.fillRect(-wheelW / 2, -wheelOff - 4, wheelW, 5 + (tier >= 4 ? 1.5 : 0));
    ctx.fillRect(-wheelW / 2, wheelOff - 1, wheelW, 5 + (tier >= 4 ? 1.5 : 0));

    ctx.strokeStyle = '#586446';
    ctx.lineWidth = 3.2 + tier * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-24 - tier * 3, -8 - tier);
    ctx.moveTo(0, 0);
    ctx.lineTo(-24 - tier * 3, 8 + tier);
    ctx.stroke();

    const barrelLen = 30 + tier * 6.5;
    const barrelThick = 5 + tier * 1.5;
    ctx.fillStyle = tier >= 4 ? '#353a2e' : '#404736';
    ctx.fillRect(-7 + kick, -barrelThick / 2, barrelLen, barrelThick);
    ctx.fillStyle = '#252920';
    ctx.fillRect(barrelLen - 12 + kick, -barrelThick / 2 - 1.2, 6, barrelThick + 2.4);
    if (tier >= 4) {
      ctx.fillStyle = '#565e49';
      ctx.fillRect(-4 + kick * 0.4, -barrelThick / 2 - 2.5, barrelLen * 0.55, 2.5);
    }

    const shieldH = 22 + tier * 3;
    ctx.fillStyle = '#6c7a54';
    ctx.strokeStyle = '#272c1e';
    ctx.lineWidth = 1.5;
    ctx.fillRect(2, -shieldH / 2, 5 + (tier >= 4 ? 2 : 0), shieldH);
    ctx.strokeRect(2, -shieldH / 2, 5 + (tier >= 4 ? 2 : 0), shieldH);
    ctx.restore();

    if (g.reload > 0) {
      const pct = 1 - g.reload / g.maxReload;
      ctx.strokeStyle = '#e4b656';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, 42, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#79d47c';
      ctx.beginPath();
      ctx.arc(-30, -30, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = isSelected ? '#ffe082' : '#d8d0bb';
    ctx.font = 'bold 11px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`[${g.id}] ${caliberSpec.mm}`, 0, 54);

    ctx.restore();
  }

  // Batched Zero-Gradient Bullet Rendering (4 batched strokes instead of 360 gradient allocations/frame!)
  function drawBulletsBatched(ctx, bullets, visLeft, visTop, visRight, visBottom) {
    if (bullets.length === 0) return;

    // 4 passes: ally MG, ally rifle, enemy MG, enemy rifle + hot tips
    const groups = [
      { side: 'ally', isMg: true, color: 'rgba(170, 232, 255, 0.85)', width: 2.3, tail: 26 },
      { side: 'ally', isMg: false, color: 'rgba(215, 240, 255, 0.72)', width: 1.4, tail: 17 },
      { side: 'enemy', isMg: true, color: 'rgba(255, 175, 95, 0.88)', width: 2.3, tail: 26 },
      { side: 'enemy', isMg: false, color: 'rgba(255, 205, 135, 0.72)', width: 1.4, tail: 17 },
    ];

    for (let g = 0; g < groups.length; g++) {
      const grp = groups[g];
      ctx.strokeStyle = grp.color;
      ctx.lineWidth = grp.width;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < bullets.length; i++) {
        const b = bullets[i];
        if (b.side !== grp.side || b.isMg !== grp.isMg) continue;
        if (b.x < visLeft || b.x > visRight || b.y < visTop || b.y > visBottom) continue;
        const inv = grp.tail / b.speed;
        ctx.moveTo(b.x - b.vx * inv, b.y - b.vy * inv);
        ctx.lineTo(b.x, b.y);
        any = true;
      }
      if (any) ctx.stroke();
    }

    // Single batched hot tip pass
    ctx.fillStyle = '#fff9e6';
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (b.x < visLeft || b.x > visRight || b.y < visTop || b.y > visBottom) continue;
      const sz = b.isMg ? 3.2 : 2.2;
      ctx.fillRect(b.x - sz * 0.5, b.y - sz * 0.5, sz, sz);
    }
  }

  function drawShellInFlight(ctx, s) {
    const t = clamp(s.elapsed / s.flightTime, 0, 1);
    const x = s.startX + (s.targetX - s.startX) * t;
    const y = s.startY + (s.targetY - s.startY) * t;
    const peak = 100 + Math.min(200, Math.abs(s.targetX - s.startX) * 0.085);
    const arcHeight = Math.sin(t * Math.PI) * peak;

    const isEnemy = s.side === 'enemy';
    const col = isEnemy ? '#ff5442' : s.color || '#ffa740';
    const shellSize = isEnemy ? 4.8 : 3.2 + (s.tier || 1) * 0.7;

    const rem = 1 - t;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.globalAlpha = isEnemy ? 0.65 : 0.5;
    ctx.lineWidth = isEnemy ? 2.2 : 1.6;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(s.targetX, s.targetY, 12 + rem * (26 + (s.tier || 2) * 6), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.globalAlpha = 0.36;
    ctx.beginPath();
    ctx.ellipse(x, y, shellSize + 2, shellSize * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    const prevT = Math.max(0, t - 0.038);
    const px = s.startX + (s.targetX - s.startX) * prevT;
    const py = s.startY + (s.targetY - s.startY) * prevT;
    const prevH = Math.sin(prevT * Math.PI) * peak;

    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = col;
    ctx.lineWidth = shellSize * 0.78;
    ctx.beginPath();
    ctx.moveTo(px, py - prevH);
    ctx.lineTo(x, y - arcHeight);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = isEnemy ? '#ffd0c4' : '#fff4d2';
    ctx.beginPath();
    ctx.arc(x, y - arcHeight, shellSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawMinimap(mctx, mw, mh, state, worldW, worldH, cam, viewW, viewH) {
    const sx = mw / worldW;
    const sy = mh / worldH;

    mctx.fillStyle = '#2b251c';
    mctx.fillRect(0, 0, mw, mh);

    mctx.fillStyle = 'rgba(18, 15, 11, 0.45)';
    mctx.fillRect(1220 * sx, 0, 1120 * sx, mh);

    for (const tr of state.trenches) {
      mctx.strokeStyle = tr.owner === 'ally' ? '#58a0df' : '#dc5b4e';
      mctx.lineWidth = 3;
      mctx.beginPath();
      mctx.moveTo(tr.x * sx, 4);
      mctx.lineTo(tr.x * sx, mh - 4);
      mctx.stroke();

      for (const emp of tr.emplacements) {
        if (emp.destroyed) continue;
        mctx.fillStyle = emp.type === 'pillbox' ? '#ffdd70' : emp.type === 'lmg' ? '#8ce0ff' : '#ff9852';
        mctx.fillRect(emp.x * sx - 1.5, emp.y * sy - 1.5, 3, 3);
      }
    }

    for (const g of state.guns) {
      if (!g.unlocked) continue;
      const isSel = g.id === state.selectedGunId;
      mctx.fillStyle = isSel ? '#fff08a' : g.reload <= 0 ? '#8ae88c' : '#e4b656';
      const sz = isSel ? 5.5 : 4;
      mctx.fillRect(g.x * sx - sz / 2, g.y * sy - sz / 2, sz, sz);
    }

    // Batch ally & enemy dots on minimap
    mctx.fillStyle = '#7ac6ff';
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.side === 'ally') mctx.fillRect(u.x * sx - 1, u.y * sy - 1, 2, 2);
    }
    mctx.fillStyle = '#ff7b6b';
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.side === 'enemy') mctx.fillRect(u.x * sx - 1, u.y * sy - 1, 2, 2);
    }

    for (const s of state.shells) {
      const t = clamp(s.elapsed / s.flightTime, 0, 1);
      const x = s.startX + (s.targetX - s.startX) * t;
      const y = s.startY + (s.targetY - s.startY) * t;
      mctx.fillStyle = s.side === 'enemy' ? '#ff5544' : '#ffe57f';
      mctx.fillRect(x * sx - 1.5, y * sy - 1.5, 3, 3);
    }

    const vx = cam.x * sx;
    const vy = cam.y * sy;
    const vw = (viewW / cam.zoom) * sx;
    const vh = (viewH / cam.zoom) * sy;
    mctx.strokeStyle = '#f5d47a';
    mctx.lineWidth = 1.6;
    mctx.strokeRect(vx, vy, vw, vh);
  }

  // Tactical Spearhead / Main Effort Arrow (일점돌파 주공 방향 · 집결 표시)
  function drawSpearheadArrow(ctx, fromX, toX, centerY, isAlly, label, time, isStaging = false) {
    ctx.save();
    const dir = toX > fromX ? 1 : -1;
    const x1 = fromX + dir * 70;
    const x2 = toX - dir * 70;
    const span = Math.abs(x2 - x1);
    if (span < 120) {
      ctx.restore();
      return;
    }

    const pulse = (isStaging ? 0.055 : 0.085) + Math.sin(time * (isStaging ? 4.5 : 3.2)) * 0.025;
    const fillCol = isStaging
      ? `rgba(228, 182, 86, ${pulse})`
      : isAlly
      ? `rgba(88, 168, 240, ${pulse})`
      : `rgba(232, 86, 70, ${pulse})`;
    const strokeCol = isStaging
      ? 'rgba(235, 195, 100, 0.45)'
      : isAlly
      ? 'rgba(120, 200, 255, 0.34)'
      : 'rgba(255, 118, 100, 0.36)';

    // Corridor band (420px wide main effort zone)
    ctx.fillStyle = fillCol;
    ctx.fillRect(Math.min(x1, x2), centerY - 210, span, 420);

    // Highlight assembly zone right at the launching trench during staging!
    if (isStaging) {
      ctx.fillStyle = isAlly ? 'rgba(92, 176, 245, 0.18)' : 'rgba(235, 92, 76, 0.18)';
      ctx.strokeStyle = isAlly ? 'rgba(130, 210, 255, 0.65)' : 'rgba(255, 130, 115, 0.65)';
      ctx.lineWidth = 2;
      ctx.fillRect(fromX - 42, centerY - 210, 84, 420);
      ctx.strokeRect(fromX - 42, centerY - 210, 84, 420);
    }

    // Dashed corridor borders
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(x1, centerY - 210);
    ctx.lineTo(x2, centerY - 210);
    ctx.moveTo(x1, centerY + 210);
    ctx.lineTo(x2, centerY + 210);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bold tactical arrow
    const headX = x2 - dir * 24;
    ctx.strokeStyle = isStaging
      ? 'rgba(238, 198, 102, 0.45)'
      : isAlly
      ? 'rgba(135, 210, 255, 0.42)'
      : 'rgba(255, 132, 115, 0.44)';
    ctx.lineWidth = isStaging ? 3.5 : 5;
    if (isStaging) ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(x1 + dir * 20, centerY);
    ctx.lineTo(headX, centerY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isStaging
      ? 'rgba(238, 198, 102, 0.55)'
      : isAlly
      ? 'rgba(135, 210, 255, 0.5)'
      : 'rgba(255, 132, 115, 0.52)';
    ctx.beginPath();
    ctx.moveTo(x2, centerY);
    ctx.lineTo(headX - dir * 18, centerY - 22);
    ctx.lineTo(headX - dir * 18, centerY + 22);
    ctx.closePath();
    ctx.fill();

    // Label pill at midpoint
    const midX = (x1 + x2) * 0.5;
    ctx.fillStyle = 'rgba(16, 14, 11, 0.78)';
    ctx.beginPath();
    ctx.roundRect(midX - 108, centerY - 34, 216, 24, 5);
    ctx.fill();
    ctx.fillStyle = isStaging ? '#ffe28a' : isAlly ? '#bde4ff' : '#ffc2b8';
    ctx.font = 'bold 12px "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, midX, centerY - 18);

    ctx.restore();
  }

  return {
    createTerrainBuffer,
    stampCrater,
    drawTrench,
    drawSoldier,
    drawCorpse,
    drawArtilleryGun,
    drawBulletsBatched,
    drawShellInFlight,
    drawSpearheadArrow,
    drawMinimap,
  };
})();
