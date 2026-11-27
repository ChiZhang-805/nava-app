import assert from "node:assert/strict";
import test from "node:test";
import { ReportRequestQueue } from "../src/services/reportRequestQueue.ts";

test("identical requests share work and changed sources wait for older writes", async () => {
  const queue = new ReportRequestQueue<string>();
  const writes: string[] = [];
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const old = queue.run("user:week:zh", "old", async () => { await blocked; writes.push("old"); return "old"; });
  const shared = queue.run("user:week:zh", "old", async () => { throw new Error("duplicate call"); });
  const fresh = queue.run("user:week:zh", "new", async () => { writes.push("new"); return "new"; });
  await Promise.resolve();
  assert.deepEqual(writes, []);
  release();
  assert.deepEqual(await Promise.all([old, shared, fresh]), ["old", "old", "new"]);
  assert.deepEqual(writes, ["old", "new"]);
});

test("a failed revision does not block another week or the next revision", async () => {
  const queue = new ReportRequestQueue<string>();
  const failing = queue.run("a:week", "old", async () => { throw new Error("upstream failed"); });
  const newer = queue.run("a:week", "new", async () => "new");
  const otherAccount = queue.run("b:week", "old", async () => "other account");
  await assert.rejects(failing, /upstream failed/);
  assert.equal(await otherAccount, "other account");
  assert.equal(await newer, "new");
});
