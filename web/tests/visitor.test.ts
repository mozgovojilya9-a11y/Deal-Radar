import { test } from "node:test";
import assert from "node:assert/strict";
import { visitorAllowed, visitorFrom } from "../lib/visitor";

const request = (ip: string) => new Request("http://localhost/api/advisor", { headers: { "x-forwarded-for": ip + ", 10.0.0.1" } });

test("a visitor without Telegram data is a web visitor known by IP", () => {
  delete process.env.TELEGRAM_TOKEN;
  assert.deepEqual(visitorFrom(request("203.0.113.7"), ""), { id: "web:203.0.113.7", telegram: false });
  assert.deepEqual(visitorFrom(request("203.0.113.7"), "forged=1"), { id: "web:203.0.113.7", telegram: false });
});

test("web visitors have stricter per-minute and per-day limits than Telegram users", () => {
  const web = { id: "web:198.51.100.1", telegram: false };
  const telegram = { id: "12345", telegram: true };
  const limits = { perMinute: 5, webPerMinute: 2, webPerDay: 3 };
  assert.equal(visitorAllowed(web, "t1", limits), true);
  assert.equal(visitorAllowed(web, "t1", limits), true);
  assert.equal(visitorAllowed(web, "t1", limits), false);
  for (let i = 0; i < 5; i += 1) assert.equal(visitorAllowed(telegram, "t1", limits), true);
  assert.equal(visitorAllowed(telegram, "t1", limits), false);
});
