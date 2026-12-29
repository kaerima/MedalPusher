// @ts-check
/**
 * @file achievements.js
 * @description 実績システムの共通枠組み（サンプル実績2件）。未達成項目はUI上で伏字表示する。
 */

(function initAchievementsModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {'normal' | 'lottery'} AchievementCategory
   * @typedef {{
   *   id: string,
   *   category: AchievementCategory,
   *   title: string,
   *   desc: string,
   *   check: (stats: Record<string, any>) => boolean
   * }} AchievementDef
   */

  const MASKED_TITLE = '？？？？？？';
  const MASKED_DESC = '実績が達成されるまで中身はわかりません';
  const CHECK_INTERVAL_SEC = 0.5;

  /**
   * テンプレート用サンプル実績（タイトル固有の実績はここへ追加する）
   * @type {readonly AchievementDef[]}
   */
  const ACHIEVEMENTS = Object.freeze([
    {
      id: 'sample_insert_10',
      category: 'normal',
      title: 'はじめの一歩',
      desc: 'メダルを累計10枚投入する',
      check: (s) => (s.totalDroppedMedals || 0) >= 10
    },
    {
      id: 'sample_kruun_1',
      category: 'lottery',
      title: 'はじめての抽選',
      desc: '物理クルーン抽選を1回実行する',
      check: (s) => (s.kruunCount || 0) >= 1
    }
  ]);

  let checkTimerSec = 0;
  /** @type {{ onUnlocked?: (ach: AchievementDef) => void }} */
  let callbacks = {};

  function init(eventCallbacks) {
    callbacks = eventCallbacks || {};
    checkTimerSec = 0;
  }

  /**
   * 全実績の達成条件を判定し、新規解除分をセーブ・通知する
   * @returns {AchievementDef[]}
   */
  function checkAchievements() {
    if (typeof StateMod.syncDerivedAchievementStats === 'function') {
      StateMod.syncDerivedAchievementStats();
    }
    const data = StateMod.getData();
    const unlocked = data.achievements.unlockedIds;
    const stats = data.stats;
    /** @type {AchievementDef[]} */
    const newlyUnlocked = [];

    for (let i = 0; i < ACHIEVEMENTS.length; i += 1) {
      const def = ACHIEVEMENTS[i];
      if (unlocked.indexOf(def.id) >= 0) {
        continue;
      }
      if (def.check(stats)) {
        unlocked.push(def.id);
        newlyUnlocked.push(def);
      }
    }

    if (newlyUnlocked.length > 0) {
      StateMod.saveToStorage();
      if (callbacks.onUnlocked) {
        newlyUnlocked.forEach(function notifyOne(ach) {
          callbacks.onUnlocked(ach);
        });
      }
    }

    return newlyUnlocked;
  }

  /**
   * 500ms周期で実績解除判定を行う
   * @param {number} rawDt
   */
  function update(rawDt) {
    const dt = Math.min(0.25, Math.max(0, Number(rawDt) || 0));
    checkTimerSec += dt;
    if (checkTimerSec >= CHECK_INTERVAL_SEC) {
      checkTimerSec -= CHECK_INTERVAL_SEC;
      checkAchievements();
    }
  }

  /**
   * UI表示用の実績リストを返す（未達成はタイトル・説明を伏字化）
   * @param {'all' | 'normal' | 'lottery'} [categoryFilter]
   */
  function getAchievementViews(categoryFilter) {
    const filter = categoryFilter === 'normal' || categoryFilter === 'lottery' ? categoryFilter : 'all';
    const unlockedSet = new Set(StateMod.getData().achievements.unlockedIds);

    const items = [];
    for (let i = 0; i < ACHIEVEMENTS.length; i += 1) {
      const def = ACHIEVEMENTS[i];
      if (filter !== 'all' && def.category !== filter) {
        continue;
      }
      const isUnlocked = unlockedSet.has(def.id);
      items.push({
        id: def.id,
        category: def.category,
        unlocked: isUnlocked,
        title: isUnlocked ? def.title : MASKED_TITLE,
        desc: isUnlocked ? def.desc : MASKED_DESC
      });
    }

    return {
      total: ACHIEVEMENTS.length,
      unlockedCount: unlockedSet.size,
      items: items
    };
  }

  MedalPusherTemplate.Achievements = {
    ACHIEVEMENTS: ACHIEVEMENTS,
    MASKED_TITLE: MASKED_TITLE,
    MASKED_DESC: MASKED_DESC,
    init: init,
    checkAchievements: checkAchievements,
    update: update,
    getAchievementViews: getAchievementViews
  };
})(window);
