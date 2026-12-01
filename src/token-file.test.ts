import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { loadToken } from "./token-file.js";
import { loadServerConfigFromEnv } from "./validation.js";

const DIR = mkdtempSync(join(tmpdir(), "mcp-github-token-file-"));
after(() => rmSync(DIR, { recursive: true, force: true }));

function secret(name: string, content: string): string {
  const path = join(DIR, name);
  writeFileSync(path, content);
  return path;
}

test("loadToken: reads the token from the file GITHUB_TOKEN_FILE names", () => {
  const path = secret("plain", "ghp_from_file");
  assert.equal(loadToken({ GITHUB_TOKEN_FILE: path }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"), "ghp_from_file");
});

test("loadToken: spaces around the token in the file are removed, as in the variable", () => {
  assert.equal(loadToken({ F: secret("spaces", "  tok_spaces  \n") }, "T", "F"), "tok_spaces");
});

test("loadToken: the line breaks at the end of the file are removed", () => {
  assert.equal(loadToken({ F: secret("lf", "ghp_lf\n") }, "T", "F"), "ghp_lf");
  assert.equal(loadToken({ F: secret("crlf", "ghp_crlf\r\n") }, "T", "F"), "ghp_crlf");
  assert.equal(loadToken({ F: secret("lflf", "ghp_two\n\n") }, "T", "F"), "ghp_two");
});

// a line break inside the token makes Node refuse the Authorization header
// with a message that quotes the whole value, and that message would reach
// the agent: the server refuses to start instead, without the token
test("loadToken: a line break inside the token in the file prevents the server from starting", () => {
  for (const [name, content] of [["inside-lf", "ghp_fakeA\nfakeSECONDLINE\n"], ["inside-cr", "ghp_fakeA\rfakeSECONDLINE"], ["inside-crlf", "ghp_fakeA\r\nfakeSECONDLINE\r\n"]]) {
    const path = secret(name, content);
    assert.throws(
      () => loadToken({ GITHUB_TOKEN_FILE: path }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
      (error: Error) => error.message === `GITHUB_TOKEN_FILE names ${path}, which holds a line break inside the token`
    );
  }
});

test("loadToken: another control character inside the token in the file prevents the server from starting", () => {
  for (const [name, content] of [["inside-tab", "ghp_fakeA\tfakeB"], ["inside-nul", "ghp_fakeA\u0000fakeB"], ["inside-del", "ghp_fakeA\u007ffakeB"]]) {
    const path = secret(name, content);
    assert.throws(
      () => loadToken({ GITHUB_TOKEN_FILE: path }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
      (error: Error) => error.message === `GITHUB_TOKEN_FILE names ${path}, which holds a control character inside the token`
    );
  }
});

test("loadToken: a line break or control character inside GITHUB_TOKEN prevents the server from starting", () => {
  assert.throws(
    () => loadToken({ GITHUB_TOKEN: "ghp_fakeA\nfakeSECONDLINE" }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
    (error: Error) => error.message === "GITHUB_TOKEN holds a line break inside the token"
  );
  assert.throws(
    () => loadToken({ GITHUB_TOKEN: "ghp_fakeA\u0001fakeB" }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
    (error: Error) => error.message === "GITHUB_TOKEN holds a control character inside the token"
  );
});

test("loadToken: the variable alone is read and trimmed", () => {
  assert.equal(loadToken({ T: "  ghp_env  " }, "T", "F"), "ghp_env");
});

test("loadToken: neither set, or both blank, gives no token", () => {
  assert.equal(loadToken({}, "T", "F"), undefined);
  assert.equal(loadToken({ T: "  ", F: "" }, "T", "F"), undefined);
});

test("loadToken: both set prevents the server from starting and names both variables", () => {
  const path = secret("both", "ghp_file");
  assert.throws(
    () => loadToken({ GITHUB_TOKEN: "ghp_env", GITHUB_TOKEN_FILE: path }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
    (error: Error) => /GITHUB_TOKEN and GITHUB_TOKEN_FILE are both set/.test(error.message) && !error.message.includes("ghp_")
  );
});

test("loadToken: a missing file prevents the server from starting and names the variable and the path", () => {
  const path = join(DIR, "missing");
  assert.throws(
    () => loadToken({ GITHUB_TOKEN_FILE: path }, "GITHUB_TOKEN", "GITHUB_TOKEN_FILE"),
    (error: Error) => error.message === `GITHUB_TOKEN_FILE names ${path}, which cannot be read: it does not exist`
  );
});

test("loadToken: a directory prevents the server from starting", () => {
  assert.throws(() => loadToken({ F: DIR }, "T", "F"), new RegExp(`F names ${DIR}, which cannot be read: it is a directory`));
});

test("loadToken: an unreadable file prevents the server from starting", () => {
  const path = secret("unreadable", "ghp_hidden");
  chmodSync(path, 0o000);
  // root reads every file whatever its mode, so the permission case is simulated there
  const read = process.getuid?.() === 0
    ? () => { throw Object.assign(new Error("EACCES"), { code: "EACCES" }); }
    : undefined;
  assert.throws(
    () => loadToken({ F: path }, "T", "F", read),
    (error: Error) => error.message === `F names ${path}, which cannot be read: the server has no permission to read it`
  );
});

test("loadToken: an empty file, or one with line breaks only, prevents the server from starting", () => {
  for (const [name, content] of [["empty", ""], ["newline", "\n"], ["blank", "  \r\n"]]) {
    const path = secret(name, content);
    assert.throws(() => loadToken({ F: path }, "T", "F"), (error: Error) => error.message === `F names ${path}, which is empty`);
  }
});

test("loadServerConfigFromEnv: takes the GitHub token from GITHUB_TOKEN_FILE", () => {
  const config = loadServerConfigFromEnv({ GITHUB_TOKEN_FILE: secret("config", "ghp_config\n") });
  assert.equal(config.githubToken, "ghp_config");
});

test("loadServerConfigFromEnv: GITHUB_TOKEN and GITHUB_TOKEN_FILE together prevent the server from starting", () => {
  assert.throws(
    () => loadServerConfigFromEnv({ GITHUB_TOKEN: "ghp_env", GITHUB_TOKEN_FILE: secret("config-both", "ghp_file") }),
    /GITHUB_TOKEN and GITHUB_TOKEN_FILE are both set/
  );
});

test("loadServerConfigFromEnv: a line break inside the token in GITHUB_TOKEN_FILE prevents the server from starting", () => {
  const path = secret("config-inside", "ghp_fakeA\nfakeSECONDLINE\n");
  assert.throws(
    () => loadServerConfigFromEnv({ GITHUB_TOKEN_FILE: path }),
    (error: Error) => error.message === `GITHUB_TOKEN_FILE names ${path}, which holds a line break inside the token`
  );
});

test("loadServerConfigFromEnv: an empty GITHUB_TOKEN_FILE is off", () => {
  assert.equal(loadServerConfigFromEnv({ GITHUB_TOKEN: "ghp_env", GITHUB_TOKEN_FILE: "" }).githubToken, "ghp_env");
});
