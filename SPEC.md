# 3D Medal Pusher Template — 仕様・構成メモ

複数の3Dメダルプッシャーゲームタイトルを派生開発するための共通基盤テンプレート（`main` ブランチ用）です。  
ビルドツール不要の静的HTML/CSS/JS構成で、ローカルでの `index.html` 直開き（`file://`）およびローカルHTTPサーバーの双方で動作します。

---

## 1. ディレクトリ構成

```text
.
├── index.html                  # エントリHTML（3Dビューポート・HUD・設定/実績/デバッグモーダル）
├── SPEC.md                     # 本ドキュメント（テンプレート概要・構成メモ）
├── ACHIEVEMENTS.md             # 実績システムの追加方法とサンプル一覧
├── css/
│   └── style.css               # UIスタイルシート
├── js/
│   ├── config.js               # 名前空間・定数・物理パラメータ・スロット設定・クルーン16マス配当テーブル
│   ├── state.js                # localStorageセーブ管理・バージョン保護・統計カウンター・JSONバックアップ
│   ├── audio-manifest.js       # audio/配下のローカル音源自動生成マニフェスト
│   ├── audio.js                # BGM/SE再生・フォルダ読込・WebAudioシンセ自動フォールバック
│   ├── physics-pusher.js       # 2段プッシャー3D描画・Cannon.js物理演算・3系統ContactMaterial・払い出し・ボール機構
│   ├── slot.js                 # 基本3リールスロット（チャッカー保留・リーチ・払い出し連携）
│   ├── achievements.js         # 実績システム枠組み（500ms周期判定・サンプル2件）
│   ├── lottery-3d.js           # 汎用3D物理抽選機（クルーン：空間分離・カメラ切替・傾け操作・ストックキュー）
│   ├── ui-debug.js             # 下部操作バー・設定/実績モーダル・隠しデバッグパネル制御
│   └── main.js                 # 初期化順序制御・モジュール連携・メインループ
└── audio/
    ├── README.md               # 音源配置・マニフェスト更新手順
    ├── update_audio_list.bat   # Windows用マニフェスト更新ランチャー
    ├── update_audio_list.ps1   # audio-manifest.js 自動生成スクリプト
    ├── bgm/                    # normal / kruun / jp_payout
    └── se/                     # medal / payout / win / lottery_win / slot_start / slot_stop / slot_reach / slot_win / chucker / kruun_chucker / jp
```

---

## 2. 共通基盤として備えている機能

- **グローバル名前空間**: `window.MedalPusherTemplate`
- **localStorage キー**:
  - セーブデータ: `medalPusherTemplate_saveData_v1`
  - カスタム設定: `medalPusherTemplate_customConfig_v1`
  - `physicsPresetVersion` / `slotPresetVersion` により、テンプレート更新時に旧ローカル設定が物理・スロットのデフォルト値を上書きする事故を防止します。
- **2段プッシャー物理エンジン (`js/physics-pusher.js`)**:
  - Three.js (r128) + Cannon.js (0.6.2)
  - 3系統の `ContactMaterial`（`coin-stage` / `coin-coin` / `coin-pusher`）
  - タップ／ドラッグ投入、AUTO一括投入、払い出しキュー、高額面メダル圧縮（1 / 5 / 50 WIN）、前面落下判定、チャッカーゲート
  - ボール払い出しスロープレーン、前面落下判定、スタック自動救済（汎用3Dテストボール）
  - レスポンシブカメラ補正（標準／見下ろしプリセット対応）
- **汎用3D物理抽選機・クルーン (`js/lottery-3d.js`)**:
  - 同一WebGLシーン内の空間分離座標（`KRUUN_ORIGIN`）に配置し、プッシャー盤面⇔クルーン間でカメラをシームレスに切り替え
  - 回転する円錐漏斗皿・外周16マス表示・中央穴への落下判定
  - ドラッグ／矢印キー／WASDによる皿の傾け操作（最大 ±3.5°）
  - 穴落下後の回転ロック＆手前矢印位置での結果確定処理、および60秒フェールセーフ
  - スロットリーチ演出等との衝突を防ぐクルーンストックキュー
  - 確定後はプッシャー盤面へ自動復帰し、通常配当は払い出しキューへ、JACKPOT時はJP盤上払い出し演出を実行
- **基本3リールスロット (`js/slot.js`)**:
  - チャッカー通過で保留加算（上限 `stockCap`）、リーチ演出、当選払い出し
- **音声システム (`js/audio.js` / `js/audio-manifest.js`)**:
  - `audio/bgm/` および `audio/se/` 配下に任意ファイル名の音源を配置し、`audio/update_audio_list.bat` を実行するだけで認識（複数曲配置時はランダム再生）
  - 音源ファイルが無いスロットは WebAudio シンセへ自動フォールバック
- **セーブ・バックアップ・統計・実績・隠しデバッグ**:
  - JSONエクスポート／コピー／ファイル読込／テキスト復元
  - 隠しデバッグパネル：3D背面モニター上で **MEDAL → 🏆 → 右リール → 中リール → 左リール** の順にクリックすると起動（物理パラメータ即時調整、スロット確率調整・強制当選/ハズレ、クルーン出目固定・即起動、メダル/保留加算）

---

## 3. 新規タイトルを派生開発する際のカスタマイズ箇所

1. **タイトル名・名前空間・保存キー**:
   - `index.html` の `<title>`
   - `js/config.js` の `DEFAULT_CONFIG.storage.saveKey` / `configKey`
2. **クルーン16マスの配当・ルール**:
   - `js/config.js` の `LOTTERY_16_TABLE` / `LOTTERY_POCKET_DEFS`
   - `js/lottery-3d.js` の `resolveKruunOutcome()` および `getPocketStyle()`
3. **スロット演出・確率**:
   - `js/config.js` の `DEFAULT_CONFIG.slot`
   - `js/slot.js` の抽選・リーチ・当選時コールバック
4. **実績**:
   - `js/achievements.js` の `ACHIEVEMENTS` 配列（詳細は `ACHIEVEMENTS.md` を参照）
5. **BGM / SE**:
   - `audio/bgm/`・`audio/se/` に音源を配置し、`audio/update_audio_list.bat` を実行
