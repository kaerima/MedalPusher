// @ts-check
/**
 * @file main.js
 * @description PusherQuestプロトタイプ：エントリポイント・モジュール初期化・メインループ
 */

(function initMainModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});

  let lastFrameTimeMs = 0;
  let threeReady = false;

  function bootstrap() {
    try {
      const StateMod = MedalPusherTemplate.State;
      const RogueMod = MedalPusherTemplate.RogueState;
      const PhysicsMod = MedalPusherTemplate.PhysicsPusher;
      const PachinkoMod = MedalPusherTemplate.PachinkoBoard;
      const MonitorMod = MedalPusherTemplate.MonitorRpg;
      const SlotMod = MedalPusherTemplate.Slot;
      const LotteryMod = MedalPusherTemplate.Lottery3D;
      const UiMod = MedalPusherTemplate.UI;
      const AudioMod = MedalPusherTemplate.Audio;

      // 1. セーブデータ復元
      StateMod.loadFromStorage();

      // 2. ローカル音源プローブ
      AudioMod.probeLocalAudioAssets();

      // 3. ローグライク状態管理初期化
      RogueMod.init({
        onRequestFieldPayout: function handleRoguePayout(amount, reason) {
          if (threeReady) {
            PhysicsMod.queuePayoutMedals(amount);
          }
          UiMod.showWinToast('[' + reason + '] 台払い出し +' + amount + ' WIN');
          UiMod.refreshHud();
        },
        onRequestJpc: function handleRogueJpc(_bonusAmount) {
          // SPボール落下時にクルーンを起動する
        },
        onRequestSpawnBall: function handleRogueSpawnBall(kind) {
          if (threeReady) {
            PhysicsMod.spawnOrResetFieldBall(kind === 'rock' ? 'rock' : 'sp');
          }
        },
        onRequestClearBall: function handleRogueClearBall() {
          if (threeReady) {
            PhysicsMod.clearFieldBall();
          }
        },
        onNotify: function handleRogueNotify(msg) {
          UiMod.showWinToast(msg);
        },
        onBuffModifiersChanged: function handleBuffMods(mods) {
          if (threeReady) {
            PhysicsMod.setTemporaryPusherModifiers(mods);
          }
        },
        onStateChanged: function handleRogueChanged() {
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
          UiMod.refreshHud();
        }
      });

      // 4. UI・モーダル・ステータスパネル・デバッグ初期化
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
          if (MonitorMod) {
            MonitorMod.forceRedraw();
          }
        },
        onDebugSpawnBall: function handleDebugSpawnBall() {
          if (threeReady) {
            PhysicsMod.spawnOrResetFieldBall('sp');
            UiMod.showWinToast('SPボールを投入しました（落とすとクルーンチャンス）');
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
          RogueMod.ensureMapGenerated();
          if (threeReady) {
            PhysicsMod.clearPayoutQueue();
            PhysicsMod.applyPhysicsParameters();
            PhysicsMod.applyCameraPreset(StateMod.getData().settings.cameraPreset);
            PhysicsMod.markBackMonitorDirty();
          }
          if (MonitorMod) MonitorMod.forceRedraw();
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
        onDebugPayoutTest: function handleDebugPayoutTest(amount) {
          if (threeReady) {
            PhysicsMod.queuePayoutMedals(amount);
            UiMod.showWinToast('1/100圧縮払出テスト: +' + amount + ' WIN');
          }
          UiMod.refreshHud();
        },
        onDebugResetAll: function handleDebugResetAll() {
          LotteryMod.abortAndHide();
          StateMod.runtime.autoInsertEnabled = false;
          StateMod.runtime.forcedKruunPocketIndex = null;
          StateMod.resetAllSaveData();
          RogueMod.debugSetMode('normal');
          RogueMod.ensureMapGenerated();
          if (threeReady) {
            PhysicsMod.clearPayoutQueue();
            PhysicsMod.clearFieldBall();
            PhysicsMod.applyPhysicsParameters();
            PhysicsMod.applyCameraPreset(StateMod.getData().settings.cameraPreset);
            PhysicsMod.markBackMonitorDirty();
          }
          if (MonitorMod) MonitorMod.forceRedraw();
          AudioMod.applyVolumeSettings();
          UiMod.refreshSettingsControls();
          UiMod.refreshHud();
          UiMod.showWinToast('セーブデータを初期化しました');
        }
      });

      // 5. 実績システム初期化
      if (MedalPusherTemplate.Achievements && typeof MedalPusherTemplate.Achievements.init === 'function') {
        MedalPusherTemplate.Achievements.init({
          onUnlocked: function handleAchievementUnlocked(ach) {
            UiMod.showWinToast('🏆 実績解除！「' + ach.title + '」');
          }
        });
      }

      // 6. 既存スロット（enableSlot: false のまま互換初期化）
      SlotMod.init({
        onReelVisualUpdate: function handleReelUpdate() {},
        onStockChanged: function handleStockChanged() {},
        onSpinWin: function handleSpinWin() {}
      });

      // 7. 汎用3Dクルーン抽選機初期化
      LotteryMod.init({
        onWinMedals: function handleKruunWinMedals(amount, label) {
          const scaled = RogueMod.calcScaledReward(amount);
          if (threeReady) {
            PhysicsMod.queuePayoutMedals(scaled);
          }
          UiMod.showWinToast(label + ' +' + scaled + ' WIN!');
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
          UiMod.showWinToast('🌀 クルーン抽選ストック！');
        },
        onHudDirty: function handleKruunHudDirty() {
          if (threeReady) {
            PhysicsMod.markBackMonitorDirty();
          }
          UiMod.refreshHud();
        }
      });

      // 8. 背面RPGモニターオーバーレイ初期化
      if (MonitorMod) {
        MonitorMod.init();
      }

      // 9. 3Dプッシャー盤面＆物理ワールド初期化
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
            UiMod.showWinToast('メダル不足：下の「🎁 補給」をご利用ください');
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
            UiMod.refreshHud();
          },
          onBallFellToKruun: function handleBallDrop(fellKind) {
            AudioMod.playSe('ball_drop');
            if (fellKind === 'rock') {
              RogueMod.onFieldBallDropped();
              UiMod.refreshHud();
              return;
            }
            if (fellKind === 'sp') {
              UiMod.showWinToast('✨ SPボール落下！ クルーンチャンス発動！');
              LotteryMod.handleBallDroppedFromPusher(function afterKruunNoRespawn() {
                UiMod.refreshHud();
              });
              UiMod.refreshHud();
              return;
            }
            if (RogueMod.onFieldBallDropped()) {
              UiMod.refreshHud();
            }
          },
          onBoardPointerInput: function handleBoardPointer(side) {
            if (PachinkoMod) {
              return PachinkoMod.launchPlayerMedal(side);
            }
            return false;
          },
          onPowerGaugePointerDown: function handleGaugeDown(raycaster) {
            if (PachinkoMod && typeof PachinkoMod.handleGaugeRay === 'function') {
              return PachinkoMod.handleGaugeRay(raycaster, 0);
            }
            return 0;
          },
          onPowerGaugePointerMove: function handleGaugeMove(raycaster, lockSide) {
            if (PachinkoMod && typeof PachinkoMod.handleGaugeRay === 'function') {
              return PachinkoMod.handleGaugeRay(raycaster, lockSide);
            }
            return 0;
          },
          onAutoBurstRequest: function handleAutoBurst(count) {
            if (PachinkoMod) {
              PachinkoMod.launchAutoBurst(count);
            }
          },
          onDebugTargetClick: function handle3DDebugClick(targetCode) {
            UiMod.registerDebugSequenceStep(targetCode);
          }
        });

        // 10. 背面パチンコ盤面を同一WebGLシーンに統合
        if (PachinkoMod) {
          const ctx3 = PhysicsMod.getThreeContext();
          PachinkoMod.init(ctx3.scene, {
            onChuckerEntered: function handlePachinkoChucker(chuckerIdx) {
              AudioMod.playSe('chucker');
              RogueMod.handlePachinkoChuckerPass(chuckerIdx);
              UiMod.refreshHud();
            },
            onMedalDroppedToPusher: function handlePachinkoDrop(chuckerX, medalValue) {
              PhysicsMod.spawnMedalFromPachinkoChucker(chuckerX, medalValue);
            },
            onMedalInserted: function handlePachinkoInserted() {
              AudioMod.playSe('medal');
              UiMod.refreshHud();
            },
            onMedalShortage: function handlePachinkoShortage() {
              UiMod.showWinToast('メダル不足：下の「🎁 補給」をご利用ください');
            }
          });
        }

        threeReady = true;
      }

      // 11. メインループ開始
      lastFrameTimeMs = performance.now();
      global.requestAnimationFrame(mainLoop);
    } catch (err) {
      console.error('[PusherQuest.Main] 初期化エラー:', err);
    }
  }

  function mainLoop(nowMs) {
    const rawDt = Math.max(0.001, (nowMs - lastFrameTimeMs) / 1000);
    lastFrameTimeMs = nowMs;

    MedalPusherTemplate.RogueState.update(rawDt);
    MedalPusherTemplate.Slot.update(rawDt);
    MedalPusherTemplate.Lottery3D.update(rawDt);
    if (threeReady) {
      if (MedalPusherTemplate.PachinkoBoard) {
        MedalPusherTemplate.PachinkoBoard.update(rawDt);
      }
      MedalPusherTemplate.PhysicsPusher.update(rawDt);
      if (MedalPusherTemplate.MonitorRpg) {
        MedalPusherTemplate.MonitorRpg.update();
      }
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
