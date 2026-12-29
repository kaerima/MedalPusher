// @ts-check
/**
 * @file lottery-3d.js
 * @description 汎用3D物理抽選機（クルーン）：同一WebGLシーン内空間分離・カメラ切替・16マス抽選・傾け操作・ストックキュー
 */

(function initLottery3DModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;
  const AudioMod = MedalPusherTemplate.Audio;

  /**
   * @typedef {'idle'|'ready'|'spinning'|'dropping'|'result'} KruunStage
   */

  // 3Dクルーン独立配置座標（プッシャー盤面への映り込みを防ぐ空間分離配置）
  const KRUUN_ORIGIN = Object.freeze({ x: 120.0, y: 18.0, z: 42.0 });

  // クルーン台座寸法（ボール直径1.72に対して穴直径1.2倍=2.064、皿直径12.0）
  const R_BALL = 0.86;
  const R_HOLE = R_BALL * 1.2; // 1.032
  const R_OUTER = 6.0;
  const CONE_DROP = 0.78;
  const SLOPE_ANGLE = Math.atan2(CONE_DROP, R_OUTER - R_HOLE);
  const SHAFT_DEPTH = 6.5;
  const DROP_FLOOR_Y = -(SHAFT_DEPTH - R_BALL); // -5.64
  const DROP_HIDE_Y = -3.8;
  const POST_LOCK_DELAY_SEC = 0.60;
  const RESULT_HOLD_SEC = 1.60;
  const SKIRT_H = 1.05;
  const FAILSAFE_SEC = 60.0;
  const MAX_TILT_DEG = 3.5;
  const MAX_SAFE_R_IN_HOLE = R_HOLE - R_BALL - 0.025; // 0.147

  // DOM要素
  let overlayEl = /** @type {HTMLElement | null} */ (null);
  let titleEl = /** @type {HTMLElement | null} */ (null);
  let badgeEl = /** @type {HTMLElement | null} */ (null);
  let tiltLabelEl = /** @type {HTMLElement | null} */ (null);
  let resultBannerEl = /** @type {HTMLElement | null} */ (null);

  // 3Dオブジェクト
  let kruun3DGroup = /** @type {any} */ (null);
  let wheelGroup = /** @type {any} */ (null);
  let funnelTex = /** @type {any} */ (null);
  let skirtTex = /** @type {any} */ (null);
  let funnelCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let skirtCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let kruunBallMesh = /** @type {any} */ (null);
  let kruunBallQuat = /** @type {any} */ (null);
  let highlightMesh = /** @type {any} */ (null);
  let savedSceneBg = /** @type {any} */ (null);

  // 状態
  /** @type {KruunStage} */
  let stage = 'idle';
  /** @type {string[]} */
  let pockets16 = [];
  let selectedPocketIndex = 0;
  let selectedPocketCode = '';
  let lastResultBannerText = '';

  // クルーン物理状態
  let dishAngle = 0;
  let dishSpinSpeed = 0.56;
  let ballR = R_OUTER - R_BALL - 0.12;
  let ballTheta = Math.PI;
  let ballVr = 0;
  let ballL = 63.0;
  let ballOmega = 2.5;
  let ballPosX = 0;
  let ballPosY = CONE_DROP + R_BALL;
  let ballPosZ = 0;
  let ballVy = 0;
  let prevBallX = 0;
  let prevBallZ = 0;

  // タイマー・ロック状態
  let readyTimerSec = 0;
  let elapsedSec = 0;
  let dropAnimSec = 0;
  let dropBottomHoldSec = 0;
  let dropWheelLocked = false;
  let dropPostLockSec = 0;
  let failsafeCountedThisSpin = false;
  let resultHoldSec = 0;

  /** @type {null | { kind: string, amount: number }} */
  let pendingJpPayout = null;

  // 傾け入力（最大 ±3.5°）
  let tiltX = 0;
  let tiltY = 0;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  /** @type {Record<string, boolean>} */
  const pressedKeys = {};

  /** @type {(() => void) | null} */
  let pendingRespawnCb = null;
  /** @type {Array<(() => void) | null>} */
  let stockedKruunQueue = [];

  /** @type {{
   *   onWinMedals?: (amount: number, label: string) => void,
   *   onStartJpPayout?: (kind: string, amount: number, onCompleteCb?: (() => void) | null) => void,
   *   onKruunStocked?: (queueCount: number) => void,
   *   onHudDirty?: () => void
   * }} */
  let callbacks = {};

  /**
   * クルーンモジュールのDOM参照と傾け操作イベントを初期化する
   * @param {typeof callbacks} eventCallbacks
   */
  function init(eventCallbacks) {
    callbacks = eventCallbacks || {};
    overlayEl = document.getElementById('kruun-overlay');
    titleEl = document.getElementById('kruun-title');
    badgeEl = document.getElementById('kruun-badge');
    tiltLabelEl = document.getElementById('kruun-tilt-label');
    resultBannerEl = document.getElementById('kruun-result-banner');

    bindTiltControls();
  }

  function bindTiltControls() {
    if (overlayEl) {
      overlayEl.addEventListener('pointerdown', function onDown(ev) {
        if (stage !== 'spinning') {
          return;
        }
        isDragging = true;
        dragStartX = ev.clientX;
        dragStartY = ev.clientY;
        if (typeof StateMod.recordStat === 'function') {
          StateMod.recordStat('kruunTiltActions', 1);
        }
        if (typeof overlayEl.setPointerCapture === 'function') {
          try {
            overlayEl.setPointerCapture(ev.pointerId);
          } catch (_err) {
            // 無視
          }
        }
      });

      overlayEl.addEventListener('pointermove', function onMove(ev) {
        if (!isDragging || stage !== 'spinning') {
          return;
        }
        const dx = (ev.clientX - dragStartX) / 475;
        const dy = (ev.clientY - dragStartY) / 475;
        tiltX = Math.max(-1, Math.min(1, dx));
        tiltY = Math.max(-1, Math.min(1, dy));
        updateTiltLabel();
      });

      const endDrag = function onUp() {
        isDragging = false;
      };
      overlayEl.addEventListener('pointerup', endDrag);
      overlayEl.addEventListener('pointercancel', endDrag);
    }

    global.addEventListener('keydown', function onKeyDown(ev) {
      const wasDown = Boolean(pressedKeys[ev.key]);
      pressedKeys[ev.key] = true;
      if (
        !wasDown &&
        stage === 'spinning' &&
        (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown' ||
          ev.key === 'a' || ev.key === 'A' || ev.key === 'd' || ev.key === 'D' || ev.key === 'w' || ev.key === 'W' || ev.key === 's' || ev.key === 'S')
      ) {
        if (typeof StateMod.recordStat === 'function') {
          StateMod.recordStat('kruunTiltActions', 1);
        }
      }
    });
    global.addEventListener('keyup', function onKeyUp(ev) {
      pressedKeys[ev.key] = false;
    });
  }

  function updateTiltLabel() {
    if (!tiltLabelEl) {
      return;
    }
    const degX = (tiltX * MAX_TILT_DEG).toFixed(1);
    const degY = (tiltY * MAX_TILT_DEG).toFixed(1);
    tiltLabelEl.textContent = '傾け X:' + degX + '° / Y:' + degY + '°（ドラッグ／矢印・WASD）';
  }

  function makeSafeQuat() {
    if (global.CANNON && global.CANNON.Quaternion) {
      const q = new global.CANNON.Quaternion();
      if (typeof q.set === 'function') {
        q.set(0, 0, 0, 1);
      }
      return q;
    }
    return {
      x: 0,
      y: 0,
      z: 0,
      w: 1,
      set: function () {},
      setFromAxisAngle: function () {},
      mult: function () { return this; },
      normalize: function () {}
    };
  }

  /**
   * 16マス配当配列を取得する
   * @returns {string[]}
   */
  function buildKruun16Pockets() {
    return ConfigMod.LOTTERY_16_TABLE.slice();
  }

  /**
   * ポケットコードから表示用ラベルを生成する
   * @param {string} code
   * @returns {string}
   */
  function formatPocketLabel(code) {
    if (code === 'JACKPOT') {
      return 'JACK\nPOT';
    }
    if (code.indexOf('WIN_') === 0) {
      return code.slice(4) + '\nWIN';
    }
    const def = ConfigMod.getLotteryPocketDef(code);
    return def ? def.label : code;
  }

  /**
   * ポケットコードから描画用パレットを取得する
   * @param {string} code
   */
  function getPocketStyle(code) {
    if (code === 'JACKPOT') {
      return { topBg: '#ffd6f5', bg: '#ff85d8', deepBg: '#8c1d73', fg: '#40073a' };
    }
    if (code === 'WIN_200') {
      return { topBg: '#ffd6e2', bg: '#ff9ebb', deepBg: '#a8325a', fg: '#4d0e26' };
    }
    if (code === 'WIN_100') {
      return { topBg: '#fff5c2', bg: '#ffd966', deepBg: '#a67408', fg: '#472f00' };
    }
    if (code === 'WIN_50') {
      return { topBg: '#d9fae5', bg: '#8ee6b3', deepBg: '#247a4b', fg: '#0c3b21' };
    }
    return { topBg: '#d9f2ff', bg: '#8fd3ff', deepBg: '#21689e', fg: '#0d3454' };
  }

  /**
   * 3Dクルーン抽選機を構築する（初回のみ）
   */
  function ensureKruun3DBuilt() {
    if (kruun3DGroup) {
      return true;
    }
    const THREE = global.THREE;
    const PhysMod = MedalPusherTemplate.PhysicsPusher;
    if (!THREE || !PhysMod || typeof PhysMod.getThreeContext !== 'function') {
      return false;
    }
    const ctx3 = PhysMod.getThreeContext();
    if (!ctx3 || !ctx3.scene) {
      return false;
    }

    kruun3DGroup = new THREE.Group();
    kruun3DGroup.position.set(KRUUN_ORIGIN.x, KRUUN_ORIGIN.y, KRUUN_ORIGIN.z);
    kruun3DGroup.visible = false;

    wheelGroup = new THREE.Group();
    kruun3DGroup.add(wheelGroup);

    funnelCanvas = document.createElement('canvas');
    funnelCanvas.width = 2048;
    funnelCanvas.height = 512;
    funnelTex = new THREE.CanvasTexture(funnelCanvas);
    if (THREE.LinearFilter) {
      funnelTex.minFilter = THREE.LinearFilter;
      funnelTex.magFilter = THREE.LinearFilter;
    }

    skirtCanvas = document.createElement('canvas');
    skirtCanvas.width = 4096;
    skirtCanvas.height = 256;
    skirtTex = new THREE.CanvasTexture(skirtCanvas);
    if (THREE.LinearFilter) {
      skirtTex.minFilter = THREE.LinearFilter;
      skirtTex.magFilter = THREE.LinearFilter;
    }

    const doubleSide = THREE.DoubleSide !== undefined ? THREE.DoubleSide : 2;
    const backSide = THREE.BackSide !== undefined ? THREE.BackSide : 1;

    const funnelMat = new THREE.MeshStandardMaterial({
      map: funnelTex,
      roughness: 0.36,
      metalness: 0.16,
      side: doubleSide
    });
    const funnelMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(R_OUTER, R_HOLE, CONE_DROP, 96, 1, true),
      funnelMat
    );
    funnelMesh.position.set(0, CONE_DROP * 0.5, 0);
    wheelGroup.add(funnelMesh);

    const skirtMat = new THREE.MeshStandardMaterial({
      map: skirtTex,
      emissive: '#ffffff',
      emissiveMap: skirtTex,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.12,
      side: doubleSide
    });
    const skirtMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(R_OUTER + 0.16, R_OUTER + 1.65, SKIRT_H, 96, 1, true),
      skirtMat
    );
    skirtMesh.position.set(0, CONE_DROP - 0.48, 0);
    wheelGroup.add(skirtMesh);

    const pinMat = new THREE.MeshStandardMaterial({ color: '#f0f4ff', metalness: 0.85, roughness: 0.14 });
    const pinGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12);
    for (let i = 0; i < 16; i += 1) {
      const phi = (i / 16) * Math.PI * 2;
      const pin = new THREE.Mesh(pinGeo, pinMat);
      pin.position.set(Math.sin(phi) * (R_OUTER - 0.16), CONE_DROP + 0.08, Math.cos(phi) * (R_OUTER - 0.16));
      wheelGroup.add(pin);
    }

    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#dce4f5',
      emissive: '#30294a',
      emissiveIntensity: 0.12,
      metalness: 0.82,
      roughness: 0.18
    });
    if (THREE.TorusGeometry) {
      const outerRim = new THREE.Mesh(new THREE.TorusGeometry(R_OUTER + 0.16, 0.22, 16, 72), chromeMat);
      outerRim.rotation.x = Math.PI / 2;
      outerRim.position.set(0, CONE_DROP + 0.05, 0);
      kruun3DGroup.add(outerRim);

      const holeRim = new THREE.Mesh(new THREE.TorusGeometry(R_HOLE + 0.03, 0.08, 14, 64), chromeMat);
      holeRim.rotation.x = Math.PI / 2;
      holeRim.position.set(0, 0.0, 0);
      kruun3DGroup.add(holeRim);
    }

    const shaftMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(R_HOLE, R_HOLE * 0.9, SHAFT_DEPTH, 48, 1, true),
      new THREE.MeshStandardMaterial({ color: '#181126', roughness: 0.72, metalness: 0.1, side: backSide })
    );
    shaftMesh.position.set(0, -SHAFT_DEPTH * 0.5, 0);
    kruun3DGroup.add(shaftMesh);

    const shaftOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(R_HOLE + 0.09, R_HOLE + 0.02, SHAFT_DEPTH, 48, 1, true),
      new THREE.MeshStandardMaterial({ color: '#2c233f', roughness: 0.45, metalness: 0.4 })
    );
    shaftOuter.position.set(0, -SHAFT_DEPTH * 0.5, 0);
    kruun3DGroup.add(shaftOuter);

    const shaftBottom = new THREE.Mesh(
      new THREE.CylinderGeometry(R_HOLE * 0.9, R_HOLE * 0.9, 0.15, 32),
      new THREE.MeshBasicMaterial({ color: '#05030a' })
    );
    shaftBottom.position.set(0, -SHAFT_DEPTH, 0);
    kruun3DGroup.add(shaftBottom);

    // 手前矢印（結果判定インジケータ）
    const arrowMat = new THREE.MeshStandardMaterial({
      color: '#ff428c',
      emissive: '#ff1f75',
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.3
    });
    const arrowGeo = THREE.ConeGeometry
      ? new THREE.ConeGeometry(0.42, 0.9, 4)
      : new THREE.CylinderGeometry(0.02, 0.42, 0.9, 4);
    const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    arrowMesh.rotation.x = -Math.PI * 0.5;
    arrowMesh.position.set(0, CONE_DROP - 0.52, R_OUTER + 1.88);
    kruun3DGroup.add(arrowMesh);

    highlightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.0),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, side: doubleSide })
    );
    highlightMesh.rotation.x = -Math.PI * 0.5;
    highlightMesh.position.set(0, CONE_DROP + 0.05, R_OUTER - 0.6);
    highlightMesh.visible = false;
    kruun3DGroup.add(highlightMesh);

    if (THREE.PointLight) {
      const k = new THREE.PointLight('#fff8eb', 0.95, 32);
      k.position.set(5.5, 10.5, 7.5);
      kruun3DGroup.add(k);
      const f = new THREE.PointLight('#b8d9ff', 0.72, 30);
      f.position.set(-6.0, 8.0, -4.5);
      kruun3DGroup.add(f);
      const r = new THREE.PointLight('#ffd1ec', 0.55, 26);
      r.position.set(0, 5.0, 9.0);
      kruun3DGroup.add(r);
    }

    kruunBallMesh = typeof PhysMod.createTestBallMesh === 'function'
      ? PhysMod.createTestBallMesh(R_BALL)
      : new THREE.Mesh(
          new THREE.SphereGeometry(R_BALL, 24, 18),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.1 })
        );
    kruunBallMesh.visible = false;
    kruun3DGroup.add(kruunBallMesh);
    kruunBallQuat = makeSafeQuat();

    ctx3.scene.add(kruun3DGroup);
    return true;
  }

  function redrawKruunTextures() {
    if (!funnelCanvas || !skirtCanvas || !funnelTex || !skirtTex) {
      return;
    }
    const fCtx = funnelCanvas.getContext('2d');
    if (fCtx) {
      const W = funnelCanvas.width;
      const H = funnelCanvas.height;
      const segW = W / 16;
      fCtx.clearRect(0, 0, W, H);
      for (let i = 0; i < 16; i += 1) {
        const x0 = i * segW;
        const style = getPocketStyle(pockets16[i]);
        const grad = fCtx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0.0, style.topBg);
        grad.addColorStop(0.55, style.bg);
        grad.addColorStop(1.0, style.deepBg);
        fCtx.fillStyle = grad;
        fCtx.fillRect(x0, 0, segW, H);
        fCtx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        fCtx.fillRect(x0 - 2, 0, 4, H);
        fCtx.fillStyle = 'rgba(24, 16, 40, 0.25)';
        fCtx.fillRect(x0 + 2, 0, 3, H);
      }
      fCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      fCtx.lineWidth = 3;
      [0.2, 0.5, 0.78].forEach(function drawLine(frac) {
        fCtx.beginPath();
        fCtx.moveTo(0, H * frac);
        fCtx.lineTo(W, H * frac);
        fCtx.stroke();
      });
      const holeShade = fCtx.createLinearGradient(0, H * 0.72, 0, H);
      holeShade.addColorStop(0, 'rgba(18, 10, 32, 0)');
      holeShade.addColorStop(1, 'rgba(12, 6, 22, 0.65)');
      fCtx.fillStyle = holeShade;
      fCtx.fillRect(0, H * 0.72, W, H * 0.28);
      funnelTex.needsUpdate = true;
    }

    const sCtx = skirtCanvas.getContext('2d');
    if (sCtx) {
      const W = skirtCanvas.width;
      const H = skirtCanvas.height;
      const segW = W / 16;
      sCtx.clearRect(0, 0, W, H);
      for (let i = 0; i < 16; i += 1) {
        const x0 = i * segW;
        const style = getPocketStyle(pockets16[i]);
        const grad = sCtx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0.0, style.topBg);
        grad.addColorStop(0.65, style.bg);
        grad.addColorStop(1.0, style.deepBg);
        sCtx.fillStyle = grad;
        sCtx.fillRect(x0, 0, segW, H);
        sCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        sCtx.lineWidth = 8;
        sCtx.strokeRect(x0 + 4, 8, segW - 8, H - 16);

        const lines = formatPocketLabel(pockets16[i]).split('\n');
        const baseFontSize = lines.length >= 2 ? 74 : 92;
        const lineGap = lines.length >= 2 ? 84 : 0;
        const maxLocalW = (segW - 22) / 0.38;
        sCtx.save();
        sCtx.translate(x0 + segW * 0.5, H * 0.5);
        sCtx.scale(0.38, 1.0);
        sCtx.textAlign = 'center';
        sCtx.textBaseline = 'middle';
        sCtx.lineJoin = 'round';
        lines.forEach(function drawSkirtLine(ln, li) {
          const ly = (li - (lines.length - 1) * 0.5) * lineGap;
          let fSize = baseFontSize;
          sCtx.font = '900 ' + fSize + 'px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
          if (typeof sCtx.measureText === 'function') {
            while (fSize > 42 && sCtx.measureText(ln).width > maxLocalW) {
              fSize -= 4;
              sCtx.font = '900 ' + fSize + 'px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
            }
          }
          sCtx.lineWidth = 14;
          sCtx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
          sCtx.strokeText(ln, 0, ly);
          sCtx.fillStyle = style.fg;
          sCtx.fillText(ln, 0, ly);
        });
        sCtx.restore();
      }
      skirtTex.needsUpdate = true;
    }
  }

  function updateKruunCamera() {
    const PhysMod = MedalPusherTemplate.PhysicsPusher;
    if (!PhysMod || typeof PhysMod.getThreeContext !== 'function') {
      return;
    }
    const ctx3 = PhysMod.getThreeContext();
    if (!ctx3 || !ctx3.camera) {
      return;
    }
    const cam = ctx3.camera;
    const aspect = cam.aspect || 1.33;
    const narrowScale = aspect < 0.88
      ? Math.max(1.0, Math.min(1.42, 0.34 + 0.52 / Math.max(0.42, aspect)))
      : 1.0;

    cam.position.set(
      KRUUN_ORIGIN.x,
      KRUUN_ORIGIN.y + 11.4 * narrowScale,
      KRUUN_ORIGIN.z + 13.8 * narrowScale
    );
    cam.lookAt(KRUUN_ORIGIN.x, KRUUN_ORIGIN.y - 0.45, KRUUN_ORIGIN.z + 0.65);
  }

  function enterBackdrop(hexColor) {
    const PhysMod = MedalPusherTemplate.PhysicsPusher;
    if (!PhysMod || typeof PhysMod.getThreeContext !== 'function') {
      return;
    }
    const ctx3 = PhysMod.getThreeContext();
    if (ctx3 && ctx3.scene && global.THREE) {
      if (!savedSceneBg) {
        savedSceneBg = ctx3.scene.background;
      }
      ctx3.scene.background = new global.THREE.Color(hexColor);
    }
  }

  function restorePusherBackdropAndCamera() {
    const PhysMod = MedalPusherTemplate.PhysicsPusher;
    if (!PhysMod) {
      return;
    }
    if (typeof PhysMod.getThreeContext === 'function') {
      const ctx3 = PhysMod.getThreeContext();
      if (ctx3 && ctx3.scene && savedSceneBg) {
        ctx3.scene.background = savedSceneBg;
        savedSceneBg = null;
      }
    }
    if (typeof PhysMod.applyCameraPreset === 'function') {
      PhysMod.applyCameraPreset(StateMod.getData().settings.cameraPreset);
    }
  }

  function surfYAtRadius(r) {
    if (r <= R_HOLE) {
      return 0;
    }
    return ((Math.min(R_OUTER, r) - R_HOLE) / (R_OUTER - R_HOLE)) * CONE_DROP;
  }

  function getPocketIndexAtArrow() {
    const segAngle = (Math.PI * 2) / 16;
    const phiLocal = (((-dishAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(phiLocal / segAngle) % 16;
  }

  function integrateBallRollQuat(targetQuat, dx, dz) {
    if (!targetQuat || !global.CANNON) {
      return targetQuat;
    }
    const dist = Math.hypot(dx, dz);
    if (dist < 0.0001) {
      return targetQuat;
    }
    const rollAngle = dist / R_BALL;
    const deltaQ = new global.CANNON.Quaternion();
    if (typeof deltaQ.setFromAxisAngle === 'function' && typeof targetQuat.mult === 'function') {
      deltaQ.setFromAxisAngle(new global.CANNON.Vec3(dz / dist, 0, -dx / dist), rollAngle);
      const next = deltaQ.mult(targetQuat);
      if (typeof next.normalize === 'function') {
        next.normalize();
      }
      return next;
    }
    return targetQuat;
  }

  /**
   * 盤面からボールが落下した際にクルーンを開始する
   * （スロットリーチ演出中・クルーン稼働中はストックキューへ積み、終了後に順次消化）
   * @param {(() => void) | null} [onCompleteRespawn]
   */
  function handleBallDroppedFromPusher(onCompleteRespawn) {
    const SlotMod = MedalPusherTemplate.Slot;
    const reachBusy = Boolean(
      SlotMod &&
      typeof SlotMod.isReachPresentationActive === 'function' &&
      SlotMod.isReachPresentationActive()
    );
    if (reachBusy || stage !== 'idle' || StateMod.runtime.phase !== 'pusher') {
      stockedKruunQueue.push(onCompleteRespawn || null);
      if (callbacks.onKruunStocked) {
        callbacks.onKruunStocked(stockedKruunQueue.length);
      }
      if (callbacks.onHudDirty) {
        callbacks.onHudDirty();
      }
      return { stocked: true, queueLength: stockedKruunQueue.length };
    }
    startKruun(onCompleteRespawn);
    return { stocked: false, queueLength: 0 };
  }

  /**
   * 汎用3Dクルーン抽選を開始する
   * @param {(() => void) | null} [onCompleteRespawn]
   */
  function startKruun(onCompleteRespawn) {
    const data = StateMod.getData();
    data.stats.kruunCount += 1;
    StateMod.saveToStorage();

    pockets16 = buildKruun16Pockets();
    if (onCompleteRespawn !== undefined) {
      pendingRespawnCb = onCompleteRespawn;
    }

    StateMod.runtime.phase = 'kruun';

    ensureKruun3DBuilt();
    redrawKruunTextures();

    dishAngle = Math.random() * Math.PI * 2;
    dishSpinSpeed = 0.56;
    ballR = R_OUTER - R_BALL - 0.12;
    ballTheta = Math.PI + (Math.random() - 0.5) * 0.25;
    ballVr = 0.0;
    ballL = 63.0 + (Math.random() - 0.5) * 3.0;
    ballOmega = ballL / (ballR * ballR);
    ballVy = 0;
    lastResultBannerText = '';
    readyTimerSec = 0;
    elapsedSec = 0;
    dropAnimSec = 0;
    dropBottomHoldSec = 0;
    dropWheelLocked = false;
    dropPostLockSec = 0;
    failsafeCountedThisSpin = false;
    resultHoldSec = 0;
    pendingJpPayout = null;
    tiltX = 0;
    tiltY = 0;
    isDragging = false;
    stage = 'ready';

    ballPosX = Math.sin(ballTheta) * ballR;
    ballPosZ = Math.cos(ballTheta) * ballR;
    ballPosY = surfYAtRadius(ballR) + R_BALL / Math.cos(SLOPE_ANGLE);
    prevBallX = ballPosX;
    prevBallZ = ballPosZ;

    if (kruun3DGroup) {
      kruun3DGroup.visible = true;
      kruun3DGroup.rotation.set(0, 0, 0);
    }
    if (wheelGroup) {
      wheelGroup.rotation.y = dishAngle;
    }
    if (highlightMesh) {
      highlightMesh.visible = false;
    }
    if (kruunBallMesh) {
      kruunBallMesh.visible = false;
    }

    enterBackdrop('#231b35');
    updateKruunCamera();

    if (titleEl) {
      titleEl.textContent = '🌀 3Dクルーン抽選';
    }
    if (badgeEl) {
      badgeEl.textContent = '16ポケット';
    }
    if (resultBannerEl) {
      resultBannerEl.textContent = 'スタート！';
      resultBannerEl.classList.remove('is-hidden');
    }
    if (overlayEl) {
      overlayEl.classList.remove('is-hidden');
    }
    updateTiltLabel();

    if (callbacks.onHudDirty) {
      callbacks.onHudDirty();
    }
  }

  /**
   * 穴落下チェッカー音（kruun_chucker）の瞬間にクルーン皿を停止し、手前矢印位置の当選マスを確定する
   */
  function lockKruunWheelAndPocket() {
    dropWheelLocked = true;
    dropPostLockSec = 0;
    AudioMod.playSe('kruun_chucker');

    const forcedIdx = StateMod.runtime.forcedKruunPocketIndex;
    if (forcedIdx !== null && forcedIdx >= 0 && forcedIdx < 16) {
      selectedPocketIndex = forcedIdx;
      const segAngle = (Math.PI * 2) / 16;
      dishAngle = -(forcedIdx + 0.5) * segAngle;
      if (wheelGroup) {
        wheelGroup.rotation.y = dishAngle;
      }
    } else {
      selectedPocketIndex = getPocketIndexAtArrow();
    }
    selectedPocketCode = pockets16[selectedPocketIndex] || pockets16[0];
    if (highlightMesh) {
      highlightMesh.visible = true;
    }
  }

  /**
   * 確定ポケットに応じた汎用配当を解決する
   */
  function resolveKruunOutcome() {
    const code = selectedPocketCode;
    const def = ConfigMod.getLotteryPocketDef(code);
    let bannerText = def.label;

    if (highlightMesh) {
      highlightMesh.visible = true;
    }

    if (def.isJackpot) {
      const jpAmount = StateMod.claimJackpotPool();
      pendingJpPayout = { kind: 'jackpot', amount: jpAmount };
      AudioMod.playSe('jp');
      bannerText = '★ JACKPOT!! ' + jpAmount + ' WIN ★';
    } else {
      const amount = Math.max(0, Number(def.amount) || 0);
      if (amount > 0) {
        if (typeof StateMod.recordStatMax === 'function') {
          StateMod.recordStatMax('maxSingleWin', amount);
        }
        if (callbacks.onWinMedals) {
          callbacks.onWinMedals(amount, 'クルーン ' + def.label);
        }
      }
      AudioMod.playSe('lottery_win');
      bannerText = def.label + ' 獲得！';
    }

    lastResultBannerText = bannerText;
    if (resultBannerEl) {
      resultBannerEl.textContent = bannerText;
      resultBannerEl.classList.remove('is-hidden');
    }
    if (callbacks.onHudDirty) {
      callbacks.onHudDirty();
    }
  }

  /**
   * クルーン抽選終了後にプッシャー盤面へ復帰して払い出し＆ボール再排出を行う
   */
  function finishLotteryFlow() {
    stage = 'idle';
    if (kruun3DGroup) kruun3DGroup.visible = false;
    if (kruunBallMesh) kruunBallMesh.visible = false;
    if (highlightMesh) highlightMesh.visible = false;
    if (overlayEl) overlayEl.classList.add('is-hidden');
    if (resultBannerEl) resultBannerEl.classList.add('is-hidden');

    StateMod.runtime.phase = 'pusher';
    StateMod.runtime.forcedKruunPocketIndex = null;
    restorePusherBackdropAndCamera();

    const cb = pendingRespawnCb;
    pendingRespawnCb = null;
    if (pendingJpPayout) {
      const jpTask = pendingJpPayout;
      pendingJpPayout = null;
      if (callbacks.onStartJpPayout) {
        callbacks.onStartJpPayout(jpTask.kind, jpTask.amount, cb);
      } else if (cb) {
        cb();
      }
    } else if (cb) {
      cb();
    }
    if (callbacks.onHudDirty) {
      callbacks.onHudDirty();
    }
  }

  function abortAndHide() {
    stage = 'idle';
    pendingRespawnCb = null;
    stockedKruunQueue = [];
    pendingJpPayout = null;
    isDragging = false;
    tiltX = 0;
    tiltY = 0;
    if (kruun3DGroup) kruun3DGroup.visible = false;
    if (kruunBallMesh) kruunBallMesh.visible = false;
    if (highlightMesh) highlightMesh.visible = false;
    if (overlayEl) overlayEl.classList.add('is-hidden');
    if (resultBannerEl) resultBannerEl.classList.add('is-hidden');
    StateMod.runtime.phase = 'pusher';
    restorePusherBackdropAndCamera();
  }

  function applyKeyboardTilt(dt) {
    if (isDragging) {
      return;
    }
    let targetX = 0;
    let targetY = 0;
    if (pressedKeys.ArrowLeft || pressedKeys.a || pressedKeys.A) targetX -= 1;
    if (pressedKeys.ArrowRight || pressedKeys.d || pressedKeys.D) targetX += 1;
    if (pressedKeys.ArrowUp || pressedKeys.w || pressedKeys.W) targetY -= 1;
    if (pressedKeys.ArrowDown || pressedKeys.s || pressedKeys.S) targetY += 1;
    const lerp = Math.min(1, dt * 1.8);
    tiltX += (targetX - tiltX) * lerp;
    tiltY += (targetY - tiltY) * lerp;
    if (Math.abs(targetX) > 0 || Math.abs(targetY) > 0 || Math.abs(tiltX) > 0.01 || Math.abs(tiltY) > 0.01) {
      updateTiltLabel();
    }
  }

  function sync3DBallTransform() {
    if (!kruunBallMesh) {
      return;
    }
    kruunBallQuat = integrateBallRollQuat(kruunBallQuat, ballPosX - prevBallX, ballPosZ - prevBallZ);
    prevBallX = ballPosX;
    prevBallZ = ballPosZ;

    kruunBallMesh.position.set(ballPosX, ballPosY, ballPosZ);
    if (kruunBallQuat && kruunBallMesh.quaternion && typeof kruunBallMesh.quaternion.set === 'function') {
      kruunBallMesh.quaternion.set(kruunBallQuat.x, kruunBallQuat.y, kruunBallQuat.z, kruunBallQuat.w);
    }
  }

  function update(rawDt) {
    if (stage === 'idle') {
      if (
        stockedKruunQueue.length > 0 &&
        StateMod.runtime.phase === 'pusher' &&
        !StateMod.runtime.pusherPaused
      ) {
        const SlotMod = MedalPusherTemplate.Slot;
        const reachBusy = Boolean(
          SlotMod &&
          typeof SlotMod.isReachPresentationActive === 'function' &&
          SlotMod.isReachPresentationActive()
        );
        if (!reachBusy) {
          const nextCb = stockedKruunQueue.shift() || null;
          startKruun(nextCb);
        }
      }
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    updateKruunCamera();

    if (stage === 'ready') {
      readyTimerSec += dt;
      dishAngle = (dishAngle + dishSpinSpeed * dt) % (Math.PI * 2);
      if (wheelGroup) wheelGroup.rotation.y = dishAngle;
      if (readyTimerSec >= 1.1) {
        stage = 'spinning';
        if (resultBannerEl) {
          resultBannerEl.classList.add('is-hidden');
          resultBannerEl.textContent = '';
        }
        if (kruunBallMesh) kruunBallMesh.visible = true;
        sync3DBallTransform();
      }
      return;
    }

    if (stage === 'spinning') {
      elapsedSec += dt;
      applyKeyboardTilt(dt);

      if (kruun3DGroup) {
        kruun3DGroup.rotation.z = -tiltX * (MAX_TILT_DEG * Math.PI / 180);
        kruun3DGroup.rotation.x = tiltY * (MAX_TILT_DEG * Math.PI / 180);
      }

      dishAngle = (dishAngle + dishSpinSpeed * dt) % (Math.PI * 2);
      if (wheelGroup) wheelGroup.rotation.y = dishAngle;

      const dirX = Math.sin(ballTheta);
      const dirZ = Math.cos(ballTheta);
      const tiltRadial = (tiltX * dirX + tiltY * dirZ) * 4.5;
      const safeR = Math.max(0.7, ballR);
      const steepFactor = ballR < 2.4 ? 1.0 + (2.4 - ballR) * 0.85 : 1.0;
      const coneGravity = -31.0 * steepFactor;
      const centrifugal = (ballL * ballL) / (safeR * safeR * safeR);
      const failsafePull = elapsedSec > FAILSAFE_SEC ? -18.0 : 0;
      if (failsafePull < 0 && !failsafeCountedThisSpin) {
        failsafeCountedThisSpin = true;
        if (typeof StateMod.recordStat === 'function') {
          StateMod.recordStat('failsafeTriggered', 1);
        }
      }

      ballVr += (coneGravity + centrifugal + tiltRadial + failsafePull) * dt;
      ballVr *= Math.pow(0.18, dt);
      ballR += ballVr * dt;

      const tiltTangential = (tiltX * Math.cos(ballTheta) - tiltY * Math.sin(ballTheta)) * 1.4;
      ballL = Math.max(0, ballL + tiltTangential * dt);
      const lDecay = ballR < 2.2 ? 0.942 : 0.892;
      ballL *= Math.pow(lDecay, dt);
      ballOmega = Math.min(9.2, ballL / (safeR * safeR));
      ballTheta += ballOmega * dt;

      const maxOuterR = R_OUTER - R_BALL - 0.08;
      if (ballR > maxOuterR) {
        ballR = maxOuterR;
        ballVr = Math.min(0, -ballVr * 0.25);
      }

      ballPosX = Math.sin(ballTheta) * ballR;
      ballPosZ = Math.cos(ballTheta) * ballR;
      ballPosY = surfYAtRadius(ballR) + R_BALL / Math.cos(SLOPE_ANGLE);

      if (ballR < R_HOLE) {
        stage = 'dropping';
        dropAnimSec = 0;
        dropBottomHoldSec = 0;
        dropWheelLocked = false;
        dropPostLockSec = 0;
        ballVy = 0;
      }

      sync3DBallTransform();
      return;
    }

    if (stage === 'dropping') {
      dropAnimSec += dt;
      if (!dropWheelLocked) {
        dishAngle = (dishAngle + dishSpinSpeed * dt) % (Math.PI * 2);
        if (wheelGroup) wheelGroup.rotation.y = dishAngle;
      } else {
        dropPostLockSec += dt;
      }

      if (ballR > MAX_SAFE_R_IN_HOLE) {
        const rimPull = 1.25 + (R_HOLE - ballR) * 2.1;
        ballR = Math.max(MAX_SAFE_R_IN_HOLE, ballR - rimPull * dt);
        const edgeDist = Math.max(0, R_HOLE - ballR);
        ballPosY = Math.sqrt(Math.max(0, R_BALL * R_BALL - edgeDist * edgeDist));
        ballTheta += ballOmega * dt * 0.78;
      } else if (ballPosY > DROP_FLOOR_Y) {
        ballVy -= 22.0 * dt;
        ballPosY = Math.max(DROP_FLOOR_Y, ballPosY + ballVy * dt);
        ballR = Math.max(0, ballR - 0.5 * dt);
        if (!dropWheelLocked && (ballPosY <= -2.6 || dropAnimSec >= 4.0)) {
          lockKruunWheelAndPocket();
        }
        if (ballPosY <= DROP_HIDE_Y && kruunBallMesh) {
          kruunBallMesh.visible = false;
        }
      } else {
        if (kruunBallMesh) kruunBallMesh.visible = false;
        if (!dropWheelLocked) {
          lockKruunWheelAndPocket();
        }
        dropBottomHoldSec += dt;
      }

      ballPosX = Math.sin(ballTheta) * ballR;
      ballPosZ = Math.cos(ballTheta) * ballR;
      sync3DBallTransform();

      if ((dropWheelLocked && dropPostLockSec >= POST_LOCK_DELAY_SEC) || dropAnimSec >= 5.0) {
        if (!dropWheelLocked) {
          lockKruunWheelAndPocket();
        }
        stage = 'result';
        resultHoldSec = 0;
        if (kruunBallMesh) kruunBallMesh.visible = false;
        resolveKruunOutcome();
      }
      return;
    }

    if (stage === 'result') {
      resultHoldSec += dt;
      if (resultHoldSec >= RESULT_HOLD_SEC) {
        finishLotteryFlow();
      }
    }
  }

  function getDebugSnapshot() {
    return {
      stage: stage,
      pocketCount: pockets16.length,
      pockets: pockets16.slice(),
      selectedPocketIndex: selectedPocketIndex,
      selectedPocketCode: selectedPocketCode,
      ballR: ballR,
      ballY: ballPosY,
      holeRadius: R_HOLE,
      outerRadius: R_OUTER,
      maxSafeRInHole: MAX_SAFE_R_IN_HOLE,
      dropFloorY: DROP_FLOOR_Y,
      dropBottomHoldSec: dropBottomHoldSec,
      dropWheelLocked: dropWheelLocked,
      dropPostLockSec: dropPostLockSec,
      stockedKruunCount: stockedKruunQueue.length,
      kruunVisible: Boolean(kruun3DGroup && kruun3DGroup.visible),
      lastResultBannerText: lastResultBannerText,
      tiltX: tiltX,
      tiltY: tiltY,
      spinElapsedSec: elapsedSec,
      ballOmega: ballOmega,
      dishAngle: dishAngle,
      failsafeSec: FAILSAFE_SEC
    };
  }

  MedalPusherTemplate.Lottery3D = {
    init: init,
    buildKruun16Pockets: buildKruun16Pockets,
    formatPocketLabel: formatPocketLabel,
    getPocketStyle: getPocketStyle,
    handleBallDroppedFromPusher: handleBallDroppedFromPusher,
    startKruun: startKruun,
    abortAndHide: abortAndHide,
    isActive: function isActive() { return stage !== 'idle'; },
    hasStockedKruun: function hasStockedKruun() { return stockedKruunQueue.length > 0; },
    getStockedKruunCount: function getStockedKruunCount() { return stockedKruunQueue.length; },
    getDebugSnapshot: getDebugSnapshot,
    update: update
  };
})(window);
