// @ts-check
/**
 * @file audio.js
 * @description ☆☆ フォルダ格納リネーム不要・複数曲ランダム再生対応オーディオマネージャー
 *              （フォルダ読込 / HTTP自動走査 / audio-manifest.js / WebAudioシンセ自動フォールバック）
 *
 * ============================================================================
 *  BGM / SE トリガー設計一覧（今後のタイトルでは各フォルダへ音源を置くだけで差し替え可能）
 * ============================================================================
 *  [BGM] syncBgmWithPhase(phase, isJpPayoutActive) で自動切替
 *    - bgm_normal    : audio/bgm/normal/        通常プッシャー稼働中
 *    - bgm_kruun     : audio/bgm/kruun/         3D物理抽選（クルーン等）稼働中
 *    - bgm_jp_payout : audio/bgm/jp_payout/     JACKPOT盤上払い出し中
 *
 *  [SE] playSe(seType) で発火（音源が無いスロットは内蔵WebAudioシンセへ自動フォールバック）
 *    - medal          -> audio/se/medal/          メダル投入時（手動タップ/ドラッグ/AUTO）
 *    - win            -> audio/se/win/            手前落下でメダル獲得時
 *    - payout         -> audio/se/payout/         上段払い出し口からメダル排出時
 *    - chucker        -> audio/se/chucker/        チャッカー（通過ゲート）通過時
 *    - ball_drop      -> audio/se/ball_drop/      ボールが手前落下して抽選へ遷移時
 *    - lottery_bounce -> audio/se/lottery_bounce/ 物理抽選機のピン／ポール／仕切り板バウンド時
 *    - kruun_chucker  -> audio/se/kruun_chucker/  物理抽選の穴落下／チェッカー確定ロック時
 *    - lottery_win    -> audio/se/lottery_win/    物理抽選の通常配当確定時
 *    - jp             -> audio/se/jp/             JACKPOT当選ファンファーレ
 *    - slot_start     -> audio/se/slot_start/     (任意) スロット回転開始時
 *    - slot_stop      -> audio/se/slot_stop/      (任意) スロットリール停止時
 *    - slot_reach     -> audio/se/slot_reach/     (任意) スロットリーチ時
 *    - slot_win       -> audio/se/slot_win/       (任意) スロット当選時
 * ============================================================================
 */

