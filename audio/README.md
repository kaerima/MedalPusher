# audio フォルダ（リネーム不要・ランダム再生対応）

指定フォルダ直下に音声ファイル（`.mp3` / `.wav` / `.ogg` / `.m4a` / `.aac` / `.flac` / `.webm`）を **ファイル名の変更なし**（日本語・スペースOK）で配置するだけで自動で読み込まれます。
同じフォルダに **複数曲** 入っている場合は、**ランダムに1曲** を選んで再生します（BGMは曲終了ごとに別曲をランダム選曲します）。

---

## フォルダ構成（全16枠）

### BGM（3枠）
- `audio/bgm/normal/`    : 通常プッシャーBGM
- `audio/bgm/kruun/`     : 物理クルーン抽選BGM
- `audio/bgm/jp_payout/` : ジャックポット払い出しBGM

### 効果音（SE・13枠）
- `audio/se/medal/`          : メダル投入音
- `audio/se/payout/`         : メダル払い出し音（短音は1枚ごとに再生、長めの音は連続払い出し中に自動で重ねず再生）
- `audio/se/win/`            : 手前落下メダル獲得音
- `audio/se/ball_drop/`      : ボール手前落下音（物理抽選へ遷移時）
- `audio/se/lottery_bounce/` : 物理抽選中のバウンド／衝突音
- `audio/se/lottery_win/`    : クルーンWIN獲得音
- `audio/se/slot_start/`     : スロット回転開始音（`enableSlot: true` 時）
- `audio/se/slot_stop/`      : スロット各リール停止音（`enableSlot: true` 時）
- `audio/se/slot_reach/`     : スロットリーチ音（拡張用）
- `audio/se/slot_win/`       : スロット当選WIN獲得音（`enableSlot: true` 時）
- `audio/se/chucker/`        : チェッカー通過音（プッシャー盤面）
- `audio/se/kruun_chucker/`  : クルーン穴落下・結果確定音
- `audio/se/jp/`             : ジャックポットファンファーレ

※フォルダが空の枠は、エラー停止せず内蔵 WebAudio シンセ音源へ自動フォールバックします。
※各トリガーの呼び出し箇所と役割の一覧は `js/audio.js` 冒頭のコメントおよび `AUDIO_TRIGGERS` を参照してください。

---

## 反映方法（2通りに対応）

1. **バッチファイルで自動リスト生成（`file://` 直開き対応）**
   - 音源を配置・入れ替えた後に `audio/update_audio_list.bat` をダブルクリックすると、`js/audio-manifest.js` が自動更新され、次回から `index.html` を直接開くだけで反映されます。
2. **ローカルHTTPサーバー経由（自動スキャン）**
   - ディレクトリ一覧を返すローカルサーバー（例：Python `http.server` 等）で開いた場合は、各フォルダを自動走査して新しいファイルを即認識します。
