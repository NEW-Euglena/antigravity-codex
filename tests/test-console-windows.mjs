import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-picker-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.CODEX_HOME = tmp;
process.env.PYTHONIOENCODING = "gbk";
const ws = path.join(tmp, "workspace");
fs.mkdirSync(ws);
const title = "中文测试";
execFileSync("python", ["-c", [
  "import sqlite3,sys",
  "db,ws,title=sys.argv[1:]",
  "c=sqlite3.connect(db)",
  "c.execute('CREATE TABLE threads(id, cwd, title, updated_at, archived)')",
  "c.execute('INSERT INTO threads VALUES(?,?,?,?,0)', ('1',ws,title,1))",
  "c.execute('INSERT INTO threads VALUES(?,?,?,?,0)', ('2',ws+'-other','other',2))",
  "c.commit()",
].join("\n"), path.join(tmp, "state_5.sqlite"), path.toNamespacedPath(ws), title]);

// 在临时副本中直接调用控制台逻辑，不监听端口或读取用户会话。
const src = fs.readFileSync(new URL("../plugin/sidecars/codex-console/server.mjs", import.meta.url), "utf8");
const copy = path.join(tmp, "console.mjs");
fs.writeFileSync(copy, src.replace(/\nstart\(\);\s*$/, "\nexport { readPickerOptions, readPickerSessions, checkCodexAuth };"));
const api = await import(pathToFileURL(copy));

test("项目列表与历史面板保持中文标题", () => {
  assert.equal(api.readPickerOptions().projects.flatMap(p => p.sessions).find(s => s.id === "1")?.title, title);
  assert.equal(api.readPickerSessions("", "all").sessions.find(s => s.id === "1")?.title, title);
});

test("按普通路径找到带 Windows 扩展前缀的会话，排除相邻目录", () => {
  assert.deepEqual(api.readPickerSessions(ws, "").sessions.map(s => s.id), ["1"]);
});

test("找不到 CLI 时不能断言账号未登录", async () => {
  process.env.CODEX_BIN = path.join(tmp, "missing.exe");
  await api.checkCodexAuth();
  let result;
  for (let i = 0; i < 50; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    result = await api.checkCodexAuth();
    if (result.checkedAt) break;
  }
  assert.ok(result.checkedAt);
  assert.equal(result.loggedIn, null);
  assert.match(result.text, /找不到|未找到/);
});