(function initAudioModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  /**
   * @typedef {'bgm_normal'|'bgm_kruun'|'bgm_jp_payout'} BgmSlotKey
   * @typedef {'se_medal'|'se_payout'|'se_win'|'se_ball_drop'|'se_lottery_bounce'|'se_lottery_win'|'se_slot_start'|'se_slot_stop'|'se_slot_reach'|'se_slot_win'|'se_chucker'|'se_kruun_chucker'|'se_jp'} SeSlotKey
   * @typedef {'medal'|'payout'|'win'|'ball_drop'|'lottery_bounce'|'lottery_win'|'slot_start'|'slot_stop'|'slot_reach'|'slot_win'|'chucker'|'kruun_chucker'|'jp'|'spawn'} SeType
   * @typedef {'loading'|'local'|'fallback'} TrackStatus
   * @typedef {{
   *   key: string,
   *   label: string,
   *   path: string,
   *   kind: 'bgm'|'se',
   *   status: TrackStatus,
   *   files: string[],
   *   lastPickedUrl: string
   * }} AudioAssetStatus
   */

  /**
   * ゲームイベントと音声スロットの対応表（外部参照・ドキュメント兼用）
   */
  const AUDIO_TRIGGERS = Object.freeze({
    bgm: Object.freeze({
      pusherNormal: 'bgm_normal',
      lotteryActive: 'bgm_kruun',
      jpPayout: 'bgm_jp_payout'
    }),
    se: Object.freeze({
      medalInsert: 'medal',
      medalFrontWin: 'win',
      medalPayout: 'payout',
      chuckerPass: 'chucker',
      ballDrop: 'ball_drop',
      lotteryBounce: 'lottery_bounce',
      lotteryConfirm: 'kruun_chucker',
      lotteryWin: 'lottery_win',
      jackpotFanfare: 'jp',
      slotStart: 'slot_start',
      slotStop: 'slot_stop',
      slotReach: 'slot_reach',
      slotWin: 'slot_win'
    })
  });

  /** @type {Readonly<Record<string, string>>} */
  const SLOT_LABELS = Object.freeze({
    bgm_normal: '通常プッシャーBGM',
    bgm_kruun: '物理抽選BGM',
    bgm_jp_payout: 'JP払い出しBGM',
    se_medal: 'SE [メダル投入]',
    se_payout: 'SE [メダル払い出し]',
    se_win: 'SE [手前落下メダル獲得]',
    se_ball_drop: 'SE [ボール手前落下]',
    se_lottery_bounce: 'SE [抽選バウンド]',
    se_lottery_win: 'SE [抽選WIN確定]',
    se_slot_start: 'SE [スロット開始]',
    se_slot_stop: 'SE [スロット停止]',
    se_slot_reach: 'SE [スロットリーチ]',
    se_slot_win: 'SE [スロットWIN]',
    se_chucker: 'SE [チャッカー通過]',
    se_kruun_chucker: 'SE [抽選ロック確定]',
    se_jp: 'SE [JPファンファーレ]'
  });

  /** @type {Readonly<Record<string, string>>} */
  const SE_TO_SLOT = Object.freeze({
    medal: 'se_medal',
    payout: 'se_payout',
    win: 'se_win',
    ball_drop: 'se_ball_drop',
    lottery_bounce: 'se_lottery_bounce',
    lottery_win: 'se_lottery_win',
    slot_start: 'se_slot_start',
    slot_stop: 'se_slot_stop',
    slot_reach: 'se_slot_reach',
    slot_win: 'se_slot_win',
    chucker: 'se_chucker',
    kruun_chucker: 'se_kruun_chucker',
    jp: 'se_jp'
  });

  /** @type {Readonly<Record<string, { tempoMs: number, wave: OscillatorType, gainScale: number, notes: number[] }>>} */
  const SYNTH_BGM_PATTERNS = Object.freeze({
    bgm_normal: {
      tempoMs: 400,
      wave: 'sine',
      gainScale: 0.20,
      notes: [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 783.99, 659.25]
    },
    bgm_kruun: {
      tempoMs: 210,
      wave: 'triangle',
      gainScale: 0.26,
      notes: [523.25, 659.25, 783.99, 1046.5, 880.0, 987.77, 1046.5, 1318.5]
    },
    bgm_jp_payout: {
      tempoMs: 150,
      wave: 'triangle',
      gainScale: 0.30,
      notes: [523.25, 659.25, 783.99, 1046.5, 1318.5, 1046.5, 987.77, 1567.98]
    }
  });

  /** @type {Record<string, AudioAssetStatus>} */
  const assetStatusMap = {};
  /** @type {string[]} */
  let activeBlobUrls = [];
  let userDirectoryLoaded = false;
  let probed = false;

  let initialized = false;
  let toneStartedOnce = false;
  let initializingPromise = /** @type {Promise<void> | null} */ (null);
  let webAudioCtx = /** @type {AudioContext | null} */ (null);

  let desiredSlotKey = /** @type {string | null} */ (null);
  let activeSlotKey = /** @type {string | null} */ (null);
  let sharedBgmAudio = /** @type {HTMLAudioElement | null} */ (null);
  let activeBgmAudio = /** @type {HTMLAudioElement | null} */ (null);
  let currentBgmTrackUrl = '';
  let bgmPlayBlocked = false;
  let visibilityHooked = false;
  /** @type {'none'|'local'|'synth'} */
  let activeBgmMode = 'none';
  let synthBgmTimerId = /** @type {number | null} */ (null);
  let synthBgmStep = 0;

  let activeLongPayoutAudio = /** @type {HTMLAudioElement | null} */ (null);
  let longPayoutStopTimerId = /** @type {number | null} */ (null);
  /** @type {Record<string, HTMLAudioElement[]>} */
  const activeSeAudios = {};
  /** @type {Record<string, OscillatorNode[]>} */
  const activeSynthOscs = {};

  /**
   * 指定種別の再生中SE（ローカル音源・内蔵シンセ両方）を即座に停止する
   * @param {string} type
   */
  function stopSe(type) {
    if (type === 'payout') {
      stopLongPayoutAudio();
    }
    const list = activeSeAudios[type];
    if (Array.isArray(list) && list.length > 0) {
      list.forEach(function stopEl(el) {
        try {
          el.pause();
          el.currentTime = 0;
        } catch (_e) {
          // 無視
        }
      });
      activeSeAudios[type] = [];
    }
    const oscs = activeSynthOscs[type];
    if (Array.isArray(oscs) && oscs.length > 0) {
      oscs.forEach(function stopOsc(osc) {
        try {
          osc.stop();
          osc.disconnect();
        } catch (_e) {
          // 無視
        }
      });
      activeSynthOscs[type] = [];
    }
  }

  function stopLongPayoutAudio() {
    if (longPayoutStopTimerId !== null) {
      global.clearTimeout(longPayoutStopTimerId);
      longPayoutStopTimerId = null;
    }
    if (activeLongPayoutAudio) {
      try {
        activeLongPayoutAudio.pause();
        activeLongPayoutAudio.currentTime = 0;
      } catch (_e) {
        // 無視
      }
      activeLongPayoutAudio = null;
    }
  }

  function refreshLongPayoutTailTimer() {
    if (longPayoutStopTimerId !== null) {
      global.clearTimeout(longPayoutStopTimerId);
    }
    longPayoutStopTimerId = global.setTimeout(function onPayoutTailDone() {
      stopLongPayoutAudio();
    }, 220);
  }

  function getSupportedExtensions() {
    const exts = ConfigMod.CONFIG.assets.audioExtensions;
    return Array.isArray(exts) && exts.length > 0
      ? exts
      : ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm'];
  }

  function hasSupportedAudioExt(fileName) {
    if (typeof fileName !== 'string') {
      return false;
    }
    const clean = fileName.split('?')[0].split('#')[0].toLowerCase();
    return getSupportedExtensions().some(function matchExt(ext) {
      return clean.endsWith(ext);
    });
  }

  /**
   * フォルダ一覧から全スロットのステータス表を初期化する
   */
  function ensureStatusEntries() {
    const folders = ConfigMod.CONFIG.assets.audioFolders || {};
    Object.keys(folders).forEach(function initEntry(slotKey) {
      if (!assetStatusMap[slotKey]) {
        assetStatusMap[slotKey] = {
          key: slotKey,
          label: SLOT_LABELS[slotKey] || slotKey,
          path: folders[slotKey],
          kind: slotKey.indexOf('bgm_') === 0 ? 'bgm' : 'se',
          status: 'loading',
          files: [],
          lastPickedUrl: ''
        };
      }
    });
  }

  /**
   * 配列からランダムに1曲を選択する（2曲以上時は直前曲と異なる曲を優先）
   * @param {string[]} files
   * @param {string} excludeUrl
   * @returns {string}
   */
  function pickRandomTrack(files, excludeUrl) {
    if (!Array.isArray(files) || files.length === 0) {
      return '';
    }
    if (files.length === 1) {
      return files[0];
    }
    const candidates = excludeUrl
      ? files.filter(function notSame(u) { return u !== excludeUrl; })
      : files;
    const pool = candidates.length > 0 ? candidates : files;
    const idx = Math.floor(Math.random() * pool.length);
    return pool[idx] || files[0];
  }

  /**
   * audio-manifest.js（MedalPusherAudioManifest）から全フォルダの音声URL一覧を読み込む
   */
  function reloadFromManifest() {
    ensureStatusEntries();
    if (userDirectoryLoaded) {
      return;
    }
    const manifest = global.MedalPusherAudioManifest;
    Object.keys(assetStatusMap).forEach(function applySlot(slotKey) {
      const entry = assetStatusMap[slotKey];
      const list = manifest && Array.isArray(manifest[slotKey])
        ? manifest[slotKey].filter(function validStr(u) { return typeof u === 'string' && u.length > 0; })
        : [];
      if (list.length > 0) {
        entry.files = list.slice();
        entry.status = 'local';
      } else {
        entry.files = [];
        entry.status = 'fallback';
      }
    });
  }

  /**
   * HTTPサーバーのディレクトリ一覧HTMLから音声ファイルリンクを抽出する
   * @param {string} folderUrl
   * @returns {Promise<string[]>}
   */
  async function scanHttpDirectoryForAudio(folderUrl) {
    if (typeof global.fetch !== 'function') {
      return [];
    }
    try {
      const res = await global.fetch(folderUrl, { cache: 'no-store' });
      if (!res || !res.ok) {
        return [];
      }
      const html = await res.text();
      if (!html || html.indexOf('<a') < 0) {
        return [];
      }
      const found = [];
      const seen = {};
      const regex = /href\s*=\s*["']([^"']+)["']/gi;
      let m;
      while ((m = regex.exec(html)) !== null) {
        const rawHref = m[1];
        if (!rawHref || rawHref.endsWith('/') || rawHref.indexOf('..') >= 0 || rawHref.charAt(0) === '?') {
          continue;
        }
        const stripped = rawHref.split('?')[0].split('#')[0];
        if (!hasSupportedAudioExt(stripped)) {
          continue;
        }
        let resolved;
        if (/^https?:\/\//i.test(stripped) || stripped.charAt(0) === '/') {
          resolved = stripped;
        } else {
          resolved = folderUrl.replace(/\/+$/, '/') + stripped.replace(/^\.\//, '');
        }
        if (!seen[resolved]) {
          seen[resolved] = true;
          found.push(resolved);
        }
      }
      return found;
    } catch (_err) {
      return [];
    }
  }

  /**
   * ローカル音源を非ブロッキングで検出する（manifest → HTTP自動走査）
   */
  function probeLocalAudioAssets() {
    ensureStatusEntries();
    if (probed) {
      return;
    }
    probed = true;

    reloadFromManifest();

    const isHttp = Boolean(
      global.location && (global.location.protocol === 'http:' || global.location.protocol === 'https:')
    );

    if (isHttp) {
      Object.keys(assetStatusMap).forEach(function checkSlot(slotKey) {
        const entry = assetStatusMap[slotKey];
        scanHttpDirectoryForAudio(entry.path).then(function applyHttpFiles(urls) {
          if (userDirectoryLoaded) {
            return;
          }
          if (urls.length > 0) {
            entry.files = urls;
            entry.status = 'local';
            if (initialized && desiredSlotKey === slotKey && activeBgmMode !== 'local') {
              startBgmInternal(slotKey);
            }
          }
        });
      });
    }
  }

  /**
   * <input type="file" webkitdirectory> で選択されたフォルダから音源をリネーム不要で直接取り込む
   * @param {FileList | Array<File>} fileList
   * @returns {{ totalFiles: number, loadedSlots: number }}
   */
  function loadAudioFromDirectoryFiles(fileList) {
    ensureStatusEntries();
    stopBgm();

    if (activeBlobUrls.length > 0 && global.URL && typeof global.URL.revokeObjectURL === 'function') {
      activeBlobUrls.forEach(function revokeOld(url) {
        try {
          global.URL.revokeObjectURL(url);
        } catch (_e) {
          // 無視
        }
      });
      activeBlobUrls = [];
    }

    /** @type {Record<string, string[]>} */
    const grouped = {};
    Object.keys(assetStatusMap).forEach(function resetGroup(k) {
      grouped[k] = [];
    });

    const items = Array.prototype.slice.call(fileList || []);
    let totalFiles = 0;

    items.forEach(function inspectFile(file) {
      if (!file) {
        return;
      }
      const rawRel = String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
      if (!hasSupportedAudioExt(rawRel)) {
        return;
      }
      const match = rawRel.match(/(?:^|\/)(bgm|se)\/([^\/]+)\/([^\/]+)$/i);
      if (!match) {
        return;
      }
      const slotKey = match[1].toLowerCase() + '_' + match[2].toLowerCase();
      if (!grouped[slotKey]) {
        return;
      }
      if (!global.URL || typeof global.URL.createObjectURL !== 'function') {
        return;
      }
      const blobUrl = global.URL.createObjectURL(file);
      activeBlobUrls.push(blobUrl);
      grouped[slotKey].push(blobUrl);
      totalFiles += 1;
    });

    let loadedSlots = 0;
    Object.keys(assetStatusMap).forEach(function commitSlot(slotKey) {
      const entry = assetStatusMap[slotKey];
      const files = grouped[slotKey];
      entry.lastPickedUrl = '';
      if (files.length > 0) {
        entry.files = files;
        entry.status = 'local';
        loadedSlots += 1;
      } else {
        entry.files = [];
        entry.status = 'fallback';
      }
    });

    userDirectoryLoaded = true;
    if (initialized && desiredSlotKey) {
      startBgmInternal(desiredSlotKey);
    }

    return { totalFiles: totalFiles, loadedSlots: loadedSlots };
  }

  /**
   * スマホブラウザでの自動再生制限対策として、BGM用 Audio 要素を1つ生成して使い回す
   * @returns {HTMLAudioElement | null}
   */
  function ensureSharedBgmAudio() {
    if (sharedBgmAudio || typeof global.Audio !== 'function') {
      return sharedBgmAudio;
    }
    try {
      const el = new global.Audio();
      el.preload = 'auto';
      try {
        /** @type {any} */ (el).playsInline = true;
      } catch (_e) {
        // 無視
      }
      el.addEventListener('ended', function onSharedBgmEnded() {
        if (activeBgmAudio === el && desiredSlotKey) {
          const entry = assetStatusMap[desiredSlotKey];
          if (entry && entry.files.length > 1) {
            startBgmInternal(desiredSlotKey);
          }
        }
      });
      sharedBgmAudio = el;
    } catch (_err) {
      sharedBgmAudio = null;
    }
    return sharedBgmAudio;
  }

  function ensureVisibilityResumeHook() {
    if (visibilityHooked || typeof document === 'undefined' || !document.addEventListener) {
      return;
    }
    visibilityHooked = true;
    document.addEventListener('visibilitychange', function onVisChange() {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const settings = StateMod.getData().settings;
      if (!initialized || settings.muted || settings.bgmVolume <= 0) {
        return;
      }
      if (webAudioCtx && webAudioCtx.state === 'suspended') {
        try {
          webAudioCtx.resume();
        } catch (_e) {
          // 無視
        }
      }
      if (desiredSlotKey && activeBgmAudio && activeBgmAudio.paused) {
        try {
          const p = activeBgmAudio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(function onResumeFail() {
              bgmPlayBlocked = true;
            });
          }
        } catch (_e) {
          bgmPlayBlocked = true;
        }
      }
    });
  }

  function init() {
    probeLocalAudioAssets();
    ensureVisibilityResumeHook();
  }

  function unlockAndStartSyncInGesture() {
    ensureVisibilityResumeHook();
    const settings = StateMod.getData().settings;
    if (!desiredSlotKey) {
      desiredSlotKey = 'bgm_normal';
    }

    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (AudioCtx && !webAudioCtx) {
      try {
        webAudioCtx = new AudioCtx();
      } catch (_e) {
        // 無視
      }
    }
    if (webAudioCtx && webAudioCtx.state === 'suspended') {
      try {
        webAudioCtx.resume();
      } catch (_e) {
        // 無視
      }
    }

    if (settings.muted || settings.bgmVolume <= 0) {
      return;
    }

    const entry = desiredSlotKey ? assetStatusMap[desiredSlotKey] : null;
    const hasLocalTrack = Boolean(entry && entry.status === 'local' && entry.files.length > 0);
    const needStartOrRetry =
      !activeSlotKey ||
      bgmPlayBlocked ||
      (hasLocalTrack && activeBgmMode !== 'local') ||
      (activeBgmAudio && activeBgmAudio.paused);

    if (needStartOrRetry && desiredSlotKey && hasLocalTrack) {
      initialized = true;
      bgmPlayBlocked = false;
      startBgmInternal(desiredSlotKey);
    }
  }

  /**
   * 初回ユーザー操作時に同期ジェスチャ内でBGMをロック解除しつつ、Tone.start() / AudioContext を起動する
   * @returns {Promise<void>}
   */
  async function ensureStarted() {
    probeLocalAudioAssets();
    unlockAndStartSyncInGesture();

    if (initialized && !initializingPromise) {
      if (webAudioCtx && webAudioCtx.state === 'suspended') {
        try {
          await webAudioCtx.resume();
        } catch (_e) {
          // 無視
        }
      }
      if (desiredSlotKey && !activeSlotKey) {
        startBgmInternal(desiredSlotKey);
      }
      if (global.Tone && typeof global.Tone.start === 'function' && !toneStartedOnce) {
        toneStartedOnce = true;
        try {
          await global.Tone.start();
        } catch (_e) {
          // 無視
        }
      }
      return;
    }
    if (initializingPromise) {
      return initializingPromise;
    }

    initializingPromise = (async function startAudio() {
      try {
        if (global.Tone && typeof global.Tone.start === 'function') {
          toneStartedOnce = true;
          await global.Tone.start();
        }
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (AudioCtx && !webAudioCtx) {
          webAudioCtx = new AudioCtx();
        }
        if (webAudioCtx && webAudioCtx.state === 'suspended') {
          await webAudioCtx.resume();
        }
        initialized = true;
        if (desiredSlotKey && (!activeSlotKey || activeBgmMode === 'none')) {
          startBgmInternal(desiredSlotKey);
        }
      } catch (err) {
        console.warn('[MedalPusherTemplate.Audio] 音声初期化フォールバック待機:', err);
      } finally {
        initializingPromise = null;
      }
    })();

    return initializingPromise;
  }

  function stopBgm() {
    if (activeBgmAudio) {
      try {
        activeBgmAudio.pause();
        activeBgmAudio.currentTime = 0;
      } catch (_e) {
        // 無視
      }
      activeBgmAudio = null;
    }
    if (synthBgmTimerId !== null) {
      global.clearInterval(synthBgmTimerId);
      synthBgmTimerId = null;
    }
    activeSlotKey = null;
    currentBgmTrackUrl = '';
    activeBgmMode = 'none';
  }

  function startBgmInternal(slotKey) {
    stopBgm();
    desiredSlotKey = slotKey;

    const settings = StateMod.getData().settings;
    if (!initialized || settings.muted || settings.bgmVolume <= 0) {
      return;
    }

    const entry = assetStatusMap[slotKey];
    if (entry && entry.status === 'local' && entry.files.length > 0) {
      const el = ensureSharedBgmAudio();
      if (el) {
        const pickedUrl = pickRandomTrack(entry.files, entry.lastPickedUrl);
        entry.lastPickedUrl = pickedUrl;
        try {
          el.src = pickedUrl;
          el.volume = Math.max(0, Math.min(1, settings.bgmVolume));
          el.loop = entry.files.length === 1;
          activeBgmAudio = el;
          activeSlotKey = slotKey;
          currentBgmTrackUrl = pickedUrl;
          activeBgmMode = 'local';
          bgmPlayBlocked = false;

          const playPromise = el.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(function onPlayFail() {
              if (activeBgmAudio === el && currentBgmTrackUrl === pickedUrl) {
                bgmPlayBlocked = true;
                activeBgmAudio = null;
                currentBgmTrackUrl = '';
                startSynthBgmLoop(slotKey);
              }
            });
          }
          return;
        } catch (_err) {
          bgmPlayBlocked = true;
          activeBgmAudio = null;
          currentBgmTrackUrl = '';
        }
      }
    }

    startSynthBgmLoop(slotKey);
  }

  function startSynthBgmLoop(slotKey) {
    if (synthBgmTimerId !== null) {
      global.clearInterval(synthBgmTimerId);
      synthBgmTimerId = null;
    }
    if (!webAudioCtx || webAudioCtx.state !== 'running') {
      return;
    }

    const pattern = SYNTH_BGM_PATTERNS[slotKey] || SYNTH_BGM_PATTERNS.bgm_normal;
    synthBgmStep = 0;
    activeSlotKey = slotKey;
    activeBgmMode = 'synth';
    currentBgmTrackUrl = '';

    synthBgmTimerId = global.setInterval(function tickSynthBgm() {
      const settings = StateMod.getData().settings;
      if (settings.muted || settings.bgmVolume <= 0 || !webAudioCtx || webAudioCtx.state !== 'running') {
        return;
      }
      try {
        const freq = pattern.notes[synthBgmStep % pattern.notes.length];
        synthBgmStep += 1;
        const now = webAudioCtx.currentTime;
        const osc = webAudioCtx.createOscillator();
        const gain = webAudioCtx.createGain();
        const vol = Math.min(0.14, settings.bgmVolume * pattern.gainScale * 0.45);
        const dur = (pattern.tempoMs / 1000) * 0.78;

        osc.type = pattern.wave;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(webAudioCtx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      } catch (_e) {
        // 再生失敗時も進行を止めない
      }
    }, pattern.tempoMs);
  }

  /**
   * スロットキーでBGMを切り替える
   * @param {string} keyOrAlias
   */
  function playBgm(keyOrAlias) {
    ensureStatusEntries();
    let slotKey = keyOrAlias;
    if (keyOrAlias === 'normal') {
      slotKey = 'bgm_normal';
    } else if (keyOrAlias === 'kruun') {
      slotKey = 'bgm_kruun';
    } else if (keyOrAlias === 'jp_payout') {
      slotKey = 'bgm_jp_payout';
    }
    if (!SYNTH_BGM_PATTERNS[slotKey]) {
      slotKey = 'bgm_normal';
    }
    if (desiredSlotKey === slotKey && (activeSlotKey === slotKey || !initialized)) {
      return;
    }
    desiredSlotKey = slotKey;
    if (initialized) {
      startBgmInternal(slotKey);
    }
  }

  /**
   * ゲームフェーズ・JP払い出し状態に応じてBGMを自動同期する（毎フレーム呼び出し安全）
   * @param {string} phase
   * @param {boolean} [isJpPayoutActive]
   */
  function syncBgmWithPhase(phase, isJpPayoutActive) {
    let target = 'bgm_normal';
    if (phase === 'kruun') {
      target = 'bgm_kruun';
    } else if (phase === 'pusher' && isJpPayoutActive) {
      target = 'bgm_jp_payout';
    }
    playBgm(target);
  }

  function applyVolumeSettings() {
    const settings = StateMod.getData().settings;
    if (settings.muted || settings.seVolume <= 0) {
      stopLongPayoutAudio();
      Object.keys(activeSeAudios).forEach(function stopA(k) { stopSe(k); });
      Object.keys(activeSynthOscs).forEach(function stopO(k) { stopSe(k); });
    } else if (activeLongPayoutAudio) {
      try {
        activeLongPayoutAudio.volume = Math.max(0, Math.min(1, settings.seVolume));
      } catch (_e) {
        // 無視
      }
    }
    if (settings.muted || settings.bgmVolume <= 0) {
      stopBgm();
      return;
    }
    if (activeBgmAudio) {
      try {
        activeBgmAudio.volume = Math.max(0, Math.min(1, settings.bgmVolume));
      } catch (_e) {
        // 無視
      }
      return;
    }
    if (initialized && desiredSlotKey && !activeSlotKey) {
      startBgmInternal(desiredSlotKey);
    }
  }

  function playSynthSequence(notes, baseVol, tagType) {
    if (!webAudioCtx || webAudioCtx.state !== 'running') {
      return;
    }
    const baseTime = webAudioCtx.currentTime;
    notes.forEach(function playNote(n) {
      try {
        const start = baseTime + (n.delay || 0);
        const dur = n.dur || 0.12;
        const osc = webAudioCtx.createOscillator();
        const gain = webAudioCtx.createGain();
        const v = Math.max(0.002, baseVol * (n.gainMult || 1));

        osc.type = n.wave || 'triangle';
        osc.frequency.setValueAtTime(n.freq, start);
        if (typeof n.toFreq === 'number') {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, n.toFreq), start + dur);
        }
        gain.gain.setValueAtTime(v, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

        osc.connect(gain);
        gain.connect(webAudioCtx.destination);
        if (tagType) {
          if (!Array.isArray(activeSynthOscs[tagType])) {
            activeSynthOscs[tagType] = [];
          }
          activeSynthOscs[tagType].push(osc);
          if (typeof osc.addEventListener === 'function') {
            osc.addEventListener('ended', function onOscEnd() {
              const arr = activeSynthOscs[tagType];
              if (arr) {
                const idx = arr.indexOf(osc);
                if (idx >= 0) arr.splice(idx, 1);
              }
            }, { once: true });
          }
        }
        osc.start(start);
        osc.stop(start + dur + 0.02);
      } catch (_e) {
        // 無視
      }
    });
  }

  /**
   * 効果音を再生する（ローカル未配置・失敗時はWebAudioシンセへフォールバック）
   * @param {SeType} type
   */
  function playSe(type) {
    const settings = StateMod.getData().settings;
    if (settings.muted || settings.seVolume <= 0) {
      return;
    }

    const slotKey = SE_TO_SLOT[type];
    const entry = slotKey ? assetStatusMap[slotKey] : null;
    if (entry && entry.status === 'local' && entry.files.length > 0 && typeof global.Audio === 'function') {
      if (type === 'payout' && activeLongPayoutAudio && !activeLongPayoutAudio.paused && !activeLongPayoutAudio.ended) {
        const dur = Number(activeLongPayoutAudio.duration);
        if (Number.isFinite(dur) && dur > 0.45) {
          activeLongPayoutAudio.volume = Math.max(0, Math.min(1, settings.seVolume));
          refreshLongPayoutTailTimer();
          return;
        }
      }

      const pickedUrl = pickRandomTrack(entry.files, entry.lastPickedUrl);
      entry.lastPickedUrl = pickedUrl;
      try {
        const el = new global.Audio();
        el.src = pickedUrl;
        el.volume = Math.max(0, Math.min(1, settings.seVolume));
        if (!Array.isArray(activeSeAudios[type])) {
          activeSeAudios[type] = [];
        }
        activeSeAudios[type].push(el);
        el.addEventListener(
          'ended',
          function onTrackedSeEnd() {
            const arr = activeSeAudios[type];
            if (arr) {
              const idx = arr.indexOf(el);
              if (idx >= 0) arr.splice(idx, 1);
            }
          },
          { once: true }
        );
        if (type === 'payout') {
          el.addEventListener(
            'loadedmetadata',
            function onPayoutMeta() {
              const dur = Number(el.duration);
              if (Number.isFinite(dur) && dur > 0.45 && !el.paused && !el.ended) {
                activeLongPayoutAudio = el;
                refreshLongPayoutTailTimer();
              }
            },
            { once: true }
          );
          el.addEventListener(
            'ended',
            function onPayoutEnd() {
              if (activeLongPayoutAudio === el) {
                stopLongPayoutAudio();
              }
            },
            { once: true }
          );
        }
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function fallbackOnReject() {
            const arr = activeSeAudios[type];
            if (arr) {
              const idx = arr.indexOf(el);
              if (idx >= 0) arr.splice(idx, 1);
            }
            if (activeLongPayoutAudio === el) {
              stopLongPayoutAudio();
            }
            playSynthSe(type, settings.seVolume);
          });
        }
        return;
      } catch (_err) {
        // シンセへフォールバック
      }
    }

    playSynthSe(type, settings.seVolume);
  }

  function playSynthSe(type, seVolume) {
    const vol = Math.min(0.24, seVolume * 0.18);
    if (type === 'medal') {
      playSynthSequence([{ freq: 1240, toFreq: 1680, dur: 0.055, wave: 'sine', gainMult: 0.65 }], vol);
    } else if (type === 'payout') {
      playSynthSequence([
        { freq: 1318.5, toFreq: 1760, delay: 0, dur: 0.045, wave: 'sine', gainMult: 0.62 },
        { freq: 2637, delay: 0.01, dur: 0.035, wave: 'triangle', gainMult: 0.35 }
      ], vol);
    } else if (type === 'win') {
      playSynthSequence([
        { freq: 660, delay: 0, dur: 0.08, wave: 'triangle', gainMult: 0.8 },
        { freq: 880, delay: 0.055, dur: 0.11, wave: 'triangle', gainMult: 0.85 }
      ], vol);
    } else if (type === 'ball_drop') {
      playSynthSequence([
        { freq: 440, delay: 0, dur: 0.09, wave: 'triangle', gainMult: 0.85 },
        { freq: 659.25, delay: 0.07, dur: 0.12, wave: 'triangle', gainMult: 0.9 },
        { freq: 880, delay: 0.14, dur: 0.16, wave: 'sine', gainMult: 0.95 }
      ], vol);
    } else if (type === 'lottery_bounce') {
      playSynthSequence([
        { freq: 520, toFreq: 280, delay: 0, dur: 0.045, wave: 'triangle', gainMult: 0.72 }
      ], vol);
    } else if (type === 'lottery_win') {
      playSynthSequence([
        { freq: 783.99, delay: 0, dur: 0.09, wave: 'triangle', gainMult: 0.85 },
        { freq: 987.77, delay: 0.075, dur: 0.09, wave: 'triangle', gainMult: 0.9 },
        { freq: 1174.66, delay: 0.15, dur: 0.11, wave: 'triangle', gainMult: 0.95 },
        { freq: 1567.98, delay: 0.23, dur: 0.22, wave: 'sine', gainMult: 1.0 }
      ], vol);
    } else if (type === 'slot_win') {
      playSynthSequence([
        { freq: 587.33, delay: 0, dur: 0.07, wave: 'square', gainMult: 0.45 },
        { freq: 783.99, delay: 0.06, dur: 0.07, wave: 'square', gainMult: 0.48 },
        { freq: 1046.5, delay: 0.12, dur: 0.18, wave: 'triangle', gainMult: 0.95 }
      ], vol);
    } else if (type === 'slot_start') {
      playSynthSequence([
        { freq: 440, toFreq: 660, delay: 0, dur: 0.07, wave: 'sine', gainMult: 0.55 }
      ], vol);
    } else if (type === 'slot_stop') {
      playSynthSequence([
        { freq: 320, toFreq: 180, delay: 0, dur: 0.055, wave: 'triangle', gainMult: 0.72 }
      ], vol);
    } else if (type === 'slot_reach') {
      playSynthSequence([
        { freq: 880, delay: 0, dur: 0.11, wave: 'triangle', gainMult: 0.85 },
        { freq: 1174.66, delay: 0.08, dur: 0.2, wave: 'sine', gainMult: 0.95 }
      ], vol);
    } else if (type === 'chucker') {
      playSynthSequence([{ freq: 740, toFreq: 1180, dur: 0.12, wave: 'sine', gainMult: 0.85 }], vol);
    } else if (type === 'kruun_chucker') {
      playSynthSequence([
        { freq: 523.25, delay: 0, dur: 0.09, wave: 'triangle', gainMult: 0.95 },
        { freq: 783.99, delay: 0.06, dur: 0.11, wave: 'triangle', gainMult: 0.95 },
        { freq: 1046.5, delay: 0.12, dur: 0.16, wave: 'sine', gainMult: 1.0 }
      ], vol);
    } else if (type === 'jp') {
      playSynthSequence([
        { freq: 523.25, delay: 0, dur: 0.12, wave: 'triangle', gainMult: 0.95 },
        { freq: 659.25, delay: 0.09, dur: 0.12, wave: 'triangle', gainMult: 0.95 },
        { freq: 783.99, delay: 0.18, dur: 0.12, wave: 'triangle', gainMult: 1.0 },
        { freq: 1046.5, delay: 0.28, dur: 0.34, wave: 'triangle', gainMult: 1.0 },
        { freq: 1318.5, delay: 0.34, dur: 0.36, wave: 'sine', gainMult: 0.85 }
      ], vol);
    } else {
      playSynthSequence([{ freq: 523.25, toFreq: 1046.5, dur: 0.2, wave: 'triangle', gainMult: 0.9 }], vol);
    }
  }

  /**
   * 音声アセット全スロットの読込ステータス複製を返す
   * @returns {Record<string, AudioAssetStatus>}
   */
  function getAudioAssetStatusMap() {
    ensureStatusEntries();
    /** @type {Record<string, AudioAssetStatus>} */
    const out = {};
    Object.keys(assetStatusMap).forEach(function copyOne(k) {
      const src = assetStatusMap[k];
      out[k] = {
        key: src.key,
        label: src.label,
        path: src.path,
        kind: src.kind,
        status: src.status,
        files: src.files.slice(),
        lastPickedUrl: src.lastPickedUrl
      };
    });
    return out;
  }

  function getActiveBgmInfo() {
    return {
      activeSlotKey: activeSlotKey,
      desiredSlotKey: desiredSlotKey,
      currentTrackUrl: currentBgmTrackUrl,
      mode: activeBgmMode
    };
  }

  MedalPusherTemplate.Audio = {
    init: init,
    probeLocalAudioAssets: probeLocalAudioAssets,
    reloadFromManifest: reloadFromManifest,
    loadAudioFromDirectoryFiles: loadAudioFromDirectoryFiles,
    ensureStarted: ensureStarted,
    playSe: playSe,
    stopSe: stopSe,
    playBgm: playBgm,
    syncBgmWithPhase: syncBgmWithPhase,
    stopBgm: stopBgm,
    applyVolumeSettings: applyVolumeSettings,
    getAudioAssetStatusMap: getAudioAssetStatusMap,
    getActiveBgmInfo: getActiveBgmInfo,
    isInitialized: function isInitialized() { return initialized; }
  };
})(window);
