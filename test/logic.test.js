import { test } from "node:test";
import assert from "node:assert";
import * as L from "../src/logic.js";

test("質問登録で番号が増える", () => {
  const s = L.createState();
  const a = L.addQuestion(s, "g1", "u1", "質問1", 1000);
  const b = L.addQuestion(s, "g1", "u2", "質問2", 2000);
  assert.equal(a.number, 1);
  assert.equal(b.number, 2);
  // 別サーバーは別番号
  const c = L.addQuestion(s, "g2", "u1", "質問3", 3000);
  assert.equal(c.number, 1);
});

test("連続投稿は10分制限", () => {
  const s = L.createState();
  assert.equal(L.addQuestion(s, "g1", "u1", "a", 0).ok, true);
  assert.equal(L.addQuestion(s, "g1", "u1", "b", 60_000).ok, false);
  assert.equal(L.addQuestion(s, "g1", "u1", "b", 11 * 60_000).ok, true);
});

test("空・長すぎる質問は拒否", () => {
  const s = L.createState();
  assert.equal(L.addQuestion(s, "g1", "u1", "   ", 0).ok, false);
  assert.equal(L.addQuestion(s, "g1", "u1", "x".repeat(1501), 0).ok, false);
});

test("メンション無効化", () => {
  assert.ok(!L.sanitize("@everyone 見て").includes("@everyone"));
  assert.ok(!L.sanitize("<@123456>").includes("<@123456>"));
});

test("スレッド返信の通知判定", () => {
  const s = L.createState();
  const r = L.addQuestion(s, "g1", "asker", "質問", 0);
  L.attachMessage(s, "g1", r.number, "m1", "t1");
  assert.equal(L.shouldNotify(s, "g1", "t1", "other", false)?.userId, "asker");
  assert.equal(L.shouldNotify(s, "g1", "t1", "asker", false), null); // 本人
  assert.equal(L.shouldNotify(s, "g1", "t1", "bot", true), null); // Bot
  assert.equal(L.shouldNotify(s, "g1", "unknown", "other", false), null);
});

test("削除後は通知しない", () => {
  const s = L.createState();
  const r = L.addQuestion(s, "g1", "asker", "質問", 0);
  L.attachMessage(s, "g1", r.number, "m1", "t1");
  L.markDeleted(s, "g1", r.number);
  assert.equal(L.shouldNotify(s, "g1", "t1", "other", false), null);
});

test("投稿先チャンネル設定", () => {
  const s = L.createState();
  assert.equal(L.getChannel(s, "g1"), null);
  L.setChannel(s, "g1", "ch1");
  assert.equal(L.getChannel(s, "g1"), "ch1");
});
