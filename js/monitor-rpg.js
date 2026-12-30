// @ts-check
/**
 * @file monitor-rpg.js
 * @description 背面モニター用ピクセルアートDOMオーバーレイ（file://環境でローカルPNG画像をエラーゼロ表示・背面.pngラフ絵準拠）
 */

(function initMonitorRpgModule(global) {
  'use strict';

  const MedalPusherTemplate = (global.MedalPusherTemplate = global.MedalPusherTemplate || {});
  const ConfigMod = MedalPusherTemplate.Config;
  const StateMod = MedalPusherTemplate.State;

  let overlayEl = /** @type {HTMLElement | null} */ (null);
  let lastRenderKey = '';
  let isExpanded = false;

  // 1列マップで全幅に表示する丸い足場マスの数（左端がデフォルト主人公位置）
  const VISIBLE_TILE_COUNT = 10;

  function init() {
    overlayEl = document.getElementById('monitor-rpg-overlay');
    if (overlayEl) {
      buildSkeletonDom();
      overlayEl.addEventListener('click', function onMonitorClick(ev) {
        const target = /** @type {HTMLElement | null} */ (ev.target);
        if (target && typeof target.closest === 'function' && target.closest('button')) {
          return;
        }
        isExpanded = !isExpanded;
        lastRenderKey = '';
        update();
      });
    }
    lastRenderKey = '';
  }

  function buildSkeletonDom() {
    if (!overlayEl) return;
    overlayEl.innerHTML = [
      '<div class="mon-top-bar">',
      '  <div class="mon-stats" id="mon-stats-bar"></div>',
      '  <div class="mon-jp-box">',
      '    <span class="mon-stage-tag" id="mon-stage-tag">ST1 x1</span>',
      '  </div>',
      '</div>',
      '<div class="mon-stage-view" id="mon-stage-view">',
      '  <div class="mon-sky-bg" id="mon-bg-layer">',
      '    <div class="mon-trees-layer" id="mon-trees-layer">',
      '      <div class="mon-tree is-tree-a"><i></i></div>',
      '      <div class="mon-tree is-tree-b"><i></i></div>',
      '      <div class="mon-tree is-tree-c"><i></i></div>',
      '    </div>',
      '  </div>',
      '  <div class="mon-banner is-hidden" id="mon-banner"></div>',
      '  <div class="mon-victory-telop is-hidden" id="mon-victory-telop">',
      '    <div class="mon-victory-title" id="mon-victory-title"></div>',
      '    <div class="mon-victory-win" id="mon-victory-win"></div>',
      '  </div>',
      '  <div class="mon-battle-layer is-hidden" id="mon-battle-layer">',
      '    <div class="mon-fighter mon-hero">',
      '      <img id="mon-battle-hero-img" class="pixel-art mon-sprite" src="./image/player/player1.png" alt="主人公" />',
      '      <div class="mon-hp-wrap"><div class="mon-hp-bar" id="mon-hero-hp-bar"></div></div>',
      '      <div class="mon-hp-text" id="mon-hero-hp-text">HP 100/100</div>',
      '    </div>',
      '    <div class="mon-vs-badge">VS</div>',
      '    <div class="mon-fighter mon-enemy">',
      '      <img id="mon-battle-enemy-img" class="pixel-art mon-sprite" src="./image/st1enemy/slime_green.png" alt="敵" />',
      '      <div class="mon-enemy-name" id="mon-enemy-name">スライム</div>',
      '      <div class="mon-hp-wrap"><div class="mon-hp-bar is-enemy" id="mon-enemy-hp-bar"></div></div>',
      '      <div class="mon-hp-text" id="mon-enemy-hp-text">HP 55/55</div>',
      '    </div>',
      '  </div>',
      '  <div class="mon-shop-layer is-hidden" id="mon-shop-layer">',
      '    <div class="mon-shop-title">🏪 50マス目 ショップ</div>',
      '    <div class="mon-shop-btns">',
      '      <button type="button" class="mon-px-btn" id="btn-shop-heal">HP全回復 (30)</button>',
      '      <button type="button" class="mon-px-btn" id="btn-shop-item">ランダム品 (50)</button>',
      '      <button type="button" class="mon-px-btn is-go" id="btn-shop-leave">出発する ▶</button>',
      '    </div>',
      '  </div>',
      '  <div class="mon-map-overlay" id="mon-map-row">',
      '    <div class="mon-boss-dist" id="mon-boss-dist">ボスまであと100マス</div>',
      '    <div class="mon-map-viewport" id="mon-map-viewport">',
      '      <div class="mon-map-line"></div>',
      '      <div class="mon-map-track" id="mon-map-track"></div>',
      '      <img id="mon-map-hero" class="pixel-art mon-map-hero" src="./image/player/player1.png" alt="主人公" />',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="mon-stock-bar" id="mon-stock-bar">',
      '  <span class="mon-stock-label">stock</span>',
      '  <span class="mon-stock-dots" id="mon-stock-dots"></span>',
      '</div>'
    ].join('\n');

    const healBtn = document.getElementById('btn-shop-heal');
    const itemBtn = document.getElementById('btn-shop-item');
    const leaveBtn = document.getElementById('btn-shop-leave');
    const RogueMod = MedalPusherTemplate.RogueState;
    if (healBtn && RogueMod) {
      healBtn.addEventListener('click', function onShopHeal() {
        RogueMod.buyShopHeal();
      });
    }
    if (itemBtn && RogueMod) {
      itemBtn.addEventListener('click', function onShopItem() {
        RogueMod.buyShopRandomItem();
      });
    }
    if (leaveBtn && RogueMod) {
      leaveBtn.addEventListener('click', function onShopLeave() {
        RogueMod.leaveShop();
      });
    }
  }

  function fmtNum(n) {
    const v = Math.floor(Number(n) || 0);
    if (v >= 10000) return (v / 1000).toFixed(0) + 'k';
    if (v >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(v);
  }

  function getSelectedPlayerPath() {
    const iconId = StateMod.getData().settings.playerIconId || 'player1';
    const list = ConfigMod.CONFIG.rogue.playerIcons;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].id === iconId) {
        return list[i].path;
      }
    }
    return './image/player/player1.png';
  }

  /**
   * 3Dモニター投影矩形（金枠内接矩形）へ追従しつつ、内容を更新する
   */
  function update() {
    if (!overlayEl) return;
    const PhysicsMod = MedalPusherTemplate.PhysicsPusher;
    const RogueMod = MedalPusherTemplate.RogueState;
    if (!PhysicsMod || !RogueMod) return;

    const rect = PhysicsMod.getMonitorScreenRect();
    if (!rect.visible) {
      overlayEl.classList.add('is-hidden');
      return;
    }
    overlayEl.classList.remove('is-hidden');
    overlayEl.classList.toggle('is-expanded', isExpanded);
    if (isExpanded) {
      overlayEl.style.left = '';
      overlayEl.style.top = '';
      overlayEl.style.width = '';
      overlayEl.style.height = '';
      overlayEl.style.fontSize = '24px';
    } else {
      overlayEl.style.left = rect.left.toFixed(1) + 'px';
      overlayEl.style.top = rect.top.toFixed(1) + 'px';
      overlayEl.style.width = rect.width.toFixed(1) + 'px';
      overlayEl.style.height = rect.height.toFixed(1) + 'px';

      // スケールに応じて文字サイズを安全に追従（見やすさのため全体的に+4px）
      const scaleFont = Math.max(12, Math.min(17, rect.width / 52 + 4));
      overlayEl.style.fontSize = scaleFont.toFixed(2) + 'px';
    }

    const snap = RogueMod.getSnapshot();
    const data = StateMod.getData();
    const heroPath = getSelectedPlayerPath();

    const renderKey = [
      snap.mode,
      snap.rogue.stage,
      snap.rogue.step,
      snap.rogue.hp,
      snap.rogue.maxHp,
      snap.rogue.atk,
      snap.rogue.def,
      snap.rogue.spd,
      snap.rogue.luk,
      snap.rogue.sugorokuStock,
      Math.round(data.jpPool),
      snap.multiplier,
      heroPath,
      snap.sugoroku.phase,
      snap.sugoroku.viewBaseStep.toFixed(2),
      snap.sugoroku.heroVisualOffset.toFixed(2),
      Math.round(snap.sugoroku.heroJumpHeight),
      snap.battle.enemyHp,
      snap.battle.enemyImagePath,
      snap.battle.heroFlashSec > 0 ? 1 : 0,
      snap.battle.enemyFlashSec > 0 ? 1 : 0,
      snap.battle.victoryHoldSec > 0 ? 1 : 0,
      snap.battle.victoryTitle,
      snap.battle.victoryRewardText,
      isExpanded ? 1 : 0,
      snap.bannerActive ? snap.bannerText : ''
    ].join('|');

    if (renderKey === lastRenderKey) {
      return;
    }
    lastRenderKey = renderKey;

    // 1. 上部ステータス＆JPバー
    const statsEl = document.getElementById('mon-stats-bar');
    if (statsEl) {
      statsEl.innerHTML = [
        '<span>♡' + fmtNum(snap.rogue.hp) + '</span>',
        '<span>⚔' + fmtNum(snap.rogue.atk) + '</span>',
        '<span>🛡' + fmtNum(snap.rogue.def) + '</span>',
        '<span>👟' + fmtNum(snap.rogue.spd) + '</span>',
        '<span>🍀' + fmtNum(snap.rogue.luk) + '</span>'
      ].join('');
    }
    const stageTag = document.getElementById('mon-stage-tag');
    if (stageTag) {
      const betVal = typeof RogueMod.getInsertMedalValue === 'function' ? RogueMod.getInsertMedalValue() : 1;
      stageTag.textContent = 'ST' + snap.rogue.stage + ' x' + snap.multiplier + (betVal > 1 ? ' (1投:' + betVal + ')' : '');
    }

    // 2. バナー表示
    const bannerEl = document.getElementById('mon-banner');
    if (bannerEl) {
      if (snap.bannerActive && snap.bannerText) {
        bannerEl.classList.remove('is-hidden');
        bannerEl.textContent = snap.bannerText;
      } else {
        bannerEl.classList.add('is-hidden');
      }
    }

    // 3. 通常 / バトル / ショップ レイアウト切替
    const bgLayer = document.getElementById('mon-bg-layer');
    const treesLayer = document.getElementById('mon-trees-layer');
    const battleLayer = document.getElementById('mon-battle-layer');
    const shopLayer = document.getElementById('mon-shop-layer');
    const mapRow = document.getElementById('mon-map-row');
    const stockBar = document.getElementById('mon-stock-bar');

    const isBattle = snap.mode === 'battle';
    const isShop = snap.mode === 'shop';

    if (bgLayer) {
      bgLayer.classList.toggle('is-battle-bg', isBattle);
    }
    if (treesLayer) {
      treesLayer.classList.toggle('is-hidden', isBattle);
    }
    if (battleLayer) {
      battleLayer.classList.toggle('is-hidden', !isBattle);
    }
    if (shopLayer) {
      shopLayer.classList.toggle('is-hidden', !isShop);
    }
    // バトル時はマップ非表示
    if (mapRow) {
      mapRow.classList.toggle('is-hidden', isBattle);
    }
    if (stockBar) {
      stockBar.classList.toggle('is-hidden', isBattle);
    }

    if (isBattle) {
      const heroImg = /** @type {HTMLImageElement | null} */ (document.getElementById('mon-battle-hero-img'));
      if (heroImg) {
        heroImg.src = heroPath;
        heroImg.classList.toggle('is-hit-flash', snap.battle.heroFlashSec > 0);
      }
      const heroHpPct = Math.max(0, Math.min(100, (snap.rogue.hp / Math.max(1, snap.rogue.maxHp)) * 100));
      const heroBar = document.getElementById('mon-hero-hp-bar');
      if (heroBar) heroBar.style.width = heroHpPct.toFixed(1) + '%';
      const heroTxt = document.getElementById('mon-hero-hp-text');
      if (heroTxt) heroTxt.textContent = 'HP ' + snap.rogue.hp + '/' + snap.rogue.maxHp;

      const enemyImg = /** @type {HTMLImageElement | null} */ (document.getElementById('mon-battle-enemy-img'));
      if (enemyImg) {
        enemyImg.src = snap.battle.enemyImagePath || './image/st1enemy/slime_green.png';
        enemyImg.classList.toggle('is-hit-flash', snap.battle.enemyFlashSec > 0);
      }
      const enemyName = document.getElementById('mon-enemy-name');
      if (enemyName) enemyName.textContent = snap.battle.enemyName;
      const enemyHpPct = Math.max(0, Math.min(100, (snap.battle.enemyHp / Math.max(1, snap.battle.enemyMaxHp)) * 100));
      const enemyBar = document.getElementById('mon-enemy-hp-bar');
      if (enemyBar) enemyBar.style.width = enemyHpPct.toFixed(1) + '%';
      const enemyTxt = document.getElementById('mon-enemy-hp-text');
      if (enemyTxt) enemyTxt.textContent = 'HP ' + snap.battle.enemyHp + '/' + snap.battle.enemyMaxHp;

      const telopEl = document.getElementById('mon-victory-telop');
      if (telopEl) {
        const showTelop = snap.battle.victoryHoldSec > 0;
        telopEl.classList.toggle('is-hidden', !showTelop);
        if (showTelop) {
          const vt = document.getElementById('mon-victory-title');
          const vw = document.getElementById('mon-victory-win');
          if (vt) vt.textContent = snap.battle.victoryTitle;
          if (vw) vw.textContent = snap.battle.victoryRewardText;
        }
      }
      return;
    }

    const telopHide = document.getElementById('mon-victory-telop');
    if (telopHide) telopHide.classList.add('is-hidden');

    // 4. 通常時：背面.pngラフ絵準拠・背景全幅1列マップ（丸いマス＋上に立つ主人公＆アイコン＋右端に黄色「ボスまであと○○マス」）
    const trackEl = document.getElementById('mon-map-track');
    const heroMapImg = /** @type {HTMLImageElement | null} */ (document.getElementById('mon-map-hero'));
    const baseStep = Math.floor(snap.sugoroku.viewBaseStep);
    const subFrac = snap.sugoroku.viewBaseStep - baseStep;
    const cellPct = 100 / VISIBLE_TILE_COUNT;

    if (trackEl) {
      let html = '';
      for (let i = 0; i < VISIBLE_TILE_COUNT + 2; i += 1) {
        const stepIdx = baseStep + i;
        if (stepIdx > 100) break;
        const tile = snap.mapTiles[stepIdx] || { index: stepIdx, type: 'medal', iconPath: null };
        let inner = '';
        let cls = 'mon-node-tile is-' + tile.type;
        if (tile.type === 'shop') {
          inner = '<span class="mon-tile-badge">SHOP</span>';
        } else if (tile.type === 'boss') {
          inner = '<img class="pixel-art mon-tile-img" src="' + (tile.iconPath || './image/st1enemy/character_monster_treant_02_green.png') + '" alt="BOSS" />';
        } else if ((tile.type === 'enemy' || tile.type === 'treasure') && tile.iconPath) {
          inner = '<img class="pixel-art mon-tile-img" src="' + tile.iconPath + '" alt="' + tile.type + '" />';
        } else if (tile.type === 'mission') {
          inner = '<span class="mon-tile-sym">🎯</span>';
        } else if (tile.type === 'medal') {
          inner = '<span class="mon-tile-coin"></span>';
        } else {
          inner = '';
        }
        html +=
          '<div class="' + cls + '" style="width:' + cellPct.toFixed(3) + '%">' +
          '  <div class="mon-node-icon">' + inner + '</div>' +
          '  <div class="mon-node-circle"></div>' +
          '</div>';
      }
      trackEl.innerHTML = html;
      trackEl.style.transform = 'translateX(' + (-subFrac * cellPct).toFixed(3) + '%)';
    }

    if (heroMapImg) {
      heroMapImg.src = heroPath;
      // 主人公の足元が一番左の丸いマスの中央真上に乗るように配置し、ジャンプ時も丸いマス間を跳ねる
      const heroLeftPct = (snap.sugoroku.heroVisualOffset + 0.5) * cellPct;
      const jumpPx = snap.sugoroku.heroJumpHeight;
      heroMapImg.style.left = heroLeftPct.toFixed(3) + '%';
      heroMapImg.style.transform = 'translate(-50%, ' + (-jumpPx).toFixed(1) + 'px)';
    }

    const bossDistEl = document.getElementById('mon-boss-dist');
    if (bossDistEl) {
      bossDistEl.textContent = 'ボスまであと' + snap.stepsToBoss + 'マス';
    }

    const stockDotsEl = document.getElementById('mon-stock-dots');
    if (stockDotsEl) {
      let dotsHtml = '';
      const st = snap.rogue.sugorokuStock || 0;
      for (let i = 0; i < 8; i += 1) {
        dotsHtml += '<i class="mon-stock-dot' + (i < st ? ' is-on' : '') + '"></i>';
      }
      stockDotsEl.innerHTML = dotsHtml;
    }
  }

  function forceRedraw() {
    lastRenderKey = '';
  }

  MedalPusherTemplate.MonitorRpg = {
    init: init,
    update: update,
    forceRedraw: forceRedraw
  };
})(window);
