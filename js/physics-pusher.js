// @ts-check
/**
 * @file physics-pusher.js
 * @description Three.js + Cannon.js による2段プッシャー盤面、傾き・個別ContactMaterial、高解像度3D背面モニター、AUTO一括投入制御
 */

(function initPhysicsPusherModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {Object} ActiveMedal
   * @property {any} body CANNON.Body
   * @property {any} mesh THREE.Mesh
   * @property {boolean} chuckerChecked チャッカー判定済みフラグ
   * @property {number} ageSec 生成からの経過秒数
   * @property {number} medalValue メダル額面（1 / 10 / 100 / 1000 / ... WIN）
   */

  /**
   * @typedef {Object} MonitorReelViewState
   * @property {number[]} symbols 現在中央に表示する数字3つ
   * @property {number[]} scrollOffsets 各リールの縦スクロール位相(0〜9の連続値)
   * @property {boolean[]} spinning 各リールの回転中フラグ
   */

  let containerEl = /** @type {HTMLElement | null} */ (null);
  let scene = /** @type {any} */ (null);
  let camera = /** @type {any} */ (null);
  let renderer = /** @type {any} */ (null);
  let world = /** @type {any} */ (null);

  // 個別物理マテリアル（coin-stage / coin-coin / coin-pusher を明確分離）
  let stagePhysMat = /** @type {any} */ (null);
  let coinPhysMat = /** @type {any} */ (null);
  let pusherPhysMat = /** @type {any} */ (null);
  let ballPhysMat = /** @type {any} */ (null);
  let wirePhysMat = /** @type {any} */ (null);

  let contactCoinStage = /** @type {any} */ (null);
  let contactCoinCoin = /** @type {any} */ (null);
  let contactCoinPusher = /** @type {any} */ (null);

  let pusherBody = /** @type {any} */ (null);
  let pusherMesh = /** @type {any} */ (null);
  let pusherPhase = 0;

  let chuckerGroup = /** @type {any} */ (null);
  let chuckerRingMat = /** @type {any} */ (null);
  let chuckerPhase = 0;
  let chuckerFlashSec = 0;

  // 手前左右フロントスロープ（メダル落下前の返し＆中央チェッカー誘導）
  let leftSlopeMesh = /** @type {any} */ (null);
  let rightSlopeMesh = /** @type {any} */ (null);
  let leftSlopeBody = /** @type {any} */ (null);
  let rightSlopeBody = /** @type {any} */ (null);

  // 左右の横穴（下段サイドウォール＆横穴長さブロッカー）
  let leftLowerWallMesh = /** @type {any} */ (null);
  let rightLowerWallMesh = /** @type {any} */ (null);
  let leftLowerWallBody = /** @type {any} */ (null);
  let rightLowerWallBody = /** @type {any} */ (null);
  let leftSideHoleBlockerMesh = /** @type {any} */ (null);
  let rightSideHoleBlockerMesh = /** @type {any} */ (null);
  let leftSideHoleBlockerBody = /** @type {any} */ (null);
  let rightSideHoleBlockerBody = /** @type {any} */ (null);

  /** @type {ActiveMedal[]} */
  const activeMedals = [];
  let sharedMedalGeo = /** @type {any} */ (null);
  /** @type {Map<number, any[]>} */
  const medalMatCache = new Map();

  // 一時的なアイテムバフ補正
  let tempBlockSideHoles = false;
  let tempPusherSpeedMult = 1.0;

  let ballBody = /** @type {any} */ (null);
  let ballMesh = /** @type {any} */ (null);
  let ballActiveOnField = false;
  /** @type {'none'|'rock'|'sp'} */
  let activeBallKind = 'none';
  let ballRailRollActive = false;
  let ballRailElapsedSec = 0;
  let ballRailCurrentDurSec = 1.25;
  let ballNearEdgeAnnounced = false;
  let ballStallTimerSec = 0;

  // ボール排出レーン座標定数（左サイド上空 → レーン終端からそのまま自然な放物線で落下）
  const BALL_RAIL = Object.freeze({
    startX: -5.25,
    startY: 3.78,
    startZ: 1.50,
    endX: -0.78,
    endY: 2.12,
    endZ: 2.35,
    rollDurationSec: 1.25
  });

  // 高解像度3D背面モニター (1024 x 640 CanvasTexture)
  let backMonitorMesh = /** @type {any} */ (null);
  let backMonitorCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let backMonitorCtx = /** @type {CanvasRenderingContext2D | null} */ (null);
  let backMonitorTex = /** @type {any} */ (null);
  let backMonitorDirty = true;

  // 左右サイドレール天面パネル（左：ODDS / 右：STOCK）
  let leftOddsCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let leftOddsCtx = /** @type {CanvasRenderingContext2D | null} */ (null);
  let leftOddsTex = /** @type {any} */ (null);
  let rightStockCanvas = /** @type {HTMLCanvasElement | null} */ (null);
  let rightStockCtx = /** @type {CanvasRenderingContext2D | null} */ (null);
  let rightStockTex = /** @type {any} */ (null);

  /** @type {MonitorReelViewState} */
  const monitorReelState = {
    symbols: [3, 4, 1],
    scrollOffsets: [3, 4, 1],
    spinning: [false, false, false]
  };

  let displayWinCount = 0;

  /** @type {number[]} */
  const payoutMedalQueue = [];
  let payoutDisplayCapped = false;
  let payoutSpawnCooldownSec = 0;
  let payoutLaunchSide = -1;

  // JP盤上払い出し演出状態（'grow' | 'rainbow' | null）
  let activeJpPayoutKind = /** @type {'grow' | 'rainbow' | null} */ (null);
  let jpPayoutTotalWin = 0;
  let jpPayoutRemainingWin = 0;
  let jpPayoutCompleteHoldSec = 0;
  let jpPayoutAnimSec = 0;
  /** @type {(() => void) | null} */
  let pendingJpCompleteCb = null;
  let jpOverlayEl = /** @type {HTMLElement | null} */ (null);
  let jpTitleEl = /** @type {HTMLElement | null} */ (null);
  let jpSubEl = /** @type {HTMLElement | null} */ (null);
  let manualInsertCooldownSec = 0;
  let pointerIsDown = false;
  let lastPointerClientX = 0;
  let lastPointerClientY = 0;
  let dragRepeatTimerSec = 0;
  /** @type {'standard'|'overhead'} */
  let currentCameraPreset = 'standard';

  /** @type {{
   *   onMedalFrontWin?: (count: number) => void,
   *   onMedalSideLoss?: () => void,
   *   onChuckerPass?: () => void,
   *   onBallFellToKruun?: () => void,
   *   onDebugTargetClick?: (targetId: string) => void,
   *   onMonitorAction?: (actionId: string) => void,
   *   onMedalInserted?: (bonusWin: number) => void,
   *   onBoardPointerInput?: (side: number) => boolean,
   *   onAutoBurstRequest?: (count: number) => void,
   *   onPowerGaugePointerDown?: (raycaster: any) => number,
   *   onPowerGaugePointerMove?: (raycaster: any, lockSide: number) => number
   * }} */
  let callbacks = {};

  // 盤面ジオメトリ定数（スリム縦長下段・背後隙間ゼロ・背面壁めり込みゼロ設計）
  const FIELD = Object.freeze({
    lowerWidth: 9.4,
    lowerDepth: 16.1,
    lowerCenterZ: 2.55,
    lowerThickness: 2.0,
    lowerTopY: 0.0,
    frontDropZ: 10.6,
    upperWidth: 9.3,
    upperDepth: 7.8,
    upperHeight: 0.84,
    pusherCenterY: 0.46,
    backWallZ: -3.82,
    sideWallEndZ: 1.85,
    insertBaseZ: -3.15
  });

  // 3D背面モニター寸法・レイアウト定数 (背面パチンコ盤面の上部に統合配置)
  // ローカルPNG画像はWebGL Tainted Canvas回避のためDOMオーバーレイをこの4隅の内接矩形に投影して表示する
  const MONITOR = Object.freeze({
    canvasW: 1024,
    canvasH: 492,
    planeW: 7.6,
    planeH: 3.65,
    centerY: 7.55,
    posZ: -4.40,
    tiltX: 0,
    frameDepth: 0.36
  });

  /**
   * 3Dシーン・物理ワールド・盤面・背面モニター・イベントを初期化する
   * @param {HTMLElement} mountContainer
   * @param {typeof callbacks} eventCallbacks
   */
  function init(mountContainer, eventCallbacks) {
    containerEl = mountContainer;
    callbacks = eventCallbacks || {};
    jpOverlayEl = document.getElementById('jp-payout-overlay');
    jpTitleEl = document.getElementById('jp-payout-title');
    jpSubEl = document.getElementById('jp-payout-sub');

    initThreeScene();
    initPhysics();
    buildCabinetAndPlayfield();
    applyPhysicsParameters();
    build3DBackMonitor();
    buildSideRailDisplays();
    buildChuckerGate();
    updateFrontSlopesAndChacker();
    bindCanvasPointerEvents();

    populateInitialFieldMedals();
    // ボールは基本なし（岩石ミッション時は岩石ボール、ボス討伐時はSPボールを投入）
    applyCameraPreset(StateMod.getData().settings.cameraPreset);
    markBackMonitorDirty();
    renderBackMonitorCanvas();
  }

  /**
   * Three.js シーン・ライティング・カメラ・レンダラーを構築する
   */
  function initThreeScene() {
    const THREE = global.THREE;
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b172c');
    scene.fog = new THREE.Fog('#1b172c', 44, 88);

    const width = containerEl ? containerEl.clientWidth || 800 : 800;
    const height = containerEl ? containerEl.clientHeight || 600 : 600;

    camera = new THREE.PerspectiveCamera(44, width / Math.max(1, height), 0.1, 140);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if (containerEl) {
      containerEl.innerHTML = '';
      containerEl.appendChild(renderer.domElement);
    }

    const hemiLight = new THREE.HemisphereLight('#fff4e0', '#2b2442', 0.72);
    hemiLight.position.set(0, 26, 4);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight('#fff8dc', 0.72);
    dirLight.position.set(7, 22, 16);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 56;
    dirLight.shadow.camera.left = -14;
    dirLight.shadow.camera.right = 14;
    dirLight.shadow.camera.top = 18;
    dirLight.shadow.camera.bottom = -14;
    scene.add(dirLight);

    const fillLight = new THREE.PointLight('#6ec8ff', 0.42, 40);
    fillLight.position.set(-8, 12, 10);
    scene.add(fillLight);

    global.addEventListener('resize', handleResize);
  }

  /**
   *NearestFilter適用のピクセルアート風CanvasTextureを作成するヘルパー
   * @param {number} sizeW
   * @param {number} sizeH
   * @param {(ctx: CanvasRenderingContext2D, w: number, h: number) => void} drawFn
   * @param {number} [repeatX=1]
   * @param {number} [repeatY=1]
   */
  function createPixelCanvasTexture(sizeW, sizeH, drawFn, repeatX, repeatY) {
    const THREE = global.THREE;
    const canvas = document.createElement('canvas');
    canvas.width = sizeW;
    canvas.height = sizeH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      drawFn(ctx, sizeW, sizeH);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    if ((repeatX && repeatX > 1) || (repeatY && repeatY > 1)) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * カメラアングルプリセットを適用する（全体.png通り背面パチンコ〜手前プッシャーまで一望）
   * @param {'standard'|'overhead'} preset
   */
  function applyCameraPreset(preset) {
    if (!camera) {
      return;
    }
    currentCameraPreset = preset === 'overhead' ? 'overhead' : 'standard';
    const aspect = camera.aspect || 1.33;
    const narrowScale = aspect < 0.95
      ? Math.max(1.0, Math.min(1.85, 0.36 + 0.62 / Math.max(0.42, aspect)))
      : 1.0;

    if (currentCameraPreset === 'overhead') {
      camera.position.set(0, 21.5 * narrowScale, 19.5 * narrowScale);
      camera.lookAt(0, 1.2, 2.5);
    } else {
      camera.position.set(0, 11.7 * narrowScale, 25.5 * narrowScale);
      camera.lookAt(0, 3.1, 2.1);
    }
  }

  /**
   * Cannon.js 物理ワールドと ContactMaterial（coin-stage / coin-coin / coin-pusher）を初期化する
   */
  function initPhysics() {
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;

    world = new CANNON.World();
    world.gravity.set(0, pCfg.gravityY, 0);
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.solver.iterations = 15;
    world.allowSleep = false;

    if (world.defaultContactMaterial) {
      world.defaultContactMaterial.contactEquationStiffness = 1e7;
      world.defaultContactMaterial.contactEquationRelaxation = 3;
    }

    stagePhysMat = new CANNON.Material('stage');
    coinPhysMat = new CANNON.Material('coin');
    pusherPhysMat = new CANNON.Material('pusher');
    ballPhysMat = new CANNON.Material('ball');
    wirePhysMat = new CANNON.Material('wire');

    // coin-stage
    contactCoinStage = new CANNON.ContactMaterial(coinPhysMat, stagePhysMat, {
      friction: pCfg.stageFriction,
      restitution: pCfg.stageRestitution,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3
    });
    world.addContactMaterial(contactCoinStage);

    // coin-coin
    contactCoinCoin = new CANNON.ContactMaterial(coinPhysMat, coinPhysMat, {
      friction: pCfg.coinFriction,
      restitution: pCfg.coinRestitution,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3
    });
    world.addContactMaterial(contactCoinCoin);

    // coin-pusher
    contactCoinPusher = new CANNON.ContactMaterial(coinPhysMat, pusherPhysMat, {
      friction: pCfg.pusherFriction,
      restitution: pCfg.pusherRestitution,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3
    });
    world.addContactMaterial(contactCoinPusher);

    // ball との接触（転がり回転を活かす適度な摩擦）
    world.addContactMaterial(
      new CANNON.ContactMaterial(stagePhysMat, ballPhysMat, {
        friction: pCfg.ballFriction,
        restitution: pCfg.ballRestitution
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(pusherPhysMat, ballPhysMat, {
        friction: pCfg.ballFriction,
        restitution: pCfg.ballRestitution
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(coinPhysMat, ballPhysMat, {
        friction: 0.16,
        restitution: 0.15
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(wirePhysMat, ballPhysMat, {
        friction: 0.04,
        restitution: 0.18
      })
    );
  }

  /**
   * 現在の CONFIG.physics を pusherMesh.rotation.x / pusherBody.quaternion および
   * world.contactmaterials へ即時反映する（デバッグスライダー変更時にも使用）
   */
  function applyPhysicsParameters() {
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    const tiltRad = (pCfg.pusherTiltDegrees * Math.PI) / 180;

    if (pusherMesh) {
      pusherMesh.rotation.x = tiltRad;
    }
    if (pusherBody && CANNON) {
      pusherBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), tiltRad);
    }

    if (contactCoinStage) {
      contactCoinStage.friction = pCfg.stageFriction;
      contactCoinStage.restitution = pCfg.stageRestitution;
    }
    if (contactCoinCoin) {
      contactCoinCoin.friction = pCfg.coinFriction;
      contactCoinCoin.restitution = pCfg.coinRestitution;
    }
    if (contactCoinPusher) {
      contactCoinPusher.friction = pCfg.pusherFriction;
      contactCoinPusher.restitution = pCfg.pusherRestitution;
    }

    // world.contactmaterials 配列内の該当エントリも確実に即時同期する
    if (world && Array.isArray(world.contactmaterials)) {
      world.contactmaterials.forEach(function syncContactMat(cm) {
        if (!cm || !Array.isArray(cm.materials) || cm.materials.length < 2) {
          return;
        }
        const n0 = cm.materials[0] && cm.materials[0].name;
        const n1 = cm.materials[1] && cm.materials[1].name;
        const isPair = function checkPair(a, b) {
          return (n0 === a && n1 === b) || (n0 === b && n1 === a);
        };
        if (isPair('coin', 'stage')) {
          cm.friction = pCfg.stageFriction;
          cm.restitution = pCfg.stageRestitution;
        } else if (isPair('coin', 'coin')) {
          cm.friction = pCfg.coinFriction;
          cm.restitution = pCfg.coinRestitution;
        } else if (isPair('coin', 'pusher')) {
          cm.friction = pCfg.pusherFriction;
          cm.restitution = pCfg.pusherRestitution;
        } else if (isPair('ball', 'stage') || isPair('ball', 'pusher')) {
          cm.friction = pCfg.ballFriction;
          cm.restitution = pCfg.ballRestitution;
        }
      });
    }

    if (ballBody) {
      ballBody.mass = pCfg.ballMass;
      ballBody.linearDamping = 0.28;
      ballBody.angularDamping = 0.22;
      if (typeof ballBody.updateMassProperties === 'function') {
        ballBody.updateMassProperties();
      }
    }

    updateFrontSlopesAndChacker();
    updateSideHoles();
  }

  /**
   * sideHoleSizePercent (0〜100%) と sideHoleHeight (0〜1.0) に応じて左右の横穴スリットを即時更新する
   */
  function updateSideHoles() {
    if (
      !leftLowerWallMesh || !rightLowerWallMesh || !leftLowerWallBody || !rightLowerWallBody ||
      !leftSideHoleBlockerMesh || !rightSideHoleBlockerMesh || !leftSideHoleBlockerBody || !rightSideHoleBlockerBody
    ) {
      return;
    }
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    const rawPct = Number(pCfg.sideHoleSizePercent);
    const holePct = tempBlockSideHoles ? 0 : (Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 100);
    const rawH = Number(pCfg.sideHoleHeight);
    const holeH = Number.isFinite(rawH) ? Math.max(0, Math.min(1.0, rawH)) : 0.34;

    const lowerWallEndZ = FIELD.frontDropZ + 0.35;
    const lowerWallLen = lowerWallEndZ - FIELD.sideWallEndZ;
    const lowerWallCenterZ = (lowerWallEndZ + FIELD.sideWallEndZ) * 0.5;
    const skirtTopY = 2.34;
    const wallW = 0.7;

    // 1. 下段サイドウォール上部（底面 Y = holeH、上面 Y = 2.34 固定でレール天面パネルと常に一致）
    const upperWallH = Math.max(0.2, skirtTopY - holeH);
    const upperWallCenterY = holeH + upperWallH * 0.5;

    const applyBox = function applyWallBox(mesh, body, cx, cy, cz, w, h, d, visible) {
      mesh.visible = visible;
      if (!visible) {
        body.position.set(cx, -50, cz);
        if (typeof body.updateBoundingRadius === 'function') {
          body.updateBoundingRadius();
        }
        return;
      }
      mesh.position.set(cx, cy, cz);
      mesh.scale.set(w, h, d);

      if (Array.isArray(body.shapes)) body.shapes.length = 0;
      if (Array.isArray(body.shapeOffsets)) body.shapeOffsets.length = 0;
      if (Array.isArray(body.shapeOrientations)) body.shapeOrientations.length = 0;
      body.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)));
      body.position.set(cx, cy, cz);
      body.quaternion.set(0, 0, 0, 1);
      if (typeof body.updateBoundingRadius === 'function') {
        body.updateBoundingRadius();
      }
      if (typeof body.updateMassProperties === 'function') {
        body.updateMassProperties();
      }
    };

    const wallXAbs = FIELD.lowerWidth * 0.5 + 0.35;
    applyBox(leftLowerWallMesh, leftLowerWallBody, -wallXAbs, upperWallCenterY, lowerWallCenterZ, wallW, upperWallH, lowerWallLen, true);
    applyBox(rightLowerWallMesh, rightLowerWallBody, wallXAbs, upperWallCenterY, lowerWallCenterZ, wallW, upperWallH, lowerWallLen, true);

    // 2. 横穴長さブロッカー（奥側から blockedLen 分だけ床 Y=0 〜 holeH を塞ぎ、手前側に openLen の横穴を残す）
    const openLen = lowerWallLen * (holePct / 100);
    const blockedLen = Math.max(0, lowerWallLen - openLen);
    const blockerVisible = holeH > 0.005 && blockedLen > 0.02;
    const blockerH = Math.max(0.05, holeH + 0.04);
    const blockerCenterY = blockerH * 0.5 - 0.02;
    const blockerCenterZ = FIELD.sideWallEndZ + blockedLen * 0.5;

    applyBox(leftSideHoleBlockerMesh, leftSideHoleBlockerBody, -wallXAbs, blockerCenterY, blockerCenterZ, wallW, blockerH, blockedLen, blockerVisible);
    applyBox(rightSideHoleBlockerMesh, rightSideHoleBlockerBody, wallXAbs, blockerCenterY, blockerCenterZ, wallW, blockerH, blockedLen, blockerVisible);

    if (world && world.broadphase) {
      world.broadphase.dirty = true;
    }
  }

  /**
   * 手前左右のフロントスロープ（返し）を構築する
   */
  function buildFrontSlopes() {
    const THREE = global.THREE;
    const CANNON = global.CANNON;

    const slopeTex = createPixelCanvasTexture(16, 16, function drawSlopePx(ctx, w, h) {
      ctx.fillStyle = '#3f6b5c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#538976';
      ctx.fillRect(0, 0, w, 4);
      ctx.fillRect(2, 6, 4, 4);
      ctx.fillRect(10, 10, 4, 4);
      ctx.fillStyle = '#2d4d42';
      ctx.fillRect(0, 14, w, 2);
    }, 2, 1);
    const slopeMat = new THREE.MeshStandardMaterial({
      map: slopeTex,
      roughness: 0.45,
      metalness: 0.08
    });

    const unitGeo = new THREE.BoxGeometry(1, 1, 1);
    leftSlopeMesh = new THREE.Mesh(unitGeo, slopeMat);
    leftSlopeMesh.receiveShadow = true;
    leftSlopeMesh.castShadow = true;
    scene.add(leftSlopeMesh);

    rightSlopeMesh = new THREE.Mesh(unitGeo, slopeMat);
    rightSlopeMesh.receiveShadow = true;
    rightSlopeMesh.castShadow = true;
    scene.add(rightSlopeMesh);

    leftSlopeBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
    world.addBody(leftSlopeBody);

    rightSlopeBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
    world.addBody(rightSlopeBody);

    updateFrontSlopesAndChacker();
  }

  /**
   * frontSlopeHeight と chackerSizePercent に応じて左右フロントスロープと中央チェッカーゲート幅を即時更新する
   */
  function updateFrontSlopesAndChacker() {
    if (!leftSlopeMesh || !rightSlopeMesh || !leftSlopeBody || !rightSlopeBody) {
      return;
    }
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;

    const h = Math.max(0, Number(pCfg.frontSlopeHeight) || 0);
    const chackerPct = Math.max(40, Math.min(140, Number(pCfg.chackerSizePercent) || 80));
    const chackerScale = chackerPct / 100;
    // デフォルト(80%)時に中央の平たい開口幅が「ボール直径(2 * ballRadius) × 1.1」になるよう設定
    const chackerHalfOuter = pCfg.ballRadius * 1.1 * (chackerPct / 80);

    const zEnd = FIELD.frontDropZ;
    const L = Math.max(0.4, pCfg.medalRadius * 2);
    const halfBoard = FIELD.lowerWidth * 0.5;
    const slopeW = Math.max(0.2, halfBoard - chackerHalfOuter);
    const slopeThick = 0.14;

    const rampAngle = Math.atan2(h, L);
    const slopeLen = Math.hypot(L, h);
    const centerZ = zEnd - L * 0.5;
    const centerY = h * 0.5 - slopeThick * 0.5 * Math.cos(rampAngle);

    const leftX = -(chackerHalfOuter + slopeW * 0.5);
    const rightX = chackerHalfOuter + slopeW * 0.5;

    const applySide = function applyOneSlope(mesh, body, cx) {
      mesh.position.set(cx, centerY, centerZ);
      mesh.rotation.x = -rampAngle;
      mesh.scale.set(slopeW, slopeThick, slopeLen);

      if (Array.isArray(body.shapes)) {
        body.shapes.length = 0;
      }
      if (Array.isArray(body.shapeOffsets)) {
        body.shapeOffsets.length = 0;
      }
      if (Array.isArray(body.shapeOrientations)) {
        body.shapeOrientations.length = 0;
      }
      body.addShape(new CANNON.Box(new CANNON.Vec3(slopeW * 0.5, slopeThick * 0.5, slopeLen * 0.5)));
      body.position.set(cx, centerY, centerZ);
      body.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -rampAngle);
      if (typeof body.updateBoundingRadius === 'function') {
        body.updateBoundingRadius();
      }
      if (typeof body.updateMassProperties === 'function') {
        body.updateMassProperties();
      }
    };

    applySide(leftSlopeMesh, leftSlopeBody, leftX);
    applySide(rightSlopeMesh, rightSlopeBody, rightX);

    if (chuckerGroup && chuckerGroup.scale) {
      chuckerGroup.scale.set(chackerScale, 1, 1);
    }

    if (world && world.broadphase) {
      world.broadphase.dirty = true;
    }
  }

  /**
   * 2段プッシャー筐体・奥スクレーパー壁・背面カバー・横穴・ボール補助ワイヤーを構築する
   */
  function buildCabinetAndPlayfield() {
    const THREE = global.THREE;
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    const tiltRad = (pCfg.pusherTiltDegrees * Math.PI) / 180;

    sharedMedalGeo = new THREE.CylinderGeometry(
      pCfg.medalRadius,
      pCfg.medalRadius,
      pCfg.medalThickness,
      16
    );
    medalMatCache.clear();
    getMedalMaterialsForValue(1);

    // 1. 下段固定ステージ床 (ドット石畳テクスチャ + NearestFilter)
    const lowerFloorTex = createPixelCanvasTexture(32, 32, function drawFloorPx(ctx, w, h) {
      ctx.fillStyle = '#3b4a5e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#475a73';
      ctx.fillRect(2, 2, 12, 12);
      ctx.fillRect(18, 2, 12, 12);
      ctx.fillRect(2, 18, 12, 12);
      ctx.fillRect(18, 18, 12, 12);
      ctx.fillStyle = '#2a3545';
      ctx.fillRect(0, 15, w, 2);
      ctx.fillRect(15, 0, 2, h);
      ctx.fillStyle = '#5c728f';
      ctx.fillRect(3, 3, 2, 2);
      ctx.fillRect(19, 19, 2, 2);
    }, 4, 7);
    const lowerGeo = new THREE.BoxGeometry(FIELD.lowerWidth, FIELD.lowerThickness, FIELD.lowerDepth);
    const lowerMat = new THREE.MeshStandardMaterial({
      map: lowerFloorTex,
      roughness: 0.55,
      metalness: 0.06
    });
    const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
    lowerMesh.position.set(0, -FIELD.lowerThickness * 0.5, FIELD.lowerCenterZ);
    lowerMesh.receiveShadow = true;
    scene.add(lowerMesh);

    const laneDecorGeo = new THREE.PlaneGeometry(3.8, FIELD.lowerDepth - 2.0);
    const laneTex = createPixelCanvasTexture(16, 16, function drawLanePx(ctx, w, h) {
      ctx.fillStyle = '#2f4552';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d4b34e';
      ctx.fillRect(0, 0, 2, h);
      ctx.fillRect(w - 2, 0, 2, h);
      ctx.fillStyle = '#3d5c6e';
      ctx.fillRect(4, 4, 8, 8);
    }, 1, 5);
    const laneDecorMat = new THREE.MeshBasicMaterial({
      map: laneTex,
      transparent: true,
      opacity: 0.68
    });
    const laneDecor = new THREE.Mesh(laneDecorGeo, laneDecorMat);
    laneDecor.rotation.x = -Math.PI / 2;
    laneDecor.position.set(0, 0.008, FIELD.lowerCenterZ + 0.6);
    scene.add(laneDecor);

    const lowerBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
    lowerBody.addShape(
      new CANNON.Box(
        new CANNON.Vec3(FIELD.lowerWidth * 0.5, FIELD.lowerThickness * 0.5, FIELD.lowerDepth * 0.5)
      )
    );
    lowerBody.position.set(0, -FIELD.lowerThickness * 0.5, FIELD.lowerCenterZ);
    world.addBody(lowerBody);

    // 2. 上段可動プッシャー（レトロRPG調ドット木枠＆石板＋NearestFilter）
    const pusherTex = createPixelCanvasTexture(32, 32, function drawPusherPx(ctx, w, h) {
      ctx.fillStyle = '#704437';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#8b5744';
      ctx.fillRect(2, 2, 28, 28);
      ctx.fillStyle = '#4e2d24';
      ctx.fillRect(0, 10, w, 2);
      ctx.fillRect(0, 22, w, 2);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(2, 2, 2, 2);
      ctx.fillRect(28, 2, 2, 2);
      ctx.fillRect(2, 28, 2, 2);
      ctx.fillRect(28, 28, 2, 2);
    }, 2, 2);
    const pusherGeo = new THREE.BoxGeometry(FIELD.upperWidth, FIELD.upperHeight, FIELD.upperDepth);
    const pusherMat = new THREE.MeshStandardMaterial({
      map: pusherTex,
      roughness: 0.52,
      metalness: 0.08
    });
    pusherMesh = new THREE.Mesh(pusherGeo, pusherMat);
    pusherMesh.castShadow = true;
    pusherMesh.receiveShadow = true;
    pusherMesh.position.set(0, FIELD.pusherCenterY, pCfg.pusherBaseZ);
    pusherMesh.rotation.x = tiltRad;
    scene.add(pusherMesh);

    const lipGeo = new THREE.BoxGeometry(FIELD.upperWidth - 0.1, 0.12, 0.24);
    const lipMat = new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: 0.35, metalness: 0.25 });
    const lipMesh = new THREE.Mesh(lipGeo, lipMat);
    lipMesh.position.set(0, FIELD.upperHeight * 0.5 + 0.01, FIELD.upperDepth * 0.5 - 0.13);
    pusherMesh.add(lipMesh);

    pusherBody = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      material: pusherPhysMat
    });
    pusherBody.addShape(
      new CANNON.Box(new CANNON.Vec3(FIELD.upperWidth * 0.5, FIELD.upperHeight * 0.5, FIELD.upperDepth * 0.5))
    );
    pusherBody.position.set(0, FIELD.pusherCenterY, pCfg.pusherBaseZ);
    pusherBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), tiltRad);
    world.addBody(pusherBody);

    // 3. 固定スクレーパー壁：物理コライダー前面を Z = FIELD.backWallZ (-3.82、スロープ先端直下) に揃え、
    //    底面 Y=0.86（上段プッシャー上面0.88すれすれ）〜上面 Y=5.8 まで隙間なく塞ぎメダルの奥潜りを完全防止
    const wallDepth = 1.4;
    const colliderHeight = 4.94;
    const colliderBottomY = 0.86;
    const backWallBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
    backWallBody.addShape(
      new CANNON.Box(new CANNON.Vec3((FIELD.lowerWidth + 1.2) * 0.5, colliderHeight * 0.5, wallDepth * 0.5))
    );
    backWallBody.position.set(0, colliderBottomY + colliderHeight * 0.5, FIELD.backWallZ - wallDepth * 0.5);
    world.addBody(backWallBody);

    // 見た目用の下段スクレーパーベゼル（スロープ下に隙間・暗がりが見えないよう前面Z=-3.82、上面Y=1.18付近に揃える）
    const bezelMesh = new THREE.Mesh(
      new THREE.BoxGeometry(FIELD.lowerWidth + 0.9, 0.34, wallDepth),
      new THREE.MeshStandardMaterial({ color: '#393252', roughness: 0.55, metalness: 0.1 })
    );
    bezelMesh.position.set(0, 1.01, FIELD.backWallZ - wallDepth * 0.5);
    bezelMesh.castShadow = true;
    bezelMesh.receiveShadow = true;
    scene.add(bezelMesh);

    // 奥へはみ出す上段プッシャー後部を自然に隠す筐体背面カバー
    const backCoverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(FIELD.lowerWidth + 1.4, 2.4, 5.8),
      new THREE.MeshStandardMaterial({ color: '#241e38', roughness: 0.65 })
    );
    backCoverMesh.position.set(0, 0.85, FIELD.backWallZ - 3.6);
    scene.add(backCoverMesh);

    const upperWallStartZ = FIELD.backWallZ - wallDepth;
    const upperWallLen = FIELD.sideWallEndZ - upperWallStartZ;
    const upperWallCenterZ = (FIELD.sideWallEndZ + upperWallStartZ) * 0.5;
    addStaticBox(-FIELD.lowerWidth * 0.5 - 0.35, 1.5, upperWallCenterZ, 0.7, 3.8, upperWallLen, '#423961', stagePhysMat);
    addStaticBox(FIELD.lowerWidth * 0.5 + 0.35, 1.5, upperWallCenterZ, 0.7, 3.8, upperWallLen, '#423961', stagePhysMat);

    const lowerWallEndZ = FIELD.frontDropZ + 0.35;
    const lowerWallLen = lowerWallEndZ - FIELD.sideWallEndZ;
    const lowerWallCenterZ = (lowerWallEndZ + FIELD.sideWallEndZ) * 0.5;
    const lowerWallMat = new THREE.MeshStandardMaterial({ color: '#423961', roughness: 0.52, metalness: 0.08 });
    const blockerMat = new THREE.MeshStandardMaterial({ color: '#d4a13d', roughness: 0.4, metalness: 0.25 });
    const outerCoverMat = new THREE.MeshStandardMaterial({ color: '#2e2747', roughness: 0.6, metalness: 0.06 });
    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

    [-1, 1].forEach(function buildLowerSideWall(dir) {
      const wallMesh = new THREE.Mesh(unitBoxGeo, lowerWallMat);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      scene.add(wallMesh);
      const wallBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
      world.addBody(wallBody);

      const blockerMesh = new THREE.Mesh(unitBoxGeo, blockerMat);
      blockerMesh.castShadow = true;
      blockerMesh.receiveShadow = true;
      scene.add(blockerMesh);
      const blockerBody = new CANNON.Body({ mass: 0, material: stagePhysMat });
      world.addBody(blockerBody);

      if (dir < 0) {
        leftLowerWallMesh = wallMesh;
        leftLowerWallBody = wallBody;
        leftSideHoleBlockerMesh = blockerMesh;
        leftSideHoleBlockerBody = blockerBody;
      } else {
        rightLowerWallMesh = wallMesh;
        rightLowerWallBody = wallBody;
        rightSideHoleBlockerMesh = blockerMesh;
        rightSideHoleBlockerBody = blockerBody;
      }

      const outerCover = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 3.8, lowerWallLen + 0.2),
        outerCoverMat
      );
      outerCover.position.set(dir * (FIELD.lowerWidth * 0.5 + 0.92), 0.45, lowerWallCenterZ);
      outerCover.receiveShadow = true;
      scene.add(outerCover);

      const topTrim = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.18, lowerWallLen),
        lowerWallMat
      );
      topTrim.position.set(dir * (FIELD.lowerWidth * 0.5 + 0.58), 2.39, lowerWallCenterZ);
      scene.add(topTrim);
    });

    updateSideHoles();

    buildSideHoleGutters();
    buildFrontSlopes();
    buildBallGuideWires();
    buildBallSpawnerArch();
  }

  /**
   * 静的ボックス（見た目＋物理コライダー）を追加するヘルパー
   */
  function addStaticBox(x, y, z, w, h, d, colorHex, physMaterial) {
    const THREE = global.THREE;
    const CANNON = global.CANNON;

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.38, metalness: 0.06 })
    );
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const body = new CANNON.Body({ mass: 0, material: physMaterial });
    body.addShape(new CANNON.Box(new CANNON.Vec3(w * 0.5, h * 0.5, d * 0.5)));
    body.position.set(x, y, z);
    world.addBody(body);

    return { mesh: mesh, body: body };
  }

  /**
   * 左右の横穴（メダル回収溝）用フック（手前の黄色バーは不要のため削除済み）
   */
  function buildSideHoleGutters() {
    // 意図的に空
  }

  /**
   * pusher.png の「ボール補助ワイヤー」を構築する（10%小径化ボールに合わせて高さ最適化）
   */
  function buildBallGuideWires() {
    const THREE = global.THREE;
    const CANNON = global.CANNON;

    const startX = FIELD.lowerWidth * 0.5 - 0.05;
    const startZ = FIELD.sideWallEndZ;
    // 中央の平たい開口幅（ボール直径×1.1、半幅約0.95）に合わせて手前側ワイヤーも絞り込む（内幅2.02 > 直径1.72）
    const endX = 1.12;
    const endZ = FIELD.frontDropZ - 0.12;
    const wireLen = Math.hypot(endX - startX, endZ - startZ);

    const wireVisualMat = new THREE.MeshStandardMaterial({
      color: '#f5fbff',
      emissive: '#7bc6e8',
      emissiveIntensity: 0.2,
      metalness: 0.52,
      roughness: 0.22
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#93c5f5',
      metalness: 0.3,
      roughness: 0.3
    });

    [-1, 1].forEach(function buildOneSide(sideSign) {
      const sx = sideSign * startX;
      const ex = sideSign * endX;
      const midX = (sx + ex) * 0.5;
      const midZ = (startZ + endZ) * 0.5;
      const yaw = Math.atan2(ex - sx, endZ - startZ);

      [1.14, 1.50].forEach(function addWireRod(rodY) {
        const rodGeo = new THREE.CylinderGeometry(0.07, 0.07, wireLen, 12);
        rodGeo.rotateX(Math.PI / 2);
        const rodMesh = new THREE.Mesh(rodGeo, wireVisualMat);
        rodMesh.position.set(midX, rodY, midZ);
        rodMesh.rotation.y = yaw;
        rodMesh.castShadow = true;
        scene.add(rodMesh);
      });

      [
        { px: sx, pz: startZ },
        { px: ex, pz: endZ }
      ].forEach(function addPost(pt) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 1.66, 10), pillarMat);
        post.position.set(pt.px, 0.83, pt.pz);
        scene.add(post);
      });

      // 底面 Y = 0.98 / 上面 Y = 1.94（メダル厚さ0.20が4〜5枚重なっても詰まりにくく、ボール半径0.86・上面1.72を確実にガイド）
      const wireBody = new CANNON.Body({ mass: 0, material: wirePhysMat });
      wireBody.addShape(new CANNON.Box(new CANNON.Vec3(0.11, 0.48, wireLen * 0.5)));
      wireBody.position.set(midX, 1.46, midZ);
      wireBody.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
      world.addBody(wireBody);
    });
  }

  /**
   * 左サイドからの傾斜ボール排出レーン（2本レール）を構築する
   */
  function buildBallSpawnerArch() {
    const THREE = global.THREE;

    // 左サイド上空から盤面中央へ斜めに下る2本の平行ボール排出レーン
    const railMat = new THREE.MeshStandardMaterial({
      color: '#ff6b8b',
      emissive: '#992244',
      emissiveIntensity: 0.16,
      metalness: 0.48,
      roughness: 0.26
    });
    const dx = BALL_RAIL.endX - BALL_RAIL.startX;
    const dy = BALL_RAIL.endY - BALL_RAIL.startY;
    const dz = BALL_RAIL.endZ - BALL_RAIL.startZ;
    const railLen = Math.hypot(dx, dy, dz);
    const railDir = new THREE.Vector3(dx, dy, dz).normalize();
    const upVec = new THREE.Vector3(0, 1, 0);
    const railQuat = new THREE.Quaternion().setFromUnitVectors(upVec, railDir);
    const midX = (BALL_RAIL.startX + BALL_RAIL.endX) * 0.5;
    const midY = (BALL_RAIL.startY + BALL_RAIL.endY) * 0.5 - 0.60;
    const midZ = (BALL_RAIL.startZ + BALL_RAIL.endZ) * 0.5;

    [-0.50, 0.50].forEach(function addRailBar(zOff) {
      const barGeo = new THREE.CylinderGeometry(0.068, 0.068, railLen, 12);
      const barMesh = new THREE.Mesh(barGeo, railMat);
      barMesh.position.set(midX, midY, midZ + zOff);
      barMesh.quaternion.copy(railQuat);
      barMesh.castShadow = true;
      scene.add(barMesh);
    });

    // レーンを繋ぐクロスバー（2箇所）と左端サポート支柱
    const braceMat = new THREE.MeshStandardMaterial({ color: '#ffd6e2', metalness: 0.35, roughness: 0.3 });
    [0.18, 0.72].forEach(function addBrace(frac) {
      const bx = BALL_RAIL.startX + dx * frac;
      const by = BALL_RAIL.startY + dy * frac - 0.64;
      const bz = BALL_RAIL.startZ + dz * frac;
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.04, 10), braceMat);
      brace.rotation.x = Math.PI / 2;
      brace.position.set(bx, by, bz);
      scene.add(brace);
    });

    const startPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.35, 10), braceMat);
    startPost.position.set(BALL_RAIL.startX + 0.15, BALL_RAIL.startY - 1.28, BALL_RAIL.startZ);
    scene.add(startPost);
  }

  /**
   * 3D背面モニター枠＆スクリーン基準メッシュを構築する（実表示はDOMオーバーレイを投影）
   */
  function build3DBackMonitor() {
    const THREE = global.THREE;
    const boardGroup = new THREE.Group();
    boardGroup.position.set(0, MONITOR.centerY, MONITOR.posZ);
    boardGroup.rotation.x = MONITOR.tiltX;

    const frameTex = createPixelCanvasTexture(16, 16, function drawFramePx(ctx, w, h) {
      ctx.fillStyle = '#241c38';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d4a13d';
      ctx.fillRect(0, 0, w, 2);
      ctx.fillRect(0, h - 2, w, 2);
      ctx.fillRect(0, 0, 2, h);
      ctx.fillRect(w - 2, 0, 2, h);
    }, 4, 2);

    const frameGeo = new THREE.BoxGeometry(MONITOR.planeW + 0.56, MONITOR.planeH + 0.50, MONITOR.frameDepth);
    const frameMat = new THREE.MeshStandardMaterial({
      map: frameTex,
      roughness: 0.48,
      metalness: 0.14
    });
    const frameMesh = new THREE.Mesh(frameGeo, frameMat);
    frameMesh.position.set(0, 0, -MONITOR.frameDepth * 0.5);
    boardGroup.add(frameMesh);

    backMonitorCanvas = document.createElement('canvas');
    backMonitorCanvas.width = 64;
    backMonitorCanvas.height = 32;
    backMonitorCtx = backMonitorCanvas.getContext('2d');
    backMonitorTex = new THREE.CanvasTexture(backMonitorCanvas);
    backMonitorTex.magFilter = THREE.NearestFilter;
    backMonitorTex.minFilter = THREE.NearestFilter;
    backMonitorTex.generateMipmaps = false;

    const screenGeo = new THREE.PlaneGeometry(MONITOR.planeW, MONITOR.planeH);
    const screenMat = new THREE.MeshBasicMaterial({ map: backMonitorTex });
    backMonitorMesh = new THREE.Mesh(screenGeo, screenMat);
    backMonitorMesh.position.set(0, 0, 0.03);
    boardGroup.add(backMonitorMesh);

    scene.add(boardGroup);
  }

  function markBackMonitorDirty() {
    backMonitorDirty = true;
  }

  function fillRoundRect(ctx, x, y, w, h, r, fillStyle, strokeStyle, lineWidth) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle && lineWidth > 0) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderBackMonitorCanvas() {
    if (!backMonitorCtx || !backMonitorTex) {
      return;
    }
    const ctx = backMonitorCtx;
    const data = StateMod.getData();

    backMonitorDirty = false;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#18243a';
    ctx.fillRect(0, 0, 64, 32);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 62, 30);

    backMonitorTex.needsUpdate = true;

    renderLeftOddsRailCanvas(data);
    renderRightStockRailCanvas(data);
  }

  /**
   * 左右の下段サイドレール天面に ODDS（左） / STOCK（右）表示パネルを構築する
   */
  function buildSideRailDisplays() {
    const THREE = global.THREE;
    const lowerWallEndZ = FIELD.frontDropZ + 0.35;
    const lowerWallCenterZ = (lowerWallEndZ + FIELD.sideWallEndZ) * 0.5;
    const railX = FIELD.lowerWidth * 0.5 + 0.58;
    const railTopY = 2.495;
    const panelW = 1.12;
    const panelLen = Math.max(6.5, lowerWallEndZ - FIELD.sideWallEndZ - 0.4);

    leftOddsCanvas = document.createElement('canvas');
    leftOddsCanvas.width = 256;
    leftOddsCanvas.height = 1024;
    leftOddsCtx = leftOddsCanvas.getContext('2d');
    leftOddsTex = new THREE.CanvasTexture(leftOddsCanvas);
    leftOddsTex.magFilter = THREE.NearestFilter;
    leftOddsTex.minFilter = THREE.NearestFilter;
    leftOddsTex.generateMipmaps = false;
    const leftMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(panelW, panelLen),
      new THREE.MeshBasicMaterial({ map: leftOddsTex })
    );
    leftMesh.rotation.x = -Math.PI / 2;
    leftMesh.position.set(-railX, railTopY, lowerWallCenterZ);
    scene.add(leftMesh);

    rightStockCanvas = document.createElement('canvas');
    rightStockCanvas.width = 256;
    rightStockCanvas.height = 1024;
    rightStockCtx = rightStockCanvas.getContext('2d');
    rightStockTex = new THREE.CanvasTexture(rightStockCanvas);
    rightStockTex.magFilter = THREE.NearestFilter;
    rightStockTex.minFilter = THREE.NearestFilter;
    rightStockTex.generateMipmaps = false;
    const rightMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(panelW, panelLen),
      new THREE.MeshBasicMaterial({ map: rightStockTex })
    );
    rightMesh.rotation.x = -Math.PI / 2;
    rightMesh.position.set(railX, railTopY, lowerWallCenterZ);
    scene.add(rightMesh);
  }

  /**
   * 左レール天面の ODDS 表示を描画する
   */
  function renderLeftOddsRailCanvas(data) {
    if (!leftOddsCtx || !leftOddsTex) {
      return;
    }
    const ctx = leftOddsCtx;
    const W = 256;
    const H = 1024;
    const RogueMod = MedalPusherTemplate.RogueState;
    const mult =
      RogueMod && typeof RogueMod.getInflationMultiplier === 'function'
        ? RogueMod.getInflationMultiplier()
        : 1;
    const betVal =
      RogueMod && typeof RogueMod.getInsertMedalValue === 'function'
        ? RogueMod.getInsertMedalValue()
        : 1;

    ctx.fillStyle = '#1e2640';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#d4a13d';
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 上段：JP 表示（モニターから移動）
    ctx.fillStyle = '#7dffb3';
    ctx.font = '900 44px monospace';
    ctx.fillText('JP', W * 0.5, 118);

    ctx.fillStyle = '#101526';
    ctx.fillRect(22, 168, W - 44, 152);
    ctx.strokeStyle = '#7dffb3';
    ctx.lineWidth = 8;
    ctx.strokeRect(22, 168, W - 44, 152);

    ctx.fillStyle = '#ffe066';
    ctx.font = '900 58px monospace';
    ctx.fillText(String(Math.round(data.jpPool || 0)), W * 0.5, 246);

    // 中段：RATE（インフレ率）
    ctx.fillStyle = '#ffd166';
    ctx.font = '900 44px monospace';
    ctx.fillText('RATE', W * 0.5, 415);

    ctx.fillStyle = '#101526';
    ctx.fillRect(24, 468, W - 48, 200);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 468, W - 48, 200);

    ctx.fillStyle = '#7dffb3';
    ctx.font = '900 84px monospace';
    ctx.fillText('x' + mult, W * 0.5, 570);

    // 下段：STAGE & 現在の投入額面 (BET)
    ctx.fillStyle = '#9db4e8';
    ctx.font = '900 34px monospace';
    ctx.fillText('STAGE ' + (data.rogue ? data.rogue.stage : 1), W * 0.5, 760);

    ctx.fillStyle = '#74c0fc';
    ctx.font = '900 36px monospace';
    ctx.fillText('BET ' + formatCompactMedalLabel(betVal), W * 0.5, 845);

    leftOddsTex.needsUpdate = true;
  }

  /**
   * 右レール天面の WIN 表示（残り払い出し枚数）を描画する
   */
  function renderRightStockRailCanvas(data) {
    if (!rightStockCtx || !rightStockTex) {
      return;
    }
    const ctx = rightStockCtx;
    const W = 256;
    const H = 1024;

    ctx.fillStyle = '#1e2640';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#d4a13d';
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    ctx.fillStyle = '#ffd166';
    ctx.font = '900 46px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WIN', W * 0.5, 220);

    ctx.fillStyle = '#101526';
    ctx.fillRect(22, 280, W - 44, 170);
    ctx.strokeStyle = displayWinCount > 0 ? '#ff6b6b' : '#58688a';
    ctx.lineWidth = 8;
    ctx.strokeRect(22, 280, W - 44, 170);

    ctx.fillStyle = displayWinCount > 0 ? '#ffe066' : '#8b9dc3';
    ctx.font = '900 52px monospace';
    ctx.fillText(formatCompactMedalLabel(displayWinCount), W * 0.5, 368);

    const stock = data.rogue ? data.rogue.sugorokuStock : 0;
    ctx.fillStyle = '#a5d8ff';
    ctx.font = '900 38px monospace';
    ctx.fillText('STOCK', W * 0.5, 560);

    for (let i = 0; i < 8; i += 1) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 56 + col * 84;
      const by = 630 + row * 78;
      ctx.fillStyle = stock >= i + 1 ? '#ffd43b' : '#2a334d';
      ctx.fillRect(bx, by, 58, 52);
      ctx.strokeStyle = stock >= i + 1 ? '#fff3bf' : '#4a5878';
      ctx.lineWidth = 5;
      ctx.strokeRect(bx, by, 58, 52);
    }

    rightStockTex.needsUpdate = true;
  }

  function drawMonitorTopBar(ctx, data) {
    fillRoundRect(ctx, 24, 20, 250, 84, 20, '#fff5cc', '#f0bf3d', 5);
    ctx.fillStyle = '#8a6400';
    ctx.font = '800 22px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('MEDAL', 44, 45);
    ctx.fillStyle = '#4f3600';
    ctx.font = '900 42px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(data.medals), 254, 70);

    fillRoundRect(ctx, 294, 20, 424, 84, 20, '#ffffff', '#e6c6f2', 4);
    ctx.fillStyle = '#49385c';
    ctx.font = '900 26px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('MEDAL PUSHER', 318, 52);
    ctx.fillStyle = '#8c78a3';
    ctx.font = '700 17px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.fillText('3D TEMPLATE', 320, 82);

    // 隠しデバッグ解除用トロフィー領域（u: 0.54〜0.72 維持）
    ctx.font = '36px "Segoe UI Emoji", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏆', 610, 62);

    fillRoundRect(ctx, 738, 20, 262, 84, 20, '#e8fff5', '#68d3ac', 5);
    ctx.fillStyle = '#206b50';
    ctx.font = '800 20px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('JACKPOT', 756, 44);
    ctx.fillStyle = '#14523c';
    ctx.font = '900 38px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(data.jpPool.toFixed(1), 982, 72);
  }

  function drawMonitorReelsArea(ctx, data) {
    const slotEnabled = Boolean(ConfigMod.CONFIG.features && ConfigMod.CONFIG.features.enableSlot);
    const modeBg = '#f2e6fa';
    const frameBorder = '#d1a8eb';

    fillRoundRect(ctx, 24, 122, 976, 326, 26, modeBg, frameBorder, 6);

    fillRoundRect(ctx, 356, 134, 312, 38, 19, '#ffffff', frameBorder, 3);
    ctx.fillStyle = '#6f5b87';
    ctx.font = '900 20px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(slotEnabled ? 'SIMPLE 3-REEL SLOT' : 'CUSTOM DISPLAY AREA', 512, 154);

    if (!slotEnabled) {
      // enableSlot=false 時のカスタム画面プレースホルダー（デバッグ解除用の r1/r2/r3 UVクリック領域は維持）
      fillRoundRect(ctx, 84, 190, 856, 232, 22, '#ffffff', '#d8c5eb', 5);
      ctx.fillStyle = '#5a4970';
      ctx.font = '900 34px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CUSTOM GAME MONITOR', 512, 268);

      ctx.fillStyle = '#8b79a3';
      ctx.font = '700 21px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
      ctx.fillText('タイトル固有のミニゲーム・ステータス表示に差し替えて使用してください', 512, 322);
      ctx.fillStyle = '#a292b8';
      ctx.font = '700 18px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
      ctx.fillText('config.js の features.enableSlot = true で簡易スロットサンプルを有効化', 512, 366);
    } else {
      const reelWidth = 236;
      const reelHeight = 240;
      const reelY = 186;
      const reelXs = [108, 394, 680];
      const rowStepPx = 112;

      reelXs.forEach(function drawSingleReelWindow(rx, idx) {
        fillRoundRect(ctx, rx, reelY, reelWidth, reelHeight, 20, '#ffffff', '#c9a3e3', 5);

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx + 6, reelY + 6, reelWidth - 12, reelHeight - 12);
        ctx.clip();

        const offsetVal = monitorReelState.scrollOffsets[idx];
        const baseIndex = Math.floor(offsetVal);
        const frac = offsetVal - baseIndex;
        const centerX = rx + reelWidth * 0.5;
        const centerY = reelY + reelHeight * 0.5;

        for (let d = -2; d <= 2; d += 1) {
          // 上から下へ滑らかに正回転するよう (d + frac) 方向へスクロール
          const symNum = ((((baseIndex - d) - 1) % 9) + 9) % 9 + 1;
          const drawY = centerY + (d + frac) * rowStepPx;
          const distNorm = Math.min(1, Math.abs(drawY - centerY) / (reelHeight * 0.55));
          const alpha = Math.max(0.2, 1 - distNorm * 0.65);
          const fontSize = Math.round(112 - distNorm * 44);

          ctx.globalAlpha = alpha;
          ctx.font = '900 ' + fontSize + 'px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (symNum === 7) {
            ctx.fillStyle = '#e63946';
          } else if (symNum % 2 === 1) {
            ctx.fillStyle = '#d97706';
          } else {
            ctx.fillStyle = '#4e4166';
          }
          ctx.fillText(String(symNum), centerX, drawY);
        }

        ctx.globalAlpha = 1;
        const topShade = ctx.createLinearGradient(0, reelY, 0, reelY + 54);
        topShade.addColorStop(0, 'rgba(220, 200, 240, 0.58)');
        topShade.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = topShade;
        ctx.fillRect(rx, reelY, reelWidth, 54);

        const botShade = ctx.createLinearGradient(0, reelY + reelHeight - 54, 0, reelY + reelHeight);
        botShade.addColorStop(0, 'rgba(255, 255, 255, 0)');
        botShade.addColorStop(1, 'rgba(220, 200, 240, 0.58)');
        ctx.fillStyle = botShade;
        ctx.fillRect(rx, reelY + reelHeight - 54, reelWidth, 54);

        ctx.strokeStyle = 'rgba(255, 130, 175, 0.45)';
        ctx.lineWidth = 4;
        ctx.strokeRect(rx + 10, centerY - 52, reelWidth - 20, 104);

        ctx.restore();
      });
    }

    // モニター上段右側の常設WIN枚数カウンターバッジ
    const hasWin = displayWinCount > 0;
    fillRoundRect(
      ctx,
      696,
      132,
      280,
      42,
      21,
      hasWin ? '#fff0a6' : '#f4eef9',
      hasWin ? '#f0a500' : '#d5c1e3',
      hasWin ? 4 : 3
    );
    ctx.fillStyle = hasWin ? '#8a5500' : '#857499';
    ctx.font = '800 20px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('WIN', 718, 154);

    ctx.fillStyle = hasWin ? '#5e3400' : '#7b6a8f';
    ctx.font = '900 28px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(displayWinCount), 956, 154);
  }

  function drawMonitorBottomBar(ctx, data) {
    fillRoundRect(ctx, 24, 464, 976, 152, 22, '#f7fbff', '#b9d9f7', 5);

    const stockedKruun =
      MedalPusherTemplate.Lottery3D && typeof MedalPusherTemplate.Lottery3D.getStockedKruunCount === 'function'
        ? MedalPusherTemplate.Lottery3D.getStockedKruunCount()
        : 0;

    if (stockedKruun > 0) {
      fillRoundRect(ctx, 336, 480, 352, 44, 22, '#f3e5ff', '#b57cff', 3);
      ctx.fillStyle = '#5a2ca0';
      ctx.font = '800 24px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🌀 クルーン待機中 (' + stockedKruun + ')', 512, 503);
    } else {
      ctx.fillStyle = '#3c5a78';
      ctx.font = '800 24px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ボールを手前へ落として物理クルーン抽選！', 512, 503);
    }

    ctx.fillStyle = '#4a3d60';
    ctx.font = '800 26px "M PLUS Rounded 1c", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      '投入: ' + data.stats.totalInserted + '枚  ／  抽選: ' + data.stats.kruunCount + '回  ／  JP獲得: ' + data.stats.jpWins + '回',
      512,
      566
    );
  }

  function sync3DBackMonitorReels(symbols3, scrollOffsets3, spinning3) {
    for (let i = 0; i < 3; i += 1) {
      if (symbols3 && symbols3[i] !== undefined) {
        monitorReelState.symbols[i] = symbols3[i];
      }
      if (scrollOffsets3 && scrollOffsets3[i] !== undefined) {
        monitorReelState.scrollOffsets[i] = scrollOffsets3[i];
      } else if (symbols3 && symbols3[i] !== undefined) {
        monitorReelState.scrollOffsets[i] = Number(symbols3[i]) || 1;
      }
      if (spinning3 && spinning3[i] !== undefined) {
        monitorReelState.spinning[i] = Boolean(spinning3[i]);
      }
    }
    markBackMonitorDirty();
  }

  /**
   * 互換用スタブ（WIN枚数表示は queuePayoutMedals / 払い出し消化で一元管理）
   * @param {number} _amount
   */
  function addDisplayWin(_amount) {
    // 意図的に no-op（落下メダル誤加算を防止）
  }

  /**
   * 数値を 1 / 10 / 100 / 1K / 10K / 100K / 1M のコンパクト表記へ変換する
   * @param {number} val
   * @returns {string}
   */
  function formatCompactMedalLabel(val) {
    const n = Math.max(0, Math.floor(Number(val) || 0));
    if (n >= 1000000) {
      return (n % 1000000 === 0 ? (n / 1000000) : (n / 1000000).toFixed(1)) + 'M';
    }
    if (n >= 1000) {
      return (n % 1000 === 0 ? (n / 1000) : (n / 1000).toFixed(1)) + 'K';
    }
    return String(n);
  }

  /**
   * 額面ごとのピクセルアート調メダルマテリアル配列をキャッシュ生成する (NearestFilter)
   * @param {number} value
   */
  function getMedalMaterialsForValue(value) {
    const THREE = global.THREE;
    const denom = Math.max(1, Math.floor(Number(value) || 1));
    if (medalMatCache.has(denom)) {
      return medalMatCache.get(denom);
    }

    // 額面別カラーパレット (1:金, 10:青銀, 100:翠緑, 1K:紅, 10K:紫, 100K+:虹金)
    let pal = { rim: '#c9931a', bg: '#f2c14e', inner: '#ffd966', ring: '#9e6b00', text: '#4a2e00' };
    if (denom >= 100000) {
      pal = { rim: '#ff4da6', bg: '#ffe066', inner: '#fff5b8', ring: '#7b2cbf', text: '#3a005c' };
    } else if (denom >= 10000) {
      pal = { rim: '#7b2cbf', bg: '#9d4edd', inner: '#c77dff', ring: '#3c096c', text: '#ffffff' };
    } else if (denom >= 1000) {
      pal = { rim: '#c92a2a', bg: '#fa5252', inner: '#ff8787', ring: '#5c0000', text: '#fff5f5' };
    } else if (denom >= 100) {
      pal = { rim: '#0ca678', bg: '#20c997', inner: '#63e6be', ring: '#084c37', text: '#052b1f' };
    } else if (denom >= 10) {
      pal = { rim: '#1971c2', bg: '#339af0', inner: '#74c0fc', ring: '#0b325c', text: '#ffffff' };
    }

    const label = formatCompactMedalLabel(denom);
    const tex = createPixelCanvasTexture(64, 64, function drawMedalPx(ctx, w, h) {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = pal.ring;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(32, 32, 27, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = pal.inner;
      ctx.beginPath();
      ctx.arc(32, 32, 21, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.text;
      const fontSize = label.length >= 4 ? 16 : label.length === 3 ? 20 : label.length === 2 ? 26 : 30;
      ctx.font = 'bold ' + fontSize + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 32, 33);
    });

    const rimMat = new THREE.MeshStandardMaterial({
      color: pal.rim,
      emissive: pal.ring,
      emissiveIntensity: denom >= 10 ? 0.25 : 0.08,
      metalness: 0.45,
      roughness: 0.34
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: pal.ring,
      emissiveIntensity: denom >= 10 ? 0.14 : 0.04,
      metalness: 0.28,
      roughness: 0.40
    });
    const mats = [rimMat, faceMat, faceMat];
    medalMatCache.set(denom, mats);
    return mats;
  }

  /**
   * 1/100圧縮払い出しルールで額面分解しキューへ積む（合計額面がamountと厳密一致）
   * - 1,000未満: 1メダル
   * - 1,000〜9,999: 10メダル（端数は1メダル）
   * - 10,000〜99,999: 100メダル（端数は10, 1メダル）
   * - 100,000〜999,999: 1Kメダル（端数は100, 10, 1メダル）
   * - 以降も約1/100の10の累乗で圧縮
   * @param {number} amount
   * @param {boolean} _capSmallShower
   */
  function enqueueDenominationMedals(amount, _capSmallShower) {
    let remaining = Math.max(0, Math.floor(Number(amount) || 0));
    if (remaining <= 0) {
      return;
    }
    let denom = 1;
    if (remaining >= 1000) {
      const digits = Math.floor(Math.log10(remaining));
      denom = Math.pow(10, Math.max(1, digits - 2));
    }
    while (denom >= 1 && remaining > 0) {
      const cnt = Math.floor(remaining / denom);
      // 1/100圧縮ルールでも極端な枚数にならないよう上位から順番に積む
      for (let i = 0; i < cnt; i += 1) {
        payoutMedalQueue.push(denom);
      }
      remaining -= cnt * denom;
      denom = Math.floor(denom / 10);
    }
    payoutDisplayCapped = false;
  }

  function updateJpPayoutOverlayUi(completed) {
    if (!jpOverlayEl) {
      return;
    }
    if (!activeJpPayoutKind) {
      jpOverlayEl.classList.add('is-hidden');
      return;
    }
    jpOverlayEl.classList.remove('is-hidden');
    jpOverlayEl.dataset.jpKind = activeJpPayoutKind;
    if (jpTitleEl) {
      jpTitleEl.textContent = '🌟 JACKPOT PAYOUT!! 🌟';
    }
    if (jpSubEl) {
      if (completed) {
        jpSubEl.textContent = '🎉 払い出し完了！合計 ' + jpPayoutTotalWin + ' WIN 🎉';
      } else {
        const nextDenom = payoutMedalQueue.length > 0 ? payoutMedalQueue[0] : 1;
        const coinLabel = formatCompactMedalLabel(nextDenom) + 'WINメダル';
        jpSubEl.textContent = '払い出し中：残り ' + jpPayoutRemainingWin + ' / ' + jpPayoutTotalWin + ' WIN（' + coinLabel + '）';
      }
    }
  }

  /**
   * 未払い出しキューとWIN残り枚数表示・JP演出を即時クリアする
   */
  function clearPayoutQueue() {
    payoutMedalQueue.length = 0;
    payoutDisplayCapped = false;
    displayWinCount = 0;
    activeJpPayoutKind = null;
    jpPayoutTotalWin = 0;
    jpPayoutRemainingWin = 0;
    jpPayoutCompleteHoldSec = 0;
    jpPayoutAnimSec = 0;
    pendingJpCompleteCb = null;
    updateJpPayoutOverlayUi(false);
    markBackMonitorDirty();
  }

  function buildChuckerGate() {
    // 手前下のチェッカーリングは不要のため生成しない
    chuckerGroup = null;
    chuckerRingMat = null;
  }

  function createRaycasterFromClientPos(clientX, clientY) {
    if (!renderer || !camera) {
      return null;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const THREE = global.THREE;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    return raycaster;
  }

  function bindCanvasPointerEvents() {
    if (!renderer || !renderer.domElement) {
      return;
    }
    const canvas = renderer.domElement;
    let draggingGaugeSide = 0;

    canvas.addEventListener('pointerdown', function onPointerDown(ev) {
      if (ev.button !== 0) {
        return;
      }
      if (typeof callbacks.onPowerGaugePointerDown === 'function') {
        const gaugeRay = createRaycasterFromClientPos(ev.clientX, ev.clientY);
        if (gaugeRay) {
          const hitSide = callbacks.onPowerGaugePointerDown(gaugeRay);
          if (hitSide === -1 || hitSide === 1) {
            draggingGaugeSide = hitSide;
            pointerIsDown = false;
            return;
          }
        }
      }
      if (check3DMonitorClick(ev.clientX, ev.clientY)) {
        return;
      }
      pointerIsDown = true;
      lastPointerClientX = ev.clientX;
      lastPointerClientY = ev.clientY;
      dragRepeatTimerSec = 0;
      tryPlayerInsertAtClientPos(ev.clientX, ev.clientY);
    });

    canvas.addEventListener('pointermove', function onPointerMove(ev) {
      if (draggingGaugeSide !== 0) {
        if (typeof callbacks.onPowerGaugePointerMove === 'function') {
          const gaugeRay = createRaycasterFromClientPos(ev.clientX, ev.clientY);
          if (gaugeRay) {
            callbacks.onPowerGaugePointerMove(gaugeRay, draggingGaugeSide);
          }
        }
        return;
      }
      if (!pointerIsDown) {
        return;
      }
      lastPointerClientX = ev.clientX;
      lastPointerClientY = ev.clientY;
    });

    const stopPointer = function onPointerStop() {
      draggingGaugeSide = 0;
      pointerIsDown = false;
    };
    global.addEventListener('pointerup', stopPointer);
    global.addEventListener('pointercancel', stopPointer);
  }

  function check3DMonitorClick(clientX, clientY) {
    if (!renderer || !camera || !backMonitorMesh) {
      return false;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return false;
    }
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    const THREE = global.THREE;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const hits = raycaster.intersectObjects([backMonitorMesh], false);
    if (hits.length === 0) {
      return false;
    }

    const uv = hits[0].uv;
    if (!uv) {
      return true;
    }
    const u = uv.x;
    const vTop = 1 - uv.y;

    if (vTop >= 0.02 && vTop <= 0.18) {
      if (u >= 0.02 && u <= 0.28) {
        if (callbacks.onDebugTargetClick) {
          callbacks.onDebugTargetClick('medal');
        }
        return true;
      }
      if (u > 0.54 && u <= 0.72) {
        if (callbacks.onDebugTargetClick) {
          callbacks.onDebugTargetClick('trophy');
        }
        return true;
      }
    }

    if (vTop >= 0.28 && vTop <= 0.68) {
      if (u >= 0.10 && u <= 0.34) {
        if (callbacks.onDebugTargetClick) {
          callbacks.onDebugTargetClick('r1');
        }
        return true;
      }
      if (u >= 0.38 && u <= 0.62) {
        if (callbacks.onDebugTargetClick) {
          callbacks.onDebugTargetClick('r2');
        }
        return true;
      }
      if (u >= 0.66 && u <= 0.90) {
        if (callbacks.onDebugTargetClick) {
          callbacks.onDebugTargetClick('r3');
        }
        return true;
      }
    }

    return true;
  }

  function tryPlayerInsertAtClientPos(clientX, clientY) {
    if (!StateMod.canInsertMedal() || !renderer) {
      pointerIsDown = false;
      return false;
    }
    if (manualInsertCooldownSec > 0) {
      return false;
    }

    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return false;
    }

    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    const side = normX < 0.5 ? -1 : 1;

    if (typeof callbacks.onBoardPointerInput === 'function') {
      manualInsertCooldownSec = 0.095;
      return callbacks.onBoardPointerInput(side);
    }

    const ndcX = normX * 2 - 1;
    const ndcY = -normY * 2 + 1;
    const THREE = global.THREE;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

    const dropPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.6);
    const hitPoint = new THREE.Vector3();
    let targetX = ndcX * 4.5;
    if (raycaster.ray.intersectPlane(dropPlane, hitPoint)) {
      targetX = hitPoint.x;
    }
    const clampedX = Math.max(-3.7, Math.min(3.7, targetX));

    return insertPlayerMedalAtX(clampedX);
  }

  /**
   * 背面パチンコ7チェッカー通過後に、スロープから上段プッシャーへ消費済み物理メダルを落とす
   * @param {number} chuckerX
   * @param {number} [medalValue=1]
   */
  function spawnMedalFromPachinkoChucker(chuckerX, medalValue) {
    const pCfg = ConfigMod.CONFIG.physics;
    const clampedX = Math.max(-3.9, Math.min(3.9, Number(chuckerX) || 0));
    const safeZ = FIELD.backWallZ + pCfg.medalRadius + 0.12;
    const resolvedVal = Math.max(1, Math.floor(Number(medalValue) || 1));
    spawnMedalEntity(clampedX, 1.48, safeZ, true, {
      vx: (Math.random() - 0.5) * 0.45,
      vy: -1.1,
      vz: 1.55,
      wx: (Math.random() - 0.5) * 3,
      wy: (Math.random() - 0.5) * 3,
      wz: (Math.random() - 0.5) * 2
    }, resolvedVal);
  }

  /**
   * アイテムバフによる一時的なプッシャー物理変更を適用する
   * @param {{ blockSideHoles?: boolean, speedMultiplier?: number }} mods
   */
  function setTemporaryPusherModifiers(mods) {
    if (!mods) {
      return;
    }
    tempBlockSideHoles = Boolean(mods.blockSideHoles);
    const nextMult = Number(mods.speedMultiplier);
    tempPusherSpeedMult = Number.isFinite(nextMult) && nextMult > 0 ? nextMult : 1.0;
    updateSideHoles();
  }

  /**
   * 指定座標(X, オプションZ)へプレイヤー所持メダルを1枚消費して投入する
   * @param {number} dropX
   * @param {number} [overrideZ]
   * @returns {boolean}
   */
  function insertPlayerMedalAtX(dropX, overrideZ) {
    if (!StateMod.canInsertMedal()) {
      return false;
    }
    if (!StateMod.addMedals(-1)) {
      StateMod.runtime.autoInsertEnabled = false;
      if (callbacks.onMedalShortage) {
        callbacks.onMedalShortage();
      }
      return false;
    }

    manualInsertCooldownSec = 0.085;
    const clampedX = Math.max(-3.7, Math.min(3.7, dropX));
    // 背面壁(Z=-4.35) + メダル半径(0.68) + 余白(0.04) = -3.63 より必ず手前（スロット真下）へ投入
    const minSafeInsertZ = FIELD.backWallZ + ConfigMod.CONFIG.physics.medalRadius + 0.04;
    const insertZ = typeof overrideZ === 'number'
      ? Math.max(minSafeInsertZ, Math.min(-0.8, overrideZ))
      : Math.max(minSafeInsertZ, FIELD.insertBaseZ + (Math.random() - 0.5) * 0.2);
    spawnMedalEntity(clampedX, 3.33, insertZ, true);

    StateMod.recordMedalInserted();
    markBackMonitorDirty();
    if (callbacks.onMedalInserted) {
      callbacks.onMedalInserted();
    }
    return true;
  }

  /**
   * プッシャー最前進ピーク時に設定枚数（1〜10枚）を一括投入する
   * @param {number} requestedCount
   * @returns {number}
   */
  function triggerAutoBurstDrop(requestedCount) {
    if (!StateMod.canInsertMedal()) {
      return 0;
    }
    const gCfg = ConfigMod.CONFIG.game;
    const count = Math.max(
      gCfg.minAutoBurstCount,
      Math.min(gCfg.maxAutoBurstCount, Math.round(requestedCount))
    );

    let inserted = 0;
    if (count <= 5) {
      for (let i = 0; i < count; i += 1) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const x = -3.4 + t * 6.8 + (Math.random() - 0.5) * 0.12;
        const z = FIELD.insertBaseZ + (Math.random() - 0.5) * 0.16;
        if (!insertPlayerMedalAtX(x, z)) {
          break;
        }
        inserted += 1;
      }
    } else {
      const backRowCount = Math.ceil(count / 2);
      const frontRowCount = count - backRowCount;
      for (let i = 0; i < backRowCount; i += 1) {
        const t = backRowCount === 1 ? 0.5 : i / (backRowCount - 1);
        const x = -3.4 + t * 6.8 + (Math.random() - 0.5) * 0.1;
        if (!insertPlayerMedalAtX(x, -3.6)) {
          break;
        }
        inserted += 1;
      }
      for (let j = 0; j < frontRowCount; j += 1) {
        const t = frontRowCount === 1 ? 0.5 : j / (frontRowCount - 1);
        const x = -3.0 + t * 6.0 + (Math.random() - 0.5) * 0.1;
        if (!insertPlayerMedalAtX(x, -2.85)) {
          break;
        }
        inserted += 1;
      }
    }
    return inserted;
  }

  /**
   * 初期状態で盤面上にメダルを敷き詰める
   */
  function populateInitialFieldMedals() {
    const count = ConfigMod.CONFIG.game.initialFieldMedals;
    const pCfg = ConfigMod.CONFIG.physics;
    const upperMinZ = FIELD.backWallZ + pCfg.medalRadius + 0.15;
    const upperCount = Math.floor(count * 0.3);
    const midCount = Math.floor(count * 0.25);
    for (let i = 0; i < count; i += 1) {
      let x = (Math.random() - 0.5) * 7.2;
      let y = 0.22;
      let z = 2.0;
      if (i < upperCount) {
        y = 1.12 + (i % 2) * 0.18;
        z = upperMinZ + Math.random() * Math.max(1.2, 0.2 - upperMinZ);
      } else if (i < upperCount + midCount) {
        y = 0.22 + (i % 2) * 0.22;
        z = 1.95 + Math.random() * 4.05;
      } else {
        // 手前エッジ付近に多めに配置して初期から押し出し感を演出
        x = (Math.random() - 0.5) * 6.4;
        y = 0.22 + (i % 3) * 0.23;
        z = 6.0 + Math.random() * (FIELD.frontDropZ - 6.35);
      }
      spawnMedalEntity(x, y, z, false);
    }
  }

  /**
   * メダル物理エンティティを1枚生成する（coinPhysMat使用、1/10/100/1K/...WIN対応）
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @param {boolean} giveSlightTilt
   * @param {{ vx: number, vy: number, vz: number, wx: number, wy: number, wz: number }} [customMotion]
   * @param {number} [medalValue]
   */
  function spawnMedalEntity(x, y, z, giveSlightTilt, customMotion, medalValue) {
    const THREE = global.THREE;
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    const resolvedValue = Math.max(1, Math.floor(Number(medalValue) || 1));

    if (activeMedals.length >= pCfg.maxActiveMedals) {
      removeOutOfBoundsOrOldestMedal();
    }

    const mat = getMedalMaterialsForValue(resolvedValue);
    const mesh = new THREE.Mesh(sharedMedalGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const body = new CANNON.Body({
      mass: pCfg.medalMass,
      material: coinPhysMat,
      linearDamping: 0.02,
      angularDamping: 0.14
    });

    const cylShape = new CANNON.Cylinder(
      pCfg.medalRadius,
      pCfg.medalRadius,
      pCfg.medalThickness,
      14
    );
    const qRot = new CANNON.Quaternion();
    qRot.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    body.addShape(cylShape, new CANNON.Vec3(0, 0, 0), qRot);

    body.position.set(x, y, z);
    if (customMotion) {
      body.quaternion.setFromEuler(
        (Math.random() - 0.5) * 0.45,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.45
      );
      body.velocity.set(customMotion.vx, customMotion.vy, customMotion.vz);
      body.angularVelocity.set(customMotion.wx, customMotion.wy, customMotion.wz);
    } else if (giveSlightTilt) {
      body.quaternion.setFromEuler(
        (Math.random() - 0.5) * 0.16,
        Math.random() * Math.PI,
        (Math.random() - 0.5) * 0.16
      );
      body.velocity.set((Math.random() - 0.5) * 0.18, -1.0, 0.35);
    }

    world.addBody(body);
    activeMedals.push({
      body: body,
      mesh: mesh,
      chuckerChecked: false,
      ageSec: 0,
      medalValue: resolvedValue
    });
  }

  /**
   * 枚数上限到達時、盤面外へ落下中・番外のメダルを最優先で削除する（台の上の5/50WINメダルも保護）
   */
  function removeOutOfBoundsOrOldestMedal() {
    if (activeMedals.length === 0) {
      return;
    }
    const halfW = FIELD.lowerWidth * 0.5;
    let targetIdx = -1;
    let lowestY = Infinity;

    // 1. まず完全に盤面外／落下中のメダルを優先検索（最も低い位置のものから）
    for (let i = 0; i < activeMedals.length; i += 1) {
      const pos = activeMedals[i].body.position;
      const isOut =
        pos.y < -0.1 ||
        Math.abs(pos.x) > halfW ||
        pos.z > FIELD.frontDropZ ||
        pos.z < FIELD.backWallZ - 0.2;
      if (isOut && pos.y < lowestY) {
        lowestY = pos.y;
        targetIdx = i;
      }
    }

    // 2. 番外が1枚もない場合、まず最古の1WINメダルを削除し、5/50WINメダルを保護する
    if (targetIdx < 0) {
      for (let i = 0; i < activeMedals.length; i += 1) {
        if (activeMedals[i].medalValue === 1) {
          targetIdx = i;
          break;
        }
      }
    }

    // 3. すべて高額メダルの場合のみ最古を削除
    removeMedalAtIndex(targetIdx >= 0 ? targetIdx : 0);
  }

  function removeMedalAtIndex(idx) {
    const target = activeMedals[idx];
    if (!target) {
      return;
    }
    world.removeBody(target.body);
    scene.remove(target.mesh);
    activeMedals.splice(idx, 1);
  }

  function queuePayoutMedals(count) {
    const num = Math.max(0, Math.floor(Number(count) || 0));
    if (num <= 0) {
      return;
    }
    displayWinCount += num;
    if (typeof StateMod.recordStatMax === 'function') {
      StateMod.recordStatMax('maxSingleWin', num);
    }
    // 額面圧縮と残りWINの完全一致を保証するため、常に累計displayWinCount全体からキューを再分解する
    payoutMedalQueue.length = 0;
    enqueueDenominationMedals(displayWinCount, false);
    markBackMonitorDirty();
  }

  /**
   * JP獲得時の盤上全額払い出し＆専用祝福演出を開始する（ダイレクト加算は一切しない）
   * 払い出し完了までボールは盤面に出さず、完了後に通常BGMへ戻してボールを排出する
   * @param {'grow' | 'rainbow' | 'jackpot'} kind
   * @param {number} amount
   * @param {(() => void) | null} [onCompleteCb]
   */
  function startJpPayout(kind, amount, onCompleteCb) {
    const num = Math.max(0, Math.floor(Number(amount) || 0));
    if (num <= 0) {
      if (typeof onCompleteCb === 'function') {
        onCompleteCb();
      }
      return;
    }
    // 払い出し中は盤面のボールを退避・非表示にしておく
    ballActiveOnField = false;
    ballRailRollActive = false;
    if (ballMesh) {
      ballMesh.visible = false;
    }
    if (ballBody) {
      ballBody.collisionResponse = true;
      ballBody.velocity.set(0, 0, 0);
      ballBody.position.set(0, 10, -10);
    }

    activeJpPayoutKind = 'jackpot';
    jpPayoutTotalWin = num;
    jpPayoutRemainingWin = num;
    jpPayoutCompleteHoldSec = 0;
    jpPayoutAnimSec = 0;
    pendingJpCompleteCb = typeof onCompleteCb === 'function' ? onCompleteCb : null;
    displayWinCount += num;
    if (typeof StateMod.recordStatMax === 'function') {
      StateMod.recordStatMax('maxSingleWin', num);
    }
    payoutMedalQueue.length = 0;
    enqueueDenominationMedals(displayWinCount, false);
    updateJpPayoutOverlayUi(false);
    markBackMonitorDirty();
  }

  function isJpPayoutActive() {
    return Boolean(activeJpPayoutKind);
  }

  /**
   * ボール種別（'rock': 岩石ボール / 'sp': SPボール）ごとのピクセルテクスチャを生成する
   * @param {'rock'|'sp'} kind
   */
  function createBallTextureForKind(kind) {
    return createPixelCanvasTexture(64, 32, function drawBallPx(ctx, w, h) {
      if (kind === 'rock') {
        // 岩石ボール：茶・グレーのゴツゴツしたドット模様
        ctx.fillStyle = '#6c5c52';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#8b7768';
        ctx.fillRect(4, 4, 16, 10);
        ctx.fillRect(28, 12, 18, 12);
        ctx.fillRect(48, 2, 12, 12);
        ctx.fillStyle = '#4e423a';
        ctx.fillRect(16, 18, 14, 10);
        ctx.fillRect(40, 20, 14, 8);
        ctx.fillRect(0, 12, 8, 8);
        ctx.fillStyle = '#a8978a';
        ctx.fillRect(8, 6, 6, 4);
        ctx.fillRect(32, 14, 6, 4);
      } else {
        // SPボール：黄金＆虹ストライプのドット模様
        ctx.fillStyle = '#fff3bf';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffd43b';
        ctx.fillRect(0, 8, w, 16);
        ctx.fillStyle = '#ff6b6b';
        ctx.fillRect(0, 12, w, 4);
        ctx.fillStyle = '#74c0fc';
        ctx.fillRect(0, 16, w, 4);
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 4; i += 1) {
          ctx.fillRect(6 + i * 16, 10, 4, 4);
          ctx.fillRect(10 + i * 16, 18, 4, 4);
        }
      }
    });
  }

  /**
   * 転がりが視認しやすいボールメッシュを生成する
   * @param {number} radius
   * @param {'rock'|'sp'} [kind='sp']
   */
  function createTestBallMesh(radius, kind) {
    const THREE = global.THREE;
    const resolvedKind = kind === 'rock' ? 'rock' : 'sp';
    const tex = createBallTextureForKind(resolvedKind);
    const geo = new THREE.SphereGeometry(radius, 24, 18);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: resolvedKind === 'sp' ? '#6e4f00' : '#1f1814',
      emissiveIntensity: resolvedKind === 'sp' ? 0.28 : 0.05,
      roughness: resolvedKind === 'rock' ? 0.85 : 0.22,
      metalness: resolvedKind === 'rock' ? 0.05 : 0.35
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * 盤面上のボールを消去・非表示化する
   */
  function clearFieldBall() {
    ballActiveOnField = false;
    ballRailRollActive = false;
    activeBallKind = 'none';
    if (ballMesh) {
      ballMesh.visible = false;
    }
    if (ballBody) {
      ballBody.collisionResponse = true;
      ballBody.velocity.set(0, 0, 0);
      ballBody.position.set(0, 10, -10);
    }
  }

  function getActiveBallKind() {
    return activeBallKind;
  }

  /**
   * 指定種別のボール（'rock' | 'sp'）をスロープレーンから盤面へ投入する
   * @param {'rock'|'sp'|boolean} [kind='sp']
   */
  function spawnOrResetFieldBall(kind) {
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    /** @type {'rock'|'sp'} */
    const resolvedKind = kind === 'rock' ? 'rock' : 'sp';

    if (!ballMesh) {
      ballMesh = createTestBallMesh(pCfg.ballRadius, resolvedKind);
      scene.add(ballMesh);
    } else {
      if (ballMesh.material) {
        if (ballMesh.material.map && typeof ballMesh.material.map.dispose === 'function') {
          ballMesh.material.map.dispose();
        }
        ballMesh.material.map = createBallTextureForKind(resolvedKind);
        ballMesh.material.emissive.set(resolvedKind === 'sp' ? '#6e4f00' : '#1f1814');
        ballMesh.material.emissiveIntensity = resolvedKind === 'sp' ? 0.28 : 0.05;
        ballMesh.material.roughness = resolvedKind === 'rock' ? 0.85 : 0.22;
        ballMesh.material.metalness = resolvedKind === 'rock' ? 0.05 : 0.35;
        ballMesh.material.needsUpdate = true;
      }
      ballMesh.visible = true;
    }
    activeBallKind = resolvedKind;

    if (!ballBody) {
      ballBody = new CANNON.Body({
        mass: pCfg.ballMass,
        material: ballPhysMat,
        linearDamping: 0.28,
        angularDamping: 0.22
      });
      ballBody.addShape(new CANNON.Sphere(pCfg.ballRadius));
      world.addBody(ballBody);
    } else {
      ballBody.mass = pCfg.ballMass;
      ballBody.linearDamping = 0.28;
      ballBody.angularDamping = 0.22;
      if (typeof ballBody.updateMassProperties === 'function') {
        ballBody.updateMassProperties();
      }
    }

    // 左サイド上空のボール排出レーン入口から転がして盤面へ投入
    ballBody.position.set(BALL_RAIL.startX, BALL_RAIL.startY, BALL_RAIL.startZ);
    ballBody.velocity.set(0, 0, 0);
    ballBody.angularVelocity.set(0, 0, 0);
    ballBody.quaternion.set(0, 0, 0, 1);
    ballBody.collisionResponse = false;
    ballMesh.position.set(BALL_RAIL.startX, BALL_RAIL.startY, BALL_RAIL.startZ);
    ballMesh.quaternion.set(0, 0, 0, 1);

    ballActiveOnField = true;
    ballRailRollActive = true;
    ballRailElapsedSec = 0;
    ballRailCurrentDurSec = BALL_RAIL.rollDurationSec * (0.92 + Math.random() * 0.16);
    ballNearEdgeAnnounced = false;
    ballStallTimerSec = 0;

    markBackMonitorDirty();
  }

  /**
   * 毎フレームの物理＆描画更新（world.step(1 / 60, dt, 3) 維持）
   * @param {number} rawDt
   */
  function update(rawDt) {
    if (!world || !renderer || !scene || !camera) {
      return;
    }

    const pCfg = ConfigMod.CONFIG.physics;
    const dt = Math.min(pCfg.maxDeltaSec, Math.max(0.001, rawDt));

    if (manualInsertCooldownSec > 0) {
      manualInsertCooldownSec = Math.max(0, manualInsertCooldownSec - dt);
    }


    if (!StateMod.canInsertMedal()) {
      pointerIsDown = false;
    } else {
      handlePointerDragRepeat(dt);
      handleQueuedPayoutDispense(dt);
    }

    const physicsActive = StateMod.runtime.phase === 'pusher' && !StateMod.runtime.pusherPaused;

    if (physicsActive) {
      updateKinematicPusher(dt);
      updateChuckerMotion(dt);
      // 要件厳守: world.step(1 / 60, dt, 3) を維持
      world.step(1 / 60, dt, 3);
      syncMedalsAndCheckDrops(dt);
      syncBallAndCheckDrop(dt);
    } else if (ballMesh && ballBody) {
      ballMesh.position.set(ballBody.position.x, ballBody.position.y, ballBody.position.z);
      ballMesh.quaternion.set(ballBody.quaternion.x, ballBody.quaternion.y, ballBody.quaternion.z, ballBody.quaternion.w);
    }

    if (backMonitorDirty) {
      renderBackMonitorCanvas();
    }

    renderer.render(scene, camera);
  }

  function handlePointerDragRepeat(dt) {
    if (!pointerIsDown) {
      return;
    }
    dragRepeatTimerSec += dt;
    if (dragRepeatTimerSec >= 0.16) {
      dragRepeatTimerSec = 0;
      tryPlayerInsertAtClientPos(lastPointerClientX, lastPointerClientY);
    }
  }

  function launchSinglePayoutMedal(medalVal, side) {
    const startX = side * (FIELD.lowerWidth * 0.5 + 1.8);
    const startY = 4.6;
    const startZ = 5.6;

    const targetX = -side * (Math.random() * 1.4) + side * (0.6 + Math.random() * 1.8);
    const targetY = 1.65;
    const targetZ = -3.1 + (Math.random() - 0.5) * 0.9;

    const flightSec = 0.62;
    const g = ConfigMod.CONFIG.physics.gravityY;
    const dampingComp = 1.02;

    const vx = ((targetX - startX) / flightSec) * dampingComp;
    const vz = ((targetZ - startZ) / flightSec) * dampingComp;
    const vy = ((targetY - startY - 0.5 * g * flightSec * flightSec) / flightSec) * dampingComp;

    const wx = (Math.random() - 0.5) * 4;
    const wy = (Math.random() - 0.5) * 6;
    const wz = -side * (4 + Math.random() * 3);

    spawnMedalEntity(startX, startY, startZ, true, {
      vx: vx,
      vy: vy,
      vz: vz,
      wx: wx,
      wy: wy,
      wz: wz
    }, medalVal);
  }

  function handleQueuedPayoutDispense(dt) {
    if (activeJpPayoutKind) {
      jpPayoutAnimSec += dt;
    }

    if (payoutMedalQueue.length <= 0) {
      if (activeJpPayoutKind) {
        jpPayoutCompleteHoldSec += dt;
        updateJpPayoutOverlayUi(true);
        if (jpPayoutCompleteHoldSec >= 1.2) {
          activeJpPayoutKind = null;
          jpPayoutTotalWin = 0;
          jpPayoutRemainingWin = 0;
          jpPayoutCompleteHoldSec = 0;
          updateJpPayoutOverlayUi(false);
          const audioMod = MedalPusherTemplate.Audio;
          if (audioMod && typeof audioMod.syncBgmWithPhase === 'function') {
            audioMod.syncBgmWithPhase(StateMod.runtime.phase, false);
          }
          const doneCb = pendingJpCompleteCb;
          pendingJpCompleteCb = null;
          if (doneCb) {
            doneCb();
          } else if (!ballActiveOnField) {
            spawnOrResetFieldBall();
          }
          markBackMonitorDirty();
        }
      }
      return;
    }

    payoutSpawnCooldownSec -= dt;
    if (payoutSpawnCooldownSec > 0) {
      return;
    }
    payoutSpawnCooldownSec = activeJpPayoutKind ? 0.12 : 0.1;

    const burstCount = activeJpPayoutKind && payoutMedalQueue.length >= 160 ? 2 : 1;
    const audioMod = MedalPusherTemplate.Audio;
    if (audioMod && typeof audioMod.playSe === 'function') {
      audioMod.playSe('payout');
    }

    for (let b = 0; b < burstCount && payoutMedalQueue.length > 0; b += 1) {
      const remainingBeforePop = payoutMedalQueue.length;
      const medalVal = payoutMedalQueue.shift() || 1;

      if (remainingBeforePop <= 1) {
        displayWinCount = 0;
        payoutDisplayCapped = false;
      } else {
        displayWinCount = Math.max(0, displayWinCount - medalVal);
      }

      if (activeJpPayoutKind && jpPayoutRemainingWin > 0) {
        jpPayoutRemainingWin = Math.max(0, jpPayoutRemainingWin - medalVal);
      }

      // 左右手前から交互に放物線を描いて上段プッシャーへ打ち込む
      const side = payoutLaunchSide;
      payoutLaunchSide *= -1;
      launchSinglePayoutMedal(medalVal, side);
    }

    if (activeJpPayoutKind) {
      updateJpPayoutOverlayUi(false);
    }
    markBackMonitorDirty();
  }

  /**
   * 上段プッシャーを pusherSpeed / pusherAmplitude / pusherBaseZ / pusherTiltDegrees で駆動する
   * @param {number} dt
   */
  function updateKinematicPusher(dt) {
    if (!pusherBody || !pusherMesh) {
      return;
    }
    const CANNON = global.CANNON;
    const pCfg = ConfigMod.CONFIG.physics;
    const omega = pCfg.pusherSpeed * tempPusherSpeedMult;
    const amp = pCfg.pusherAmplitude;
    const tiltRad = (pCfg.pusherTiltDegrees * Math.PI) / 180;

    const prevPhase = pusherPhase;
    pusherPhase += omega * dt;

    const nextZ = pCfg.pusherBaseZ + Math.sin(pusherPhase) * amp;
    const velZ = amp * omega * Math.cos(pusherPhase);

    pusherBody.position.set(0, FIELD.pusherCenterY, nextZ);
    pusherBody.velocity.set(0, 0, velZ);
    pusherBody.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), tiltRad);

    pusherMesh.position.copy(pusherBody.position);
    pusherMesh.rotation.x = tiltRad;

    const prevPeakIndex = Math.floor((prevPhase - Math.PI * 0.5) / (Math.PI * 2));
    const currPeakIndex = Math.floor((pusherPhase - Math.PI * 0.5) / (Math.PI * 2));
    if (currPeakIndex > prevPeakIndex && StateMod.runtime.autoInsertEnabled && StateMod.canInsertMedal()) {
      const burst = StateMod.getData().settings.autoBurstCount;
      if (typeof callbacks.onAutoBurstRequest === 'function') {
        callbacks.onAutoBurstRequest(burst);
      } else {
        triggerAutoBurstDrop(burst);
      }
    }
  }

  function updateChuckerMotion(dt) {
    if (!chuckerGroup) {
      return;
    }
    chuckerPhase += dt * 1.65;
    chuckerGroup.position.x = Math.sin(chuckerPhase) * 1.15;

    if (chuckerFlashSec > 0 && chuckerRingMat) {
      chuckerFlashSec = Math.max(0, chuckerFlashSec - dt);
      chuckerRingMat.emissiveIntensity = chuckerFlashSec > 0 ? 0.95 : 0.32;
    }
  }

  function syncMedalsAndCheckDrops(dt) {
    for (let i = activeMedals.length - 1; i >= 0; i -= 1) {
      const m = activeMedals[i];
      m.ageSec += dt;
      const pos = m.body.position;
      const quat = m.body.quaternion;

      m.mesh.position.set(pos.x, pos.y, pos.z);
      m.mesh.quaternion.set(quat.x, quat.y, quat.z, quat.w);

      // 左右の横穴スリットから盤面外へ落ちたメダル、または背面壁裏へ外れたメダルは即座に番外ロスト回収
      const halfW = FIELD.lowerWidth * 0.5;
      const isSideDropped = Math.abs(pos.x) > halfW + 0.45 && pos.y < -0.15;
      const isBackEscaped = pos.z < FIELD.backWallZ - 0.6;
      if (isSideDropped || isBackEscaped) {
        removeMedalAtIndex(i);
        if (callbacks.onMedalSideLoss) {
          callbacks.onMedalSideLoss();
        }
        continue;
      }

      if (pos.y < -2.3) {
        const isFrontValidWin = pos.z >= FIELD.frontDropZ - 0.25 && Math.abs(pos.x) <= halfW + 0.45;
        const winVal = m.medalValue || 1;
        removeMedalAtIndex(i);
        if (isFrontValidWin) {
          StateMod.addMedals(winVal);
          markBackMonitorDirty();
          if (callbacks.onMedalFrontWin) {
            callbacks.onMedalFrontWin(winVal);
          }
        } else if (callbacks.onMedalSideLoss) {
          callbacks.onMedalSideLoss();
        }
      }
    }
  }

  function syncBallAndCheckDrop(dt) {
    if (!ballActiveOnField || !ballBody || !ballMesh) {
      return;
    }

    const pos = ballBody.position;
    const vel = ballBody.velocity;
    const ang = ballBody.angularVelocity;
    const radius = ConfigMod.CONFIG.physics.ballRadius;

    // 排出レーン上を重力加速度的に転がり下り、終端からそのままの速度・回転で自然な放物線落下へ移行
    if (ballRailRollActive) {
      ballRailElapsedSec += dt;
      const dur = Math.max(0.5, ballRailCurrentDurSec);
      const rawT = Math.min(1, ballRailElapsedSec / dur);
      const easeU = 0.28 * rawT + 0.72 * rawT * rawT;

      const prevX = pos.x;
      const prevY = pos.y;
      const prevZ = pos.z;
      const dx = BALL_RAIL.endX - BALL_RAIL.startX;
      const dy = BALL_RAIL.endY - BALL_RAIL.startY;
      const dz = BALL_RAIL.endZ - BALL_RAIL.startZ;
      const nextX = BALL_RAIL.startX + dx * easeU;
      const nextY = BALL_RAIL.startY + dy * easeU;
      const nextZ = BALL_RAIL.startZ + dz * easeU;

      pos.set(nextX, nextY, nextZ);
      vel.set(0, 0, 0);
      ang.set(0, 0, 0);

      // レーン移動に合わせてリアルに転がり回転させる
      const stepDx = nextX - prevX;
      const stepDy = nextY - prevY;
      const stepDz = nextZ - prevZ;
      const stepDist3D = Math.hypot(stepDx, stepDy, stepDz);
      const stepHoriz = Math.hypot(stepDx, stepDz);
      if (stepHoriz > 0.0001 && global.CANNON) {
        const dQ = new global.CANNON.Quaternion();
        dQ.setFromAxisAngle(
          new global.CANNON.Vec3(stepDz / stepHoriz, 0, -stepDx / stepHoriz),
          stepDist3D / Math.max(0.2, radius)
        );
        const nextQ = dQ.mult(ballBody.quaternion);
        nextQ.normalize();
        ballBody.quaternion.set(nextQ.x, nextQ.y, nextQ.z, nextQ.w);
      }

      ballMesh.position.set(pos.x, pos.y, pos.z);
      ballMesh.quaternion.set(ballBody.quaternion.x, ballBody.quaternion.y, ballBody.quaternion.z, ballBody.quaternion.w);

      if (rawT >= 1) {
        // レーン終端での解析的速度ベクトル (du/dt = (0.28 + 1.44) / dur) をそのまま物理エンジンへ連続引き継ぎ
        const duDt = (0.28 + 1.44) / dur;
        const releaseScale = 0.72;
        const exitVx = dx * duDt * releaseScale;
        const exitVy = dy * duDt * releaseScale;
        const exitVz = dz * duDt * releaseScale;
        ballRailRollActive = false;
        ballBody.collisionResponse = true;
        vel.set(exitVx, exitVy, exitVz);
        ang.set(exitVz / Math.max(0.2, radius), 0, -exitVx / Math.max(0.2, radius));
      }
      return;
    }

    const speed = Math.hypot(vel.x, vel.y, vel.z);

    // 盤面接地中に水平移動している際、滑走せず自然に転がり回転するよう角速度を緩やかに同期
    if (pos.y < 2.1 && pos.y > 0.2 && (Math.abs(vel.x) > 0.02 || Math.abs(vel.z) > 0.02)) {
      const targetWx = vel.z / Math.max(0.2, radius);
      const targetWz = -vel.x / Math.max(0.2, radius);
      const blend = Math.min(1, dt * 8.0);
      ang.x += (targetWx - ang.x) * blend;
      ang.z += (targetWz - ang.z) * blend;
    }

    if (pos.z > 0.3 && Math.abs(pos.x) > FIELD.lowerWidth * 0.5 - 0.35) {
      const sign = pos.x > 0 ? 1 : -1;
      pos.x = sign * (FIELD.lowerWidth * 0.5 - 0.45);
      vel.x = -sign * 1.5;
    }

    ballMesh.position.set(pos.x, pos.y, pos.z);
    ballMesh.quaternion.set(ballBody.quaternion.x, ballBody.quaternion.y, ballBody.quaternion.z, ballBody.quaternion.w);

    if (pos.y < -1.15 && pos.z >= FIELD.frontDropZ - 0.5) {
      const fellKind = activeBallKind;
      clearFieldBall();

      if (callbacks.onBallFellToKruun) {
        callbacks.onBallFellToKruun(fellKind);
      }
      return;
    }

    if (pos.y < -3.0 || Math.abs(pos.z) > FIELD.frontDropZ + 4.5) {
      const curKind = activeBallKind === 'rock' ? 'rock' : 'sp';
      spawnOrResetFieldBall(curKind);
      return;
    }

    if (speed < 0.03 && pos.y > 1.35) {
      ballStallTimerSec += dt;
      if (ballStallTimerSec >= ConfigMod.CONFIG.physics.ballStallNudgeSec) {
        ballStallTimerSec = 0;
        ballBody.velocity.set(0, -0.5, 1.8);
      }
    } else {
      ballStallTimerSec = 0;
    }
  }

  function handleResize() {
    if (!containerEl || !renderer || !camera) {
      return;
    }
    const w = containerEl.clientWidth || 800;
    const h = containerEl.clientHeight || 600;
    camera.aspect = w / Math.max(1, h);
    if (StateMod.runtime.phase === 'pusher') {
      applyCameraPreset(currentCameraPreset);
    }
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  /**
   * 3D背面モニターの4隅を2Dビューポート座標へ投影し、金枠内に必ず収まる内接矩形を返す
   */
  function getMonitorScreenRect() {
    if (!backMonitorMesh || !camera || !renderer || !containerEl) {
      return { left: 0, top: 0, width: 0, height: 0, visible: false };
    }
    const THREE = global.THREE;
    const w = containerEl.clientWidth || renderer.domElement.clientWidth || 800;
    const h = containerEl.clientHeight || renderer.domElement.clientHeight || 600;
    const hw = MONITOR.planeW * 0.5;
    const hh = MONITOR.planeH * 0.5;

    if (backMonitorMesh.parent && typeof backMonitorMesh.parent.updateMatrixWorld === 'function') {
      backMonitorMesh.parent.updateMatrixWorld(true);
    }
    backMonitorMesh.updateWorldMatrix(true, false);

    // [0]: 左上, [1]: 右上, [2]: 左下, [3]: 右下
    const corners = [
      new THREE.Vector3(-hw, hh, 0),
      new THREE.Vector3(hw, hh, 0),
      new THREE.Vector3(-hw, -hh, 0),
      new THREE.Vector3(hw, -hh, 0)
    ];

    const projected = [];
    for (let i = 0; i < corners.length; i += 1) {
      corners[i].applyMatrix4(backMonitorMesh.matrixWorld);
      corners[i].project(camera);
      if (corners[i].z < -1 || corners[i].z > 1) {
        return { left: 0, top: 0, width: 0, height: 0, visible: false };
      }
      projected.push({
        x: (corners[i].x * 0.5 + 0.5) * w,
        y: (-corners[i].y * 0.5 + 0.5) * h
      });
    }

    const tl = projected[0];
    const tr = projected[1];
    const bl = projected[2];
    const br = projected[3];

    // 4隅の内接矩形を取り、さらに2px相当の内側余白を設けて金枠から絶対にはみ出さないようにする
    const padX = 2;
    const padY = 2;
    const left = Math.max(tl.x, bl.x) + padX;
    const right = Math.min(tr.x, br.x) - padX;
    const top = Math.max(tl.y, tr.y) + padY;
    const bottom = Math.min(bl.y, br.y) - padY;

    const rectW = Math.max(0, right - left);
    const rectH = Math.max(0, bottom - top);
    const visible = StateMod.runtime.phase === 'pusher' && rectW > 60 && rectH > 30;
    return {
      left: left,
      top: top,
      width: rectW,
      height: rectH,
      visible: visible
    };
  }

  /**
   * 3Dクルーン抽選機などが同一WebGLシーン・カメラを共有するためのコンテキスト取得ヘルパー
   */
  function getThreeContext() {
    return {
      scene: scene,
      camera: camera,
      renderer: renderer
    };
  }

  /**
   * テスト・診断用に現在のプッシャー・傾き・ContactMaterial状態スナップショットを返す
   */
  function getDebugGeometrySnapshot() {
    const pCfg = ConfigMod.CONFIG.physics;
    const amp = pCfg.pusherAmplitude;
    const queuedVals = { v1: 0, v5: 0, v50: 0 };
    for (let i = 0; i < payoutMedalQueue.length; i += 1) {
      const qv = payoutMedalQueue[i];
      if (qv === 50) queuedVals.v50 += 1;
      else if (qv === 5) queuedVals.v5 += 1;
      else queuedVals.v1 += 1;
    }
    const activeVals = { v1: 0, v5: 0, v50: 0 };
    for (let i = 0; i < activeMedals.length; i += 1) {
      const av = activeMedals[i].medalValue;
      if (av === 50) activeVals.v50 += 1;
      else if (av === 5) activeVals.v5 += 1;
      else activeVals.v1 += 1;
    }
    return {
      backWallZ: FIELD.backWallZ,
      pusherMaxForwardRearEdgeZ: pCfg.pusherBaseZ + amp - FIELD.upperDepth * 0.5,
      pusherMaxForwardFrontEdgeZ: pCfg.pusherBaseZ + amp + FIELD.upperDepth * 0.5,
      pusherMeshRotationX: pusherMesh ? pusherMesh.rotation.x : 0,
      pusherBodyQuaternion: pusherBody
        ? { x: pusherBody.quaternion.x, y: pusherBody.quaternion.y, z: pusherBody.quaternion.z, w: pusherBody.quaternion.w }
        : null,
      contactMaterials: {
        coinStage: contactCoinStage ? { f: contactCoinStage.friction, r: contactCoinStage.restitution } : null,
        coinCoin: contactCoinCoin ? { f: contactCoinCoin.friction, r: contactCoinCoin.restitution } : null,
        coinPusher: contactCoinPusher ? { f: contactCoinPusher.friction, r: contactCoinPusher.restitution } : null
      },
      worldContactCount: world && Array.isArray(world.contactmaterials) ? world.contactmaterials.length : 0,
      pusherPhase: pusherPhase,
      pusherAmplitude: pCfg.pusherAmplitude,
      pusherStroke: pCfg.pusherAmplitude * 2,
      activeMedalCount: activeMedals.length,
      displayWinCount: displayWinCount,
      activeJpPayoutKind: activeJpPayoutKind,
      jpPayoutRemainingWin: jpPayoutRemainingWin,
      jpPayoutTotalWin: jpPayoutTotalWin,
      queuedMedalCount: payoutMedalQueue.length,
      queuedMedalValues: queuedVals,
      activeMedalValues: activeVals,
      guideWireBottomY: 0.98,
      hasSideRailDisplays: Boolean(leftOddsTex && rightStockTex),
      monitorCenterY: MONITOR.centerY,
      frontSlopeHeight: Number(pCfg.frontSlopeHeight) || 0,
      chackerSizePercent: Number(pCfg.chackerSizePercent) || 80,
      sideHoleSizePercent: Number.isFinite(Number(pCfg.sideHoleSizePercent)) ? Number(pCfg.sideHoleSizePercent) : 100,
      sideHoleHeight: Number.isFinite(Number(pCfg.sideHoleHeight)) ? Number(pCfg.sideHoleHeight) : 0.34,
      sideHoleOpenLength: (FIELD.frontDropZ + 0.35 - FIELD.sideWallEndZ) * ((Number.isFinite(Number(pCfg.sideHoleSizePercent)) ? Number(pCfg.sideHoleSizePercent) : 100) / 100),
      sideHoleBlockerVisible: Boolean(leftSideHoleBlockerMesh && leftSideHoleBlockerMesh.visible),
      chackerHalfOuter: pCfg.ballRadius * 1.1 * ((Number(pCfg.chackerSizePercent) || 80) / 80),
      frontSlopeAngleRad: Math.atan2(Math.max(0, Number(pCfg.frontSlopeHeight) || 0), Math.max(0.4, pCfg.medalRadius * 2)),
      hasFrontSlopes: Boolean(leftSlopeMesh && rightSlopeMesh && leftSlopeBody && rightSlopeBody),
      ballMass: ballBody ? ballBody.mass : pCfg.ballMass,
      ballActiveOnField: ballActiveOnField,
      ballRailRollActive: ballRailRollActive,
      frontDropZ: FIELD.frontDropZ,
      lowerDepth: FIELD.lowerDepth,
      lastBallSpawnY: 1.32
    };
  }

  MedalPusherTemplate.PhysicsPusher = {
    init: init,
    initPhysics: initPhysics,
    applyPhysicsParameters: applyPhysicsParameters,
    updateFrontSlopesAndChacker: updateFrontSlopesAndChacker,
    updateSideHoles: updateSideHoles,
    update: update,
    applyCameraPreset: applyCameraPreset,
    insertPlayerMedalAtX: insertPlayerMedalAtX,
    triggerAutoBurstDrop: triggerAutoBurstDrop,
    queuePayoutMedals: queuePayoutMedals,
    startJpPayout: startJpPayout,
    isJpPayoutActive: isJpPayoutActive,
    clearPayoutQueue: clearPayoutQueue,
    spawnMedalEntity: spawnMedalEntity,
    spawnMedalFromPachinkoChucker: spawnMedalFromPachinkoChucker,
    setTemporaryPusherModifiers: setTemporaryPusherModifiers,
    removeOutOfBoundsOrOldestMedal: removeOutOfBoundsOrOldestMedal,
    spawnOrResetFieldBall: spawnOrResetFieldBall,
    clearFieldBall: clearFieldBall,
    getActiveBallKind: getActiveBallKind,
    createTestBallMesh: createTestBallMesh,
    sync3DBackMonitorReels: sync3DBackMonitorReels,
    addDisplayWin: addDisplayWin,
    markBackMonitorDirty: markBackMonitorDirty,
    getMonitorScreenRect: getMonitorScreenRect,
    formatCompactMedalLabel: formatCompactMedalLabel,
    createPixelCanvasTexture: createPixelCanvasTexture,
    getDebugGeometrySnapshot: getDebugGeometrySnapshot,
    getThreeContext: getThreeContext,
    handleResize: handleResize
  };
})(window);
