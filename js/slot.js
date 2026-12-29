// @ts-check
/**
 * @file slot.js
 * @description 汎用基本3リールスロット（図柄1〜9・保留消化・シンプルリーチ表示・3つ揃い払い出し）
 */

(function initSlotModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {'lose'|'win'} SpinOutcomeKind
   * @typedef {'none'|'reach'} DramaTone
   * @typedef {{ reachActive: boolean, dramaTone: DramaTone, dramaBanner: string }} SpinVisualState
   * @typedef {{ kind: 'win', symbol: number, payout: number }} SpinWinEvent
   */

  /** @type {number[]} */
  let currentReels = [3, 4, 1];
  /** @type {number[]} */
  let scrollOffsets = [3, 4, 1];
  /** @type {boolean[]} */
  let spinningFlags = [false, false, false];
  /** @type {boolean[]} */
  let reelStopping = [false, false, false];
  /** @type {number[]} */
  let reelTargetOffset = [3, 4, 1];
  /** @type {number[]} */
  let targetReels = [3, 4, 1];

  /** @type {SpinOutcomeKind} */
  let plannedOutcome = 'lose';
  let plannedSymbol = 1;
  let isReachSpin = false;
  /** @type {DramaTone} */
  let currentDramaTone = 'none';
  let currentDramaBanner = '';

  /** @type {Array<{ kind: 'win'|'lose' }>} */
  const forcedOutcomeQueue = [];

  let isSpinning = false;
  let spinElapsedSec = 0;
  let spinCooldownSec = 0;
  let postReachHoldTimerSec = 0;
  let reachSoundPlayedThisSpin = false;
  let stopScheduleSec = [1.2, 1.75, 2.3];

  /** @type {{
   *   onReelVisualUpdate?: (symbols: number[], offsets: number[], spinning: boolean[], visualState: SpinVisualState) => void,
   *   onStockChanged?: () => void,
   *   onSpinWin?: (ev: SpinWinEvent) => void,
   *   onSpinLose?: () => void
   * }} */
  let slotCallbacks = {};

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
   * デバッグ用：強制当選／ハズレを予約する
   * @param {'win'|'lose'} kind
   */
  function queueForcedOutcome(kind) {
    forcedOutcomeQueue.push({ kind: kind === 'lose' ? 'lose' : 'win' });
    if (!isSpinning && StateMod.runtime.phase === 'pusher') {
      spinCooldownSec = 0;
      startSpin({ consumeStock: false });
    }
  }

  function rollSpinResult() {
    if (forcedOutcomeQueue.length > 0) {
      const req = forcedOutcomeQueue.shift();
      if (req && req.kind === 'win') {
        const sym = randomSymbol();
        return { kind: /** @type {SpinOutcomeKind} */ ('win'), symbol: sym, reels: [sym, sym, sym], reach: true };
      }
      const d1 = randomSymbol();
      const dMiss = wrapSymbol(d1 + 1);
      return { kind: /** @type {SpinOutcomeKind} */ ('lose'), symbol: d1, reels: [d1, d1, dMiss], reach: true };
    }

    const winProb = computeWinProbability();
    if (Math.random() < winProb) {
      const sym = randomSymbol();
      return { kind: /** @type {SpinOutcomeKind} */ ('win'), symbol: sym, reels: [sym, sym, sym], reach: true };
    }

    // ハズレ（25%でリーチハズレ）
    const d1 = randomSymbol();
    if (Math.random() < 0.25) {
      const dMiss = wrapSymbol(d1 + (Math.random() < 0.5 ? 1 : -1));
      return { kind: /** @type {SpinOutcomeKind} */ ('lose'), symbol: d1, reels: [d1, d1, dMiss], reach: true };
    }
    let d2 = randomSymbol();
    while (d2 === d1) {
      d2 = randomSymbol();
    }
    const d3 = randomSymbol();
    return { kind: /** @type {SpinOutcomeKind} */ ('lose'), symbol: d1, reels: [d1, d2, d3], reach: false };
  }

  /**
   * スピンを1回開始する
   * @param {{ consumeStock?: boolean }} [options]
   */
  function startSpin(options) {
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
    isReachSpin = rolled.reach;

    const r1Stop = 1.15;
    const r2Stop = 1.65;
    const r3Stop = 2.15 + (isReachSpin ? 1.45 : 0.0);
    stopScheduleSec = [r1Stop, r2Stop, r3Stop];

    isSpinning = true;
    spinElapsedSec = 0;
    reachSoundPlayedThisSpin = false;
    spinningFlags = [true, true, true];
    reelStopping = [false, false, false];
    scrollOffsets = currentReels.slice();
    currentDramaTone = 'none';
    currentDramaBanner = '';

    if (slotCallbacks.onStockChanged) {
      slotCallbacks.onStockChanged();
    }
    playSlotSe('slot_start');
    emitVisualUpdate();
  }

  function finishSpin() {
    const wasReach = isReachSpin;
    isSpinning = false;
    isReachSpin = false;
    currentDramaTone = 'none';
    currentDramaBanner = '';
    spinningFlags = [false, false, false];
    reelStopping = [false, false, false];
    currentReels = targetReels.slice();
    scrollOffsets = targetReels.slice();
    emitVisualUpdate();

    spinCooldownSec = 1.2;
    if (wasReach) {
      postReachHoldTimerSec = plannedOutcome === 'win' ? 0.9 : 0.5;
      spinCooldownSec = Math.max(spinCooldownSec, postReachHoldTimerSec + 0.15);
    } else {
      postReachHoldTimerSec = 0;
    }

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

  function isCurrentlyInReach() {
    if (!isSpinning || !isReachSpin) {
      return false;
    }
    return !spinningFlags[0] && !spinningFlags[1] && spinningFlags[2] && currentReels[0] === currentReels[1];
  }

  /**
   * リーチ演出中または直後の結果余韻表示中か判定する
   * （この間にボールが落下した場合、クルーン抽選をストックして演出終了後に開始する）
   * @returns {boolean}
   */
  function isReachPresentationActive() {
    if (postReachHoldTimerSec > 0) {
      return true;
    }
    if (!isSpinning) {
      return false;
    }
    return isCurrentlyInReach();
  }

  function emitVisualUpdate() {
    if (slotCallbacks.onReelVisualUpdate) {
      slotCallbacks.onReelVisualUpdate(
        currentReels.slice(),
        scrollOffsets.slice(),
        spinningFlags.slice(),
        {
          reachActive: isCurrentlyInReach(),
          dramaTone: currentDramaTone,
          dramaBanner: currentDramaBanner
        }
      );
    }
  }

  /**
   * 毎フレーム更新
   * @param {number} rawDt
   */
  function update(rawDt) {
    if (StateMod.runtime.phase !== 'pusher' || StateMod.runtime.pusherPaused) {
      postReachHoldTimerSec = 0;
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    if (!isSpinning) {
      if (postReachHoldTimerSec > 0) {
        postReachHoldTimerSec = Math.max(0, postReachHoldTimerSec - dt);
        if (spinCooldownSec > 0) {
          spinCooldownSec = Math.max(0, spinCooldownSec - dt);
        }
        return;
      }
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
      const destSym = targetReels[i];

      if (!reelStopping[i] && spinElapsedSec >= stopScheduleSec[i]) {
        reelStopping[i] = true;
        const curr = scrollOffsets[i];
        const curMod = ((curr % 9) + 9) % 9;
        const destMod = destSym % 9;
        let delta = (destMod - curMod + 9) % 9;
        if (delta < 0.08) {
          delta += 9;
        }
        reelTargetOffset[i] = curr + delta;
      }

      if (reelStopping[i]) {
        const remaining = reelTargetOffset[i] - scrollOffsets[i];
        let stopRate = scrollRate;
        if (remaining < 1.2) {
          stopRate = Math.max(2.8, scrollRate * (remaining / 1.2));
        }
        const nextOff = scrollOffsets[i] + stopRate * dt;
        if (nextOff >= reelTargetOffset[i]) {
          spinningFlags[i] = false;
          reelStopping[i] = false;
          currentReels[i] = destSym;
          scrollOffsets[i] = destSym;
          playSlotSe('slot_stop');
        } else {
          scrollOffsets[i] = nextOff;
          currentReels[i] = wrapSymbol(Math.floor(nextOff));
          anyStillSpinning = true;
        }
      } else {
        scrollOffsets[i] = (scrollOffsets[i] + scrollRate * dt) % 9;
        currentReels[i] = wrapSymbol(Math.floor(scrollOffsets[i]));
        anyStillSpinning = true;
      }
    }

    if (isCurrentlyInReach()) {
      currentDramaTone = 'reach';
      currentDramaBanner = '⚡ リーチ！ ⚡';
      if (!reachSoundPlayedThisSpin) {
        reachSoundPlayedThisSpin = true;
        playSlotSe('slot_reach');
      }
    } else {
      currentDramaTone = 'none';
      currentDramaBanner = '';
    }

    emitVisualUpdate();

    if (!anyStillSpinning) {
      finishSpin();
    }
  }

  MedalPusherTemplate.Slot = {
    init: init,
    addStockFromChucker: addStockFromChucker,
    queueForcedOutcome: queueForcedOutcome,
    computeWinProbability: computeWinProbability,
    getCurrentReels: function getReels() { return currentReels.slice(); },
    getScrollOffsets: function getOffsets() { return scrollOffsets.slice(); },
    getSpinningFlags: function getSpinning() { return spinningFlags.slice(); },
    isSpinning: function getIsSpinning() { return isSpinning; },
    isCurrentlyInReach: isCurrentlyInReach,
    isReachPresentationActive: isReachPresentationActive,
    update: update
  };
})(window);
