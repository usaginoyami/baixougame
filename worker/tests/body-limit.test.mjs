import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { readLimitedBody } = await import(moduleUrl);

test("accepts a request whose UTF-8 body is exactly at the limit", async () => {
  const body = "áá";
  const request = new Request("https://example.test/publish", { method: "POST", body });
  assert.equal(new TextEncoder().encode(await readLimitedBody(request, 4)).byteLength, 4);
});

test("counts UTF-8 bytes rather than JavaScript characters", async () => {
  const request = new Request("https://example.test/publish", { method: "POST", body: "ááá" });
  await assert.rejects(readLimitedBody(request, 4), error => error.status === 413);
});

test("rejects a streamed body that exceeds the limit without Content-Length", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("1234"));
    },
    pull(controller) {
      controller.enqueue(new TextEncoder().encode("5678"));
    },
    cancel() { cancelled = true; }
  });
  const request = new Request("https://example.test/publish", {
    method: "POST", body: stream, duplex: "half"
  });
  await assert.rejects(readLimitedBody(request, 6), error => error.status === 413);
  assert.equal(cancelled, true);
});

test("returns an empty string when the request has no body", async () => {
  const request = new Request("https://example.test/publish", { method: "POST" });
  assert.equal(await readLimitedBody(request, 10), "");
});

test("rejects invalid UTF-8", async () => {
  const request = new Request("https://example.test/publish", {
    method: "POST", body: new Uint8Array([0xc3, 0x28])
  });
  await assert.rejects(readLimitedBody(request, 10), error => error.status === 400);
});
