// @ts-check
/**
 * @file ui-debug.js
 * @description 汎用3Dメダルプッシャーテンプレート：下部操作バー・設定/実績モーダル・隠しデバッグパネル制御
 */

(function initUiDebugModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;
  const AudioMod = MedalPusherTemplate.Audio;

  /** @type {string[]} */
  let debugClickHistory = [];
  let lastDebugClickAtMs = 0;

  /** @type {'all' | 'normal' | 'lottery'} */
  let currentAchievementFilter = 'all';

  /** @type {{
   *   onCameraPresetChange?: (preset: 'standard'|'overhead') => void,
   *   onHudDirty?: () => void,
   *   onDebugAddStock?: (amount: number) => void,
   *   onPhysicsConfigChanged?: () => void,
   *   onDebugForceSpin?: (outcome: 'win'|'lose') => void,
   *   onDebugStartKruun?: () => void,
   *   onDebugResetAll?: () => void,
   *   onBackupImported?: () => void
   * }} */
  let uiCallbacks = {};

  /**
   * UIイベントと初期表示をセットアップする
   * @param {typeof uiCallbacks} callbacks
   */
  function init(callbacks) {
    uiCallbacks = callbacks || {};
    bindHudAndControlEvents();
    bindModalEvents();
    refreshHud();
  }

  /**
   * 下部操作バーおよび音声アンロックのイベントを登録する
   */
  function bindHudAndControlEvents() {
    const unlockAudioHandler = function unlockAudioOnGesture() {
      if (AudioMod && typeof AudioMod.ensureStarted === 'function') {
        AudioMod.ensureStarted();
      }
    };
    document.addEventListener('pointerdown', unlockAudioHandler, { passive: true });
    document.addEventListener('touchend', unlockAudioHandler, { passive: true });
    document.addEventListener('click', unlockAudioHandler, { passive: true });

    const autoBtn = document.getElementById('btn-auto');
    if (autoBtn) {
      autoBtn.addEventListener('click', function onToggleAuto() {
        StateMod.runtime.autoInsertEnabled = !StateMod.runtime.autoInsertEnabled;
        refreshAutoButton();
        const burst = StateMod.getData().settings.autoBurstCount;
        if (StateMod.runtime.autoInsertEnabled) {
          showWinToast('AUTO ON（最前進時に ' + burst + '枚投入）');
        }
      });
    }

    const settingsBtn = document.getElementById('btn-settings');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', function onOpenSettings() {
        populateAudioCheckList();
        refreshSettingsControls();
        openModal('settings-modal');
      });
    }

    const achBtn = document.getElementById('btn-achievements');
    if (achBtn) {
      achBtn.addEventListener('click', function onOpenAchievements() {
        refreshAchievementsModal();
        openModal('achievements-modal');
      });
    }
  }

  /**
   * モーダル内のボタン・スライダー操作をバインドする
   */
  function bindModalEvents() {
    document.querySelectorAll('[data-close-modal]').forEach(function bindClose(btn) {
      btn.addEventListener('click', function onCloseClick() {
        closeActiveModal();
      });
    });

    // AUTO一括投入枚数スライダー (1〜10枚)
    const burstSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-auto-burst'));
    if (burstSlider) {
      const handleSliderChange = function onBurstSliderInput() {
        const gCfg = ConfigMod.CONFIG.game;
        const val = Math.max(
          gCfg.minAutoBurstCount,
          Math.min(gCfg.maxAutoBurstCount, Number(burstSlider.value) || gCfg.defaultAutoBurstCount)
        );
        StateMod.getData().settings.autoBurstCount = val;
        StateMod.saveToStorage();
        refreshSettingsControls();
        refreshAutoButton();
      };
      burstSlider.addEventListener('input', handleSliderChange);
      burstSlider.addEventListener('change', handleSliderChange);
    }

    // 右下ログ表示モード切替（全て表示 / 少し表示 / なし）
    document.querySelectorAll('[data-toast-log-mode]').forEach(function bindLogModeBtn(btn) {
      btn.addEventListener('click', function onLogModeClick() {
        const rawMode = btn.getAttribute('data-toast-log-mode');
        const nextMode = rawMode === 'all' || rawMode === 'none' ? rawMode : 'minimal';
        StateMod.getData().settings.toastLogMode = nextMode;
        StateMod.saveToStorage();
        if (nextMode === 'none') {
          const layer = document.getElementById('toast-layer');
          if (layer) {
            layer.innerHTML = '';
          }
        }
        refreshSettingsControls();
      });
    });

    const camBtn = document.getElementById('btn-toggle-camera');
    if (camBtn) {
      camBtn.addEventListener('click', function onSwitchCam() {
        const settings = StateMod.getData().settings;
        settings.cameraPreset = settings.cameraPreset === 'standard' ? 'overhead' : 'standard';
        StateMod.saveToStorage();
        if (uiCallbacks.onCameraPresetChange) {
          uiCallbacks.onCameraPresetChange(settings.cameraPreset);
        }
        refreshSettingsControls();
      });
    }

    const muteBtn = document.getElementById('btn-toggle-mute');
    if (muteBtn) {
      muteBtn.addEventListener('click', function onSwitchMute() {
        const settings = StateMod.getData().settings;
        settings.muted = !settings.muted;
        StateMod.saveToStorage();
        if (typeof AudioMod.applyVolumeSettings === 'function') {
          AudioMod.applyVolumeSettings();
        }
        refreshSettingsControls();
      });
    }

    const refillBtn = document.getElementById('btn-free-refill');
    if (refillBtn) {
      refillBtn.addEventListener('click', function onFreeRefill() {
        const res = StateMod.performFreeRefill();
        showWinToast(res.message);
        if (
          res.ok &&
          MedalPusherTemplate.Achievements &&
          typeof MedalPusherTemplate.Achievements.checkAchievements === 'function'
        ) {
          MedalPusherTemplate.Achievements.checkAchievements();
        }
        refreshSettingsControls();
        refreshHud();
      });
    }

    document.querySelectorAll('[data-ach-filter]').forEach(function bindAchTab(btn) {
      btn.addEventListener('click', function onAchTabClick() {
        const filter = btn.getAttribute('data-ach-filter') || 'all';
        currentAchievementFilter = filter === 'normal' || filter === 'lottery' ? filter : 'all';
        document.querySelectorAll('[data-ach-filter]').forEach(function syncTab(el) {
          el.classList.toggle('is-active', el.getAttribute('data-ach-filter') === currentAchievementFilter);
        });
        refreshAchievementsModal();
      });
    });

    // BGM / SE 音量スライダー
    const bgmSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-bgm-volume'));
    if (bgmSlider) {
      const onBgmInput = function handleBgmSlider() {
        const pct = Math.max(0, Math.min(100, Number(bgmSlider.value) || 0));
        StateMod.getData().settings.bgmVolume = Number((pct / 100).toFixed(2));
        StateMod.saveToStorage();
        if (typeof AudioMod.applyVolumeSettings === 'function') {
          AudioMod.applyVolumeSettings();
        }
        refreshSettingsControls();
      };
      bgmSlider.addEventListener('input', onBgmInput);
      bgmSlider.addEventListener('change', onBgmInput);
    }

    const seSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-se-volume'));
    if (seSlider) {
      const onSeInput = function handleSeSlider() {
        const pct = Math.max(0, Math.min(100, Number(seSlider.value) || 0));
        StateMod.getData().settings.seVolume = Number((pct / 100).toFixed(2));
        StateMod.saveToStorage();
        if (typeof AudioMod.applyVolumeSettings === 'function') {
          AudioMod.applyVolumeSettings();
        }
        refreshSettingsControls();
      };
      seSlider.addEventListener('input', onSeInput);
      seSlider.addEventListener('change', onSeInput);
    }

    // JSONバックアップ（エクスポート／コピー／ファイル読込／テキスト復元）
    const backupTextarea = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('textarea-backup-json'));
    const backupStatus = document.getElementById('backup-status-msg');
    const setBackupStatus = function updateBackupMsg(msg) {
      if (backupStatus) {
        backupStatus.textContent = msg;
      }
    };

    const btnExportJson = document.getElementById('btn-export-json');
    if (btnExportJson) {
      btnExportJson.addEventListener('click', function onExportJson() {
        const json = StateMod.exportBackupJson();
        if (backupTextarea) {
          backupTextarea.value = json;
        }
        try {
          const now = new Date();
          const pad = function p(n) { return String(n).padStart(2, '0'); };
          const fileName = 'medal_pusher_template_backup_'
            + now.getFullYear()
            + pad(now.getMonth() + 1)
            + pad(now.getDate())
            + '_'
            + pad(now.getHours())
            + pad(now.getMinutes())
            + pad(now.getSeconds())
            + '.json';
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          global.setTimeout(function revokeUrl() {
            URL.revokeObjectURL(url);
          }, 1500);
          setBackupStatus('エクスポート完了: ' + fileName);
          showWinToast('JSONバックアップを保存しました');
        } catch (_err) {
          setBackupStatus('JSONをテキスト欄に出力しました（コピーして保存できます）');
        }
      });
    }

    const btnCopyJson = document.getElementById('btn-copy-json');
    if (btnCopyJson) {
      btnCopyJson.addEventListener('click', function onCopyJson() {
        const text = backupTextarea && backupTextarea.value.trim().length > 0
          ? backupTextarea.value
          : StateMod.exportBackupJson();
        if (backupTextarea) {
          backupTextarea.value = text;
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(
            function onCopied() {
              setBackupStatus('クリップボードにコピーしました！');
              showWinToast('JSONをコピーしました');
            },
            function onCopyErr() {
              fallbackCopyTextarea(backupTextarea, setBackupStatus);
            }
          );
        } else {
          fallbackCopyTextarea(backupTextarea, setBackupStatus);
        }
      });
    }

    const inputImportFile = /** @type {HTMLInputElement | null} */ (document.getElementById('input-import-json-file'));
    const btnImportFile = document.getElementById('btn-import-json-file');
    if (btnImportFile && inputImportFile) {
      btnImportFile.addEventListener('click', function onPickJsonFile() {
        inputImportFile.value = '';
        inputImportFile.click();
      });
      inputImportFile.addEventListener('change', function onJsonFileSelected() {
        const file = inputImportFile.files && inputImportFile.files[0];
        if (!file) {
          return;
        }
        const reader = new FileReader();
        reader.onload = function onFileRead() {
          const text = typeof reader.result === 'string' ? reader.result : '';
          if (backupTextarea) {
            backupTextarea.value = text;
          }
          handleJsonImportText(text, setBackupStatus);
        };
        reader.onerror = function onFileErr() {
          setBackupStatus('ファイルの読み込みに失敗しました。');
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    const btnImportText = document.getElementById('btn-import-json-text');
    if (btnImportText) {
      btnImportText.addEventListener('click', function onImportTextClick() {
        const text = backupTextarea ? backupTextarea.value.trim() : '';
        if (!text) {
          setBackupStatus('復元するJSONテキストを貼り付けてください。');
          return;
        }
        handleJsonImportText(text, setBackupStatus);
      });
    }

    // audio/ フォルダ直接読込（リネーム不要・複数曲ランダム再生対応）
    const btnLoadAudioFolder = document.getElementById('btn-load-audio-folder');
    const inputAudioFolder = /** @type {HTMLInputElement | null} */ (document.getElementById('input-audio-folder'));
    const audioFolderStatus = document.getElementById('audio-folder-status');
    if (btnLoadAudioFolder && inputAudioFolder) {
      btnLoadAudioFolder.addEventListener('click', function onPickAudioFolder() {
        inputAudioFolder.value = '';
        inputAudioFolder.click();
      });
      inputAudioFolder.addEventListener('change', function onAudioFolderSelected() {
        const files = inputAudioFolder.files;
        if (!files || files.length === 0 || !AudioMod || typeof AudioMod.loadAudioFromDirectoryFiles !== 'function') {
          return;
        }
        const res = AudioMod.loadAudioFromDirectoryFiles(files);
        if (audioFolderStatus) {
          audioFolderStatus.textContent = res.totalFiles > 0
            ? 'フォルダ読込完了：' + res.loadedSlots + '枠 / 計' + res.totalFiles + '曲を認識（複数曲はランダム再生）'
            : '対応音声ファイル（bgm/種別/ または se/種別/ 直下）が見つかりませんでした';
        }
        populateAudioCheckList();
        showWinToast(res.totalFiles > 0 ? '音源 ' + res.totalFiles + '曲を読込完了！' : '該当音源が見つかりません');
      });
    }

    // デバッグ：クイック操作・強制スロット
    const dbgAddMedals = document.getElementById('btn-debug-add-medals');
    if (dbgAddMedals) {
      dbgAddMedals.addEventListener('click', function onDbgAddMedals() {
        StateMod.addMedals(200);
        refreshHud();
      });
    }

    const dbgAddStock = document.getElementById('btn-debug-add-stock');
    if (dbgAddStock) {
      dbgAddStock.addEventListener('click', function onDbgAddStock() {
        if (uiCallbacks.onDebugAddStock) {
          uiCallbacks.onDebugAddStock(2);
        }
        refreshHud();
      });
    }

    const dbgForceWin = document.getElementById('btn-debug-force-win');
    if (dbgForceWin) {
      dbgForceWin.addEventListener('click', function onDbgForceWin() {
        closeActiveModal();
        if (typeof uiCallbacks.onDebugForceSpin === 'function') {
          uiCallbacks.onDebugForceSpin('win');
        }
        refreshHud();
      });
    }

    const dbgForceLose = document.getElementById('btn-debug-force-lose');
    if (dbgForceLose) {
      dbgForceLose.addEventListener('click', function onDbgForceLose() {
        closeActiveModal();
        if (typeof uiCallbacks.onDebugForceSpin === 'function') {
          uiCallbacks.onDebugForceSpin('lose');
        }
        refreshHud();
      });
    }

    // 物理・摩擦リアルタイム調整スライダー
    const physicsSliders = [
      { id: 'slider-dbg-coin-friction', key: 'coinFriction', min: 0, max: 0.5 },
      { id: 'slider-dbg-pusher-friction', key: 'pusherFriction', min: 0, max: 0.5 },
      { id: 'slider-dbg-stage-friction', key: 'stageFriction', min: 0, max: 0.2 },
      { id: 'slider-dbg-pusher-tilt', key: 'pusherTiltDegrees', min: 0, max: 6 },
      { id: 'slider-dbg-front-slope-height', key: 'frontSlopeHeight', min: 0, max: 0.5 },
      { id: 'slider-dbg-chacker-size', key: 'chackerSizePercent', min: 40, max: 140 },
      { id: 'slider-dbg-side-hole-size', key: 'sideHoleSizePercent', min: 0, max: 100 },
      { id: 'slider-dbg-side-hole-height', key: 'sideHoleHeight', min: 0, max: 1.0 }
    ];
    physicsSliders.forEach(function bindPhysSlider(spec) {
      const el = /** @type {HTMLInputElement | null} */ (document.getElementById(spec.id));
      if (!el) {
        return;
      }
      const onChange = function handlePhysicsSliderChange() {
        const num = Number(el.value);
        if (!Number.isFinite(num)) {
          return;
        }
        ConfigMod.CONFIG.physics[spec.key] = Math.max(spec.min, Math.min(spec.max, num));
        StateMod.saveConfigToStorage();
        refreshDebugPhysicsControls();
        if (uiCallbacks.onPhysicsConfigChanged) {
          uiCallbacks.onPhysicsConfigChanged();
        }
      };
      el.addEventListener('input', onChange);
      el.addEventListener('change', onChange);
    });

    const dbgResetPhysics = document.getElementById('btn-debug-reset-physics');
    if (dbgResetPhysics) {
      dbgResetPhysics.addEventListener('click', function onResetPhys() {
        const freshPhys = ConfigMod.cloneDeep(ConfigMod.DEFAULT_CONFIG.physics);
        Object.assign(ConfigMod.CONFIG.physics, freshPhys);
        StateMod.saveConfigToStorage();
        refreshDebugPhysicsControls();
        if (uiCallbacks.onPhysicsConfigChanged) {
          uiCallbacks.onPhysicsConfigChanged();
        }
      });
    }

    // スロット基本当選確率スライダー
    const slotBaseWinSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-dbg-slot-base-win'));
    if (slotBaseWinSlider) {
      const onSlotChange = function handleSlotSliderChange() {
        const num = Number(slotBaseWinSlider.value);
        if (!Number.isFinite(num)) {
          return;
        }
        ConfigMod.CONFIG.slot.baseWinProb = Math.max(0, Math.min(1.0, num));
        StateMod.saveConfigToStorage();
        refreshDebugSlotControls();
      };
      slotBaseWinSlider.addEventListener('input', onSlotChange);
      slotBaseWinSlider.addEventListener('change', onSlotChange);
    }

    const dbgResetSlot = document.getElementById('btn-debug-reset-slot');
    if (dbgResetSlot) {
      dbgResetSlot.addEventListener('click', function onResetSlot() {
        const freshSlot = ConfigMod.cloneDeep(ConfigMod.DEFAULT_CONFIG.slot);
        Object.assign(ConfigMod.CONFIG.slot, freshSlot);
        StateMod.saveConfigToStorage();
        refreshDebugSlotControls();
      });
    }

    // クルーン出目固定プルダウン＆即起動
    const dbgKruunSelect = /** @type {HTMLSelectElement | null} */ (document.getElementById('select-dbg-kruun-pocket'));
    if (dbgKruunSelect) {
      dbgKruunSelect.addEventListener('change', function onChangeKruunLock() {
        const val = dbgKruunSelect.value;
        if (val === 'random') {
          StateMod.runtime.forcedKruunPocketIndex = null;
        } else {
          const idx = parseInt(val, 10);
          StateMod.runtime.forcedKruunPocketIndex = Number.isFinite(idx) ? idx : null;
        }
      });
    }

    const dbgStartKruun = document.getElementById('btn-debug-start-kruun');
    if (dbgStartKruun) {
      dbgStartKruun.addEventListener('click', function onStartKruunClick() {
        closeActiveModal();
        if (typeof uiCallbacks.onDebugStartKruun === 'function') {
          uiCallbacks.onDebugStartKruun();
        }
      });
    }

    const triggerResetAll = function onResetAllClick() {
      const ok = typeof global.confirm === 'function'
        ? global.confirm('セーブデータと設定（メダル・実績・調整値）をすべて初期化します。よろしいですか？')
        : true;
      if (!ok) {
        return;
      }
      closeActiveModal();
      if (typeof uiCallbacks.onDebugResetAll === 'function') {
        uiCallbacks.onDebugResetAll();
      }
    };

    const dbgResetAll = document.getElementById('btn-debug-reset-all');
    if (dbgResetAll) {
      dbgResetAll.addEventListener('click', triggerResetAll);
    }

    const settingsResetAll = document.getElementById('btn-settings-reset-all');
    if (settingsResetAll) {
      settingsResetAll.addEventListener('click', triggerResetAll);
    }
  }

  /**
   * デバッグモーダル内のクルーン出目固定プルダウンを16マス定義と同期する
   */
  function refreshDebugKruunControls() {
    const sel = /** @type {HTMLSelectElement | null} */ (document.getElementById('select-dbg-kruun-pocket'));
    const LotteryMod = MedalPusherTemplate.Lottery3D;
    if (!sel || !LotteryMod || typeof LotteryMod.buildKruun16Pockets !== 'function') {
      return;
    }
    const pockets16 = LotteryMod.buildKruun16Pockets();
    const prevVal = sel.value;
    sel.innerHTML = '';

    const randOpt = document.createElement('option');
    randOpt.value = 'random';
    randOpt.textContent = '出目：ランダム';
    sel.appendChild(randOpt);

    pockets16.forEach(function addOpt(code, idx) {
      const opt = document.createElement('option');
      opt.value = String(idx);
      const label = (typeof LotteryMod.formatPocketLabel === 'function'
        ? LotteryMod.formatPocketLabel(code)
        : code).replace(/\n/g, ' ');
      opt.textContent = '固定[' + idx + ']: ' + label;
      sel.appendChild(opt);
    });

    if (
      StateMod.runtime.forcedKruunPocketIndex !== null &&
      StateMod.runtime.forcedKruunPocketIndex >= 0 &&
      StateMod.runtime.forcedKruunPocketIndex < 16
    ) {
      sel.value = String(StateMod.runtime.forcedKruunPocketIndex);
    } else if (prevVal && prevVal !== 'random' && parseInt(prevVal, 10) < 16) {
      sel.value = 'random';
      StateMod.runtime.forcedKruunPocketIndex = null;
    }
  }

  function refreshDebugSlotControls() {
    const sCfg = ConfigMod.CONFIG.slot;
    const sEl = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-dbg-slot-base-win'));
    const lEl = document.getElementById('label-dbg-slot-base-win');
    if (sEl) {
      sEl.value = String(sCfg.baseWinProb);
    }
    if (lEl) {
      lEl.textContent = (sCfg.baseWinProb * 100).toFixed(1) + '%';
    }
  }

  function refreshDebugPhysicsControls() {
    const pCfg = ConfigMod.CONFIG.physics;
    const pairs = [
      { sliderId: 'slider-dbg-coin-friction', labelId: 'label-dbg-coin-friction', val: pCfg.coinFriction, text: pCfg.coinFriction.toFixed(5) },
      { sliderId: 'slider-dbg-pusher-friction', labelId: 'label-dbg-pusher-friction', val: pCfg.pusherFriction, text: pCfg.pusherFriction.toFixed(4) },
      { sliderId: 'slider-dbg-stage-friction', labelId: 'label-dbg-stage-friction', val: pCfg.stageFriction, text: pCfg.stageFriction.toFixed(4) },
      { sliderId: 'slider-dbg-pusher-tilt', labelId: 'label-dbg-pusher-tilt', val: pCfg.pusherTiltDegrees, text: pCfg.pusherTiltDegrees.toFixed(1) + '°' },
      { sliderId: 'slider-dbg-front-slope-height', labelId: 'label-dbg-front-slope-height', val: pCfg.frontSlopeHeight, text: Number(pCfg.frontSlopeHeight).toFixed(2) },
      { sliderId: 'slider-dbg-chacker-size', labelId: 'label-dbg-chacker-size', val: pCfg.chackerSizePercent, text: Math.round(Number(pCfg.chackerSizePercent)) + '%' },
      { sliderId: 'slider-dbg-side-hole-size', labelId: 'label-dbg-side-hole-size', val: pCfg.sideHoleSizePercent, text: Math.round(Number(pCfg.sideHoleSizePercent)) + '%' },
      { sliderId: 'slider-dbg-side-hole-height', labelId: 'label-dbg-side-hole-height', val: pCfg.sideHoleHeight, text: Number(pCfg.sideHoleHeight).toFixed(2) }
    ];
    pairs.forEach(function syncPair(item) {
      const sEl = /** @type {HTMLInputElement | null} */ (document.getElementById(item.sliderId));
      const lEl = document.getElementById(item.labelId);
      if (sEl) {
        sEl.value = String(item.val);
      }
      if (lEl) {
        lEl.textContent = item.text;
      }
    });
  }

  /**
   * 隠しデバッグコマンド入力ステップを記録・検証する (medal -> trophy -> r3 -> r2 -> r1)
   * @param {string} stepCode
   */
  function registerDebugSequenceStep(stepCode) {
    const seq = ConfigMod.CONFIG.debug.unlockSequence;
    const timeoutMs = ConfigMod.CONFIG.debug.sequenceTimeoutMs;
    const now = performance.now();

    if (now - lastDebugClickAtMs > timeoutMs) {
      debugClickHistory = [];
    }
    lastDebugClickAtMs = now;

    const expectedNext = seq[debugClickHistory.length];
    if (stepCode === expectedNext) {
      debugClickHistory.push(stepCode);
      if (debugClickHistory.length === seq.length) {
        debugClickHistory = [];
        openModal('debug-modal');
      }
    } else {
      debugClickHistory = stepCode === seq[0] ? [seq[0]] : [];
    }
  }

  /**
   * 指定IDのモーダルを開く
   * @param {string} modalId
   */
  function openModal(modalId) {
    closeActiveModal();
    const el = document.getElementById(modalId);
    if (!el) {
      return;
    }
    el.classList.remove('is-hidden');
    StateMod.runtime.activeModalId = modalId;
    if (modalId === 'settings-modal') {
      const card = el.querySelector('.modal-card');
      if (card) {
        card.scrollTop = 0;
      }
    } else if (modalId === 'debug-modal') {
      refreshDebugPhysicsControls();
      refreshDebugSlotControls();
      refreshDebugKruunControls();
    } else if (modalId === 'achievements-modal') {
      refreshAchievementsModal();
    }
  }

  function closeActiveModal() {
    if (!StateMod.runtime.activeModalId) {
      return;
    }
    const el = document.getElementById(StateMod.runtime.activeModalId);
    if (el) {
      el.classList.add('is-hidden');
    }
    StateMod.runtime.activeModalId = null;
  }

  function refreshHud() {
    refreshAutoButton();
    if (uiCallbacks.onHudDirty) {
      uiCallbacks.onHudDirty();
    }
  }

  function refreshAutoButton() {
    const autoBtn = document.getElementById('btn-auto');
    if (!autoBtn) {
      return;
    }
    const isOn = StateMod.runtime.autoInsertEnabled;
    const count = StateMod.getData().settings.autoBurstCount;
    autoBtn.classList.toggle('is-active', isOn);
    autoBtn.textContent = isOn ? 'AUTO ON (' + count + '枚)' : 'AUTO (' + count + '枚)';
  }

  function refreshSettingsControls() {
    const settings = StateMod.getData().settings;
    const burstSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-auto-burst'));
    const burstLabel = document.getElementById('label-auto-burst-value');
    if (burstSlider) {
      burstSlider.value = String(settings.autoBurstCount);
    }
    if (burstLabel) {
      burstLabel.textContent = settings.autoBurstCount + '枚';
    }

    const camBtn = document.getElementById('btn-toggle-camera');
    if (camBtn) {
      camBtn.textContent =
        settings.cameraPreset === 'standard' ? '視点：標準アングル' : '視点：見下ろしアングル';
    }
    const muteBtn = document.getElementById('btn-toggle-mute');
    if (muteBtn) {
      muteBtn.textContent = settings.muted ? '音声：ミュート中 🔇' : '音声：ON 🔊';
    }
    const bgmSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-bgm-volume'));
    const bgmLabel = document.getElementById('label-bgm-volume');
    const bgmPct = Math.round(Math.max(0, Math.min(1, Number(settings.bgmVolume) || 0)) * 100);
    if (bgmSlider) {
      bgmSlider.value = String(bgmPct);
    }
    if (bgmLabel) {
      bgmLabel.textContent = bgmPct + '%';
    }
    const seSlider = /** @type {HTMLInputElement | null} */ (document.getElementById('slider-se-volume'));
    const seLabel = document.getElementById('label-se-volume');
    const sePct = Math.round(Math.max(0, Math.min(1, Number(settings.seVolume) || 0)) * 100);
    if (seSlider) {
      seSlider.value = String(sePct);
    }
    if (seLabel) {
      seLabel.textContent = sePct + '%';
    }
    const logMode = settings.toastLogMode === 'all' || settings.toastLogMode === 'none'
      ? settings.toastLogMode
      : 'minimal';
    const logModeLabel = document.getElementById('label-toast-log-mode');
    if (logModeLabel) {
      logModeLabel.textContent =
        logMode === 'all' ? '全て表示' : logMode === 'none' ? 'なし' : '少し表示';
    }
    document.querySelectorAll('[data-toast-log-mode]').forEach(function syncLogModeBtn(el) {
      el.classList.toggle('is-active', el.getAttribute('data-toast-log-mode') === logMode);
    });
  }

  function fallbackCopyTextarea(textarea, setStatus) {
    if (!textarea) {
      setStatus('コピー対象のテキスト欄が見つかりません。');
      return;
    }
    try {
      textarea.select();
      const ok = document.execCommand && document.execCommand('copy');
      setStatus(ok ? 'コピーしました！' : 'テキスト欄を選択しました（Ctrl+Cでコピー）');
    } catch (_e) {
      setStatus('テキスト欄から手動コピーしてください。');
    }
  }

  function handleJsonImportText(jsonText, setStatus) {
    const res = StateMod.importBackupJson(jsonText);
    setStatus(res.message);
    if (!res.ok) {
      showWinToast('JSON復元に失敗しました');
      return;
    }
    if (typeof uiCallbacks.onBackupImported === 'function') {
      uiCallbacks.onBackupImported();
    }
    refreshSettingsControls();
    refreshHud();
    showWinToast('バックアップを復元しました！');
  }

  function populateAudioCheckList() {
    const listEl = document.getElementById('audio-status-list');
    if (!listEl || !AudioMod || typeof AudioMod.getAudioAssetStatusMap !== 'function') {
      return;
    }
    const map = AudioMod.getAudioAssetStatusMap();
    listEl.innerHTML = '';
    Object.keys(map).forEach(function renderAudioRow(key) {
      const item = map[key];
      const li = document.createElement('li');
      const count = Array.isArray(item.files) ? item.files.length : 0;
      let badge = '⏳ 確認中';
      if (item.status === 'local' && count > 0) {
        badge = count > 1 ? '✅ ' + count + '曲(ランダム)' : '✅ 1曲';
      } else if (item.status === 'fallback') {
        badge = '🎹 シンセ自動再生';
      }
      const label = item.label || item.key;
      li.textContent = badge + ' ' + label + ' (' + item.path + ')';
      listEl.appendChild(li);
    });
  }

  function refreshAchievementsModal() {
    const data = StateMod.getData();
    const insEl = document.getElementById('stat-total-inserted');
    const wonEl = document.getElementById('stat-total-won');
    const kruunEl = document.getElementById('stat-kruun-count');

    if (insEl) {
      insEl.textContent = String(data.stats.totalInserted);
    }
    if (wonEl) {
      wonEl.textContent = String(data.stats.totalWon);
    }
    if (kruunEl) {
      kruunEl.textContent = String(data.stats.kruunCount);
    }

    const AchMod = MedalPusherTemplate.Achievements;
    const progressEl = document.getElementById('achievements-progress-label');
    const listEl = document.getElementById('achievements-list');
    if (!AchMod || typeof AchMod.getAchievementViews !== 'function') {
      return;
    }
    const view = AchMod.getAchievementViews(currentAchievementFilter);
    if (progressEl) {
      progressEl.textContent = '解除済み: ' + view.unlockedCount + ' / ' + view.total;
    }
    if (listEl) {
      listEl.innerHTML = '';
      view.items.forEach(function renderAchCard(item) {
        const li = document.createElement('li');
        li.className = 'achievement-card ' + (item.unlocked ? 'is-unlocked' : 'is-locked');

        const icon = document.createElement('span');
        icon.className = 'ach-icon';
        icon.textContent = item.unlocked ? '🏆' : '🔒';

        const body = document.createElement('div');
        body.className = 'ach-body';

        const titleEl = document.createElement('div');
        titleEl.className = 'ach-title';
        titleEl.textContent = item.title;

        const descEl = document.createElement('div');
        descEl.className = 'ach-desc';
        descEl.textContent = item.desc;

        body.appendChild(titleEl);
        body.appendChild(descEl);
        li.appendChild(icon);
        li.appendChild(body);
        listEl.appendChild(li);
      });
    }
  }

  /**
   * メダル獲得やイベントのログポップを画面右下へ表示する
   * @param {string} labelText
   * @param {'normal'|'drop_medal'} [category='normal']
   */
  function showWinToast(labelText, category) {
    const mode = StateMod.getData().settings.toastLogMode || 'minimal';
    if (mode === 'none') {
      return;
    }
    if (mode === 'minimal' && category === 'drop_medal') {
      return;
    }
    const layer = document.getElementById('toast-layer');
    if (!layer) {
      return;
    }
    const badge = document.createElement('div');
    badge.className = 'win-float-toast';
    badge.textContent = labelText;
    layer.appendChild(badge);
    global.setTimeout(function removeBadge() {
      if (badge.parentNode) {
        badge.parentNode.removeChild(badge);
      }
    }, 3000);
  }

  function update(_dt) {
    // 拡張タイトル用の毎フレームUI更新フック
  }

  MedalPusherTemplate.UI = {
    init: init,
    update: update,
    refreshHud: refreshHud,
    refreshSettingsControls: refreshSettingsControls,
    refreshAchievementsModal: refreshAchievementsModal,
    openModal: openModal,
    closeActiveModal: closeActiveModal,
    registerDebugSequenceStep: registerDebugSequenceStep,
    showWinToast: showWinToast
  };
})(window);
