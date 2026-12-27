// 匿名質問箱 Bot ロジック（Discord非依存・テスト可能）

export function createState() {
  return { guilds: {} };
}

function guild(state, guildId) {
  if (!state.guilds[guildId]) {
    state.guilds[guildId] = { channelId: null, nextNumber: 1, questions: {}, lastPostAt: {} };
  }
  return state.guilds[guildId];
}

export function setChannel(state, guildId, channelId) {
  guild(state, guildId).channelId = channelId;
  return { ok: true };
}

export function getChannel(state, guildId) {
  return guild(state, guildId).channelId;
}

// メンション無効化（@everyone / @here / ロール・ユーザーメンションをテキスト化）
export function sanitize(text) {
  return String(text)
    .replace(/@(everyone|here)/g, "@\u200b$1")
    .replace(/<@([!&]?\d+)>/g, "<@\u200b$1>");
}

const COOLDOWN_MS = 10 * 60 * 1000; // 同一ユーザーは10分に1件まで
const MAX_LEN = 1500;

export function validateQuestion(text) {
  const t = String(text ?? "").trim();
  if (!t) return { ok: false, error: "質問が空です。" };
  if (t.length > MAX_LEN) return { ok: false, error: `質問は${MAX_LEN}文字以内にしてください。` };
  return { ok: true, text: t };
}

// 質問を登録して番号を返す。投稿自体は呼び出し側が行い、messageId/threadIdを後から紐付ける。
export function addQuestion(state, guildId, userId, text, now = Date.now()) {
  const v = validateQuestion(text);
  if (!v.ok) return v;
  const g = guild(state, guildId);
  const last = g.lastPostAt[userId];
  if (last !== undefined && now - last < COOLDOWN_MS) {
    const waitMin = Math.ceil((COOLDOWN_MS - (now - last)) / 60000);
    return { ok: false, error: `連続投稿はできません。あと約${waitMin}分待ってください。` };
  }
  const number = g.nextNumber++;
  g.questions[number] = {
    number, userId, text: v.text, createdAt: now,
    messageId: null, threadId: null, deleted: false, notifiedCount: 0,
  };
  g.lastPostAt[userId] = now;
  return { ok: true, number, text: sanitize(v.text) };
}

export function attachMessage(state, guildId, number, messageId, threadId) {
  const q = guild(state, guildId).questions[number];
  if (!q) return { ok: false };
  q.messageId = messageId;
  q.threadId = threadId;
  return { ok: true };
}

export function findByThread(state, guildId, threadId) {
  const g = guild(state, guildId);
  return Object.values(g.questions).find(q => q.threadId === threadId && !q.deleted) ?? null;
}

export function getQuestion(state, guildId, number) {
  return guild(state, guildId).questions[number] ?? null;
}

export function markDeleted(state, guildId, number) {
  const q = guild(state, guildId).questions[number];
  if (!q) return { ok: false };
  q.deleted = true;
  return { ok: true, messageId: q.messageId, threadId: q.threadId };
}

// 新着質問のメール通知文面（質問者名は含めない）
export function buildQuestionEmail({ guildName, number, text, url }) {
  return {
    subject: `【匿名質問 #${number}】${guildName} に新しい質問が届きました`,
    body: [
      `${guildName} に匿名質問 #${number} が投稿されました。`,
      "",
      "----- 質問内容 -----",
      text,
      "--------------------",
      "",
      `回答スレッド: ${url}`,
    ].join("\n"),
  };
}

export const ANNOUNCEMENT = `📮 匿名質問箱「はてなくん」を導入しました

「こんなこと聞いていいのかな…」と迷う質問も、匿名で投稿できるようになりました。

【使い方】
1. どのチャンネルでもOK。メッセージ欄に /匿名質問 と入力して選択
2. 開いた入力欄に質問を書いて送信
3. #匿名質問 チャンネルに「匿名質問 #番号」として投稿されます（名前は他のメンバーには表示されません）

【回答について】
- 質問ごとに回答用スレッドが自動で作られます
- スレッドに返信がつくと、質問した方にDMでお知らせが届きます
- 回答はメンバーどなたでも書き込めます。アポロも回答します

【お願い】
- 投稿は10分に1件まで、1,500文字以内です
- 誹謗中傷や個人を特定する内容は削除する場合があります

小さな疑問や、みんなの意見を聞きたいことなど、気軽に使ってみてください。`;

// スレッド返信を質問者へ通知すべきか判定（本人・Bot自身は除外、通知は1質問あたり上限あり）
export function shouldNotify(state, guildId, threadId, authorId, isBot) {
  if (isBot) return null;
  const q = findByThread(state, guildId, threadId);
  if (!q) return null;
  if (q.userId === authorId) return null;
  if (q.notifiedCount >= 20) return null;
  q.notifiedCount++;
  return q;
}
