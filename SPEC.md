# 3D Medal Pusher Template — 仕様・構成メモ

複数の3Dメダルプッシャーゲームタイトルを派生開発するための共通基盤テンプレート（`main` ブランチ用）です。  
ビルドツール不要の静的HTML/CSS/JS構成で、ローカルでの `index.html` 直開き（`file://`）およびローカルHTTPサーバーの双方で動作します。

---

## 1. ディレクトリ構成

```text
.
├── index.html                  # エントリHTML（3Dビューポート・HUD・JP祝福オーバーレイ・設定/実績/デバッグモーダル）
├── SPEC.md                     # 本ドキュメント（テンプレート概要・引継ぎ度分類・構成メモ）
├── ACHIEVEMENTS.md             # 実績システムの追加方法とサンプル一覧
├── docs/
│   └── LOTTERY_PATTERNS.md     # 物理抽選3パターン（A:12ポケット / B:16マス傾けクルーン / C:パラボラボウル）の設計リファレンス
├── css/
│   └── style.css               # UIスタイルシート
├── js/
│   ├── config.js               # 名前空間・機能フラグ（features.enableSlot）・物理パラメータ・クルーン16マス配当テーブル
│   ├── state.js                # localStorageセーブ管理・バージョン保護・統計カウンター・JSONバックアップ
│   ├── audio-manifest.js       # audio/配下のローカル音源自動生成マニフェスト
│   ├── audio.js                # BGM/SEトリガー定義（AUDIO_TRIGGERS）・フォルダ読込・WebAudioシンセ自動フォールバック
│   ├── physics-pusher.js       # 2段プッシャー3D描画・Cannon.js物理演算・3系統ContactMaterial・払い出し・ボール機構
│   ├── slot.js                 # 最小限の3リールスロットサンプル（features.enableSlot=true時のみ稼働）
│   ├── achievements.js         # 実績システム枠組み（500ms周期判定・サンプル2件）
│   ├── lottery-3d.js           # 汎用3D物理抽選機（クルーン：空間分離・カメラ切替・傾け操作・ストックキュー）
│   ├── ui-debug.js             # 下部操作バー・設定/実績モーダル・隠しデバッグパネル制御
│   └── main.js                 # 初期化順序制御・モジュール連携・メインループ
└── audio/
    ├── README.md               # 音源配置・マニフェスト更新手順
    ├── update_audio_list.bat   # Windows用マニフェスト更新ランチャー
    ├── update_audio_list.ps1   # audio-manifest.js 自動生成スクリプト
    ├── bgm/                    # normal / kruun / jp_payout
    └── se/                     # medal / payout / win / ball_drop / lottery_bounce / lottery_win / slot_start / slot_stop / slot_reach / slot_win / chucker / kruun_chucker / jp
```

---

## 2. 引継ぎ度（☆☆☆〜☆）ごとの設計方針

### ☆☆☆（完全維持：全タイトル共通のコア基盤）
1. **プッシャー物理・筐体構造 (`js/physics-pusher.js`)**
   - Three.js (r128) + Cannon.js (0.6.2) による2段プッシャー駆動と配置
   - 3系統の `ContactMaterial`（`coin-stage` / `coin-coin` / `coin-pusher`）
   - 横穴（サイドアウト）、ボール横落ち防止ワイヤー、ボール払い出しスロープレーン、スタック自動救済
   - チャッカー通過判定、手前フロントスロープ、前面落下のメダル獲得判定、高額面メダル圧縮（1 / 5 / 50 WIN）
   - レスポンシブカメラ補正（標準／見下ろしプリセット対応）
2. **下部操作パネルUI (`index.html` / `js/ui-debug.js`)**
   - 投入・AUTO・補給・カメラ切替・設定・実績モーダル
3. **隠しデバッグモード (`js/ui-debug.js`)**
   - 3D背面モニター上で **MEDAL → 🏆 → 右領域 → 中領域 → 左領域** の順にクリックすると起動（`enableSlot` のON/OFFを問わず動作）
   - 物理パラメータ・横穴・フロントスロープ・チャッカー幅のリアルタイム調整、メダル+200、ボール再投入テスト、クルーン出目固定＆強制起動

### ☆☆（再利用しやすい資産・枠組み）
1. **物理抽選 (`js/lottery-3d.js` + `docs/LOTTERY_PATTERNS.md`)**
   - 同一WebGLシーン内の空間分離座標（`KRUUN_ORIGIN`）＋カメラ遷移による16マス傾けクルーンがそのまま動作
   - 他の物理抽選方式も迅速に導入できるよう、`docs/LOTTERY_PATTERNS.md` に3パターン（A: 12ポケット仕切り板反発型 / B: 16マス傾けクルーン / C: パラボラボウル＋3秒滞在チェッカー）の物理設計要点を整理
2. **音楽・SEトリガー設計 (`js/audio.js` + `audio/`)**
   - `js/audio.js` 冒頭および `AUDIO_TRIGGERS` に全BGM/SEトリガーを一覧化
   - 音源未配置スロットは内蔵 WebAudio シンセへ自動フォールバックするため、新規タイトルでは `audio/` フォルダに音源を置いて `update_audio_list.bat` を実行するだけで差し替え可能
3. **JP祝福フレームオーバーレイ (`#jp-payout-overlay`)**
   - `startJpPayout()` 呼び出し時に表示される残り枚数カウントダウン・祝福フレームUIを維持

### ☆（最小限のサンプル／差し替え前提）
1. **スロット・背面モニター (`js/config.js` / `js/slot.js`)**
   - `DEFAULT_CONFIG.features.enableSlot` で切り替え可能（デフォルト `false`）
   - `false` 時：背面モニターは「タイトル／所持メダル／JACKPOT／カスタム表示エリア（プレースホルダー）」を表示し、`slot.js` は停止
   - `true` 時：リーチ演出等を省いた最小限の3リールスロットサンプルが稼働
2. **演出**
   - 3Dパーティライト・リーチ演出・実況テロップ等は削除し、当選通知はシンプルなトースト表示のみ（JP払い出し時の `#jp-payout-overlay` のみ☆☆資産として維持）
3. **実績 (`js/achievements.js`)**
   - 500ms周期判定の枠組みとサンプル実績2件を維持

---

## 3. 新規タイトルを派生開発する際のカスタマイズ箇所

1. **タイトル名・名前空間・保存キー**:
   - `index.html` の `<title>`
   - `js/config.js` の `DEFAULT_CONFIG.storage.saveKey` / `configKey`（`physicsPresetVersion` / `slotPresetVersion` によるバージョン保護あり）
2. **背面モニター・スロット機能の有無**:
   - `js/config.js` の `DEFAULT_CONFIG.features.enableSlot`（不要なら `false` のまま `physics-pusher.js` の `drawMonitorReelsArea` プレースホルダー部を差し替え）
3. **物理抽選の配当・方式**:
   - `js/config.js` の `LOTTERY_16_TABLE` / `LOTTERY_POCKET_DEFS`
   - 方式変更時は `docs/LOTTERY_PATTERNS.md` を参照して `js/lottery-3d.js` を拡張・差し替え
4. **実績**:
   - `js/achievements.js` の `ACHIEVEMENTS` 配列（詳細は `ACHIEVEMENTS.md` を参照）
5. **BGM / SE**:
   - `audio/bgm/`・`audio/se/` に音源を配置し、`audio/update_audio_list.bat` を実行
