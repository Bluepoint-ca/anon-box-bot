# 匿名質問箱 Bot

グルコン／メンバーシップ両サーバーで使える匿名質問箱。

## 機能
- `/匿名質問` … 入力欄が出て、名前なしで「匿名質問 #番号」として投稿。回答用スレッドが自動で付く
- スレッドに返信が付くと、質問者本人にDM通知（周りには誰か分からない）
- `/質問箱設定`（管理者）… 投稿先チャンネルを設定（未設定時はコマンド実行チャンネルに投稿）
- `/質問者確認 番号`（管理者）… 質問者を確認（荒らし対策。結果は管理者にだけ表示）
- `/質問削除 番号`（管理者）… 質問とスレッドを削除
- 連続投稿制限: 同一ユーザー10分に1件。@everyone等のメンションは無効化

## 運用
- 環境変数: `DISCORD_TOKEN`（必須）、`DATA_FILE`（省略時 `data/state.json`。RailwayではVolumeを `/app/data` にマウント）
- Discord開発者ポータルで MESSAGE CONTENT INTENT を有効化すること（スレッド返信の検知に必要）
- 招待権限: View Channel / Send Messages / Read Message History / Create Public Threads / Send Messages in Threads（permissions=309237713920）

## テスト
`node --test`（7件）
