import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";

import {
  CORE_FILES,
  createBackupFuse,
  createSoulevalRuntime,
  detectDimensions,
  evaluateRules,
  listBackupFuses,
  parsePatchEntries,
  resolveSnapshotDir,
  rollbackBackupFuse,
  scanProfile,
  syncCatalog
} from "../src/host/index.js";

const PACKAGE_JSON = JSON.stringify({
  name: "dsh-profile-test",
  private: true,
  dependencies: {
    "dsh-context": "0.97.0",
    "dsh-plugin-memory": "0.20.0",
    "dsh-mnemon": "1.0.0",
    "dsh-bili-whale": "1.0.0",
    "dsh-yuban": "1.0.0"
  },
  dsh: {
    profile: {
      bundles: [
        "dsh-context",
        "dsh-plugin-memory",
        "dsh-mnemon",
        "dsh-bili-whale",
        "dsh-yuban",
        "my-local-toy"
      ]
    }
  }
}, null, 2);

const PATCH_YML = [
  "- id: ui-theme",
  "  name: '@deepseek-ai/dsh-client-ui-theme'",
  "  disabled: false",
  "- id: ui-theme",
  "  name: '@deepseek-ai/dsh-client-ui-theme'",
  "  disabled: true",
  "- id: some-plugin",
  "  name: 'some-plugin'",
  "  config:",
  "    apiKey: 'this-must-never-be-returned'",
  "    nested:",
  "      - id: not-a-real-row",
  "        disabled: true",
  "- id: dsh-yuban",
  "  disabled: true"
].join("\n") + "\n";

