// @ts-check
/**
 * @file pachinko-board.js
 * @description 背面パチンコ式投入盤面：左右アーチレーン・左右メダルパワーゲージ・釘・すごろくスロット(1〜6)・下部7チェッカー
 */

(function initPachinkoBoardModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const StateMod = MedalPusherTemplate.State;

  const BOARD = Object.freeze({
    z: -4.40,
    width: 9.2,
    minX: -4.35,
    maxX: 4.35,
    bottomY: 1.25,
    topY: 11.45,
    monitorMinY: 5.55,
    monitorMaxY: 9.50,
    monitorHalfW: 3.90,
    slotCenterX: 0.0,
    slotCenterY: 3.85,
    slotHalfW: 0.72,
    slotHalfH: 0.62,
    chuckerY: 2.15,
    chuckerCount: 7,
    medalRadius: 0.45,
    pinRadius: 0.10,
    gravity: -16.5
  });

  const CHUCKER_STEP_X = 8.4 / 7; // 1.2
  const CHUCKER_START_X = -4.2 + CHUCKER_STEP_X * 0.5; // -3.6

  let scene = /** @type {any} */ (null);
  let boardGroup = /** @type {any} */ (null);

  /** @type {Array<{ x: number, y: number }>} */
  const pins = [];

  /** @type {Array<{
   *   mesh: any,
   *   side: number,
   *   phase: 'arch'|'fall'|'slope',
   *   t: number,
   *   x: number,
   *   y: number,
   *   z: number,
   *   vx: number,
   *   vy: number,
   *   power: number,
   *   medalValue: number,
   *   chuckerIndex: number,
   *   passedMonitor: boolean
   * }>} */
  const flyingMedals = [];

  let sharedCoinGeo = /** @type {any} */ (null);
  let sharedCoinMat = /** @type {any} */ (null);
  /** @type {Map<number, any>} */
  const coinMatCache = new Map();

  function getCoinMatForValue(medalValue) {
    const THREE = global.THREE;
    const val = Math.max(1, Math.floor(Number(medalValue) || 1));
    if (val === 1 && sharedCoinMat) return sharedCoinMat;
    if (coinMatCache.has(val)) return coinMatCache.get(val);
    let col = '#ffd43b';
    let emi = '#8f5f00';
    if (val >= 10000) { col = '#9d4edd'; emi = '#3c096c'; }
    else if (val >= 1000) { col = '#fa5252'; emi = '#5c0000'; }
    else if (val >= 100) { col = '#20c997'; emi = '#084c37'; }
    else if (val >= 10) { col = '#339af0'; emi = '#0b325c'; }
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: emi,
      emissiveIntensity: 0.25,
      metalness: 0.45,
      roughness: 0.28
    });
    coinMatCache.set(val, mat);
    return mat;
  }

  // パワーゲージ（左右5段階：1〜5、サイドウォールより上の高さへ配置）
  const GAUGE = Object.freeze({
    xAbs: 5.32,
    minY: 3.55,
    maxY: 7.35,
    centerY: 5.45,
    height: 3.9,
    levels: 5,
    hitWidth: 1.2,
    hitHeight: 4.1
  });

  /** @type {any[]} */
  const leftGaugeSegs = [];
  /** @type {any[]} */
  const rightGaugeSegs = [];
  let leftGaugeHitMesh = /** @type {any} */ (null);
  let rightGaugeHitMesh = /** @type {any} */ (null);
  let leftPowerLevel = 3;
  let rightPowerLevel = 3;
  let leftPowerFlashSec = 0;
  let rightPowerFlashSec = 0;

  // 中央デジタルすごろくスロット（1〜6）
  let slotCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let slotCtx = /** @type {CanvasRenderingContext2D | null} */ (null);
  let slotTex = /** @type {any} */ (null);
  let lastSlotKey = '';

  // 7チェッカー表示プレート＆フラッシュ
  /** @type {Array<{ canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D | null, tex: any, flashSec: number }>} */
  const chuckerPlates = [];
  let lastChuckerKey = '';

  // AUTO交互発射用
  let autoSideToggle = -1;

  /** @type {{
   *   onChuckerEntered?: (chuckerIndex: number, chuckerCenterX: number) => void,
   *   onMedalDroppedToPusher?: (chuckerCenterX: number, medalValue: number) => void,
   *   onMedalInserted?: () => void,
   *   onMedalShortage?: () => void
   * }} */
  let callbacks = {};

  /**
   *NearestFilter適用の簡易テクスチャ
   * @param {number} w
   * @param {number} h
   * @param {(ctx: CanvasRenderingContext2D, cw: number, ch: number) => void} drawFn
   */
  function makeNearestTex(w, h, drawFn) {
    const THREE = global.THREE;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      drawFn(ctx, w, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return { canvas: canvas, ctx: ctx, tex: tex };
  }

  /**
   * 初期化：3D背面パチンコ盤面を構築して Three.js シーンに追加
   * @param {any} threeScene
   * @param {typeof callbacks} eventCallbacks
   */
  function init(threeScene, eventCallbacks) {
    scene = threeScene;
    callbacks = eventCallbacks || {};
    if (!scene || !global.THREE) {
      return;
    }

    const THREE = global.THREE;
    boardGroup = new THREE.Group();
    scene.add(boardGroup);

    sharedCoinGeo = new THREE.CylinderGeometry(BOARD.medalRadius, BOARD.medalRadius, 0.14, 14);
    sharedCoinGeo.rotateX(Math.PI / 2);
    sharedCoinMat = new THREE.MeshStandardMaterial({
      color: '#ffd43b',
      emissive: '#8f5f00',
      emissiveIntensity: 0.25,
      metalness: 0.45,
      roughness: 0.28
    });

    buildBackPanel();
    buildSideArchLanes();
    buildPowerGauges();
    buildPins();
    buildSugorokuSlotWindow();
    buildSevenCheckers();
    buildBottomSlope();
    syncVisualsFromRogueState(0);
  }

  /**
   * 背面バックボード本体（ドット絵石板風）
   */
  function buildBackPanel() {
    const THREE = global.THREE;
    const texObj = makeNearestTex(32, 64, function drawBg(ctx, w, h) {
      ctx.fillStyle = '#25203b';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) {
        ctx.fillStyle = (y / 8) % 2 === 0 ? '#2e274a' : '#211c36';
        ctx.fillRect(0, y, w, 7);
      }
      ctx.fillStyle = '#181429';
      for (let x = 0; x < w; x += 16) {
        ctx.fillRect(x, 0, 1, h);
      }
    });
    texObj.tex.wrapS = THREE.RepeatWrapping;
    texObj.tex.wrapT = THREE.RepeatWrapping;
    texObj.tex.repeat.set(3, 2);

    const panelGeo = new THREE.BoxGeometry(BOARD.width + 0.4, BOARD.topY - BOARD.bottomY, 0.36);
    const panelMat = new THREE.MeshStandardMaterial({
      map: texObj.tex,
      roughness: 0.65,
      metalness: 0.08
    });
    const panelMesh = new THREE.Mesh(panelGeo, panelMat);
    panelMesh.position.set(0, (BOARD.topY + BOARD.bottomY) * 0.5, BOARD.z - 0.24);
    panelMesh.receiveShadow = true;
    boardGroup.add(panelMesh);

    // 外枠ゴールドドットフレーム
    const borderMat = new THREE.MeshStandardMaterial({ color: '#d4a13d', roughness: 0.42, metalness: 0.24 });
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(BOARD.width + 0.68, 0.28, 0.48), borderMat);
    topTrim.position.set(0, BOARD.topY + 0.05, BOARD.z - 0.18);
    boardGroup.add(topTrim);

    [-1, 1].forEach(function addSideTrim(dir) {
      const sideTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, BOARD.topY - BOARD.bottomY + 0.35, 0.48),
        borderMat
      );
      sideTrim.position.set(dir * (BOARD.width * 0.5 + 0.24), (BOARD.topY + BOARD.bottomY) * 0.5, BOARD.z - 0.18);
      boardGroup.add(sideTrim);
    });
  }

  /**
   * 全体.png 準拠：左右のアーチ型メダル投入レーン
   */
  function buildSideArchLanes() {
    const THREE = global.THREE;
    const laneMat = new THREE.MeshStandardMaterial({
      color: '#5b6b94',
      emissive: '#1e2845',
      emissiveIntensity: 0.22,
      roughness: 0.4,
      metalness: 0.25
    });
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#7dffb3' });

    [-1, 1].forEach(function buildArch(side) {
      const pts = [];
      for (let i = 0; i <= 14; i += 1) {
        const t = i / 14;
        const p = sampleArchPosition(side, t);
        pts.push(new THREE.Vector3(p.x, p.y, BOARD.z + 0.08));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const outerGeo = new THREE.TubeGeometry(curve, 24, 0.24, 8, false);
      const outerMesh = new THREE.Mesh(outerGeo, laneMat);
      boardGroup.add(outerMesh);

      // レール上の上向き矢印インジケーター
      [0.25, 0.55, 0.82].forEach(function addArrow(frac) {
        const pos = sampleArchPosition(side, frac);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 4), arrowMat);
        cone.position.set(pos.x, pos.y, BOARD.z + 0.36);
        cone.rotation.z = side < 0 ? (frac > 0.7 ? -0.9 : -0.15) : (frac > 0.7 ? 0.9 : 0.15);
        boardGroup.add(cone);
      });

      // 発射口台座
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.7, 0.65),
        new THREE.MeshStandardMaterial({ color: '#d4a13d', roughness: 0.35, metalness: 0.3 })
      );
      base.position.set(side * 6.45, 1.55, BOARD.z + 0.08);
      boardGroup.add(base);
    });
  }

  /**
   * 左右アーチレーンの軌道補間 (t: 0下部 -> 1上部盤面入口)
   * @param {number} side -1 左 / +1 右
   * @param {number} t 0〜1
   */
  function sampleArchPosition(side, t) {
    const u = Math.max(0, Math.min(1, t));
    // 下部(side*6.45, 1.75) → 中腹(side*6.65, 7.2) → 上端カーブ(side*4.1, 11.15)
    const p0x = side * 6.45;
    const p0y = 1.75;
    const p1x = side * 7.15;
    const p1y = 9.4;
    const p2x = side * 4.05;
    const p2y = 11.15;
    const inv = 1 - u;
    return {
      x: inv * inv * p0x + 2 * inv * u * p1x + u * u * p2x,
      y: inv * inv * p0y + 2 * inv * u * p1y + u * u * p2y
    };
  }

  /**
   * 左右レーン内側のメダルパワーゲージ（5段階ブロック・サイドウォールより上に配置・クリック/ドラッグ選択対応）
   */
  function buildPowerGauges() {
    const THREE = global.THREE;
    const frameMat = new THREE.MeshStandardMaterial({ color: '#1b1630', roughness: 0.55 });
    const borderMat = new THREE.MeshStandardMaterial({ color: '#d4a13d', roughness: 0.4, metalness: 0.28 });
    const segStep = (GAUGE.maxY - GAUGE.minY) / GAUGE.levels; // 0.76
    const segGeo = new THREE.BoxGeometry(0.62, 0.58, 0.22);
    const hitGeo = new THREE.PlaneGeometry(GAUGE.hitWidth, GAUGE.hitHeight);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

    [-1, 1].forEach(function buildGauge(side) {
      const gx = side * GAUGE.xAbs;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.84, GAUGE.height + 0.16, 0.24), borderMat);
      housing.position.set(gx, GAUGE.centerY, BOARD.z + 0.04);
      boardGroup.add(housing);

      const innerBack = new THREE.Mesh(new THREE.BoxGeometry(0.72, GAUGE.height, 0.26), frameMat);
      innerBack.position.set(gx, GAUGE.centerY, BOARD.z + 0.06);
      boardGroup.add(innerBack);

      const list = side < 0 ? leftGaugeSegs : rightGaugeSegs;
      for (let i = 0; i < GAUGE.levels; i += 1) {
        const segMat = new THREE.MeshBasicMaterial({ color: '#2b3248' });
        const seg = new THREE.Mesh(segGeo, segMat);
        seg.position.set(gx, GAUGE.minY + segStep * (i + 0.5), BOARD.z + 0.14);
        boardGroup.add(seg);
        list.push(seg);
      }

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(gx, GAUGE.centerY, BOARD.z + 0.30);
      boardGroup.add(hitMesh);
      if (side < 0) {
        leftGaugeHitMesh = hitMesh;
      } else {
        rightGaugeHitMesh = hitMesh;
      }
    });
    updateGaugeVisuals();
  }

  function updateGaugeVisuals() {
    const levelColors = ['#51cf66', '#94d82d', '#ffd43b', '#ff922b', '#ff6b6b'];
    const apply = function applyList(list, level, flash) {
      const litCount = Math.max(1, Math.min(GAUGE.levels, Math.round(level)));
      for (let i = 0; i < list.length; i += 1) {
        const mat = list[i].material;
        if (i < litCount) {
          mat.color.set(flash > 0 ? '#ffffff' : levelColors[i]);
        } else {
          mat.color.set('#262c40');
        }
      }
    };
    apply(leftGaugeSegs, leftPowerLevel, leftPowerFlashSec);
    apply(rightGaugeSegs, rightPowerLevel, rightPowerFlashSec);
  }

  /**
   * 3Dレイキャストで左右パワーメータを操作し、1〜5段階を設定する
   * @param {any} raycaster THREE.Raycaster
   * @param {number} [lockSide=0] ドラッグ中は -1 or +1 を指定
   * @returns {number} 操作したサイド (-1 / +1)、未ヒット時は 0
   */
  function handleGaugeRay(raycaster, lockSide) {
    if (!raycaster || !leftGaugeHitMesh || !rightGaugeHitMesh) {
      return 0;
    }
    const targets = lockSide === -1
      ? [leftGaugeHitMesh]
      : lockSide === 1
        ? [rightGaugeHitMesh]
        : [leftGaugeHitMesh, rightGaugeHitMesh];
    const hits = raycaster.intersectObjects(targets, false);
    if (!hits || hits.length === 0) {
      return lockSide === -1 || lockSide === 1 ? lockSide : 0;
    }
    const hit = hits[0];
    const side = hit.object === leftGaugeHitMesh ? -1 : 1;
    let frac = 0.5;
    if (hit.uv && typeof hit.uv.y === 'number') {
      frac = hit.uv.y;
    } else if (hit.point && typeof hit.point.y === 'number') {
      frac = (hit.point.y - GAUGE.minY) / (GAUGE.maxY - GAUGE.minY);
    }
    const level = Math.max(1, Math.min(GAUGE.levels, Math.floor(frac * GAUGE.levels) + 1));
    if (side < 0) {
      leftPowerLevel = level;
    } else {
      rightPowerLevel = level;
    }
    updateGaugeVisuals();
    return side;
  }

  function getPowerLevel(side) {
    return side < 0 ? leftPowerLevel : rightPowerLevel;
  }

  /**
   * 釘（ピン）配置（黄色×を削除し、赤〇箇所にピンを追加）
   */
  function buildPins() {
    const THREE = global.THREE;
    pins.length = 0;

    // 上部エリア（モニターの上）
    const topRows = [
      { y: 10.65, xs: [-0.95, 0.95] },
      { y: 9.95, xs: [-3.55, -1.9, 0.0, 1.9, 3.55] }
    ];
    // モニター左右脇（赤〇）
    const midRows = [
      { y: 7.55, xs: [-4.18, 4.18] }
    ];
    // 下部エリア（モニターの下・一番下行なし・赤〇追加）
    const botRows = [
      { y: 5.05, xs: [-3.2, -1.6, 0.0, 1.6, 3.2] },
      { y: 4.15, xs: [-3.85, -2.4, -0.8, 0.8, 2.4, 3.85] },
      { y: 3.30, xs: [-3.0, -1.25, 1.25, 3.0] }
    ];

    const pinGeo = new THREE.CylinderGeometry(BOARD.pinRadius, BOARD.pinRadius, 0.42, 8);
    pinGeo.rotateX(Math.PI / 2);
    const pinMat = new THREE.MeshStandardMaterial({
      color: '#ffe066',
      emissive: '#7a5800',
      emissiveIntensity: 0.25,
      metalness: 0.72,
      roughness: 0.25
    });

    topRows.concat(midRows, botRows).forEach(function addRow(row) {
      row.xs.forEach(function addPin(px) {
        pins.push({ x: px, y: row.y });
        const mesh = new THREE.Mesh(pinGeo, pinMat);
        mesh.position.set(px, row.y, BOARD.z + 0.16);
        boardGroup.add(mesh);
      });
    });
  }

  /**
   * 背面中央：すごろくチャンススロット小窓（デジタル1〜6）
   */
  function buildSugorokuSlotWindow() {
    const THREE = global.THREE;
    const texObj = makeNearestTex(64, 64, function drawInit(ctx, w, h) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
    });
    slotCanvas = texObj.canvas;
    slotCtx = texObj.ctx;
    slotTex = texObj.tex;

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD.slotHalfW * 2 + 0.24, BOARD.slotHalfH * 2 + 0.24, 0.08),
      new THREE.MeshStandardMaterial({ color: '#f59f00', roughness: 0.35, metalness: 0.35 })
    );
    frame.position.set(BOARD.slotCenterX, BOARD.slotCenterY, BOARD.z - 0.05);
    boardGroup.add(frame);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD.slotHalfW * 2, BOARD.slotHalfH * 2),
      new THREE.MeshBasicMaterial({ map: slotTex })
    );
    screen.position.set(BOARD.slotCenterX, BOARD.slotCenterY, BOARD.z + 0.005);
    boardGroup.add(screen);
  }

  /**
   * 背面最下部：7個のチェッカー（横1列）
   */
  function buildSevenCheckers() {
    const THREE = global.THREE;
    const dividerMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.4, metalness: 0.35 });
    const dividerGeo = new THREE.BoxGeometry(0.12, 0.92, 0.44);

    for (let i = 0; i <= BOARD.chuckerCount; i += 1) {
      const dx = -4.2 + i * CHUCKER_STEP_X;
      const div = new THREE.Mesh(dividerGeo, dividerMat);
      div.position.set(dx, 1.78, BOARD.z + 0.14);
      boardGroup.add(div);
    }

    chuckerPlates.length = 0;
    for (let i = 0; i < BOARD.chuckerCount; i += 1) {
      const cx = CHUCKER_START_X + i * CHUCKER_STEP_X;
      const texObj = makeNearestTex(64, 48, function drawBlank(ctx, w, h) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);
      });
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(CHUCKER_STEP_X - 0.12, 0.80),
        new THREE.MeshBasicMaterial({ map: texObj.tex })
      );
      plate.position.set(cx, 1.78, BOARD.z + 0.02);
      boardGroup.add(plate);
      chuckerPlates.push({
        canvas: texObj.canvas,
        ctx: texObj.ctx,
        tex: texObj.tex,
        flashSec: 0
      });
    }
  }

  /**
   * 7チェッカーから上段プッシャーへメダルを流す下部スロープ（文字を隠さず前に張り出しすぎない寸法）
   */
  function buildBottomSlope() {
    const THREE = global.THREE;
    const slopeGeo = new THREE.BoxGeometry(8.8, 0.14, 0.62);
    const slopeMat = new THREE.MeshStandardMaterial({
      color: '#4c5678',
      roughness: 0.45,
      metalness: 0.15
    });
    const slopeMesh = new THREE.Mesh(slopeGeo, slopeMat);
    slopeMesh.position.set(0, 1.18, BOARD.z + 0.28);
    slopeMesh.rotation.x = 0.30;
    boardGroup.add(slopeMesh);
  }

  /**
   * スロット小窓・7チェッカー表示を RogueState と同期描画
   * @param {number} dt
   */
  function syncVisualsFromRogueState(dt) {
    const RogueMod = MedalPusherTemplate.RogueState;
    if (!RogueMod) {
      return;
    }
    const snap = RogueMod.getSnapshot();

    // 1. 中央すごろくスロット（1〜6）
    const slotKey = snap.sugoroku.phase + '_' + snap.sugoroku.displayFace + '_' + snap.rogue.sugorokuStock;
    if (slotCtx && slotTex && slotKey !== lastSlotKey) {
      lastSlotKey = slotKey;
      const rolling = snap.sugoroku.phase === 'rolling';
      slotCtx.imageSmoothingEnabled = false;
      slotCtx.fillStyle = rolling ? '#311b4d' : '#0f172a';
      slotCtx.fillRect(0, 0, 64, 64);
      slotCtx.strokeStyle = rolling ? '#ff6b6b' : '#ffd43b';
      slotCtx.lineWidth = 4;
      slotCtx.strokeRect(2, 2, 60, 60);

      slotCtx.fillStyle = rolling ? '#fff3bf' : '#7dffb3';
      slotCtx.font = 'bold 42px monospace';
      slotCtx.textAlign = 'center';
      slotCtx.textBaseline = 'middle';
      const faceTxt = snap.sugoroku.phase === 'idle' ? String(snap.sugoroku.diceValue || '?') : String(snap.sugoroku.displayFace);
      slotCtx.fillText(faceTxt, 32, 34);
      slotTex.needsUpdate = true;
    }

    // 2. 下部7チェッカー表示
    let anyFlash = false;
    for (let i = 0; i < chuckerPlates.length; i += 1) {
      if (chuckerPlates[i].flashSec > 0) {
        chuckerPlates[i].flashSec = Math.max(0, chuckerPlates[i].flashSec - dt);
        anyFlash = true;
      }
    }
    const missionTarget = snap.activeMission ? snap.activeMission.targetChucker : -1;
    const layoutKey = snap.mode === 'battle'
      ? snap.battleChuckerLayout.map(function (c) { return c.kind; }).join(',')
      : 'normal';
    const chuckerKey = snap.mode + '_' + layoutKey + '_' + missionTarget + '_' + (anyFlash ? Math.floor(performance.now() / 60) : 0);
    if (chuckerKey === lastChuckerKey) {
      return;
    }
    lastChuckerKey = chuckerKey;

    for (let i = 0; i < chuckerPlates.length; i += 1) {
      const p = chuckerPlates[i];
      if (!p.ctx) continue;
      const ctx = p.ctx;
      const isFlash = p.flashSec > 0;
      const isTarget = i === missionTarget;

      ctx.imageSmoothingEnabled = false;
      if (snap.mode === 'battle') {
        const def = snap.battleChuckerLayout[i];
        ctx.fillStyle = isFlash ? '#ffffff' : def.color;
        ctx.fillRect(0, 0, 64, 48);
        ctx.strokeStyle = isTarget ? '#ffe066' : '#0f172a';
        ctx.lineWidth = isTarget ? 6 : 3;
        ctx.strokeRect(2, 2, 60, 44);
        ctx.fillStyle = isFlash ? '#111111' : def.text;
        ctx.font = def.label.length >= 3 ? 'bold 16px sans-serif' : 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(def.label, 32, 25);
      } else {
        const isChance = snap.normalChanceIndices.indexOf(i) >= 0;
        ctx.fillStyle = isFlash ? '#ffe066' : (isChance ? '#1d4d4f' : '#1b2238');
        ctx.fillRect(0, 0, 64, 48);
        ctx.strokeStyle = isTarget ? '#ff6b6b' : (isChance ? '#7dffb3' : '#4a5878');
        ctx.lineWidth = isTarget ? 6 : 3;
        ctx.strokeRect(2, 2, 60, 44);

        ctx.fillStyle = isFlash ? '#111111' : (isChance ? '#7dffb3' : '#6c7ca0');
        ctx.font = isChance ? 'bold 28px monospace' : 'bold 18px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isChance ? '▽' : '·', 32, isChance ? 26 : 24);
      }
      p.tex.needsUpdate = true;
    }
  }

  /**
   * 左右アーチレーンからメダルを発射する（所持メダル1枚消費）
   * overrideLevel が省略された場合、選択中のメータ段階 (1〜5) で発射する
   * @param {number} side -1 左 / +1 右
   * @param {number} [overrideLevel] 1〜5
   * @returns {boolean}
   */
  function launchPlayerMedal(side, overrideLevel) {
    if (!boardGroup || !StateMod.canInsertMedal()) {
      return false;
    }
    const RogueMod = MedalPusherTemplate.RogueState;
    const betVal = RogueMod && typeof RogueMod.getInsertMedalValue === 'function'
      ? RogueMod.getInsertMedalValue()
      : 1;
    if (!StateMod.addMedals(-betVal)) {
      StateMod.runtime.autoInsertEnabled = false;
      if (callbacks.onMedalShortage) {
        callbacks.onMedalShortage();
      }
      return false;
    }

    const s = side < 0 ? -1 : 1;
    let level;
    if (typeof overrideLevel === 'number' && Number.isFinite(overrideLevel)) {
      level = Math.max(1, Math.min(GAUGE.levels, Math.round(overrideLevel)));
    } else {
      level = s < 0 ? leftPowerLevel : rightPowerLevel;
    }
    if (s < 0) {
      leftPowerFlashSec = 0.14;
    } else {
      rightPowerFlashSec = 0.14;
    }
    updateGaugeVisuals();

    const mesh = new global.THREE.Mesh(sharedCoinGeo, getCoinMatForValue(betVal));
    const start = sampleArchPosition(s, 0);
    mesh.position.set(start.x, start.y, BOARD.z + 0.18);
    boardGroup.add(mesh);

    flyingMedals.push({
      mesh: mesh,
      side: s,
      phase: 'arch',
      t: 0,
      x: start.x,
      y: start.y,
      z: BOARD.z + 0.18,
      vx: 0,
      vy: 0,
      power: level,
      medalValue: betVal,
      chuckerIndex: 3,
      passedMonitor: false
    });

    StateMod.recordMedalInserted(betVal);
    if (callbacks.onMedalInserted) {
      callbacks.onMedalInserted();
    }
    return true;
  }

  /**
   * AUTO一括投入時：左右交互に1〜5段階パワーでパチンコ盤面へ発射する
   * @param {number} count
   */
  function launchAutoBurst(count) {
    const n = Math.max(1, Math.min(10, Math.round(Number(count) || 1)));
    for (let i = 0; i < n; i += 1) {
      const side = autoSideToggle;
      autoSideToggle *= -1;
      const lvl = Math.floor(Math.random() * GAUGE.levels) + 1;
      if (!launchPlayerMedal(side, lvl)) {
        break;
      }
    }
  }

  /**
   * 毎フレーム更新：アーチ上昇・釘跳ね落下・7チェッカー判定・スロープ滑下
   * @param {number} rawDt
   */
  function update(rawDt) {
    if (!boardGroup) {
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, Number(rawDt) || 0.016));

    if (leftPowerFlashSec > 0 || rightPowerFlashSec > 0) {
      leftPowerFlashSec = Math.max(0, leftPowerFlashSec - dt);
      rightPowerFlashSec = Math.max(0, rightPowerFlashSec - dt);
      updateGaugeVisuals();
    }

    syncVisualsFromRogueState(dt);

    for (let i = flyingMedals.length - 1; i >= 0; i -= 1) {
      const m = flyingMedals[i];

      if (m.phase === 'arch') {
        m.t += dt / 0.36;
        const pos = sampleArchPosition(m.side, m.t);
        m.x = pos.x;
        m.y = pos.y;
        m.z = BOARD.z + 0.18;
        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.z += dt * (m.side < 0 ? -9 : 9);

        if (m.t >= 1) {
          m.phase = 'fall';
          // 5段階パワー(1〜5)に応じて左寄り〜中央〜右寄りまで満遍なく届く初速
          const level = Math.max(1, Math.min(GAUGE.levels, m.power));
          m.vx = -m.side * (1.8 + (level - 1) * 1.55) + (Math.random() - 0.5) * 1.0;
          m.vy = 0.4 + Math.random() * 0.8;
        }
        continue;
      }

      if (m.phase === 'fall') {
        m.vy += BOARD.gravity * dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;

        // 左右壁反射（端滞留を防ぐため反発やや強め）
        if (m.x < BOARD.minX) {
          m.x = BOARD.minX;
          m.vx = Math.abs(m.vx) * 0.72;
        } else if (m.x > BOARD.maxX) {
          m.x = BOARD.maxX;
          m.vx = -Math.abs(m.vx) * 0.72;
        }

        // モニター背後シュート演出（モニターに被らないよう奥へ隠す）
        const inMonitor =
          m.y > BOARD.monitorMinY &&
          m.y < BOARD.monitorMaxY &&
          Math.abs(m.x) < BOARD.monitorHalfW;
        m.mesh.visible = !inMonitor;
        if (inMonitor && !m.passedMonitor) {
          m.passedMonitor = true;
        }

        // 釘との円衝突反発（モニター背後中はスキップ、中央ルーレットは埋め込み済みのため当たり判定なし）
        if (!inMonitor) {
          const minDist = BOARD.medalRadius + BOARD.pinRadius;
          for (let pIdx = 0; pIdx < pins.length; pIdx += 1) {
            const pin = pins[pIdx];
            const dx = m.x - pin.x;
            const dy = m.y - pin.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < minDist * minDist && distSq > 0.00001) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              m.x = pin.x + nx * minDist;
              m.y = pin.y + ny * minDist;
              const vn = m.vx * nx + m.vy * ny;
              if (vn < 0) {
                const rest = 0.56;
                m.vx -= (1 + rest) * vn * nx;
                m.vy -= (1 + rest) * vn * ny;
                m.vx += (Math.random() - 0.5) * 1.1;
              }
            }
          }
        }

        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.z -= m.vx * dt * 2.5;

        // 下部7チェッカー到達判定
        if (m.y <= BOARD.chuckerY) {
          const rawIdx = Math.floor((m.x + 4.2) / CHUCKER_STEP_X);
          const idx = Math.max(0, Math.min(6, rawIdx));
          const cx = CHUCKER_START_X + idx * CHUCKER_STEP_X;
          m.phase = 'slope';
          m.t = 0;
          m.x = cx;
          m.y = 1.6;
          m.chuckerIndex = idx;
          m.mesh.visible = true;
          if (chuckerPlates[idx]) {
            chuckerPlates[idx].flashSec = 0.28;
          }
          if (callbacks.onChuckerEntered) {
            callbacks.onChuckerEntered(idx, cx);
          }
        }
        continue;
      }

      if (m.phase === 'slope') {
        m.t += dt / 0.14;
        const frac = Math.min(1, m.t);
        m.mesh.position.set(m.x, 1.56 - frac * 0.24, BOARD.z + 0.16 + frac * 0.48);
        if (m.t >= 1) {
          const cx = m.x;
          const mv = m.medalValue || 1;
          boardGroup.remove(m.mesh);
          flyingMedals.splice(i, 1);
          if (callbacks.onMedalDroppedToPusher) {
            callbacks.onMedalDroppedToPusher(cx, mv);
          }
        }
      }
    }
  }

  function getActiveCount() {
    return flyingMedals.length;
  }

  MedalPusherTemplate.PachinkoBoard = {
    init: init,
    update: update,
    launchPlayerMedal: launchPlayerMedal,
    launchAutoBurst: launchAutoBurst,
    handleGaugeRay: handleGaugeRay,
    getPowerLevel: getPowerLevel,
    getActiveCount: getActiveCount
  };
})(window);
