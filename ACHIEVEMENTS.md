# 実績システム（テンプレート用サンプル）

`js/achievements.js` に定義された実績システムの構成メモです。  
解除判定は `MedalPusherTemplate.Achievements.update()` により **500ms 周期**で自動実行され、未解除実績はモーダル上で伏字（`？？？`）表示されます。

## サンプル実績一覧（2件）

| ID | カテゴリ | タイトル | 解除条件 |
| --- | --- | --- | --- |
| `sample_insert_10` | `normal`（通常） | はじめての10枚投入 | メダルを累計10枚投入する（`stats.totalInserted >= 10`） |
| `sample_kruun_1` | `lottery`（抽選） | クルーン初挑戦 | 3Dクルーン抽選を1回プレイする（`stats.kruunCount >= 1`） |

## 実績の追加方法

1. `js/achievements.js` の `ACHIEVEMENTS` 配列に以下の形式でオブジェクトを追加します。
   ```js
   {
     id: 'unique_achievement_id',
     category: 'normal', // 'normal' または 'lottery'
     title: '実績タイトル',
     desc: '解除条件の説明テキスト',
     check: function (data) {
       return data.stats.totalWon >= 100;
     }
   }
   ```
2. 新しい統計カウンターが必要な場合は、`js/state.js` の `createInitialSaveData().stats` に初期値 `0` でキーを追加し、該当イベント発生時に `State.recordStat('キー名', 1)` または `State.recordStatMax('キー名', 値)` を呼び出します。
