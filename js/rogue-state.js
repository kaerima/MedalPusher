// @ts-check
/**
 * @file rogue-state.js
 * @description PusherQuestプロトタイプ：100マスマップ・すごろく移動・バトル・ミッション・スキル・アイテム・インフレ管理
 */

(function initRogueStateModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {'normal'|'battle'|'shop'|'result'} RogueMode
   * @typedef {'start'|'medal'|'treasure'|'enemy'|'mission'|'shop'|'boss'} MapTileType
   * @typedef {'idle'|'rolling'|'jumping'|'landWait'|'slidingLeft'} SugorokuPhase
   * @typedef {'miss'|'attack'|'crit'|'skill'} BattleChuckerKind
   * @typedef {'boulder'|'snipe'|'barrage'} MissionType
   */

  // バトル時7チェッカー構成ベース定義: 攻撃×2 / ミス×3 / 会心×1 / スキル×1
  const BATTLE_CHUCKER_LAYOUT = Object.freeze([
    { kind: 'miss', label: 'ミス', color: '#4d5b7a', text: '#d8e3f8' },
    { kind: 'attack', label: '攻撃', color: '#d94848', text: '#fff5f5' },
    { kind: 'miss', label: 'ミス', color: '#4d5b7a', text: '#d8e3f8' },
    { kind: 'crit', label: '会心', color: '#f59f00', text: '#2b1800' },
    { kind: 'miss', label: 'ミス', color: '#4d5b7a', text: '#d8e3f8' },
    { kind: 'attack', label: '攻撃', color: '#d94848', text: '#fff5f5' },
    { id: 'skill', kind: 'skill', label: 'スキル', color: '#7950f2', text: '#f3f0ff' }
  ]);

  // 現在のバトル時7チェッカー配置（バトル開始時・毎ターン終了時にシャッフル）
  let currentBattleChuckerLayout = BATTLE_CHUCKER_LAYOUT.slice();

  function shuffleBattleChuckerLayout() {
    const prevKey = currentBattleChuckerLayout.map(function (c) { return c.kind; }).join(',');
    let next = BATTLE_CHUCKER_LAYOUT.slice();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      next = BATTLE_CHUCKER_LAYOUT.slice();
      for (let i = next.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = next[i];
        next[i] = next[j];
        next[j] = tmp;
      }
      if (next.map(function (c) { return c.kind; }).join(',') !== prevKey) {
        break;
      }
    }
    currentBattleChuckerLayout = next;
  }

  // 通常時すごろくチャンス判定チェッカー（左から2・4・6番目 → 0始まり index 1, 3, 5）
  const NORMAL_CHANCE_INDICES = Object.freeze([1, 3, 5]);

  /** @type {Array<{ index: number, type: MapTileType, iconPath: string | null }>} */
  let mapTiles = [];
  let builtSeed = -1;
  let builtStage = -1;

  /** @type {RogueMode} */
  let mode = 'normal';

  // すごろく演出ステート
  const sugoroku = {
    /** @type {SugorokuPhase} */
    phase: 'idle',
    diceValue: 1,
    displayFace: 1,
    shuffleTimerSec: 0,
    phaseTimerSec: 0,
    viewBaseStep: 0,
    startStep: 0,
    targetStep: 0,
    movedSteps: 0,
    heroVisualOffset: 0,
    heroJumpHeight: 0,
    pendingEventTile: /** @type {MapTileType | null} */ (null),
    lastDiceBonusText: ''
  };

  // デバッグ強制設定
  let forcedMultiplier = /** @type {number | null} */ (null);
  let forcedDiceValue = /** @type {number | null} */ (null);

  // 一時バフ状態（アイテム効果）
  const buffs = {
    blockSideHolesSec: 0,
    speedUpPusherSec: 0,
    doubleChuckerSec: 0,
    forceSixNext: false,
    doubleMoveNext: false
  };

  // バトル状態
  const battle = {
    active: false,
    isBoss: false,
    enemyName: '',
    enemyImagePath: '',
    enemyHp: 60,
    enemyMaxHp: 60,
    enemyAtk: 14,
    enemyDef: 5,
    enemySpd: 10,
    logText: '',
    heroFlashSec: 0,
    enemyFlashSec: 0,
    lastHitType: '',
    victoryHoldSec: 0,
    victoryTitle: '',
    victoryRewardText: '',
    victoryWasBoss: false
  };

  // ミッション状態
  /** @type {null | {
   *   type: MissionType,
   *   title: string,
   *   desc: string,
   *   timerSec: number,
   *   maxTimerSec: number,
   *   targetChucker: number,
   *   currentHits: number,
   *   goalHits: number
   * }} */
  let activeMission = null;

  // ショップ自動閉鎖タイマー（AUTOプレイ時の詰まり防止）
  let shopAutoLeaveSec = 0;

  // 通知バナー（モニター中央上部）
  let bannerText = 'ようこそ PusherQuest へ！';
  let bannerTimerSec = 4.0;

  // 強くてニューゲーム用リザルト理由
  let resultReason = '';

  // ダーティ通知
  let uiDirty = true;

  /** @type {{
   *   onRequestFieldPayout?: (amount: number, reason: string) => void,
   *   onRequestJpc?: (bonusAmount: number) => void,
   *   onRequestSpawnBall?: (kind?: 'rock'|'sp') => void,
   *   onRequestClearBall?: () => void,
   *   onNotify?: (msg: string) => void,
   *   onBuffModifiersChanged?: (mods: { blockSideHoles: boolean, speedMultiplier: number }) => void,
   *   onStateChanged?: () => void
   * }} */
  let callbacks = {};

  /**
   * シード付き簡易乱数 (LCG)
   * @param {number} seed
   */
  function createSeededRng(seed) {
    let s = (Math.abs(Math.floor(seed)) || 12345) % 2147483647;
    return function next() {
      s = (s * 48271) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  /**
   * 初期化
   * @param {typeof callbacks} eventCallbacks
   */
  function init(eventCallbacks) {
    callbacks = eventCallbacks || {};
    ensureMapGenerated();
    sugoroku.viewBaseStep = StateMod.getData().rogue.step;
    sugoroku.startStep = StateMod.getData().rogue.step;
    sugoroku.targetStep = StateMod.getData().rogue.step;
    uiDirty = true;
  }

  /**
   * 現在のインフレ倍率を返す（4ステージごとに 1 → 2 → 5 → 10 → 20 → 50 → 100 ...）
   * @returns {number}
   */
  function getInflationMultiplier() {
    if (forcedMultiplier !== null && Number.isFinite(forcedMultiplier) && forcedMultiplier > 0) {
      return forcedMultiplier;
    }
    const stage = Math.max(1, StateMod.getData().rogue.stage || 1);
    const tier = Math.floor((stage - 1) / 4);
    const baseSteps = [1, 2, 5];
    return baseSteps[tier % 3] * Math.pow(10, Math.floor(tier / 3));
  }

  /**
   * インフレ率の1/10の投入メダル価値（最低1、10の累乗単位・一度に消費する手持ちメダル数）を返す
   * 1x〜50x: 1 / 100x〜500x: 10 / 1000x〜5000x: 100 / 10000x〜: 1000 ...
   * @returns {number}
   */
  function getInsertMedalValue() {
    const mult = getInflationMultiplier();
    const scaled = mult / 10;
    if (scaled < 10) {
      return 1;
    }
    const pow = Math.floor(Math.log10(scaled) + 1e-9);
    return Math.pow(10, Math.max(0, pow));
  }

  /**
   * 倍率・幸運スキルを考慮した報酬額を計算する共通関数
   * @param {number} baseAmount
   * @param {boolean} [allowLuckyBonus=true]
   * @returns {number}
   */
  function calcScaledReward(baseAmount, allowLuckyBonus) {
    const mult = getInflationMultiplier();
    const rogue = StateMod.getData().rogue;
    const hasLucky =
      allowLuckyBonus !== false &&
      Array.isArray(rogue.equippedSkills) &&
      rogue.equippedSkills.indexOf('lucky_coin') >= 0;
    const skillMult = hasLucky ? 1.5 : 1.0;
    return Math.max(1, Math.round(baseAmount * mult * skillMult));
  }

  /**
   * ステージに応じた敵定義をランダム取得する
   * @param {boolean} isBoss
   */
  function pickEnemyDef(isBoss) {
    const stage = Math.max(1, StateMod.getData().rogue.stage || 1);
    const enemiesCfg = ConfigMod.CONFIG.rogue.enemies;
    const mult = getInflationMultiplier();
    const stageScale = 1 + (stage - 1) * 0.28;

    let def;
    if (stage % 3 === 1) {
      def = isBoss
        ? enemiesCfg.stage1Boss
        : enemiesCfg.stage1[Math.floor(Math.random() * enemiesCfg.stage1.length)];
    } else if (stage % 3 === 2) {
      def = isBoss
        ? enemiesCfg.stage2Boss
        : enemiesCfg.stage2[Math.floor(Math.random() * enemiesCfg.stage2.length)];
    } else {
      def = isBoss
        ? enemiesCfg.stage3Boss
        : enemiesCfg.stage3[Math.floor(Math.random() * enemiesCfg.stage3.length)];
    }

    const hpScaled = Math.max(30, Math.round(def.hp * stageScale * (mult >= 10 ? 1.6 : 1.0)));
    const atkScaled = Math.max(8, Math.round(def.atk * (1 + (stage - 1) * 0.16)));
    return {
      name: isBoss ? 'BOSS ' + def.name : def.name,
      path: def.path,
      hp: hpScaled,
      maxHp: hpScaled,
      atk: atkScaled,
      def: Math.round(def.def * (1 + (stage - 1) * 0.12)),
      spd: def.spd
    };
  }

  /**
   * 100マス（0〜100）マップを生成・保証する
   */
  function ensureMapGenerated() {
    const rogue = StateMod.getData().rogue;
    if (mapTiles.length === 101 && builtSeed === rogue.mapSeed && builtStage === rogue.stage) {
      return;
    }
    builtSeed = rogue.mapSeed;
    builtStage = rogue.stage;
    const rng = createSeededRng(rogue.mapSeed + rogue.stage * 97);
    const treasures = ConfigMod.CONFIG.rogue.treasures;
    const enemiesCfg = ConfigMod.CONFIG.rogue.enemies;
    const stagePool = rogue.stage % 3 === 1
      ? enemiesCfg.stage1
      : rogue.stage % 3 === 2
        ? enemiesCfg.stage2
        : enemiesCfg.stage3;
    const bossDef = rogue.stage % 3 === 1
      ? enemiesCfg.stage1Boss
      : rogue.stage % 3 === 2
        ? enemiesCfg.stage2Boss
        : enemiesCfg.stage3Boss;

    mapTiles = [];
    for (let i = 0; i <= 100; i += 1) {
      if (i === 0) {
        mapTiles.push({ index: i, type: 'start', iconPath: null });
      } else if (i === 50) {
        mapTiles.push({ index: i, type: 'shop', iconPath: null });
      } else if (i === 100) {
        mapTiles.push({ index: i, type: 'boss', iconPath: bossDef.path });
      } else {
        const r = rng();
        if (r < 0.38) {
          mapTiles.push({ index: i, type: 'medal', iconPath: null });
        } else if (r < 0.60) {
          const tPath = treasures[Math.floor(rng() * treasures.length)];
          mapTiles.push({ index: i, type: 'treasure', iconPath: tPath });
        } else if (r < 0.85) {
          const eDef = stagePool[Math.floor(rng() * stagePool.length)];
          mapTiles.push({ index: i, type: 'enemy', iconPath: eDef.path });
        } else {
          mapTiles.push({ index: i, type: 'mission', iconPath: null });
        }
      }
    }
    uiDirty = true;
  }

  function showBanner(msg, sec) {
    bannerText = msg;
    bannerTimerSec = typeof sec === 'number' ? sec : 3.6;
    uiDirty = true;
  }

  function notify(msg) {
    showBanner(msg, 3.6);
    if (callbacks.onNotify) {
      callbacks.onNotify(msg);
    }
  }

  function syncBuffModifiersToPhysics() {
    if (callbacks.onBuffModifiersChanged) {
      callbacks.onBuffModifiersChanged({
        blockSideHoles: buffs.blockSideHolesSec > 0,
        speedMultiplier: buffs.speedUpPusherSec > 0 ? 1.8 : 1.0
      });
    }
  }

  /**
   * 背面7チェッカー通過時の処理
   * @param {number} chuckerIndex 0〜6
   */
  function handlePachinkoChuckerPass(chuckerIndex) {
    const idx = Math.max(0, Math.min(6, Math.floor(chuckerIndex)));

    // 1. ミッション（スナイプ／乱打）の判定
    if (activeMission) {
      if (activeMission.type === 'snipe') {
        const target = activeMission.targetChucker;
        activeMission = null;
        if (idx === target) {
          const win = calcScaledReward(80);
          grantRandomItem(1);
          notify('🎯 スナイプ成功！ +' + win + 'WIN & アイテム獲得');
          if (callbacks.onRequestFieldPayout) {
            callbacks.onRequestFieldPayout(win, 'スナイプ成功');
          }
        } else {
          notify('🎯 スナイプ失敗…（#' + (target + 1) + ' 以外を通過）');
        }
        uiDirty = true;
      } else if (activeMission.type === 'barrage') {
        if (idx === activeMission.targetChucker) {
          activeMission.currentHits += 1;
          notify('🔥 乱打ヒット！ (' + activeMission.currentHits + '/' + activeMission.goalHits + ')');
          if (activeMission.currentHits >= activeMission.goalHits) {
            const win = calcScaledReward(120);
            activeMission = null;
            grantRandomSkillOrItem();
            notify('🔥 乱打クリア！ +' + win + 'WIN');
            if (callbacks.onRequestFieldPayout) {
              callbacks.onRequestFieldPayout(win, '乱打クリア');
            }
          }
          uiDirty = true;
        }
      }
    }

    // 2. バトル時のチェッカー効果
    if (mode === 'battle' && battle.active) {
      handleBattleChucker(idx);
      return;
    }

    // 3. 通常時：左から2・4・6番目 (index 1, 3, 5) で「すごろくチャンス」
    if (mode === 'normal' && NORMAL_CHUCKER_INDEX_CHECK(idx)) {
      const addCount = buffs.doubleChuckerSec > 0 ? 2 : 1;
      for (let i = 0; i < addCount; i += 1) {
        triggerOrStockSugoroku(null);
      }
    }
  }

  function NORMAL_CHUCKER_INDEX_CHECK(idx) {
    return NORMAL_CHANCE_INDICES.indexOf(idx) >= 0;
  }

  /**
   * すごろくチャンスを即発動するかストックに加算する
   * @param {number | null} [overrideDice]
   */
  function triggerOrStockSugoroku(overrideDice) {
    if (mode !== 'normal') {
      return;
    }
    const rogue = StateMod.getData().rogue;
    const cap = ConfigMod.CONFIG.rogue.sugorokuStockCap || 8;

    if (sugoroku.phase === 'idle') {
      startSugorokuRoll(overrideDice);
    } else {
      rogue.sugorokuStock = Math.min(cap, rogue.sugorokuStock + 1);
      StateMod.recordStatMax('maxStockCount', rogue.sugorokuStock);
      StateMod.saveToStorage();
      notify('🎲 すごろくストック +1（保留:' + rogue.sugorokuStock + '）');
      uiDirty = true;
    }
  }

  /**
   * すごろくチャンス抽選を開始する
   * @param {number | null} [overrideDice]
   */
  function startSugorokuRoll(overrideDice) {
    const rogue = StateMod.getData().rogue;
    ensureMapGenerated();
    mode = 'normal';

    let chosenDice;
    if (typeof overrideDice === 'number' && overrideDice >= 1 && overrideDice <= 6) {
      chosenDice = Math.floor(overrideDice);
    } else if (forcedDiceValue !== null && forcedDiceValue >= 1 && forcedDiceValue <= 6) {
      chosenDice = forcedDiceValue;
    } else if (buffs.forceSixNext) {
      chosenDice = 6;
      buffs.forceSixNext = false;
    } else {
      // 幸運値が高いほど大きい目が出やすくなる軽い補正
      const lukBonus = Math.min(0.28, (rogue.luk || 0) * 0.004);
      const r = Math.random();
      if (r < lukBonus) {
        chosenDice = 5 + (Math.random() < 0.5 ? 1 : 0);
      } else {
        chosenDice = Math.floor(Math.random() * 6) + 1;
      }
    }

    let stepsToMove = chosenDice;
    sugoroku.lastDiceBonusText = '';
    if (buffs.doubleMoveNext) {
      stepsToMove = chosenDice * 2;
      buffs.doubleMoveNext = false;
      sugoroku.lastDiceBonusText = ' (2倍!)';
    }

    const startStep = rogue.step;
    let targetStep = Math.min(100, startStep + stepsToMove);
    // 50マス目ショップをまたぐ場合は50マス目で必ず停止
    if (startStep < 50 && targetStep > 50) {
      targetStep = 50;
    }
    if (targetStep > 100) {
      targetStep = 100;
    }

    sugoroku.phase = 'rolling';
    sugoroku.diceValue = chosenDice;
    sugoroku.displayFace = Math.floor(Math.random() * 6) + 1;
    sugoroku.shuffleTimerSec = 0;
    sugoroku.phaseTimerSec = 0;
    sugoroku.viewBaseStep = startStep;
    sugoroku.startStep = startStep;
    sugoroku.targetStep = targetStep;
    sugoroku.movedSteps = Math.max(0, targetStep - startStep);
    sugoroku.heroVisualOffset = 0;
    sugoroku.heroJumpHeight = 0;
    sugoroku.pendingEventTile = null;

    if (MedalPusherTemplate.Audio && typeof MedalPusherTemplate.Audio.playSe === 'function') {
      MedalPusherTemplate.Audio.playSe('slot_start');
    }
    showBanner('🎲 すごろくチャンス抽選中…', 1.4);
    uiDirty = true;
  }

  /**
   * 到着マスイベントを発火する（停止時に1回だけ呼ばれる）
   * @param {number} stepIndex
   */
  function resolveTileEvent(stepIndex) {
    ensureMapGenerated();
    const tile = mapTiles[stepIndex] || { type: 'medal', index: stepIndex, iconPath: null };
    sugoroku.pendingEventTile = tile.type;

    if (tile.type === 'medal') {
      const win = calcScaledReward(20 + Math.floor(Math.random() * 26));
      notify('🪙 WINマス！ +' + win + 'WIN 払い出し');
      if (callbacks.onRequestFieldPayout) {
        callbacks.onRequestFieldPayout(win, 'WINマス');
      }
    } else if (tile.type === 'treasure') {
      const roll = Math.random();
      if (roll < 0.45) {
        const gained = grantRandomSkill();
        notify('🎁 宝箱！ スキル「' + gained.name + '」を獲得');
      } else {
        const itemDef = grantRandomItem(1);
        const win = calcScaledReward(35);
        notify('🎁 宝箱！ 「' + itemDef.name + '」＆ +' + win + 'WIN');
        if (callbacks.onRequestFieldPayout) {
          callbacks.onRequestFieldPayout(win, '宝箱');
        }
      }
    } else if (tile.type === 'mission') {
      const types = /** @type {MissionType[]} */ (['boulder', 'snipe', 'barrage']);
      const chosen = types[Math.floor(Math.random() * types.length)];
      startMission(chosen);
    } else if (tile.type === 'shop') {
      notify('🏪 50マス目 ショップに到着！');
    } else if (tile.type === 'enemy') {
      notify('⚔️ 敵が現れた！ バトル開始！');
    } else if (tile.type === 'boss') {
      notify('👑 100マス目 ボス出現！');
    }
    uiDirty = true;
  }

  /**
   * 1秒後の左スライド完了時のモード遷移
   */
  function finalizeSugorokuSlide() {
    const rogue = StateMod.getData().rogue;
    const arrivedType = sugoroku.pendingEventTile;
    sugoroku.phase = 'idle';
    sugoroku.viewBaseStep = rogue.step;
    sugoroku.heroVisualOffset = 0;
    sugoroku.heroJumpHeight = 0;
    sugoroku.pendingEventTile = null;

    if (arrivedType === 'shop') {
      mode = 'shop';
      shopAutoLeaveSec = StateMod.runtime.autoInsertEnabled ? 6.0 : 0;
      uiDirty = true;
      return;
    }
    if (arrivedType === 'enemy') {
      startBattle(false);
      return;
    }
    if (arrivedType === 'boss') {
      startBattle(true);
      return;
    }

    // ストックがあれば連続ですごろくチャンス開始
    if (rogue.sugorokuStock > 0 && mode === 'normal') {
      rogue.sugorokuStock -= 1;
      StateMod.saveToStorage();
      startSugorokuRoll(null);
    }
    uiDirty = true;
  }

  /**
   * バトル開始
   * @param {boolean} isBoss
   */
  function startBattle(isBoss) {
    const e = pickEnemyDef(Boolean(isBoss));
    mode = 'battle';
    battle.active = true;
    battle.isBoss = Boolean(isBoss);
    battle.enemyName = e.name;
    battle.enemyImagePath = e.path;
    battle.enemyHp = e.hp;
    battle.enemyMaxHp = e.maxHp;
    battle.enemyAtk = e.atk;
    battle.enemyDef = e.def;
    battle.enemySpd = e.spd;
    battle.heroFlashSec = 0;
    battle.enemyFlashSec = 0;
    battle.lastHitType = '';
    battle.victoryHoldSec = 0;
    battle.victoryTitle = '';
    battle.victoryRewardText = '';
    battle.victoryWasBoss = false;
    battle.logText = e.name + ' があらわれた！ 下のチェッカーを狙って攻撃！';
    shuffleBattleChuckerLayout();

    // 素早さ比較で先攻ボーナス（プロトタイプ演出）
    const rogue = StateMod.getData().rogue;
    if (rogue.spd > e.spd) {
      const bonusDmg = Math.max(2, Math.round(rogue.atk * 0.4));
      battle.enemyHp = Math.max(1, battle.enemyHp - bonusDmg);
      battle.logText = '先手必勝！ ' + bonusDmg + 'ダメージ！';
    }
    showBanner(battle.logText, 3.0);
    uiDirty = true;
  }

  /**
   * バトル時のチェッカー処理
   * @param {number} idx 0〜6
   */
  function handleBattleChucker(idx) {
    if (battle.victoryHoldSec > 0) {
      return;
    }
    const rogue = StateMod.getData().rogue;
    const slot = currentBattleChuckerLayout[idx] || currentBattleChuckerLayout[0];
    battle.lastHitType = slot.kind;

    if (slot.kind === 'miss') {
      // 回避率（素早さ・幸運）
      const evadeProb = Math.min(0.45, Math.max(0.05, (rogue.spd - battle.enemySpd) * 0.02 + rogue.luk * 0.008));
      if (Math.random() < evadeProb) {
        battle.logText = 'MISS！ しかし敵の反撃を華麗にかわした！';
        showBanner(battle.logText, 2.2);
      } else {
        const dmg = Math.max(1, Math.round(battle.enemyAtk - rogue.def * 0.55));
        rogue.hp = Math.max(0, rogue.hp - dmg);
        battle.heroFlashSec = 0.35;
        battle.logText = 'MISS！ 反撃で ' + dmg + ' ダメージを受けた！';
        showBanner(battle.logText, 2.2);
        StateMod.saveToStorage();
        if (rogue.hp <= 0) {
          returnToMapStartOnDefeat();
          return;
        }
      }
      shuffleBattleChuckerLayout();
      uiDirty = true;
      return;
    }

    let dmg = 1;
    let label = '';
    if (slot.kind === 'attack') {
      dmg = Math.max(1, Math.round(rogue.atk * (0.9 + Math.random() * 0.25) - battle.enemyDef * 0.25));
      label = '⚔️ 攻撃！ ';
    } else if (slot.kind === 'crit') {
      dmg = Math.max(2, Math.round(rogue.atk * 2.2 - battle.enemyDef * 0.15));
      label = '💥 会心の一撃！ ';
    } else if (slot.kind === 'skill') {
      if (rogue.equippedSkills.indexOf('power_slash') >= 0) {
        dmg = Math.max(3, Math.round(rogue.atk * 3.0));
        label = '✨ 渾身斬り！ ';
      } else if (rogue.equippedSkills.indexOf('heal_aura') >= 0) {
        dmg = Math.max(2, Math.round(rogue.atk * 1.8));
        const heal = Math.round(rogue.maxHp * 0.25);
        rogue.hp = Math.min(rogue.maxHp, rogue.hp + heal);
        label = '💚 癒しの光！ HP+' + heal + ' & ';
      } else {
        dmg = Math.max(2, Math.round(rogue.atk * 1.6));
        label = '✨ スキル攻撃！ ';
      }
    }

    battle.enemyHp = Math.max(0, battle.enemyHp - dmg);
    battle.enemyFlashSec = 0.35;
    battle.logText = label + battle.enemyName + ' に ' + dmg + ' ダメージ！';
    showBanner(battle.logText, 2.4);

    if (battle.enemyHp <= 0) {
      handleBattleVictory();
    } else {
      shuffleBattleChuckerLayout();
    }
    StateMod.saveToStorage();
    uiDirty = true;
  }

  /**
   * 敵・ボス撃破処理（「○○を倒した！」「〇〇win」テロップを2秒間表示してから戻る）
   */
  function handleBattleVictory() {
    const wasBoss = battle.isBoss;
    const reward = wasBoss ? calcScaledReward(120) : calcScaledReward(35);

    battle.victoryHoldSec = 2.0;
    battle.victoryWasBoss = wasBoss;
    battle.victoryTitle = battle.enemyName + ' を倒した！';
    battle.victoryRewardText = reward + ' win';
    battle.enemyHp = 0;

    showBanner(battle.victoryTitle + '  ' + battle.victoryRewardText, 2.2);
    if (callbacks.onRequestFieldPayout) {
      callbacks.onRequestFieldPayout(reward, wasBoss ? 'ボス撃破ボーナス' : '敵撃破ボーナス');
    }
    StateMod.saveToStorage();
    uiDirty = true;
  }

  /**
   * 撃破テロップ2秒経過後に通常マップへ戻り、ボス撃破時はSPボールを投入する
   */
  function finishBattleVictory() {
    const rogue = StateMod.getData().rogue;
    const wasBoss = battle.victoryWasBoss;

    battle.victoryHoldSec = 0;
    battle.victoryTitle = '';
    battle.victoryRewardText = '';
    battle.victoryWasBoss = false;
    battle.active = false;
    mode = 'normal';

    if (wasBoss) {
      rogue.stage += 1;
      rogue.step = 0;
      rogue.hp = rogue.maxHp;
      rogue.mapSeed = Math.floor(Math.random() * 900000) + 100000;
      sugoroku.viewBaseStep = 0;
      ensureMapGenerated();
      notify('✨ ボス討伐！ SPボールが出現！（落とすとクルーンチャンス）');
      if (callbacks.onRequestSpawnBall) {
        callbacks.onRequestSpawnBall('sp');
      }
    }
    StateMod.saveToStorage();
    uiDirty = true;
  }

  /**
   * バトルでHPが0になった時、マップの一番最初（0マス目）へ戻しHPを全回復する
   */
  function returnToMapStartOnDefeat() {
    const rogue = StateMod.getData().rogue;
    battle.active = false;
    mode = 'normal';
    rogue.step = 0;
    rogue.hp = rogue.maxHp;
    sugoroku.phase = 'idle';
    sugoroku.viewBaseStep = 0;
    sugoroku.startStep = 0;
    sugoroku.targetStep = 0;
    sugoroku.movedSteps = 0;
    sugoroku.heroVisualOffset = 0;
    sugoroku.heroJumpHeight = 0;
    sugoroku.pendingEventTile = null;
    StateMod.saveToStorage();
    notify('💀 HPが0になった！ マップの最初（0マス目）に戻された…');
    uiDirty = true;
  }

  /**
   * 敗北リザルト遷移（強くてニューゲーム）
   * @param {string} reason
   */
  function triggerDefeatResult(reason) {
    battle.active = false;
    mode = 'result';
    resultReason = reason;
    showBanner('GAME OVER - 強くてニューゲーム可能', 5.0);
    uiDirty = true;
  }

  /**
   * 強くてニューゲーム実行：所持メダル維持、引継ぎスキル枠+1、ステージ1へ戻る
   */
  function executeNewGamePlus() {
    const rogue = StateMod.getData().rogue;
    const nextCarryCap = Math.min(6, (rogue.skillCarryCapacity || 1) + 1);
    const nextNgCount = (rogue.ngPlusCount || 0) + 1;
    const carriedSkills = rogue.equippedSkills.slice(0, rogue.skillCarryCapacity || 1);
    const fresh = StateMod.createInitialRogueData();

    fresh.ngPlusCount = nextNgCount;
    fresh.skillCarryCapacity = nextCarryCap;
    if (carriedSkills.length > 0) {
      fresh.ownedSkills = Array.from(new Set(carriedSkills));
      fresh.equippedSkills = Array.from(new Set(carriedSkills));
    }
    Object.assign(rogue, fresh);

    mode = 'normal';
    battle.active = false;
    activeMission = null;
    sugoroku.phase = 'idle';
    sugoroku.viewBaseStep = 0;
    sugoroku.heroVisualOffset = 0;
    ensureMapGenerated();
    StateMod.saveToStorage();
    notify('🔄 強くてニューゲーム開始！（周回:' + nextNgCount + ' / スキル引継ぎ枠:' + nextCarryCap + '）');
    uiDirty = true;
  }

  /**
   * ミッション（ミニゲーム）開始
   * @param {MissionType} type
   */
  function startMission(type) {
    if (type === 'boulder') {
      activeMission = {
        type: 'boulder',
        title: '🪨 落石除去ミッション',
        desc: '45秒以内にボールを手前へ落とせ！（失敗時は10WIN）',
        timerSec: 45,
        maxTimerSec: 45,
        targetChucker: -1,
        currentHits: 0,
        goalHits: 1
      };
      if (callbacks.onRequestSpawnBall) {
        callbacks.onRequestSpawnBall('rock');
      }
      notify('🪨 落石除去開始！ 45秒以内に岩石ボールを落とせ！');
    } else if (type === 'snipe') {
      const target = Math.floor(Math.random() * 7);
      activeMission = {
        type: 'snipe',
        title: '🎯 スナイプミッション',
        desc: '次の1発でチェッカー #' + (target + 1) + ' に通せ！',
        timerSec: 60,
        maxTimerSec: 60,
        targetChucker: target,
        currentHits: 0,
        goalHits: 1
      };
      notify('🎯 スナイプ開始！ #' + (target + 1) + ' を1発で狙え！');
    } else {
      const target = Math.floor(Math.random() * 7);
      const goal = 5;
      activeMission = {
        type: 'barrage',
        title: '🔥 乱打ミッション',
        desc: '25秒以内にチェッカー #' + (target + 1) + ' へ ' + goal + '枚通せ！',
        timerSec: 25,
        maxTimerSec: 25,
        targetChucker: target,
        currentHits: 0,
        goalHits: goal
      };
      notify('🔥 乱打開始！ #' + (target + 1) + ' へ ' + goal + '枚通せ！');
    }
    uiDirty = true;
  }

  /**
   * フィールドのボールが前面落下したときに呼ぶ（落石除去ミッション判定）
   * @returns {boolean} true の場合、落石除去ミッションが消費した（通常クルーンはスキップ可）
   */
  function onFieldBallDropped() {
    if (activeMission && activeMission.type === 'boulder') {
      const win = calcScaledReward(100);
      activeMission = null;
      notify('🪨 落石除去クリア！ +' + win + 'WIN');
      if (callbacks.onRequestFieldPayout) {
        callbacks.onRequestFieldPayout(win, '落石除去クリア');
      }
      uiDirty = true;
      return true;
    }
    return false;
  }

  /**
   * ステータス強化（メダル消費）
   * @param {'hp'|'atk'|'def'|'spd'|'luk'} statKey
   * @returns {{ ok: boolean, message: string }}
   */
  function upgradeStat(statKey) {
    const rogue = StateMod.getData().rogue;
    const lv = rogue.statLevels[statKey] || 0;
    const cost = Math.max(10, Math.round(15 + lv * 10));
    if (!StateMod.addMedals(-cost)) {
      return { ok: false, message: 'メダルが不足しています（必要: ' + cost + '枚）' };
    }
    rogue.statLevels[statKey] = lv + 1;
    let label = '';
    if (statKey === 'hp') {
      rogue.maxHp += 30;
      rogue.hp += 30;
      label = '体力+30';
    } else if (statKey === 'atk') {
      rogue.atk += 4;
      label = '攻撃+4';
    } else if (statKey === 'def') {
      rogue.def += 3;
      label = '防御+3';
    } else if (statKey === 'spd') {
      rogue.spd += 2;
      label = '素早さ+2';
    } else if (statKey === 'luk') {
      rogue.luk += 2;
      label = '幸運+2';
    }
    StateMod.saveToStorage();
    uiDirty = true;
    return { ok: true, message: '強化完了！ ' + label + ' (-' + cost + '枚)' };
  }

  /**
   * スキルの着脱を切り替える
   * @param {string} skillId
   * @returns {{ ok: boolean, message: string }}
   */
  function toggleEquipSkill(skillId) {
    const rogue = StateMod.getData().rogue;
    if (rogue.ownedSkills.indexOf(skillId) < 0) {
      return { ok: false, message: '未所持のスキルです' };
    }
    const maxSlots = Math.min(3, Math.max(1, rogue.skillCarryCapacity || 1));
    const idx = rogue.equippedSkills.indexOf(skillId);
    if (idx >= 0) {
      rogue.equippedSkills.splice(idx, 1);
      StateMod.saveToStorage();
      uiDirty = true;
      return { ok: true, message: 'スキルを外しました' };
    }
    if (rogue.equippedSkills.length >= maxSlots) {
      rogue.equippedSkills.shift();
    }
    rogue.equippedSkills.push(skillId);
    StateMod.saveToStorage();
    uiDirty = true;
    return { ok: true, message: 'スキルをセットしました（枠 ' + rogue.equippedSkills.length + '/' + maxSlots + '）' };
  }

  /**
   * アイテムを使用
   * @param {string} itemId
   * @returns {{ ok: boolean, message: string }}
   */
  function useItem(itemId) {
    const rogue = StateMod.getData().rogue;
    const count = rogue.items[itemId] || 0;
    if (count <= 0) {
      return { ok: false, message: 'アイテムを所持していません' };
    }
    rogue.items[itemId] = count - 1;
    let msg = '';
    if (itemId === 'blockSideHoles') {
      buffs.blockSideHolesSec = 30;
      syncBuffModifiersToPhysics();
      msg = '🛡️ 横穴塞ぎ発動！（30秒）';
    } else if (itemId === 'speedUpPusher') {
      buffs.speedUpPusherSec = 30;
      syncBuffModifiersToPhysics();
      msg = '⚡ プッシャースピードアップ！（30秒）';
    } else if (itemId === 'doubleChucker') {
      buffs.doubleChuckerSec = 30;
      msg = '✨ チェッカー効果2倍！（30秒）';
    } else if (itemId === 'directWin') {
      // 排他原則: 手持ちに直接加算し、台払い出しは呼ばない
      const directAmt = calcScaledReward(100);
      StateMod.addMedals(directAmt);
      msg = '💎 ダイレクトWIN！ 手持ち +' + directAmt + '枚';
    } else if (itemId === 'forceSix') {
      buffs.forceSixNext = true;
      msg = '🎲 次のすごろくは必ず「6」！';
    } else if (itemId === 'warpShop') {
      rogue.step = 50;
      sugoroku.viewBaseStep = 50;
      sugoroku.phase = 'idle';
      mode = 'shop';
      shopAutoLeaveSec = StateMod.runtime.autoInsertEnabled ? 6.0 : 0;
      msg = '🏪 50マス目ショップへワープ！';
    } else if (itemId === 'doubleMove') {
      buffs.doubleMoveNext = true;
      msg = '👟 次のすごろくは「2倍進める」！';
    }
    StateMod.saveToStorage();
    notify(msg);
    uiDirty = true;
    return { ok: true, message: msg };
  }

  function grantRandomSkill() {
    const rogue = StateMod.getData().rogue;
    const allSkills = ConfigMod.CONFIG.rogue.skills;
    const pick = allSkills[Math.floor(Math.random() * allSkills.length)];
    if (rogue.ownedSkills.indexOf(pick.id) < 0) {
      rogue.ownedSkills.push(pick.id);
    }
    StateMod.saveToStorage();
    return pick;
  }

  function grantRandomItem(amount) {
    const rogue = StateMod.getData().rogue;
    const allItems = ConfigMod.CONFIG.rogue.items;
    const pick = allItems[Math.floor(Math.random() * allItems.length)];
    rogue.items[pick.id] = (rogue.items[pick.id] || 0) + (amount || 1);
    StateMod.saveToStorage();
    return pick;
  }

  function grantAllDebugSkillsAndItems() {
    const rogue = StateMod.getData().rogue;
    ConfigMod.CONFIG.rogue.skills.forEach(function addS(s) {
      if (rogue.ownedSkills.indexOf(s.id) < 0) {
        rogue.ownedSkills.push(s.id);
      }
    });
    ConfigMod.CONFIG.rogue.items.forEach(function addI(item) {
      rogue.items[item.id] = (rogue.items[item.id] || 0) + 2;
    });
    StateMod.saveToStorage();
    notify('🧰 仮スキル＆仮アイテムを全付与しました');
    uiDirty = true;
  }

  function leaveShop() {
    if (mode !== 'shop') {
      return;
    }
    mode = 'normal';
    shopAutoLeaveSec = 0;
    notify('ショップを出発しました！');
    uiDirty = true;
  }

  function buyShopHeal() {
    const cost = 30;
    if (!StateMod.addMedals(-cost)) {
      notify('メダルが足りません（30枚必要）');
      return;
    }
    const rogue = StateMod.getData().rogue;
    rogue.hp = rogue.maxHp;
    StateMod.saveToStorage();
    notify('❤️ HP全回復！ (-30枚)');
    uiDirty = true;
  }

  function buyShopRandomItem() {
    const cost = 50;
    if (!StateMod.addMedals(-cost)) {
      notify('メダルが足りません（50枚必要）');
      return;
    }
    const item = grantRandomItem(1);
    notify('🛍️ 「' + item.name + '」を購入！ (-50枚)');
    uiDirty = true;
  }

  /**
   * 毎フレーム更新
   * @param {number} rawDt
   */
  function update(rawDt) {
    const dt = Math.min(0.1, Math.max(0, Number(rawDt) || 0));

    if (bannerTimerSec > 0) {
      bannerTimerSec = Math.max(0, bannerTimerSec - dt);
    }
    if (battle.heroFlashSec > 0) {
      battle.heroFlashSec = Math.max(0, battle.heroFlashSec - dt);
      uiDirty = true;
    }
    if (battle.enemyFlashSec > 0) {
      battle.enemyFlashSec = Math.max(0, battle.enemyFlashSec - dt);
      uiDirty = true;
    }

    // 敵・ボス撃破テロップの2秒待機後に通常マップへ復帰
    if (battle.victoryHoldSec > 0) {
      battle.victoryHoldSec = Math.max(0, battle.victoryHoldSec - dt);
      uiDirty = true;
      if (battle.victoryHoldSec <= 0) {
        finishBattleVictory();
      }
    }

    // 一時バフ減算
    let modChanged = false;
    if (buffs.blockSideHolesSec > 0) {
      buffs.blockSideHolesSec = Math.max(0, buffs.blockSideHolesSec - dt);
      if (buffs.blockSideHolesSec === 0) modChanged = true;
    }
    if (buffs.speedUpPusherSec > 0) {
      buffs.speedUpPusherSec = Math.max(0, buffs.speedUpPusherSec - dt);
      if (buffs.speedUpPusherSec === 0) modChanged = true;
    }
    if (buffs.doubleChuckerSec > 0) {
      buffs.doubleChuckerSec = Math.max(0, buffs.doubleChuckerSec - dt);
    }
    if (modChanged) {
      syncBuffModifiersToPhysics();
      uiDirty = true;
    }

    // ショップのAUTO自動出発
    if (mode === 'shop' && StateMod.runtime.autoInsertEnabled) {
      shopAutoLeaveSec = shopAutoLeaveSec > 0 ? shopAutoLeaveSec - dt : 5.0;
      if (shopAutoLeaveSec <= 0) {
        leaveShop();
      }
    }

    // ミッションタイマー
    if (activeMission) {
      activeMission.timerSec = Math.max(0, activeMission.timerSec - dt);
      if (activeMission.timerSec <= 0) {
        const failed = activeMission;
        activeMission = null;
        if (failed.type === 'boulder') {
          notify('🪨 落石除去タイムアップ → 10WIN判定！');
          if (callbacks.onRequestFieldPayout) {
            callbacks.onRequestFieldPayout(10, '落石10WIN');
          }
          if (callbacks.onRequestClearBall) {
            callbacks.onRequestClearBall();
          }
        } else {
          notify(failed.title + ' タイムアップ…');
        }
        uiDirty = true;
      } else {
        uiDirty = true;
      }
    }

    // すごろくアニメーション更新
    const rogue = StateMod.getData().rogue;
    if (sugoroku.phase === 'rolling') {
      sugoroku.phaseTimerSec += dt;
      sugoroku.shuffleTimerSec += dt;
      if (sugoroku.shuffleTimerSec >= 0.065) {
        sugoroku.shuffleTimerSec = 0;
        sugoroku.displayFace = Math.floor(Math.random() * 6) + 1;
      }
      if (sugoroku.phaseTimerSec >= 0.65) {
        sugoroku.displayFace = sugoroku.diceValue;
        sugoroku.phase = 'jumping';
        sugoroku.phaseTimerSec = 0;
        notify('🎲 出目「' + sugoroku.diceValue + '」' + sugoroku.lastDiceBonusText + '！ ' + sugoroku.movedSteps + 'マス移動');
      }
      uiDirty = true;
    } else if (sugoroku.phase === 'jumping') {
      const perStepSec = 0.22;
      sugoroku.phaseTimerSec += dt;
      const totalDur = Math.max(0.01, sugoroku.movedSteps * perStepSec);
      const progressSteps = Math.min(sugoroku.movedSteps, sugoroku.phaseTimerSec / perStepSec);
      const frac = progressSteps - Math.floor(progressSteps);
      sugoroku.heroVisualOffset = progressSteps;
      sugoroku.heroJumpHeight = sugoroku.movedSteps > 0 && sugoroku.phaseTimerSec < totalDur
        ? Math.sin(frac * Math.PI) * 18
        : 0;

      if (sugoroku.phaseTimerSec >= totalDur) {
        sugoroku.heroVisualOffset = sugoroku.movedSteps;
        sugoroku.heroJumpHeight = 0;
        rogue.step = sugoroku.targetStep;
        StateMod.saveToStorage();
        sugoroku.phase = 'landWait';
        sugoroku.phaseTimerSec = 0;
        resolveTileEvent(rogue.step);
      }
      uiDirty = true;
    } else if (sugoroku.phase === 'landWait') {
      // 要件厳守: 停止から1秒後にマップ全体が左へスライド
      sugoroku.phaseTimerSec += dt;
      if (sugoroku.phaseTimerSec >= 1.0) {
        sugoroku.phase = 'slidingLeft';
        sugoroku.phaseTimerSec = 0;
      }
      uiDirty = true;
    } else if (sugoroku.phase === 'slidingLeft') {
      const slideDur = 0.40;
      sugoroku.phaseTimerSec += dt;
      const t = Math.min(1, sugoroku.phaseTimerSec / slideDur);
      const ease = 1 - Math.pow(1 - t, 3);
      sugoroku.viewBaseStep = sugoroku.startStep + (sugoroku.targetStep - sugoroku.startStep) * ease;
      sugoroku.heroVisualOffset = sugoroku.movedSteps * (1 - ease);
      if (t >= 1) {
        finalizeSugorokuSlide();
      }
      uiDirty = true;
    }

    if (uiDirty && callbacks.onStateChanged) {
      callbacks.onStateChanged();
    }
  }

  // デバッグ用ショートカットAPI
  function debugSetMode(targetMode) {
    activeMission = null;
    if (targetMode === 'normal') {
      mode = 'normal';
      battle.active = false;
      sugoroku.phase = 'idle';
      sugoroku.viewBaseStep = StateMod.getData().rogue.step;
      sugoroku.heroVisualOffset = 0;
      notify('🛠️ 通常モードへ切替');
    } else if (targetMode === 'battle') {
      startBattle(false);
    } else if (targetMode === 'boss') {
      startBattle(true);
    } else if (targetMode === 'result') {
      triggerDefeatResult('デバッグ表示（強くてニューゲーム確認）');
    }
    uiDirty = true;
  }

  function debugWarpToStep(stepNum) {
    const rogue = StateMod.getData().rogue;
    const clamped = Math.max(0, Math.min(100, Math.floor(stepNum)));
    rogue.step = clamped;
    sugoroku.phase = 'idle';
    sugoroku.viewBaseStep = clamped;
    sugoroku.heroVisualOffset = 0;
    battle.active = false;
    ensureMapGenerated();
    if (clamped === 50) {
      mode = 'shop';
      shopAutoLeaveSec = 0;
      notify('🛠️ 50マス目（ショップ）へワープ');
    } else if (clamped === 100) {
      startBattle(true);
      notify('🛠️ 100マス目（ボス）へワープ＆開戦');
    } else {
      mode = 'normal';
      notify('🛠️ ' + clamped + 'マス目へワープ');
    }
    StateMod.saveToStorage();
    uiDirty = true;
  }

  function debugSetForcedMultiplier(mult) {
    forcedMultiplier = mult === null || mult <= 0 ? null : Number(mult);
    notify('🛠️ インフレ倍率: ' + (forcedMultiplier ? forcedMultiplier + 'x (固定)' : 'AUTO (' + getInflationMultiplier() + 'x)'));
    uiDirty = true;
  }

  function debugSetForcedDice(val) {
    forcedDiceValue = val === null ? null : Math.max(1, Math.min(6, Math.floor(val)));
  }

  function getSnapshot() {
    const rogue = StateMod.getData().rogue;
    return {
      mode: mode,
      rogue: rogue,
      mapTiles: mapTiles,
      sugoroku: {
        phase: sugoroku.phase,
        diceValue: sugoroku.diceValue,
        displayFace: sugoroku.displayFace,
        viewBaseStep: sugoroku.viewBaseStep,
        heroVisualOffset: sugoroku.heroVisualOffset,
        heroJumpHeight: sugoroku.heroJumpHeight
      },
      battle: battle,
      activeMission: activeMission,
      buffs: buffs,
      bannerText: bannerText,
      bannerActive: bannerTimerSec > 0,
      resultReason: resultReason,
      multiplier: getInflationMultiplier(),
      forcedMultiplier: forcedMultiplier,
      stepsToBoss: Math.max(0, 100 - rogue.step),
      battleChuckerLayout: currentBattleChuckerLayout,
      normalChanceIndices: NORMAL_CHANCE_INDICES
    };
  }

  function consumeDirty() {
    const was = uiDirty;
    uiDirty = false;
    return was;
  }

  function markDirty() {
    uiDirty = true;
  }

  function getUpgradeCost(statKey) {
    const lv = StateMod.getData().rogue.statLevels[statKey] || 0;
    return Math.max(10, Math.round(15 + lv * 10));
  }

  MedalPusherTemplate.RogueState = {
    BATTLE_CHUCKER_LAYOUT: BATTLE_CHUCKER_LAYOUT,
    NORMAL_CHANCE_INDICES: NORMAL_CHANCE_INDICES,
    init: init,
    update: update,
    ensureMapGenerated: ensureMapGenerated,
    getInflationMultiplier: getInflationMultiplier,
    getInsertMedalValue: getInsertMedalValue,
    calcScaledReward: calcScaledReward,
    handlePachinkoChuckerPass: handlePachinkoChuckerPass,
    triggerOrStockSugoroku: triggerOrStockSugoroku,
    onFieldBallDropped: onFieldBallDropped,
    startMission: startMission,
    upgradeStat: upgradeStat,
    getUpgradeCost: getUpgradeCost,
    toggleEquipSkill: toggleEquipSkill,
    useItem: useItem,
    leaveShop: leaveShop,
    buyShopHeal: buyShopHeal,
    buyShopRandomItem: buyShopRandomItem,
    executeNewGamePlus: executeNewGamePlus,
    grantAllDebugSkillsAndItems: grantAllDebugSkillsAndItems,
    debugSetMode: debugSetMode,
    debugWarpToStep: debugWarpToStep,
    debugSetForcedMultiplier: debugSetForcedMultiplier,
    debugSetForcedDice: debugSetForcedDice,
    getSnapshot: getSnapshot,
    consumeDirty: consumeDirty,
    markDirty: markDirty
  };
})(window);
