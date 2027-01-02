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
  DEFAULT_SYNC_TIMEOUT_MS,
  detectDimensions,
  evaluateRules,
  listBackupFuses,
  loadDimensionHints,
  parsePatchEntries,
  pruneBackupFuses,
  resolveSnapshotDir,
  rollbackBackupFuse,
  scanProfile,
  syncCatalog,
  validateBackupFuse,
  validateRulesDocument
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
  assert.equal(entries.some((entry) => entry.id === "not-a-real-row"), false);
  assert.deepEqual(entries.map((entry) => entry.id), ["ui-theme", "ui-theme", "some-plugin", "dsh-yuban"]);
});

test("parsePatchEntries reads insert rows but ignores lists inside their config", () => {
  const patch = [
    "- insert:",
    "    - id: inserted-one",
    "      name: 'pkg-one'",
    "      config:",
    "        nested:",
    "          - id: nested-fake",
    "            disabled: true",
    "        flow: [{ id: flow-fake, disabled: true }]",
    "    - id: inserted-two",
    "      disabled: true"
  ].join("\n");
  const entries = parsePatchEntries(patch);
  assert.deepEqual(entries, [
    { id: "inserted-one", name: "pkg-one" },
    { id: "inserted-two", disabled: true }
  ]);
});

test("detectDimensions maps catalog plugins, hints, ignores and unclassified", () => {
  const { dimensions, unclassified, ignored, matchSource } = detectDimensions(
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
  assert.deepEqual(ignored, ["@deepseek-ai/dsh-base", "ignored-tool"]);
  assert.equal(matchSource["foo-memory"], "catalog");
  assert.equal(matchSource["@scope/skin-one"], "hint");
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

test("warnIfMissingAny means any companion is enough (case-insensitive)", () => {
  const doc = {
    rules: [
      { id: "cost", level: "warn", requireAll: ["bili"], warnIfMissingAny: ["bill", "usage"], title: "cost" }
    ]
  };
  const alone = evaluateRules(doc, ["bili"]).diagnostics;
  assert.equal(alone.some((entry) => entry.id === "cost"), true);
  const oneOfTwo = evaluateRules(doc, ["Dsh-Bili", "DSH-BILL"]).diagnostics;
  assert.equal(oneOfTwo.some((entry) => entry.id === "cost"), false);
  const both = evaluateRules(doc, ["bili", "bill", "usage"]).diagnostics;
  assert.equal(both.some((entry) => entry.id === "cost"), false);
});

test("validateRulesDocument reports malformed and duplicate rules", () => {
  assert.deepEqual(validateRulesDocument({ rules: [{ id: "ok", requireAll: ["a"] }] }), []);
  const problems = validateRulesDocument({
    rules: [
      { id: "twice", requireAll: ["a"] },
      { id: "twice", title: "duplicate and missing condition" },
      { level: "weird", candidates: ["a"], minMatchCount: 0 }
    ]
  });
  assert.equal(problems.some((line) => /duplicate id/.test(line)), true);
  assert.equal(problems.some((line) => /missing machine-readable condition/.test(line)), true);
  assert.equal(problems.some((line) => /invalid level/.test(line)), true);
});

test("shipped rule library passes validation and fires the fixed companion semantics", async () => {
  const library = JSON.parse(await fs.readFile(new URL("../rules/souleval-rules.json", import.meta.url), "utf8"));
  assert.deepEqual(validateRulesDocument(library), []);
  assert.equal(evaluateRules(library, ["dsh-safe-delete"]).diagnostics.some((entry) => entry.id === "archived-safe-delete"), true);
  assert.equal(evaluateRules(library, ["dsh-bili-whale"]).diagnostics.some((entry) => entry.id === "cost-guard-bili-whale"), true);
  assert.equal(evaluateRules(library, ["dsh-bili-whale", "dsh-bill"]).diagnostics.some((entry) => entry.id === "cost-guard-bili-whale"), false);
  assert.equal(evaluateRules(library, ["dsh-bili-whale", "dsh-usage-plugin"]).diagnostics.some((entry) => entry.id === "cost-guard-bili-whale"), false);
});

test("issue #1 fixture: verified hints reduce unclassified and base bundles are ignored", async () => {
  const fixture = [
    "dsh-fish-memory",
    "dsh-memory-evolve",
    "dsh-fish-memory-starmap",
    "dsh-speak-up",
    "dsh-video-skin",
    "dsh-plugin-wallpaper-engine",
    "dsh-mobile-plugin",
    "@tencent-connect/dsh-qqbot",
    "beauticode-dsh",
    "dsh-souleval",
    "@deepseek-ai/dsh-base",
    "not-yet-hinted-bundle"
  ];
  const hints = await loadDimensionHints();
  const before = detectDimensions(fixture, [], { dims: {}, ignore: hints.ignore });
  const after = detectDimensions(fixture, [], hints);
  assert.ok(after.unclassified.length < before.unclassified.length);
  assert.equal(after.unclassified.includes("not-yet-hinted-bundle"), true);
  assert.equal(after.ignored.includes("@deepseek-ai/dsh-base"), true);
  assert.equal(after.dimensions.memory.includes("dsh-fish-memory"), true);
  assert.equal(after.dimensions.autonomy.includes("dsh-speak-up"), true);
  assert.equal(after.dimensions.avatar.includes("dsh-video-skin"), true);
  assert.equal(after.dimensions.senses.includes("dsh-mobile-plugin"), true);
  assert.equal(after.matchSource["dsh-fish-memory"], "hint");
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
    assert.equal(scan.checks.length, 6);
    assert.deepEqual(scan.ruleProblems, []);
    assert.equal(scan.classificationStats.total, 5);
    assert.equal(scan.classificationStats.unclassified, 1);
    assert.equal(scan.classificationStats.classified, scan.detected.length);
    assert.equal(
      scan.classificationStats.classified + scan.classificationStats.unclassified + scan.classificationStats.ignored,
      scan.classificationStats.total
    );
    assert.equal(scan.matchSource["dsh-plugin-memory"], "catalog");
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
    assert.equal(manifest.schemaVersion, 2);
    assert.equal(manifest.files.length, 5);
    assert.match(manifest.files[0].sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(await validateBackupFuse(created.snapDir), { ok: true, verified: true, problems: [] });

    const snapPackagePath = path.join(created.snapDir, "package.json");
    const snapPackage = await fs.readFile(snapPackagePath, "utf8");
    await fs.writeFile(snapPackagePath, "{\"tamperedSnapshot\":true}\n");
    const invalid = await validateBackupFuse(created.snapDir);
    assert.equal(invalid.ok, false);
    assert.match(invalid.problems.join(" "), /package\.json:hash-mismatch/);
    await fs.writeFile(snapPackagePath, snapPackage);

    const listed = await listBackupFuses(profile);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, created.id);
    assert.equal(listed[0].fileCount, 5);

    await fs.writeFile(path.join(profile, "package.json"), "{\"tampered\":true}\n");
    await fs.writeFile(path.join(profile, "cordis.yml"), "tampered: true\n");
    const restored = await rollbackBackupFuse(profile, created.snapDir);
    assert.deepEqual(restored.restored, CORE_FILES);
    assert.deepEqual(restored.failed, []);
    assert.equal(restored.partial, false);
    assert.equal(await fs.readFile(path.join(profile, "package.json"), "utf8"), original);

    assert.equal(await resolveSnapshotDir(profile, "../outside"), null);
    assert.equal(await resolveSnapshotDir(profile, created.id), created.snapDir);
    await assert.rejects(() => rollbackBackupFuse(profile, root), /outside the profile/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("pruneBackupFuses keeps recent snapshots and can preserve a rollback target", async () => {
  const { root, profile } = await makeProfile();
  try {
    const one = await createBackupFuse(profile, "one");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const two = await createBackupFuse(profile, "two");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const three = await createBackupFuse(profile, "three");
    const removed = await pruneBackupFuses(profile, { keep: 1, preserve: [one.id] });
    assert.equal(removed.includes(two.id), true);
    assert.equal(removed.includes(three.id), false, "newest snapshot stays within keep=1");
    assert.equal(removed.includes(one.id), false);
    const listed = await listBackupFuses(profile);
    assert.deepEqual(listed.map((item) => item.id), [three.id, one.id]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("createBackupFuse reports read failures instead of silently dropping them", async () => {
  const { root, profile } = await makeProfile();
  try {
    await fs.rm(path.join(profile, "cordis.yml"));
    await fs.mkdir(path.join(profile, "cordis.yml"));
    const created = await createBackupFuse(profile, "failure");
    assert.equal(created.copied.includes("cordis.yml"), false);
    assert.equal(created.failed.some((item) => item.file === "cordis.yml"), true);
    assert.equal(created.files.length, created.copied.length);
    const manifest = JSON.parse(await fs.readFile(path.join(created.snapDir, "souleval-fuse.json"), "utf8"));
    assert.equal(manifest.failed.some((item) => item.file === "cordis.yml"), true);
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

test("syncCatalog rejects oversized and malformed responses without throwing", async () => {
  const big = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ plugins: Array.from({ length: 40 }, (_, index) => ({ id: `p-${index}` })) }));
  });
  const broken = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{not valid json");
  });
  try {
    const bigPort = await listen(big);
    const brokenPort = await listen(broken);
    const oversized = await syncCatalog([`http://127.0.0.1:${bigPort}/catalog.json`], 1500, { maxBytes: 32 });
    assert.equal(oversized.ok, false);
    const malformed = await syncCatalog([`http://127.0.0.1:${brokenPort}/catalog.json`], 1500);
    assert.equal(malformed.ok, false);
    assert.equal(DEFAULT_SYNC_TIMEOUT_MS, 12000);
  } finally {
    big.closeAllConnections?.();
    broken.closeAllConnections?.();
    await new Promise((resolve) => big.close(resolve));
    await new Promise((resolve) => broken.close(resolve));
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
      syncTimeoutMs: 250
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
    const pageText = await page.text();
    assert.match(pageText, /SoulEval/);
    assert.equal(pageText.includes("const PLUGINS = ["), false, "catalog is not embedded in the page");
    assert.match(pageText, /\/catalog/);
    assert.equal((await fetch(`${base}/souleval/nope`)).status, 404);

    const scanRes = await fetch(`${base}/api/souleval/scan`);
    assert.equal(scanRes.status, 200);
    const scan = await scanRes.json();
    assert.equal(scan.ok, true);
    assert.equal(scan.profile, "desktop");
    assert.equal(scan.profileSource, "config.profileDir");
    assert.equal(Array.isArray(scan.diagnostics), true);
    assert.equal(scan.catalogCount, 110);

    const catalogRes = await fetch(`${base}/api/souleval/catalog`);
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.equal(catalog.ok, true);
    assert.equal(catalog.count, 110);
    assert.equal(catalog.plugins.length, 110);
    assert.equal(catalog.updatedAt, "2027-01-02");

    const evaluateRes = await fetch(`${base}/api/souleval/rules/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bundles: ["dsh-plugin-memory", "dsh-mnemon"] })
    });
    assert.equal(evaluateRes.status, 200);
    const evaluated = await evaluateRes.json();
    assert.equal(evaluated.diagnostics.some((entry) => entry.id === "mutex-primary-memory"), true);
    const invalidEvaluate = await fetch(`${base}/api/souleval/rules/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    assert.equal(invalidEvaluate.status, 400);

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

    const snapshotPackage = path.join(profile, backup.snapshot.id, "package.json");
    await fs.writeFile(snapshotPackage, "{\"tamperedSnapshot\":true}\n");
    const snapshotsBeforeInvalid = (await listBackupFuses(profile)).length;
    const invalidRollback = await fetch(`${base}/api/souleval/fuse/rollback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: backup.snapshot.id })
    });
    assert.equal(invalidRollback.status, 409);
    const invalidRollbackBody = await invalidRollback.json();
    assert.equal(invalidRollbackBody.error, "snapshot-invalid");
    assert.equal((await listBackupFuses(profile)).length, snapshotsBeforeInvalid, "invalid snapshot creates no safety snapshot");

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
    const crossSite = await fetch(`${base}/api/souleval/fuse/backup`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: "{}"
    });
    assert.equal(crossSite.status, 403);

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
