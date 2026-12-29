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
      saveKey: 'medalPusherTemplate_saveData_v1',
      configKey: 'medalPusherTemplate_customConfig_v1'
    },

    features: {
      enableSlot: false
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
      initialFieldMedals: 96,
      defaultAutoBurstCount: 5,
      minAutoBurstCount: 1,
      maxAutoBurstCount: 10
    },

    physics: {
      physicsPresetVersion: 12,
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
      medalRadius: 0.68,
      medalThickness: 0.18,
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
