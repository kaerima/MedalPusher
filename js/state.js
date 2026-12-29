// @ts-check
/**
 * @file state.js
 * @description 汎用3Dメダルプッシャーテンプレート：セーブデータ管理・統計カウンター・JSONバックアップ
 */

(function initStateModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;

  /**
   * @typedef {'pusher'|'kruun'|'modal'} GamePhase
   */

  /**
   * @typedef {Object} SaveStateData
   * @property {number} schemaVersion スキーマバージョン
   * @property {number} medals 所持メダル枚数
   * @property {number} jpPool 現在のジャックポットプール
   * @property {number} slotStock スロット保留数
   * @property {number} slotOdds 現在スロット基本ODDS
   * @property {{
   *   totalInserted: number,
   *   totalDroppedMedals: number,
   *   totalWon: number,
   *   maxCredits: number,
   *   maxSingleWin: number,
   *   refillCount: number,
   *   slotHits: number,
   *   maxStockCount: number,
   *   kruunCount: number,
   *   kruunTiltActions: number,
   *   jpWins: number,
   *   failsafeTriggered: number
   * }} stats プレイ統計カウンター
   * @property {{
   *   bgmVolume: number,
   *   seVolume: number,
   *   muted: boolean,
   *   cameraPreset: 'standard'|'overhead',
   *   autoBurstCount: number,
   *   toastLogMode: 'all'|'minimal'|'none'
   * }} settings ユーザー設定値
   * @property {{ unlockedIds: string[] }} achievements 実績解除データ
   */

  /**
   * 新規の初期セーブデータを生成する
   * @returns {SaveStateData}
   */
  function createInitialSaveData() {
    const cfg = ConfigMod.CONFIG;
    return {
      schemaVersion: 1,
      medals: cfg.game.initialMedals,
      jpPool: cfg.jp.initial,
      slotStock: 0,
      slotOdds: cfg.slot.payoutOdds,
      stats: {
        totalInserted: 0,
        totalDroppedMedals: 0,
        totalWon: 0,
        maxCredits: cfg.game.initialMedals,
        maxSingleWin: 0,
        refillCount: 0,
        slotHits: 0,
        maxStockCount: 0,
        kruunCount: 0,
        kruunTiltActions: 0,
        jpWins: 0,
        failsafeTriggered: 0
      },
      settings: {
        bgmVolume: 0.5,
        seVolume: 0.75,
        muted: false,
        cameraPreset: 'standard',
        autoBurstCount: cfg.game.defaultAutoBurstCount,
        toastLogMode: 'minimal'
      },
      achievements: {
        unlockedIds: []
      }
    };
  }

  /** @type {SaveStateData} */
  let stateData = createInitialSaveData();

  /**
   * ランタイム一時状態（セーブ対象外のモード制御フラグ等）
   */
  const runtime = {
    /** @type {GamePhase} */
    phase: 'pusher',
    autoInsertEnabled: false,
    pusherPaused: false,
    activeModalId: /** @type {string | null} */ (null),
    forcedKruunPocketIndex: /** @type {number | null} */ (null)
  };

  /**
   * 外部JSONまたはストレージ読込データを初期スキーマと安全にマージ検証する
   * @param {any} raw
   * @returns {SaveStateData}
   */
  function sanitizeSaveData(raw) {
    const base = createInitialSaveData();
    if (!raw || typeof raw !== 'object') {
      return base;
    }

    const cfg = ConfigMod.CONFIG;

    if (typeof raw.medals === 'number' && Number.isFinite(raw.medals)) {
      base.medals = Math.max(0, Math.floor(raw.medals));
    }
    if (typeof raw.jpPool === 'number' && Number.isFinite(raw.jpPool)) {
      base.jpPool = Math.min(cfg.jp.max, Math.max(cfg.jp.initial, raw.jpPool));
    }
    if (typeof raw.slotStock === 'number' && Number.isFinite(raw.slotStock)) {
      base.slotStock = Math.max(0, Math.min(cfg.slot.stockCap, Math.floor(raw.slotStock)));
    }
    base.slotOdds = Number(cfg.slot.payoutOdds) || 20;

    if (raw.stats && typeof raw.stats === 'object') {
      Object.keys(base.stats).forEach(function copyStat(key) {
        const val = Number(raw.stats[key]);
        if (Number.isFinite(val) && val >= 0) {
          /** @type {Record<string, number>} */ (base.stats)[key] = val;
        }
      });
    }

    if (raw.settings && typeof raw.settings === 'object') {
      Object.assign(base.settings, raw.settings);
      const minBurst = cfg.game.minAutoBurstCount;
      const maxBurst = cfg.game.maxAutoBurstCount;
      const parsedBurst = Number(base.settings.autoBurstCount);
      if (Number.isFinite(parsedBurst)) {
        base.settings.autoBurstCount = Math.max(minBurst, Math.min(maxBurst, Math.round(parsedBurst)));
      } else {
        base.settings.autoBurstCount = cfg.game.defaultAutoBurstCount;
      }
      base.settings.cameraPreset = base.settings.cameraPreset === 'overhead' ? 'overhead' : 'standard';
      const rawLogMode = base.settings.toastLogMode;
      base.settings.toastLogMode =
        rawLogMode === 'all' || rawLogMode === 'minimal' || rawLogMode === 'none'
          ? rawLogMode
          : 'minimal';
      base.settings.bgmVolume = Math.max(0, Math.min(1, Number(base.settings.bgmVolume) || 0));
      base.settings.seVolume = Math.max(0, Math.min(1, Number(base.settings.seVolume) || 0));
      base.settings.muted = Boolean(base.settings.muted);
    }

    if (raw.achievements && typeof raw.achievements === 'object' && Array.isArray(raw.achievements.unlockedIds)) {
      base.achievements.unlockedIds = raw.achievements.unlockedIds.filter(function isStr(id) {
        return typeof id === 'string';
      });
    }

    return base;
  }

  /**
   * localStorageからセーブデータおよびカスタム設定を読み込む
   * @returns {SaveStateData}
   */
  function loadFromStorage() {
    try {
      const customCfgJson = global.localStorage.getItem(ConfigMod.CONFIG.storage.configKey);
      if (customCfgJson) {
        const parsedCfg = JSON.parse(customCfgJson);
        // 物理プリセットのバージョンが古い場合は新デフォルトを優先する
        const savedPhysVer = parsedCfg && parsedCfg.physics ? parsedCfg.physics.physicsPresetVersion : undefined;
        if (parsedCfg && savedPhysVer !== ConfigMod.DEFAULT_CONFIG.physics.physicsPresetVersion) {
          delete parsedCfg.physics;
        }
        // スロット確率プリセットのバージョンが古い場合も新デフォルトを優先する
        const savedSlotVer = parsedCfg && parsedCfg.slot ? parsedCfg.slot.slotPresetVersion : undefined;
        if (parsedCfg && savedSlotVer !== ConfigMod.DEFAULT_CONFIG.slot.slotPresetVersion) {
          delete parsedCfg.slot;
        }
        // 音声フォルダ定義が旧設定で覆い隠されないよう除外
        if (parsedCfg) {
          delete parsedCfg.assets;
        }
        ConfigMod.mergeConfigObject(ConfigMod.CONFIG, parsedCfg);
      }
      const rawJson = global.localStorage.getItem(ConfigMod.CONFIG.storage.saveKey);
      if (rawJson) {
        stateData = sanitizeSaveData(JSON.parse(rawJson));
      } else {
        stateData = createInitialSaveData();
      }
    } catch (err) {
      console.warn('[MedalPusherTemplate.State] セーブ読込失敗のため初期状態で開始します:', err);
      stateData = createInitialSaveData();
    }
    return stateData;
  }

  /**
   * localStorageへセーブデータを保存する
   */
  function saveToStorage() {
    try {
      global.localStorage.setItem(
        ConfigMod.CONFIG.storage.saveKey,
        JSON.stringify(stateData)
      );
    } catch (err) {
      console.warn('[MedalPusherTemplate.State] セーブ保存に失敗しました:', err);
    }
  }

  /**
   * カスタムCONFIGを保存する
   */
  function saveConfigToStorage() {
    try {
      global.localStorage.setItem(
        ConfigMod.CONFIG.storage.configKey,
        JSON.stringify(ConfigMod.CONFIG)
      );
    } catch (err) {
      console.warn('[MedalPusherTemplate.State] 設定保存に失敗しました:', err);
    }
  }

  /**
   * セーブデータを完全初期化する
   * @returns {SaveStateData}
   */
  function resetAllSaveData() {
    ConfigMod.resetConfigToDefault();
    stateData = createInitialSaveData();
    try {
      global.localStorage.removeItem(ConfigMod.CONFIG.storage.saveKey);
      global.localStorage.removeItem(ConfigMod.CONFIG.storage.configKey);
    } catch (err) {
      console.warn('[MedalPusherTemplate.State] ストレージ削除警告:', err);
    }
    return stateData;
  }

  /**
   * JSONバックアップ文字列を生成する
   * @returns {string}
   */
  function exportBackupJson() {
    const payload = {
      app: 'medal_pusher_template',
      exportedAt: new Date().toISOString(),
      saveData: stateData,
      customConfig: ConfigMod.CONFIG
    };
    return JSON.stringify(payload, null, 2);
  }

  /**
   * JSONバックアップ文字列から状態を復元する
   * @param {string} jsonText
   * @returns {{ ok: boolean, message: string }}
   */
  function importBackupJson(jsonText) {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, message: '不正なJSON形式です。' };
      }
      if (parsed.app && parsed.app !== 'medal_pusher_template') {
        return { ok: false, message: 'このテンプレート用のバックアップファイルではありません。' };
      }
      const targetSave = parsed.saveData || parsed;
      const hasKnownField =
        Boolean(parsed.saveData) ||
        typeof parsed.medals === 'number' ||
        typeof parsed.schemaVersion === 'number';
      if (!hasKnownField || !targetSave || typeof targetSave !== 'object') {
        return { ok: false, message: '有効なセーブデータ項目が見つかりません。' };
      }
      if (parsed.customConfig && typeof parsed.customConfig === 'object') {
        const cfgPatch = ConfigMod.cloneDeep(parsed.customConfig);
        delete cfgPatch.assets;
        ConfigMod.mergeConfigObject(ConfigMod.CONFIG, cfgPatch);
        saveConfigToStorage();
      }
      stateData = sanitizeSaveData(targetSave);
      saveToStorage();
      return { ok: true, message: 'バックアップデータを正常に復元しました。' };
    } catch (err) {
      return { ok: false, message: 'JSONの解析に失敗しました: ' + String(err) };
    }
  }

  /**
   * 所持メダルを増減する
   * @param {number} delta 増減枚数
   * @returns {boolean} 減算時に足りたかどうか
   */
  function addMedals(delta) {
    if (delta < 0 && stateData.medals + delta < 0) {
      return false;
    }
    stateData.medals = Math.max(0, Math.floor(stateData.medals + delta));
    if (delta > 0) {
      stateData.stats.totalWon += Math.floor(delta);
    }
    if (stateData.medals > (stateData.stats.maxCredits || 0)) {
      stateData.stats.maxCredits = stateData.medals;
    }
    saveToStorage();
    return true;
  }

  /**
   * 数値統計カウンターを増減する
   * @param {string} key
   * @param {number} [delta=1]
   */
  function recordStat(key, delta) {
    const d = typeof delta === 'number' && Number.isFinite(delta) ? delta : 1;
    const stats = /** @type {Record<string, any>} */ (stateData.stats);
    const cur = Number(stats[key]) || 0;
    stats[key] = cur + d;
  }

  /**
   * 数値統計カウンターの最大値を記録する
   * @param {string} key
   * @param {number} value
   */
  function recordStatMax(key, value) {
    const v = Number(value);
    if (!Number.isFinite(v)) {
      return;
    }
    const stats = /** @type {Record<string, any>} */ (stateData.stats);
    const cur = Number(stats[key]) || 0;
    if (v > cur) {
      stats[key] = v;
    }
  }

  /**
   * 既存統計値から派生カウンターを同期する
   */
  function syncDerivedAchievementStats() {
    const s = stateData.stats;
    s.totalDroppedMedals = Math.max(s.totalDroppedMedals || 0, s.totalInserted || 0);
    s.maxCredits = Math.max(s.maxCredits || 0, stateData.medals || 0);
    s.maxStockCount = Math.max(s.maxStockCount || 0, stateData.slotStock || 0);
  }

  /**
   * メダルが少ない時（50枚未満）に無料補給（+100枚）を実行する
   * @returns {{ ok: boolean, added: number, message: string }}
   */
  function performFreeRefill() {
    if (stateData.medals >= 50) {
      return { ok: false, added: 0, message: '所持メダルが50枚未満のときに無料補給できます。' };
    }
    addMedals(100);
    recordStat('refillCount', 1);
    saveToStorage();
    return { ok: true, added: 100, message: '🎁 無料補給！ +100枚を受け取りました！' };
  }

  /**
   * メダル1枚投入時の統計更新とJPプール加算を実行する
   */
  function recordMedalInserted() {
    const cfg = ConfigMod.CONFIG;
    stateData.stats.totalInserted += 1;
    stateData.stats.totalDroppedMedals = Math.max(
      stateData.stats.totalDroppedMedals || 0,
      stateData.stats.totalInserted
    );

    stateData.jpPool = Math.min(
      cfg.jp.max,
      Number((stateData.jpPool + cfg.jp.gainPerMedal).toFixed(2))
    );
    saveToStorage();
  }

  /**
   * JP当選時に現在プール額を確定し、初期値へリセットする
   * @returns {number} 獲得JP枚数
   */
  function claimJackpotPool() {
    const won = Math.max(1, Math.round(stateData.jpPool));
    stateData.jpPool = ConfigMod.CONFIG.jp.initial;
    recordStat('jpWins', 1);
    recordStatMax('maxSingleWin', won);
    saveToStorage();
    return won;
  }

  /**
   * 現在のセーブデータ参照を返す
   * @returns {SaveStateData}
   */
  function getData() {
    return stateData;
  }

  /**
   * 現在メダル投入が許可されている状態か判定する（モード遷移ガード）
   * @returns {boolean}
   */
  function canInsertMedal() {
    return runtime.phase === 'pusher' && !runtime.pusherPaused && runtime.activeModalId === null;
  }

  MedalPusherTemplate.State = {
    runtime: runtime,
    getData: getData,
    loadFromStorage: loadFromStorage,
    saveToStorage: saveToStorage,
    saveConfigToStorage: saveConfigToStorage,
    resetAllSaveData: resetAllSaveData,
    exportBackupJson: exportBackupJson,
    importBackupJson: importBackupJson,
    addMedals: addMedals,
    recordMedalInserted: recordMedalInserted,
    claimJackpotPool: claimJackpotPool,
    recordStat: recordStat,
    recordStatMax: recordStatMax,
    syncDerivedAchievementStats: syncDerivedAchievementStats,
    performFreeRefill: performFreeRefill,
    canInsertMedal: canInsertMedal
  };
})(window);