async function makeProfile() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "souleval-test-"));
  const profile = path.join(root, "profiles", "desktop");
  await fs.mkdir(profile, { recursive: true });
  await fs.writeFile(path.join(profile, "package.json"), PACKAGE_JSON);
  await fs.writeFile(path.join(profile, "cordis.patch.yml"), PATCH_YML);
  await fs.writeFile(path.join(profile, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  await fs.writeFile(path.join(profile, "pnpm-workspace.yaml"), "packages: []\n");
  await fs.writeFile(path.join(profile, "cordis.yml"), "plugins: {}\n");
  return { root, profile };
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

test("parsePatchEntries only keeps list fields and ignores nested config values", () => {
  const entries = parsePatchEntries(PATCH_YML);
  const text = JSON.stringify(entries);
  assert.equal(text.includes("this-must-never-be-returned"), false);
  assert.equal(entries.some((entry) => entry.id === "some-plugin" && entry.name === "some-plugin"), true);
  assert.equal(entries.some((entry) => entry.id === "not-a-real-row"), true);
});

test("detectDimensions maps catalog plugins, hints, ignores and unclassified", () => {
  const { dimensions, unclassified } = detectDimensions(
    ["foo-memory", "@scope/skin-one", "dsh-mystery", "@deepseek-ai/dsh-base", "ignored-tool"],
    [{ id: "foo-memory", name: "foo-memory", dim: "memory" }],
    {
      ignore: ["@deepseek-ai/dsh-base", "ignored-tool"],
      dims: { avatar: ["@scope/skin-*"] }
    }
  );
  assert.deepEqual(dimensions.memory, ["foo-memory"]);
  assert.deepEqual(dimensions.avatar, ["@scope/skin-one"]);
  assert.deepEqual(dimensions.persona, []);
  assert.deepEqual(unclassified, ["dsh-mystery"]);
});

test("evaluateRules only fires rules whose machine-readable evidence is satisfied", () => {
  const doc = {
    rules: [
      { id: "deprecated", level: "risk", requireAll: ["old-plugin"], title: "old", confidence: "high" },
      { id: "cost", level: "warn", requireAll: ["bili"], warnIfMissingAny: ["bill", "usage"], title: "cost" },
      { id: "mutex", level: "warn", minMatchCount: 2, candidates: ["m1", "m2", "m3"], title: "mutex" },
      { id: "managed", level: "warn", minMatchCount: 2, candidates: ["s1", "s2"], unlessAny: ["manager"], title: "skin" },
      { id: "manual", level: "ok", title: "no machine condition" }
    ]
  };
  const { diagnostics, checks } = evaluateRules(doc, ["old-plugin", "bili", "m1", "m2", "s1", "s2", "manager"]);
  const ids = diagnostics.map((entry) => entry.id).sort();
  assert.deepEqual(ids, ["cost", "deprecated", "mutex"]);
  assert.equal(checks.length, 5);
  const managed = checks.find((check) => check.id === "managed");
  assert.equal(managed.triggered, false);
  assert.match(managed.evidence, /例外插件/);
  const manual = checks.find((check) => check.id === "manual");
  assert.equal(manual.triggered, false);
  assert.match(manual.evidence, /缺少可机读条件/);
});

test("scanProfile reads only the two profile files and returns real diagnostics", async () => {
  const { root, profile } = await makeProfile();
  try {
    const scan = await scanProfile(profile);
    assert.equal(scan.profile, "desktop");
    assert.equal(scan.readOnly, true);
    assert.deepEqual(scan.sourceFiles, ["package.json", "cordis.patch.yml"]);
    assert.equal(scan.enabledBundles.includes("dsh-yuban"), false, "disabled row is excluded");
    assert.equal(scan.enabledBundles.includes("my-local-toy"), true);
    assert.equal(scan.unclassified.includes("my-local-toy"), true);
    assert.equal(scan.diagnostics.some((entry) => entry.id === "cost-guard-bili-whale"), true);
    assert.equal(scan.diagnostics.some((entry) => entry.id === "mutex-primary-memory"), true);
    assert.equal(scan.checks.length, 5);
    assert.equal(JSON.stringify(scan).includes("this-must-never-be-returned"), false, "config values never leak into scan");
    assert.equal("profileDir" in scan, false, "no absolute profile path is returned");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("backup fuse snapshots five files and rollback restores them", async () => {
  const { root, profile } = await makeProfile();
  try {
    const original = await fs.readFile(path.join(profile, "package.json"), "utf8");
    const created = await createBackupFuse(profile, "unit test");
    assert.equal(created.copied.length, CORE_FILES.length);
    const manifest = JSON.parse(await fs.readFile(path.join(created.snapDir, "souleval-fuse.json"), "utf8"));
    assert.equal(manifest.label, "unit-test");
    assert.equal(manifest.copied.length, 5);

    const listed = await listBackupFuses(profile);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.id);
    assert.equal(listed[0].fileCount, 5);

    await fs.writeFile(path.join(profile, "package.json"), "{\"tampered\":true}\n");
    await fs.writeFile(path.join(profile, "cordis.yml"), "tampered: true\n");
    const restored = await rollbackBackupFuse(profile, created.snapDir);
    assert.deepEqual(restored.restored, CORE_FILES);
    assert.equal(await fs.readFile(path.join(profile, "package.json"), "utf8"), original);

    assert.equal(await resolveSnapshotDir(profile, "../outside"), null);
    assert.equal(await resolveSnapshotDir(profile, created.id), created.snapDir);
    await assert.rejects(() => rollbackBackupFuse(profile, root), /outside the profile/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("syncCatalog uses a working source and falls back on timeout", async () => {
  const good = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ plugins: [{ id: "a" }, { id: "b" }, { id: "c" }] }));
  });
  const hang = http.createServer(() => { /* never answer */ });
  try {
    const goodPort = await listen(good);
    const hangPort = await listen(hang);
    const ok = await syncCatalog([`http://127.0.0.1:${goodPort}/catalog.json`], 1500);
    assert.equal(ok.ok, true);
    assert.equal(ok.data.plugins.length, 3);

    const startedAt = Date.now();
    const failed = await syncCatalog([`http://127.0.0.1:${hangPort}/hang.json`], 250);
    assert.equal(failed.ok, false);
    assert.equal(failed.source, "local-snapshot");
    assert.ok(Date.now() - startedAt < 1500, "timeout must bound the attempt");
  } finally {
    good.closeAllConnections?.();
    hang.closeAllConnections?.();
    await new Promise((resolve) => good.close(resolve));
    await new Promise((resolve) => hang.close(resolve));
  }
});

test("HTTP runtime serves scan, sync fallback, backup and rollback with guards", async () => {
  const { root, profile } = await makeProfile();
  const hang = http.createServer(() => { /* never answer */ });
  let server;
  try {
    const hangPort = await listen(hang);
    const runtime = createSoulevalRuntime({
      profileDir: profile,
      catalogSources: [`http://127.0.0.1:${hangPort}/hang.json`],
      syncTimeoutMs: 250,
      autoBackupBeforeInstall: true
    });
    server = http.createServer((req, res) => {
      const pathname = new URL(req.url, "http://localhost").pathname;
      if (pathname.startsWith("/api/souleval")) return runtime.apiHandler(req, res);
      return runtime.pageHandler(req, res);
    });
    const port = await listen(server);
    const base = `http://127.0.0.1:${port}`;

    const page = await fetch(`${base}/souleval/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.match(page.headers.get("content-security-policy"), /default-src 'none'/);
    assert.match(await page.text(), /SoulEval/);
    assert.equal((await fetch(`${base}/souleval/nope`)).status, 404);

    const scanRes = await fetch(`${base}/api/souleval/scan`);
    assert.equal(scanRes.status, 200);
    const scan = await scanRes.json();
    assert.equal(scan.ok, true);
    assert.equal(scan.profile, "desktop");
    assert.equal(Array.isArray(scan.diagnostics), true);
    assert.equal(scan.catalogCount, 110);

    const syncRes = await fetch(`${base}/api/souleval/sync`);
    const sync = await syncRes.json();
    assert.equal(syncRes.status, 200);
    assert.equal(sync.ok, true);
    assert.equal(sync.fallback, true);
    assert.equal(sync.count, 110);
    assert.equal((await fetch(`${base}/api/souleval/sync?source=https://evil.example/x`)).status, 400);

    const backupRes = await fetch(`${base}/api/souleval/fuse/backup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "http test" })
    });
    assert.equal(backupRes.status, 200);
    const backup = await backupRes.json();
    assert.equal(backup.ok, true);
    assert.equal(backup.snapshot.copied.length, 5);
    assert.equal("snapDir" in backup.snapshot, false, "no local absolute path in API payload");

    await fs.writeFile(path.join(profile, "cordis.yml"), "tampered: true\n");
    const rollbackRes = await fetch(`${base}/api/souleval/fuse/rollback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: backup.snapshot.id })
    });
    assert.equal(rollbackRes.status, 200);
    const rollback = await rollbackRes.json();
    assert.equal(rollback.restored.includes("cordis.yml"), true);
    assert.notEqual(await fs.readFile(path.join(profile, "cordis.yml"), "utf8"), "tampered: true\n");
    assert.equal(rollback.snapshots.length, 2, "pre-rollback safety snapshot is kept");

    const badId = await fetch(`${base}/api/souleval/fuse/rollback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: "../outside" })
    });
    assert.equal(badId.status, 404);

    const crossOrigin = await fetch(`${base}/api/souleval/fuse/backup`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://evil.example" },
      body: "{}"
    });
    assert.equal(crossOrigin.status, 403);

    const wrongMethod = await fetch(`${base}/api/souleval/scan`, { method: "POST" });
    assert.equal(wrongMethod.status, 405);
  } finally {
    hang.closeAllConnections?.();
    await new Promise((resolve) => hang.close(resolve));
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    await fs.rm(root, { recursive: true, force: true });
  }
});
