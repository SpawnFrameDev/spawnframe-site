// node tools/hq_content_test/test.mjs   Checks the Content Manager's rules with made-up videos (no private data here).
import assert from "node:assert"; import fs from "node:fs"; import vm from "node:vm"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url";
const root = new URL("../../", import.meta.url), tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hq-")), "content.mjs");
fs.copyFileSync(new URL("functions/_lib/content.js", root), tmp);
const { buildItems, applyChange, etTime } = await import(pathToFileURL(tmp)), g = {};
vm.runInNewContext(fs.readFileSync(new URL("hq-content.js", root), "utf8"), g);
const H = g.HQContent, now = etTime("2027-01-05", 12), v = (id, o = {}) => ({ id, status: "ready", category: "animated", date: "2027-01-05", slot: "1pm", item: id, snapshot: now - 3600, ...o });
const ready = [{ id: "live-one" }, { id: "fresh-one" }], items = { "fresh-one": { approved: true } };
const data = { ready, items, history: [v("fresh-one"), v("new-one"), v("live-one", { youtube_id: "AAA" }), v("silent-one", { category: "trap", youtube_id: "BBB" })] };
const list = (d = data, t = now) => buildItems(d, t), at = (id, d, t = now) => H.bucket(list(d, t).find((i) => i.id === id), t);
assert.equal(etTime("2026-12-29", 13), Date.parse("2026-12-29T18:00Z") / 1000); assert.equal(etTime("2027-07-01", 13), Date.parse("2027-07-01T17:00Z") / 1000);
assert.equal(at("fresh-one"), "ready"); assert.equal(at("fresh-one", data, now + 86400), "price"); assert.equal(at("new-one"), "review"); assert.equal(at("live-one"), "partial"); assert.equal(at("silent-one"), "done");
assert.equal(list().find((i) => i.id === "silent-one").platforms.instagram.state, "unconfirmed");   // unknown is never "not posted"
const ch = (c) => applyChange({}, list(), c);
assert(ch({ id: "live-one", platform: "youtube", state: "unposted" })[1]); assert(ch({ id: "fresh-one", platform: "tiktok", state: "published", url: "https://example.com/x" })[1]); assert(ch({ id: "fresh-one", platform: "tiktok", state: "published", url: "javascript:alert(1)" })[1]);
assert(ch({ id: "fresh-one", platform: "youtube", state: "published", url: "https://youtu.be/AAA" })[1]); assert(ch({ id: "fresh-one", platform: "tiktok", state: "scheduled" })[1]); assert(ch({ id: "gone", platform: "tiktok", state: "na" })[1]);
const [status] = ch({ id: "fresh-one", platform: "youtube", state: "published", url: "https://youtu.be/CCC?si=1" }); assert.equal(at("fresh-one", { ...data, status }), "partial");
const later = list({ ...data, ready: [], status }, now + 60 * 86400).find((i) => i.id === "fresh-one"); assert.equal(later.files.video, null); assert.equal(later.platforms.youtube.url, "https://youtu.be/CCC");
console.log("Content Manager checks pass");
