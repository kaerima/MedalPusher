// @ts-check
/**
 * @file main.js
 * @description エントリポイント：初期化順序制御・3D背面モニター＆スロット＆クルーン連携・メインループ
 */

(function initMainModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});

  let lastFrameTimeMs = 0;
  let threeReady = false;

  /**
   * アプリケーション全体の起動処理
   */
  function bootstrap() {
    try {
      const StateMod = MedalPusherTemplate.State;
      const PhysicsMod = MedalPusherTemplate.PhysicsPusher;
      const SlotMod = MedalPusherTemplate.Slot;
      const LotteryMod = MedalPusherTemplate.Lottery3D;
      const UiMod = MedalPusherTemplate.UI;
      const AudioMod = MedalPusherTemplate.Audio;

      // 1. セーブデータ復元
      StateMod.loadFromStorage();

      // 2. audio/ ローカル音源マニフェスト＆HTTPスキャンを非同期開始
      AudioMod.probeLocalAudioAssets();

      // 3. UI・モーダル・デバッグ初期化
      UiMod.init({
        onCameraPresetChange: function handleCamChange(preset) {
          if (threeReady) {
            PhysicsMod.applyCameraPreset(preset);
          }
        },
        onHudDirty: function handleHudDirty() {
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
        },
        onDebugSpawnBall: function handleDebugSpawnBall() {
          if (threeReady) {
            PhysicsMod.spawnOrResetFieldBall(true);
            UiMod.showWinToast('テストボールを再投入しました');
          }
        },
        onDebugAddStock: function handleDebugAddStock(amount) {
          for (let i = 0; i < amount; i += 1) {
            SlotMod.addStockFromChucker();
          }
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
        },
        onPhysicsConfigChanged: function handlePhysicsConfigChanged() {
          if (threeReady) {
            PhysicsMod.applyPhysicsParameters();
          }
        },
        onBackupImported: function handleBackupImported() {
          LotteryMod.abortAndHide();
          StateMod.runtime.autoInsertEnabled = false;
          StateMod.runtime.forcedKruunPocketIndex = null;
          if (threeReady) {
            PhysicsMod.clearPayoutQueue();
            PhysicsMod.applyPhysicsParameters();
            PhysicsMod.applyCameraPreset(StateMod.getData().settings.cameraPreset);
            PhysicsMod.markBackMonitorDirty();
          }
          AudioMod.applyVolumeSettings();
          UiMod.refreshSettingsControls();
          UiMod.refreshHud();
        },
        onDebugForceSpin: function handleDebugForceSpin(outcome) {
          SlotMod.queueForcedOutcome(outcome);
        },
        onDebugStartKruun: function handleDebugStartKruun() {
          if (LotteryMod.isActive()) {
            return;
          }
          LotteryMod.startKruun(function respawnAfterDebugKruun() {
            if (threeReady) {
              PhysicsMod.spawnOrResetFieldBall(true);
            }
            UiMod.refreshHud();
          });
        },
        onDebugResetAll: function handleDebugResetAll() {
          LotteryMod.abortAndHide();
          StateMod.runtime.autoInsertEnabled = false;
          StateMod.runtime.forcedKruunPocketIndex = null;
          StateMod.resetAllSaveData();
          if (threeReady) {
            PhysicsMod.clearPayoutQueue();
            PhysicsMod.applyPhysicsParameters();
            PhysicsMod.applyCameraPreset(StateMod.getData().settings.cameraPreset);
            PhysicsMod.spawnOrResetFieldBall(false);
            PhysicsMod.markBackMonitorDirty();
          }
          AudioMod.applyVolumeSettings();
          UiMod.refreshSettingsControls();
          UiMod.refreshHud();
          UiMod.showWinToast('セーブデータを初期化しました');
        }
      });

      // 4. 実績システム初期化（500ms周期判定）
      if (MedalPusherTemplate.Achievements && typeof MedalPusherTemplate.Achievements.init === 'function') {
        MedalPusherTemplate.Achievements.init({
          onUnlocked: function handleAchievementUnlocked(ach) {
            UiMod.showWinToast('🏆 実績解除！「' + ach.title + '」');
          }
        });
      }

      // 5. スロット初期化（背面3Dモニターへの縦スクロール・リーチ・当選結果連動）
      SlotMod.init({
        onReelVisualUpdate: function handleReelUpdate(symbols, offsets, spinning) {
          if (threeReady) {
            PhysicsMod.sync3DBackMonitorReels(symbols, offsets, spinning);
          }
        },
        onStockChanged: function handleStockChanged() {
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
        },
        onSpinWin: function handleSpinWin(ev) {
          if (threeReady) {
            PhysicsMod.queuePayoutMedals(ev.payout);
          }
          AudioMod.playSe('slot_win');
          UiMod.showWinToast('スロット当選 ' + ev.symbol + ev.symbol + ev.symbol + ' (+' + ev.payout + ' WIN)');
          UiMod.refreshHud();
        }
      });

      // 6. 汎用3Dクルーン抽選機初期化
      LotteryMod.init({
        onWinMedals: function handleKruunWinMedals(amount, label) {
          if (threeReady) {
            PhysicsMod.queuePayoutMedals(amount);
          }
          UiMod.showWinToast(label + ' +' + amount + '!');
          UiMod.refreshHud();
        },
        onStartJpPayout: function handleStartJpPayout(kind, amount, onCompleteCb) {
          if (threeReady) {
            PhysicsMod.startJpPayout(kind, amount, onCompleteCb);
          } else if (typeof onCompleteCb === 'function') {
            onCompleteCb();
          }
          UiMod.showWinToast('★ JACKPOT 盤上払い出し開始！ ' + amount + ' WIN');
          UiMod.refreshHud();
        },
        onKruunStocked: function handleKruunStocked() {
          UiMod.showWinToast('🌀 クルーン抽選ストック！（リーチ後に開始）');
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
        },
        onHudDirty: function handleKruunHudDirty() {
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
          UiMod.refreshHud();
        }
      });

      // 7. 3Dプッシャー盤面＆背面モニター＆物理ワールド初期化
      const viewportEl = document.getElementById('pusher-canvas-container');
      if (!global.THREE || !global.CANNON) {
        UiMod.showWinToast('3Dライブラリ(Three.js / Cannon.js)の読込に失敗しました');
      } else if (viewportEl) {
        PhysicsMod.init(viewportEl, {
          onMedalInserted: function handleInserted() {
            AudioMod.playSe('medal');
            UiMod.refreshHud();
          },
          onMedalShortage: function handleShortage() {
            UiMod.showWinToast('メダル不足：設定の無料補給をご利用ください');
          },
          onMedalFrontWin: function handleFrontWin(val) {
            AudioMod.playSe('win');
            if (typeof val === 'number' && val >= 5) {
              UiMod.showWinToast('+' + val + ' WIN!', 'drop_medal');
            }
            UiMod.refreshHud();
          },
          onChuckerPass: function handleChucker() {
            AudioMod.playSe('chucker');
            SlotMod.addStockFromChucker();
            UiMod.refreshHud();
          },
          onBallFellToKruun: function handleBallDrop() {
            AudioMod.playSe('ball_drop');
            LotteryMod.handleBallDroppedFromPusher(function respawnAfterKruun() {
              PhysicsMod.spawnOrResetFieldBall(true);
              UiMod.refreshHud();
            });
          },
          onDebugTargetClick: function handle3DDebugClick(targetCode) {
            UiMod.registerDebugSequenceStep(targetCode);
          }
        });
        threeReady = true;
        PhysicsMod.sync3DBackMonitorReels(
          SlotMod.getCurrentReels(),
          SlotMod.getScrollOffsets(),
          SlotMod.getSpinningFlags()
        );
      }

      // 8. メインループ開始
      lastFrameTimeMs = performance.now();
      global.requestAnimationFrame(mainLoop);
    } catch (err) {
      console.error('[MedalPusherTemplate.Main] 初期化エラー:', err);
    }
  }

  /**
   * requestAnimationFrame メインループ
   * @param {number} nowMs
   */
  function mainLoop(nowMs) {
    const rawDt = Math.max(0.001, (nowMs - lastFrameTimeMs) / 1000);
    lastFrameTimeMs = nowMs;

    MedalPusherTemplate.Slot.update(rawDt);
    MedalPusherTemplate.Lottery3D.update(rawDt);
    if (threeReady) {
      MedalPusherTemplate.PhysicsPusher.update(rawDt);
    }
    MedalPusherTemplate.Audio.syncBgmWithPhase(
      MedalPusherTemplate.State.runtime.phase,
      threeReady ? MedalPusherTemplate.PhysicsPusher.isJpPayoutActive() : false
    );
    if (MedalPusherTemplate.Achievements && typeof MedalPusherTemplate.Achievements.update === 'function') {
      MedalPusherTemplate.Achievements.update(rawDt);
    }
    MedalPusherTemplate.UI.update(rawDt);

    global.requestAnimationFrame(mainLoop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
