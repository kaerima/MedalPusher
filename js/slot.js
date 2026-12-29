// @ts-check
/**
 * @file slot.js
 * @description ☆ 差し替え前提の最小限3リールスロット例（CONFIG.features.enableSlot === true 時のみ稼働）
 */

(function initSlotModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {'lose'|'win'} SpinOutcomeKind
   * @typedef {{ kind: 'win', symbol: number, payout: number }} SpinWinEvent
   */

  /** @type {number[]} */
  let currentReels = [3, 4, 1];
  /** @type {number[]} */
  let scrollOffsets = [3, 4, 1];
  /** @type {boolean[]} */
  let spinningFlags = [false, false, false];
  /** @type {number[]} */
  let targetReels = [3, 4, 1];

  /** @type {SpinOutcomeKind} */
  let plannedOutcome = 'lose';
  let plannedSymbol = 1;

  /** @type {Array<{ kind: 'win'|'lose' }>} */
  const forcedOutcomeQueue = [];

  let isSpinning = false;
  let spinElapsedSec = 0;
  let spinCooldownSec = 0;
  const stopScheduleSec = [0.9, 1.35, 1.8];

  /** @type {{
   *   onReelVisualUpdate?: (symbols: number[], offsets: number[], spinning: boolean[]) => void,
   *   onStockChanged?: () => void,
   *   onSpinWin?: (ev: SpinWinEvent) => void,
   *   onSpinLose?: () => void
   * }} */
  let slotCallbacks = {};

  function isSlotEnabled() {
    return Boolean(ConfigMod && ConfigMod.CONFIG && ConfigMod.CONFIG.features && ConfigMod.CONFIG.features.enableSlot);
  }

  function playSlotSe(type) {
    const audio = MedalPusherTemplate.Audio;
    if (audio && typeof audio.playSe === 'function') {
      audio.playSe(type);
    }
  }

  function init(callbacks) {
    slotCallbacks = callbacks || {};
    emitVisualUpdate();
  }

  function wrapSymbol(n) {
    return ((((Math.floor(n) - 1) % 9) + 9) % 9) + 1;
  }

  function randomSymbol() {
    const list = ConfigMod.CONFIG.slot.symbols;
    return list[Math.floor(Math.random() * list.length)] || 1;
  }

  function computeWinProbability() {
    const sCfg = ConfigMod.CONFIG.slot;
    return Math.max(0, Math.min(1, Number(sCfg.baseWinProb) || 0));
  }

  function addStockFromChucker() {
    if (!isSlotEnabled()) {
      return StateMod.getData().slotStock;
    }
    const data = StateMod.getData();
    const cap = Math.max(1, Number(ConfigMod.CONFIG.slot.stockCap) || 8);
    data.slotStock = Math.min(cap, data.slotStock + 1);
    StateMod.recordStatMax('maxStockCount', data.slotStock);
    StateMod.saveToStorage();
    if (slotCallbacks.onStockChanged) {
      slotCallbacks.onStockChanged();
    }
    return data.slotStock;
  }

  /**
   * デバッグ用：強制当選／ハズレを予約する（enableSlot === true 時のみ有効）
   * @param {'win'|'lose'} kind
   * @returns {boolean}
   */
  function queueForcedOutcome(kind) {
    if (!isSlotEnabled()) {
      return false;
    }
    forcedOutcomeQueue.push({ kind: kind === 'lose' ? 'lose' : 'win' });
    if (!isSpinning && StateMod.runtime.phase === 'pusher') {
      spinCooldownSec = 0;
      startSpin({ consumeStock: false });
    }
    return true;
  }

  function rollSpinResult() {
    if (forcedOutcomeQueue.length > 0) {
      const req = forcedOutcomeQueue.shift();
      if (req && req.kind === 'win') {
        const sym = randomSymbol();
        return { kind: /** @type {SpinOutcomeKind} */ ('win'), symbol: sym, reels: [sym, sym, sym] };
      }
      const d1 = randomSymbol();
      const d2 = wrapSymbol(d1 + 1);
      const d3 = wrapSymbol(d1 + 2);
      return { kind: /** @type {SpinOutcomeKind} */ ('lose'), symbol: d1, reels: [d1, d2, d3] };
    }

    if (Math.random() < computeWinProbability()) {
      const sym = randomSymbol();
      return { kind: /** @type {SpinOutcomeKind} */ ('win'), symbol: sym, reels: [sym, sym, sym] };
    }

    const d1 = randomSymbol();
    let d2 = randomSymbol();
    while (d2 === d1) {
      d2 = randomSymbol();
    }
    const d3 = randomSymbol();
    return { kind: /** @type {SpinOutcomeKind} */ ('lose'), symbol: d1, reels: [d1, d2, d3] };
  }

  /**
   * 最小限の3リールスピンを1回開始する
   * @param {{ consumeStock?: boolean }} [options]
   */
  function startSpin(options) {
    if (!isSlotEnabled()) {
      return;
    }
    const data = StateMod.getData();
    const consumeStock = !options || options.consumeStock !== false;

    if (consumeStock) {
      if (data.slotStock <= 0) {
        return;
      }
      data.slotStock -= 1;
      StateMod.saveToStorage();
    }

    const rolled = rollSpinResult();
    plannedOutcome = rolled.kind;
    plannedSymbol = rolled.symbol;
    targetReels = rolled.reels.slice();

    isSpinning = true;
    spinElapsedSec = 0;
    spinningFlags = [true, true, true];
    scrollOffsets = currentReels.slice();

    if (slotCallbacks.onStockChanged) {
      slotCallbacks.onStockChanged();
    }
    playSlotSe('slot_start');
    emitVisualUpdate();
  }

  function finishSpin() {
    isSpinning = false;
    spinningFlags = [false, false, false];
    currentReels = targetReels.slice();
    scrollOffsets = targetReels.slice();
    spinCooldownSec = 0.8;
    emitVisualUpdate();

    if (plannedOutcome === 'lose') {
      if (slotCallbacks.onSpinLose) {
        slotCallbacks.onSpinLose();
      }
      return;
    }

    const data = StateMod.getData();
    const payout = Math.max(1, Math.round(Number(ConfigMod.CONFIG.slot.payoutOdds) || data.slotOdds || 20));
    data.slotOdds = payout;
    StateMod.recordStat('slotHits', 1);
    StateMod.recordStatMax('maxSingleWin', payout);
    StateMod.saveToStorage();

    if (slotCallbacks.onSpinWin) {
      slotCallbacks.onSpinWin({
        kind: 'win',
        symbol: plannedSymbol,
        payout: payout
      });
    }
  }

  function emitVisualUpdate() {
    if (slotCallbacks.onReelVisualUpdate) {
      slotCallbacks.onReelVisualUpdate(
        currentReels.slice(),
        scrollOffsets.slice(),
        spinningFlags.slice()
      );
    }
  }

  /**
   * 毎フレーム更新
   * @param {number} rawDt
   */
  function update(rawDt) {
    if (!isSlotEnabled() || StateMod.runtime.phase !== 'pusher' || StateMod.runtime.pusherPaused) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (!isSpinning) {
      if (
        MedalPusherTemplate.Lottery3D &&
        typeof MedalPusherTemplate.Lottery3D.hasStockedKruun === 'function' &&
        MedalPusherTemplate.Lottery3D.hasStockedKruun()
      ) {
        return;
      }
      if (
        MedalPusherTemplate.PhysicsPusher &&
        typeof MedalPusherTemplate.PhysicsPusher.isJpPayoutActive === 'function' &&
        MedalPusherTemplate.PhysicsPusher.isJpPayoutActive()
      ) {
        return;
      }
      if (spinCooldownSec > 0) {
        spinCooldownSec = Math.max(0, spinCooldownSec - dt);
        return;
      }
      if (forcedOutcomeQueue.length > 0) {
        startSpin({ consumeStock: false });
      } else if (StateMod.getData().slotStock > 0) {
        startSpin({ consumeStock: true });
      }
      return;
    }

    spinElapsedSec += dt;
    const scrollRate = 11.5;
    let anyStillSpinning = false;

    for (let i = 0; i < 3; i += 1) {
      if (!spinningFlags[i]) {
        continue;
      }
      if (spinElapsedSec >= stopScheduleSec[i]) {
        spinningFlags[i] = false;
        currentReels[i] = targetReels[i];
        scrollOffsets[i] = targetReels[i];
        playSlotSe('slot_stop');
      } else {
        scrollOffsets[i] = (scrollOffsets[i] + scrollRate * dt) % 9;
        currentReels[i] = wrapSymbol(Math.floor(scrollOffsets[i]));
        anyStillSpinning = true;
      }
    }

    emitVisualUpdate();

    if (!anyStillSpinning) {
      finishSpin();
    }
  }

  MedalPusherTemplate.Slot = {
    init: init,
    isEnabled: isSlotEnabled,
    addStockFromChucker: addStockFromChucker,
    queueForcedOutcome: queueForcedOutcome,
    computeWinProbability: computeWinProbability,
    getCurrentReels: function getReels() { return currentReels.slice(); },
    getScrollOffsets: function getOffsets() { return scrollOffsets.slice(); },
    getSpinningFlags: function getSpinning() { return spinningFlags.slice(); },
    isSpinning: function getIsSpinning() { return isSpinning; },
    isCurrentlyInReach: function isCurrentlyInReach() { return false; },
    isReachPresentationActive: function isReachPresentationActive() { return false; },
    update: update
  };
})(window);
