// @ts-check
/**
 * @file config.js
 * @description 汎用3Dメダルプッシャーテンプレート：定数・物理パラメータ・スロット設定・クルーン配当テーブル・アセットパス設定
 */

(function initConfigModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});

  /**
   * 汎用クルーン外周16マス配当テーブル
   * - 16ポケットを対角バランス良く配置
   * - タイトル固有のルールを作る際はここを差し替える
   */
  const LOTTERY_16_TABLE = Object.freeze([
    'WIN_25', 'WIN_50', 'WIN_25', 'WIN_100',
    'WIN_25', 'WIN_50', 'WIN_200', 'WIN_50',
    'WIN_25', 'WIN_100', 'WIN_25', 'WIN_50',
    'WIN_25', 'WIN_50', 'WIN_100', 'JACKPOT'
  ]);

  /**
   * クルーン各ポケット種別の表示スタイル・配当定義
   */
  const LOTTERY_POCKET_DEFS = Object.freeze({
    WIN_25: { label: '25WIN', amount: 25, bg: '#bfe6ff', text: '#174e78', isJackpot: false },
    WIN_50: { label: '50WIN', amount: 50, bg: '#c9f5d7', text: '#166032', isJackpot: false },
    WIN_100: { label: '100WIN', amount: 100, bg: '#ffe8a3', text: '#6e4b00', isJackpot: false },
    WIN_200: { label: '200WIN', amount: 200, bg: '#ffc9d9', text: '#871c42', isJackpot: false },
    JACKPOT: { label: 'JACKPOT', amount: 0, bg: '#ff9de2', text: '#4a126b', isJackpot: true }
  });

  /**
   * デフォルト設定値
   */
  const DEFAULT_CONFIG = {
    storage: {
      saveKey: 'pusherquest_saveData_v1',
      configKey: 'pusherquest_customConfig_v1'
    },

    features: {
      enableSlot: false
    },

    rogue: {
      mapLength: 100,
      shopStep: 50,
      bossStep: 100,
      sugorokuStockCap: 8,
      playerIcons: [
        { id: 'player1', label: '勇者A (白銀)', path: './image/player/player1.png' },
        { id: 'player2', label: '勇者B (紅蒼)', path: './image/player/player2.png' }
      ],
      enemies: {
        stage1: [
          { name: 'グリーンスライム', path: './image/st1enemy/slime_green.png', hp: 55, atk: 12, def: 4, spd: 8 },
          { name: 'キノコ兵', path: './image/st1enemy/character_monster_kinoko_green.png', hp: 75, atk: 16, def: 6, spd: 10 }
        ],
        stage1Boss: {
          name: 'フォレストトレント',
          path: './image/st1enemy/character_monster_treant_02_green.png',
          hp: 190,
          atk: 26,
          def: 10,
          spd: 9
        },
        stage2: [
          { name: 'パープルスライム', path: './image/st2enemy/character_monster_slime_purple.png', hp: 90, atk: 20, def: 7, spd: 12 },
          { name: '毒キノコ兵', path: './image/st2enemy/character_monster_kinoko_purple.png', hp: 115, atk: 24, def: 9, spd: 13 }
        ],
        stage2Boss: {
          name: 'マッドブロッサム',
          path: './image/st2enemy/character_monster_hana_01.png',
          hp: 260,
          atk: 34,
          def: 14,
          spd: 14
        },
        stage3: [
          { name: 'レッドスライム', path: './image/st3enemy/character_monster_slime_red.png', hp: 135, atk: 28, def: 11, spd: 16 }
        ],
        stage3Boss: {
          name: 'アビスブルー',
          path: './image/st3enemy/blue_image.png',
          hp: 360,
          atk: 44,
          def: 18,
          spd: 16
        }
      },
      treasures: [
        './image/otakara/treasure_bronze_open.png',
        './image/otakara/treasure_silver_open.png',
        './image/otakara/treasure_gold_open.png',
        './image/otakara/treasure_red_gold_open.png'
      ],
      skills: [
        { id: 'power_slash', name: '渾身斬り', desc: 'スキル時ATK×3.0ダメージ', short: '3倍斬' },
        { id: 'heal_aura', name: '癒しの光', desc: 'スキル時ATK×1.8＋HP25%回復', short: '攻+回復' },
        { id: 'lucky_coin', name: '幸運のコイン', desc: '報酬WIN・宝箱が1.5倍', short: '報酬1.5x' }
      ],
      items: [
        { id: 'blockSideHoles', name: '横穴塞ぎ', category: 'pusher', desc: '30秒間、左右の横穴を封鎖' },
        { id: 'speedUpPusher', name: 'プッシャー加速', category: 'pusher', desc: '30秒間、プッシャー速度1.8倍' },
        { id: 'doubleChucker', name: 'チェッカー2倍', category: 'pusher', desc: '30秒間、すごろく加算2倍' },
        { id: 'directWin', name: 'ダイレクトWIN', category: 'pusher', desc: '手持ちに直接100×倍率WIN加算' },
        { id: 'forceSix', name: '6だけ出る', category: 'map', desc: '次のすごろく出目を6に固定' },
        { id: 'warpShop', name: 'ショップワープ', category: 'map', desc: '50マス目ショップへ即移動' },
        { id: 'doubleMove', name: '2倍進める', category: 'map', desc: '次のすごろく移動歩数が2倍' }
      ]
    },

    assets: {
      audioExtensions: ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm'],
      audioFolders: {
        bgm_normal: './audio/bgm/normal/',
        bgm_kruun: './audio/bgm/kruun/',
        bgm_jp_payout: './audio/bgm/jp_payout/',
        se_medal: './audio/se/medal/',
        se_payout: './audio/se/payout/',
        se_win: './audio/se/win/',
        se_ball_drop: './audio/se/ball_drop/',
        se_lottery_bounce: './audio/se/lottery_bounce/',
        se_lottery_win: './audio/se/lottery_win/',
        se_slot_start: './audio/se/slot_start/',
        se_slot_stop: './audio/se/slot_stop/',
        se_slot_reach: './audio/se/slot_reach/',
        se_slot_win: './audio/se/slot_win/',
        se_chucker: './audio/se/chucker/',
        se_kruun_chucker: './audio/se/kruun_chucker/',
        se_jp: './audio/se/jp/'
      }
    },

    game: {
      initialMedals: 300,
      initialFieldMedals: 170,
      defaultAutoBurstCount: 5,
      minAutoBurstCount: 1,
      maxAutoBurstCount: 10
    },

    physics: {
      physicsPresetVersion: 13,
      fixedTimeStep: 1 / 60,
      maxSubSteps: 3,
      maxDeltaSec: 0.05,
      gravityY: -32.0,
      pusherTiltDegrees: 2.0,
      pusherSpeed: 1.2,
      pusherAmplitude: 1.48,
      pusherBaseZ: -2.6,
      frontSlopeHeight: 0.1,
      chackerSizePercent: 80,
      sideHoleSizePercent: 55,
      sideHoleHeight: 0.4,
      stageFriction: 0.001,
      coinFriction: 0.00005,
      pusherFriction: 0.005,
      stageRestitution: 0.2,
      coinRestitution: 0.15,
      pusherRestitution: 0.1,
      medalRadius: 0.45,
      medalThickness: 0.13,
      medalMass: 1.0,
      maxActiveMedals: 600,
      ballRadius: 0.86,
      ballMass: 12.0,
      ballFriction: 0.32,
      ballRestitution: 0.2,
      ballStallNudgeSec: 18.0
    },

    jp: {
      initial: 1000,
      gainPerMedal: 0.25,
      max: 5000
    },

    slot: {
      slotPresetVersion: 1,
      symbols: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      baseWinProb: 0.16,
      stockCap: 8,
      spinDurationSec: 1.35,
      payoutOdds: 20
    },

    debug: {
      unlockSequence: ['medal', 'trophy', 'r3', 'r2', 'r1'],
      sequenceTimeoutMs: 6000
    }
  };

  /**
   * オブジェクトのディープクローンを作成する
   * @template T
   * @param {T} source
   * @returns {T}
   */
  function cloneDeep(source) {
    return JSON.parse(JSON.stringify(source));
  }

  /** @type {typeof DEFAULT_CONFIG} */
  const CONFIG = cloneDeep(DEFAULT_CONFIG);

  /**
   * カスタム設定をCONFIGへ安全にマージする
   * @param {Record<string, any>} target
   * @param {Record<string, any>} patch
   */
  function mergeConfigObject(target, patch) {
    if (!patch || typeof patch !== 'object') {
      return;
    }
    Object.keys(patch).forEach(function applyKey(key) {
      if (!(key in target)) {
        return;
      }
      const nextVal = patch[key];
      const curVal = target[key];
      if (
        curVal &&
        typeof curVal === 'object' &&
        !Array.isArray(curVal) &&
        nextVal &&
        typeof nextVal === 'object' &&
        !Array.isArray(nextVal)
      ) {
        mergeConfigObject(curVal, nextVal);
      } else {
        target[key] = nextVal;
      }
    });
  }

  /**
   * CONFIGを初期デフォルト値へリセットする
   */
  function resetConfigToDefault() {
    const fresh = cloneDeep(DEFAULT_CONFIG);
    mergeConfigObject(CONFIG, fresh);
  }

  /**
   * クルーンポケット種別の定義を取得する
   * @param {string} pocketKey
   */
  function getLotteryPocketDef(pocketKey) {
    return LOTTERY_POCKET_DEFS[pocketKey] || LOTTERY_POCKET_DEFS.WIN_25;
  }

  MedalPusherTemplate.Config = {
    LOTTERY_16_TABLE: LOTTERY_16_TABLE,
    LOTTERY_POCKET_DEFS: LOTTERY_POCKET_DEFS,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    CONFIG: CONFIG,
    cloneDeep: cloneDeep,
    mergeConfigObject: mergeConfigObject,
    resetConfigToDefault: resetConfigToDefault,
    getLotteryPocketDef: getLotteryPocketDef
  };
})(window);
