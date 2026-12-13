import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const { validRepo, isAllowedAccessEmail, safeCoverUrl } = await import(moduleUrl);

test("accepts valid GitHub, GitLab and external identifiers", () => {
  assert.equal(validRepo("owner/repository"), true);
  assert.equal(validRepo("owner/repository-with-trailing-dash-"), true);
  assert.equal(validRepo("gl:group/subgroup/project"), true);
  assert.equal(validRepo("ext/zelda-ocarina-of-time"), true);
});

test("rejects path traversal and malformed repository identifiers", () => {
  for (const value of ["../repo", "owner/../repo", "owner/.", "owner/..", "owner//repo", "/owner/repo", "ext/../repo", "gl:group/../../repo"]) {
    assert.equal(validRepo(value), false, value);
  }
});

test("requires an exact email match from the configured Access allowlist", () => {
  const env = { ACCESS_ALLOWED_EMAILS: "admin@example.com, second@example.com" };
  assert.equal(isAllowedAccessEmail({ email: "ADMIN@example.com" }, env), true);
  assert.equal(isAllowedAccessEmail({ email: "other@example.com" }, env), false);
  assert.equal(isAllowedAccessEmail({ email: "admin@example.com.attacker.test" }, env), false);
  assert.equal(isAllowedAccessEmail({ email: "admin@example.com" }, {}), false);
});

test("only accepts HTTPS covers hosted on raw.githubusercontent.com", () => {
  assert.equal(safeCoverUrl("https://raw.githubusercontent.com/owner/repo/main/cover.jpg"), true);
  assert.equal(safeCoverUrl("https://evil.example/cover.jpg"), false);
  assert.equal(safeCoverUrl("https://user:pass@raw.githubusercontent.com/cover.jpg"), false);
  assert.equal(safeCoverUrl("http://raw.githubusercontent.com/cover.jpg"), false);
});
