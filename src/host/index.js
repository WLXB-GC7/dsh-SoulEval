import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, "..", "..");
const LOCAL_CATALOG_FILE = path.join(PACKAGE_ROOT, "data", "plugins.json");
const DIMENSION_HINTS_FILE = path.join(PACKAGE_ROOT, "data", "dimension-hints.json");
const RULES_FILE = path.join(PACKAGE_ROOT, "rules", "souleval-rules.json");
const CLIENT_FILE = path.join(PACKAGE_ROOT, "src", "client", "index.html");

export const CORE_FILES = [
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "cordis.yml",
  "cordis.patch.yml"
];

export const DIMENSION_KEYS = ["memory", "persona", "guard", "autonomy", "senses", "avatar"];

const SNAPSHOT_PREFIX = "backup-souleval-";
const SNAPSHOT_MANIFEST = "souleval-fuse.json";
const API_PREFIX = "/api/souleval";
const PAGE_PREFIX = "/souleval";
const DEFAULT_SYNC_SOURCES = [
  "https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json",
  "https://raw.githubusercontent.com/StarPivotNet/dsh-plugin-catalog/main/catalog.json"
];
const MAX_BODY_BYTES = 16 * 1024;
export const DEFAULT_SYNC_TIMEOUT_MS = 12000;
export const MAX_CATALOG_BYTES = 16 * 1024 * 1024;
export const MAX_SNAPSHOTS = 20;
const SNAPSHOT_MANIFEST_SCHEMA = 2;

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "connect-src 'self'",
  "font-src data:",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'"
].join("; ");

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

async function readJsonFile(file) {
  const text = await fs.readFile(file, "utf8");
  return JSON.parse(text);
}

async function isDirectory(dir) {
  try {
    return (await fs.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Catalog sync (Node side, no browser CORS)                           */
/* ------------------------------------------------------------------ */

/**
 * Sync a remote catalog index from the Node host. The timeout is the total
 * budget for the whole attempt (all sources share it). On timeout, network
 * failure or a non-OK response, try the next source; if every source fails
 * return `{ ok: false, source: "local-snapshot" }` so the caller can fall back
 * to data/plugins.json.
 *
 * `options.signal` lets a caller cancel the attempt early.
 */
export async function syncCatalog(sources = [], timeoutMs = DEFAULT_SYNC_TIMEOUT_MS, options = {}) {
  const list = (Array.isArray(sources) ? sources : []).filter(isHttpUrl);
  const budget = clampNumber(timeoutMs, 100, 120000, DEFAULT_SYNC_TIMEOUT_MS);
  const startedAt = Date.now();
  const outerSignal = options?.signal;

  for (const url of list) {
    if (outerSignal?.aborted) break;
    const remaining = budget - (Date.now() - startedAt);
    if (remaining <= 0) break;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    const onOuterAbort = () => controller.abort();
    outerSignal?.addEventListener("abort", onOuterAbort, { once: true });
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { accept: "application/json" }
      });
      if (!res.ok) {
        try { await res.body?.cancel(); } catch { /* ignore */ }
        continue;
      }
      const text = await readResponseTextLimited(res, options?.maxBytes ?? MAX_CATALOG_BYTES);
      if (text === null) continue;
      const data = JSON.parse(text);
      return { ok: true, source: url, syncedAt: new Date().toISOString(), data };
    } catch {
      // timeout / network error / invalid JSON — try the next source
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener("abort", onOuterAbort);
    }
  }

  return { ok: false, source: "local-snapshot", syncedAt: new Date().toISOString() };
}

export function countCatalogPlugins(data) {
  if (Array.isArray(data)) return data.length;
  if (Array.isArray(data?.plugins)) return data.plugins.length;
  if (Array.isArray(data?.items)) return data.items.length;
  return 0;
}

export async function loadLocalCatalog() {
  const doc = await readJsonFile(LOCAL_CATALOG_FILE);
  const plugins = Array.isArray(doc) ? doc : Array.isArray(doc?.plugins) ? doc.plugins : [];
  return {
    count: plugins.length,
    plugins,
    schemaVersion: typeof doc?.schemaVersion === "string" ? doc.schemaVersion : null,
    updatedAt: typeof doc?.updatedAt === "string" ? doc.updatedAt : null
  };
}

/** Read a fetch body with a hard byte cap, so a bad upstream cannot exhaust memory. */
async function readResponseTextLimited(res, maxBytes = MAX_CATALOG_BYTES) {
  const declared = Number(res.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await res.body?.cancel(); } catch { /* already gone */ }
    return null;
  }
  if (!res.body) return "";
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of res.body) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        try { await res.body.cancel(); } catch { /* already gone */ }
        return null;
      }
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    return null;
  }
  return Buffer.concat(chunks).toString("utf8");
}

/* ------------------------------------------------------------------ */
/* Profile scan helpers                                                */
/* ------------------------------------------------------------------ */

function parseYamlScalar(raw) {
  let value = String(raw ?? "").trim();
  if (!value) return undefined;
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  }
  value = value.replace(/\s+#.*$/, "").trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null" || value === "~") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return value;
}

/**
 * Read only the fields SoulEval needs from a cordis patch file: list items
 * and their direct `id` / `name` / `disabled` fields. Nested config values
 * are deliberately ignored so secrets never enter the scan result.
 */
export function parsePatchEntries(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const entries = [];
  const fields = new Set(["id", "name", "disabled"]);
  let index = 0;

  const indentOf = (line) => line.length - line.trimStart().length;
  const isIgnored = (line) => !line.trim() || line.trimStart().startsWith("#");
  const skipIgnored = () => {
    while (index < lines.length && isIgnored(lines[index])) index += 1;
  };
  const skipBlock = (parentIndent) => {
    while (index < lines.length) {
      const line = lines[index];
      if (!isIgnored(line) && indentOf(line) <= parentIndent) break;
      index += 1;
    }
  };
  const parseField = (entry, textAtField) => {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(textAtField.trim());
    if (!field || !fields.has(field[1]) || field[1] in entry) return;
    entry[field[1]] = parseYamlScalar(field[2]);
  };

  function parseSequence(sequenceIndent) {
    while (index < lines.length) {
      skipIgnored();
      if (index >= lines.length) break;
      const line = lines[index];
      const indent = indentOf(line);
      if (indent < sequenceIndent) break;
      if (indent !== sequenceIndent || !line.trimStart().startsWith("-")) break;

      const content = line.slice(indent).replace(/^-\s*/, "");
      const contentOffset = line.indexOf(content);
      const contentIndent = contentOffset < 0 ? indent + 2 : contentOffset;
      const inlineField = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(content.trim());
      index += 1;

      if (inlineField && inlineField[1] === "insert" && !inlineField[2].trim()) {
        // A bundle patch wraps its rows in `- insert:`. A profile override is
        // normally a flat list, but both shapes are valid inputs here.
        let next = index;
        while (next < lines.length && isIgnored(lines[next])) next += 1;
        if (next < lines.length && indentOf(lines[next]) > sequenceIndent && lines[next].trimStart().startsWith("-")) {
          index = next;
          parseSequence(indentOf(lines[next]));
        } else {
          skipBlock(sequenceIndent);
        }
        continue;
      }

      const entry = {};
      if (inlineField) parseField(entry, content);
      while (index < lines.length) {
        const child = lines[index];
        if (isIgnored(child)) {
          index += 1;
          continue;
        }
        const childIndent = indentOf(child);
        if (childIndent <= sequenceIndent) break;
        if (childIndent === contentIndent) parseField(entry, child);
        // Anything deeper is a value owned by the current field (for example
        // a `config:` object or a list inside it). It is deliberately ignored.
        index += 1;
      }
      if (Object.keys(entry).length > 0) entries.push(entry);
    }
  }

  skipIgnored();
  if (index < lines.length) {
    const first = lines[index];
    if (first.trimStart().startsWith("-")) parseSequence(indentOf(first));
  }
  return entries;
}

export async function loadDimensionHints() {
  try {
    const doc = await readJsonFile(DIMENSION_HINTS_FILE);
    return {
      ignore: Array.isArray(doc?.ignore) ? doc.ignore.filter((x) => typeof x === "string") : [],
      dims: isRecord(doc?.dims) ? doc.dims : {}
    };
  } catch {
    return { ignore: [], dims: {} };
  }
}

function patternMatches(name, pattern) {
  const normalized = String(pattern).toLowerCase();
  return normalized.endsWith("*")
    ? name.startsWith(normalized.slice(0, -1))
    : name === normalized;
}

/**
 * Put enabled bundles into the six SoulEval dimensions. Catalog entries win;
 * local/new bundles fall back to data/dimension-hints.json, and the rest are
 * reported as unclassified instead of guessed.
 */
export function detectDimensions(enabledBundles = [], catalogPlugins = [], hints = {}) {
  const dimensions = Object.fromEntries(DIMENSION_KEYS.map((key) => [key, []]));
  const unclassified = [];
  const ignored = [];
  const matchSource = {};
  const catalogDim = new Map();

  for (const plugin of catalogPlugins) {
    if (!isRecord(plugin) || typeof plugin.id !== "string") continue;
    if (!DIMENSION_KEYS.includes(plugin.dim)) continue;
    catalogDim.set(plugin.id.toLowerCase(), plugin.dim);
    if (typeof plugin.name === "string") catalogDim.set(plugin.name.toLowerCase(), plugin.dim);
    const short = plugin.id.split("/").pop();
    if (short && !catalogDim.has(short.toLowerCase())) catalogDim.set(short.toLowerCase(), plugin.dim);
  }

  const patterns = [];
  for (const key of DIMENSION_KEYS) {
    for (const pattern of Array.isArray(hints?.dims?.[key]) ? hints.dims[key] : []) {
      patterns.push([String(pattern).toLowerCase(), key]);
    }
  }
  const ignoredPatterns = (Array.isArray(hints?.ignore) ? hints.ignore : []).map((x) => String(x).toLowerCase());

  for (const raw of Array.isArray(enabledBundles) ? enabledBundles : []) {
    if (typeof raw !== "string" || !raw) continue;
    const name = raw.toLowerCase();
    const short = name.split("/").pop();
    let dim;
    let source = null;
    if (catalogDim.has(name) || (short && catalogDim.has(short))) {
      dim = catalogDim.get(name) ?? catalogDim.get(short);
      source = "catalog";
    } else {
      const hint = patterns.find(([pattern]) => patternMatches(name, pattern));
      if (hint) {
        dim = hint[1];
        source = "hint";
      }
    }
    if (dim) {
      dimensions[dim].push(raw);
      matchSource[raw] = source;
    } else if (ignoredPatterns.some((pattern) => patternMatches(name, pattern))) {
      ignored.push(raw);
    } else {
      unclassified.push(raw);
    }
  }

  return { dimensions, unclassified, ignored, matchSource };
}

/**
 * Evaluate the decoupled rules against the set of enabled bundle names.
 * A rule only fires when its machine-readable condition is satisfied.
 */
export function evaluateRules(rulesDoc, enabledBundles = []) {
  const enabled = new Set(
    (Array.isArray(enabledBundles) ? enabledBundles : [])
      .filter((name) => typeof name === "string")
      .map((name) => name.toLowerCase())
  );
  const has = (name) => enabled.has(String(name).toLowerCase());
  const rules = Array.isArray(rulesDoc?.rules) ? rulesDoc.rules : [];
  const diagnostics = [];
  const checks = [];

  for (const rule of rules) {
    if (!isRecord(rule) || typeof rule.id !== "string") continue;
    const requireAll = Array.isArray(rule.requireAll) ? rule.requireAll.filter((x) => typeof x === "string") : null;
    const candidates = Array.isArray(rule.candidates) ? rule.candidates.filter((x) => typeof x === "string") : null;
    const minMatchCount = Number.isFinite(rule.minMatchCount) ? rule.minMatchCount : null;
    const unlessAny = Array.isArray(rule.unlessAny) ? rule.unlessAny.filter((x) => typeof x === "string") : [];
    const exempt = unlessAny.filter(has);

    let triggered = false;
    let evidence = "";

    if (requireAll) {
      const present = requireAll.filter(has);
      const missing = requireAll.filter((name) => !has(name));
      if (missing.length > 0) {
        evidence = `未命中：未检测到必需插件 ${missing.join("、")}`;
      } else if (exempt.length > 0) {
        evidence = `已检测到 ${present.join("、")}，但同时启用了例外插件 ${exempt.join("、")}，不触发`;
      } else if (Array.isArray(rule.warnIfMissingAny)) {
        const companions = rule.warnIfMissingAny.filter((x) => typeof x === "string");
        const presentCompanions = companions.filter(has);
        if (companions.length > 0 && presentCompanions.length === 0) {
          triggered = true;
          evidence = `已检测到 ${present.join("、")}；未检测到任一推荐搭配 ${companions.join("、")}（任一即可）`;
        } else {
          evidence = `已检测到 ${present.join("、")}，且已搭配 ${presentCompanions.join("、") || "（无）"}，不触发`;
        }
      } else {
        triggered = true;
        evidence = `已启用 bundles 中检测到 ${present.join("、")}`;
      }
    } else if (candidates && minMatchCount !== null) {
      const matched = candidates.filter(has);
      if (matched.length < minMatchCount) {
        evidence = `未命中：候选插件中仅检测到 ${matched.length} 个（${matched.join("、") || "无"}），规则要求 ≥ ${minMatchCount} 个`;
      } else if (exempt.length > 0) {
        evidence = `检测到 ${matched.join("、")}，但同时启用了例外插件 ${exempt.join("、")}，不触发`;
      } else {
        triggered = true;
        evidence = `同时已启用：${matched.join("、")}（命中 ${matched.length} / ${candidates.length} 个候选，规则要求 ≥ ${minMatchCount}）`;
      }
    } else {
      evidence = "未评估：规则缺少可机读条件（requireAll 或 minMatchCount），无证据不触发";
    }

    if (triggered) {
      diagnostics.push({
        id: rule.id,
        level: typeof rule.level === "string" ? rule.level : "warn",
        badge: typeof rule.confidence === "string" ? rule.confidence : "证据门控",
        title: typeof rule.title === "string" ? rule.title : rule.id,
        evidence,
        why: typeof rule.rationale === "string" ? rule.rationale : "",
        action: typeof rule.recommendation === "string" ? rule.recommendation : "",
        source: typeof rule.source === "string" ? rule.source : ""
      });
    }
    checks.push({
      id: rule.id,
      title: typeof rule.title === "string" ? rule.title : rule.id,
      level: typeof rule.level === "string" ? rule.level : "warn",
      triggered,
      evidence
    });
  }

  const rank = { risk: 0, warn: 1, info: 2, ok: 3 };
  diagnostics.sort((left, right) => (rank[left.level] ?? 9) - (rank[right.level] ?? 9));
  return { diagnostics, checks };
}

/**
 * Lightweight structural validation. Invalid rules stay out of the
 * diagnostics (same as before) but are reported explicitly in the scan so a
 * typo cannot look like "no problems found".
 */
export function validateRulesDocument(rulesDoc) {
  const problems = [];
  if (!isRecord(rulesDoc) || !Array.isArray(rulesDoc.rules)) return ["rules:missing"];
  const ids = new Set();
  rulesDoc.rules.forEach((rule, index) => {
    const at = `rules[${index}]${typeof rule?.id === "string" && rule.id ? `(${rule.id})` : ""}`;
    if (!isRecord(rule)) {
      problems.push(`${at}: not an object`);
      return;
    }
    if (typeof rule.id !== "string" || !rule.id.trim()) problems.push(`${at}: missing id`);
    else if (ids.has(rule.id)) problems.push(`${at}: duplicate id`);
    else ids.add(rule.id);
    if (rule.level !== undefined && !["risk", "warn", "info", "ok"].includes(rule.level)) {
      problems.push(`${at}: invalid level`);
    }
    const stringList = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && item.length > 0);
    const hasRequireAll = stringList(rule.requireAll);
    const hasCandidates = stringList(rule.candidates) && Number.isFinite(rule.minMatchCount) && rule.minMatchCount > 0;
    if (!hasRequireAll && !hasCandidates) problems.push(`${at}: missing machine-readable condition`);
    for (const key of ["warnIfMissingAny", "unlessAny"]) {
      if (rule[key] !== undefined && !(Array.isArray(rule[key]) && rule[key].every((item) => typeof item === "string"))) {
        problems.push(`${at}: ${key} must be an array of strings`);
      }
    }
  });
  return problems;
}

export async function scanProfile(profileDir, options = {}) {
  const root = path.resolve(profileDir);
  const [packageText, patchText, catalog, hints, ruleLibrary] = await Promise.all([
    fs.readFile(path.join(root, "package.json"), "utf8"),
    fs.readFile(path.join(root, "cordis.patch.yml"), "utf8").catch((error) => {
      if (error?.code === "ENOENT") return "";
      throw error;
    }),
    loadLocalCatalog().catch(() => ({ count: 0, plugins: [] })),
    loadDimensionHints(),
    readJsonFile(RULES_FILE).catch(() => null)
  ]);

  const pkg = JSON.parse(packageText);
  const bundles = Array.isArray(pkg?.dsh?.profile?.bundles)
    ? pkg.dsh.profile.bundles.filter((name) => typeof name === "string")
    : [];
  const dependencies = isRecord(pkg?.dependencies) ? Object.keys(pkg.dependencies) : [];
  const patchEntries = parsePatchEntries(patchText);

  // Later patch rows override earlier ones, so keep the last explicit
  // disabled state per id/name.
  const disabledState = new Map();
  for (const entry of patchEntries) {
    if (typeof entry.disabled !== "boolean") continue;
    if (typeof entry.id === "string") disabledState.set(entry.id, entry.disabled);
    if (typeof entry.name === "string") disabledState.set(entry.name, entry.disabled);
  }
  const disabledKeys = new Set([...disabledState].filter(([, disabled]) => disabled).map(([key]) => key));
  const enabledBundles = bundles.filter((name) => !disabledKeys.has(name));

  const { dimensions, unclassified, ignored, matchSource } = detectDimensions(enabledBundles, catalog.plugins, hints);
  const { diagnostics, checks } = evaluateRules(ruleLibrary, enabledBundles);
  const ruleProblems = validateRulesDocument(ruleLibrary);
  const snapshots = await listBackupFuses(root).catch(() => []);
  const detected = [...new Set(DIMENSION_KEYS.flatMap((key) => dimensions[key]))];

  return {
    profile: path.basename(root),
    scannedAt: new Date().toISOString(),
    readOnly: true,
    sourceFiles: ["package.json", "cordis.patch.yml"],
    packageJson: {
      name: typeof pkg?.name === "string" ? pkg.name : null,
      dependencyCount: dependencies.length,
      bundleCount: bundles.length,
      enabledBundleCount: enabledBundles.length
    },
    enabledBundles,
    installedNotEnabled: dependencies.filter((name) => !bundles.includes(name)),
    patch: {
      entryCount: patchEntries.length,
      disabled: [...disabledKeys].filter((value) => typeof value === "string"),
      entries: patchEntries
        .filter((entry) => typeof entry.id === "string")
        .map((entry) => ({
          id: entry.id,
          name: typeof entry.name === "string" ? entry.name : null,
          disabled: entry.disabled === true
        }))
    },
    dimensions,
    detected,
    unclassified,
    ignored,
    matchSource,
    classificationStats: {
      total: enabledBundles.length,
      classified: detected.length,
      unclassified: unclassified.length,
      ignored: ignored.length
    },
    diagnostics,
    checks,
    ruleProblems,
    snapshots,
    ruleLibrary,
    catalogCount: catalog.count,
    catalogUpdatedAt: catalog.updatedAt ?? null
  };
}

/* ------------------------------------------------------------------ */
/* Backup fuse: five core profile files                                 */
/* ------------------------------------------------------------------ */

function sanitizeSnapshotLabel(label) {
  const text = typeof label === "string" ? label : "";
  const cleaned = text
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_.]+|[-_.]+$/g, "")
    .slice(0, 48);
  return cleaned || "manual";
}

function errorCode(error) {
  return typeof error?.code === "string" && error.code ? error.code : "EUNKNOWN";
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Create a snapshot directory inside the profile holding the five core
 * config files. Returns the original fields plus the snapshot id and label.
 */
export async function createBackupFuse(profileDir, label = "pre-install") {
  const root = path.resolve(profileDir);
  const createdAt = new Date().toISOString();
  const safeLabel = sanitizeSnapshotLabel(label);
  const stamp = createdAt.replace(/[:.]/g, "-");
  const id = `${SNAPSHOT_PREFIX}${stamp}-${safeLabel}`;
  const snapDir = path.join(root, id);

  await fs.mkdir(snapDir, { recursive: true });
  const copied = [];
  const files = [];
  const failed = [];
  for (const file of CORE_FILES) {
    try {
      const bytes = await fs.readFile(path.join(root, file));
      await fs.writeFile(path.join(snapDir, file), bytes);
      copied.push(file);
      files.push({ name: file, bytes: bytes.byteLength, sha256: sha256(bytes) });
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      failed.push({ file, code: errorCode(error) });
    }
  }

  const manifest = {
    schemaVersion: SNAPSHOT_MANIFEST_SCHEMA,
    createdAt,
    label: safeLabel,
    copied,
    files,
    failed,
    profile: path.basename(root)
  };
  await fs.writeFile(path.join(snapDir, SNAPSHOT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  return { id, snapDir, copied, files, failed, createdAt, label: safeLabel };
}

async function snapshotMeta(id, dir, manifest) {
  let copied = Array.isArray(manifest?.copied) ? manifest.copied.filter((name) => typeof name === "string") : null;
  if (!copied) {
    copied = [];
    for (const file of CORE_FILES) {
      try {
        await fs.access(path.join(dir, file));
        copied.push(file);
      } catch { /* absent in this snapshot */ }
    }
  }
  let stat = null;
  try { stat = await fs.stat(dir); } catch { /* ignore */ }
  const fallbackCreatedAt = stat ? stat.mtime.toISOString() : new Date(0).toISOString();
  const label = typeof manifest?.label === "string"
    ? manifest.label
    : id.slice(SNAPSHOT_PREFIX.length).replace(/^\d{4}-\d{2}-\d{2}T[\d-]+Z-?/, "") || "snapshot";
  return {
    id,
    createdAt: typeof manifest?.createdAt === "string" ? manifest.createdAt : fallbackCreatedAt,
    label,
    copied,
    fileCount: copied.length
  };
}

/** List snapshot directories inside a profile, newest first. Read-only. */
export async function listBackupFuses(profileDir) {
  const root = path.resolve(profileDir);
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const snapshots = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(SNAPSHOT_PREFIX)) continue;
    const dir = path.join(root, entry.name);
    let manifest = null;
    try {
      manifest = JSON.parse(await fs.readFile(path.join(dir, SNAPSHOT_MANIFEST), "utf8"));
    } catch { /* legacy snapshot without a manifest */ }
    snapshots.push(await snapshotMeta(entry.name, dir, manifest));
  }
  snapshots.sort((left, right) => {
    const delta = Date.parse(right.createdAt) - Date.parse(left.createdAt);
    return delta || right.id.localeCompare(left.id);
  });
  return snapshots;
}

/**
 * Check a snapshot against the hashes in its manifest. Older snapshots
 * without per-file hashes remain readable (`verified: false`), but new
 * snapshots are always checked before a rollback starts.
 */
export async function validateBackupFuse(snapDir) {
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(path.join(snapDir, SNAPSHOT_MANIFEST), "utf8"));
  } catch (error) {
    return { ok: false, verified: false, problems: [`manifest:${errorCode(error)}`] };
  }
  if (!Array.isArray(manifest?.files) || manifest.files.length === 0) {
    return { ok: true, verified: false, problems: [] };
  }
  const problems = [];
  for (const item of manifest.files) {
    if (typeof item?.name !== "string" || typeof item?.sha256 !== "string") {
      problems.push(`manifest-entry-invalid`);
      continue;
    }
    try {
      const bytes = await fs.readFile(path.join(snapDir, item.name));
      if (sha256(bytes) !== item.sha256) problems.push(`${item.name}:hash-mismatch`);
    } catch (error) {
      problems.push(`${item.name}:${errorCode(error)}`);
    }
  }
  return { ok: problems.length === 0, verified: true, problems };
}

/**
 * Remove the oldest automatic snapshots beyond `keep`. A caller can pin
 * the snapshot it is about to roll back to (and its fresh safety copy).
 */
export async function pruneBackupFuses(profileDir, { keep = MAX_SNAPSHOTS, preserve = [] } = {}) {
  const limit = Number.isFinite(keep) && keep >= 1 ? Math.floor(keep) : MAX_SNAPSHOTS;
  const snapshots = await listBackupFuses(profileDir);
  const keepIds = new Set(snapshots.slice(0, limit).map((snapshot) => snapshot.id));
  for (const id of Array.isArray(preserve) ? preserve : []) keepIds.add(id);
  const removed = [];
  for (const snapshot of snapshots) {
    if (keepIds.has(snapshot.id)) continue;
    const dir = await resolveSnapshotDir(profileDir, snapshot.id);
    if (!dir) continue;
    try {
      await fs.rm(dir, { recursive: true, force: true });
      removed.push(snapshot.id);
    } catch { /* best-effort cleanup; never fail the main operation */ }
  }
  return removed;
}

/**
 * Resolve a snapshot id to its directory, refusing traversal outside the
 * profile. Returns null when the id is malformed or does not exist.
 */
export async function resolveSnapshotDir(profileDir, snapshotId) {
  if (typeof snapshotId !== "string" || !/^backup-souleval-[A-Za-z0-9._-]+$/.test(snapshotId)) return null;
  let root;
  try { root = await fs.realpath(path.resolve(profileDir)); } catch { return null; }
  let real;
  try { real = await fs.realpath(path.join(root, snapshotId)); } catch { return null; }
  const relative = path.relative(root, real);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || relative.includes(path.sep)) return null;
  if (!relative.startsWith(SNAPSHOT_PREFIX)) return null;
  try {
    if (!(await fs.stat(real)).isDirectory()) return null;
  } catch {
    return null;
  }
  return real;
}

/**
 * Roll back the five core files from a snapshot directory that lives inside
 * the profile's own backup-souleval-* directories.
 */
export async function rollbackBackupFuse(profileDir, snapDir) {
  const root = await fs.realpath(path.resolve(profileDir));
  const realSnap = await fs.realpath(path.resolve(snapDir));
  const relative = path.relative(root, realSnap);
  if (
    !relative ||
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    relative.includes(path.sep) ||
    !relative.startsWith(SNAPSHOT_PREFIX)
  ) {
    throw new Error("refusing to roll back from outside the profile snapshot directory");
  }

  const restored = [];
  const failed = [];
  for (const file of CORE_FILES) {
    const source = path.join(realSnap, file);
    try {
      await fs.access(source);
    } catch (error) {
      if (error?.code === "ENOENT") continue; // not part of this snapshot
      failed.push({ file, code: errorCode(error) });
      continue;
    }
    const temp = path.join(root, `.${file}.souleval-tmp-${randomUUID()}`);
    try {
      await fs.copyFile(source, temp);
      await fs.rename(temp, path.join(root, file));
      restored.push(file);
    } catch (error) {
      failed.push({ file, code: errorCode(error) });
      try { await fs.rm(temp, { force: true }); } catch { /* best effort */ }
    }
  }
  return {
    restored,
    failed,
    partial: failed.length > 0,
    rolledBackAt: new Date().toISOString()
  };
}

/* ------------------------------------------------------------------ */
/* HTTP runtime for the DSH web server                                  */
/* ------------------------------------------------------------------ */

export function resolveProfileResolution(config = {}) {
  if (typeof config?.profileDir === "string" && config.profileDir.trim()) {
    return { dir: path.resolve(config.profileDir.trim()), source: "config.profileDir" };
  }
  if (process.env.DSH_PROFILE_DIR) {
    return { dir: path.resolve(process.env.DSH_PROFILE_DIR), source: "env.DSH_PROFILE_DIR" };
  }
  const home = process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(os.homedir(), ".dsh");
  if (typeof config?.profile === "string" && config.profile) {
    return { dir: path.join(home, "profiles", config.profile), source: "config.profile" };
  }
  if (process.env.DSH_PROFILE) {
    return { dir: path.join(home, "profiles", process.env.DSH_PROFILE), source: "env.DSH_PROFILE" };
  }
  return { dir: path.join(home, "profiles", "desktop"), source: "fallback.desktop" };
}

export function resolveProfileDir(config = {}) {
  return resolveProfileResolution(config).dir;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

function sendText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(String(text), "utf8");
  res.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": body.length,
    ...extraHeaders
  });
  res.end(body);
}

function methodNotAllowed(res, allow) {
  sendJson(res, 405, { ok: false, error: "method-not-allowed" }, { allow });
}

function sameOrigin(req) {
  const fetchSite = req.headers?.["sec-fetch-site"];
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  const origin = req.headers?.origin;
  if (!origin) return true; // non-browser callers (tests, curl) carry no Origin
  if (origin === "null") return false;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let settled = false;
    const fail = (status, message) => {
      if (settled) return;
      settled = true;
      const error = new Error(message);
      error.status = status;
      reject(error);
    };
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        fail(413, "payload-too-large");
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        if (!isRecord(parsed)) {
          const error = new Error("invalid-json-body");
          error.status = 400;
          return reject(error);
        }
        resolve(parsed);
      } catch {
        const error = new Error("invalid-json-body");
        error.status = 400;
        reject(error);
      }
    });
    req.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

function publicSnapshot(created) {
  const failed = Array.isArray(created.failed) ? created.failed : [];
  return {
    id: created.id,
    createdAt: created.createdAt,
    label: created.label,
    copied: created.copied,
    fileCount: created.copied.length,
    failed,
    complete: failed.length === 0
  };
}

/**
 * Build the Node request handlers used by the webServer routes. Exported so
 * the routing logic can be exercised against a plain http server in tests.
 */
export function createSoulevalRuntime(config = {}) {
  const catalogSources = (Array.isArray(config.catalogSources) ? config.catalogSources : DEFAULT_SYNC_SOURCES).filter(isHttpUrl);
  const syncTimeoutMs = clampNumber(config.syncTimeoutMs, 250, 120000, DEFAULT_SYNC_TIMEOUT_MS);
  const getProfileResolution = () => resolveProfileResolution(config);
  const getProfileDir = () => getProfileResolution().dir;

  async function apiHandler(req, res) {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      let sub = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : url.pathname;
      if (!sub) sub = "/";
      if (sub.length > 1 && sub.endsWith("/")) sub = sub.slice(0, -1);
      const method = req.method || "GET";

      if (sub === "/catalog") {
        if (method !== "GET") return methodNotAllowed(res, "GET");
        const local = await loadLocalCatalog();
        return sendJson(res, 200, { ok: true, ...local });
      }

      if (sub === "/rules/evaluate") {
        if (method !== "POST") return methodNotAllowed(res, "POST");
        if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "cross-origin-forbidden" });
        let body;
        try { body = await readJsonBody(req); } catch (error) {
          return sendJson(res, error.status || 400, { ok: false, error: error.message || "invalid-json-body" });
        }
        if (!Array.isArray(body.bundles)) return sendJson(res, 400, { ok: false, error: "missing-bundles" });
        const bundles = body.bundles
          .filter((name) => typeof name === "string" && name.length <= 200)
          .slice(0, 500);
        const ruleLibrary = await readJsonFile(RULES_FILE);
        const evaluated = evaluateRules(ruleLibrary, bundles);
        return sendJson(res, 200, { ok: true, ...evaluated });
      }

      if (sub === "/sync") {
        if (method !== "GET") return methodNotAllowed(res, "GET");
        const wanted = url.searchParams.get("source");
        let sources = catalogSources.length > 0 ? catalogSources : DEFAULT_SYNC_SOURCES;
        if (wanted) {
          if (!sources.includes(wanted)) return sendJson(res, 400, { ok: false, error: "unknown-source" });
          sources = [wanted];
        }
        const local = await loadLocalCatalog().catch(() => ({ count: 0, plugins: [] }));
        const result = await syncCatalog(sources, syncTimeoutMs);
        const remoteCount = result.ok ? countCatalogPlugins(result.data) : null;
        return sendJson(res, 200, {
          ok: true,
          remoteOk: result.ok,
          fallback: !result.ok,
          source: result.source,
          syncedAt: result.syncedAt,
          count: result.ok ? remoteCount : local.count,
          localCount: local.count,
          remoteCount,
          timeoutMs: syncTimeoutMs
        });
      }

      if (sub === "/scan") {
        if (method !== "GET") return methodNotAllowed(res, "GET");
        const resolution = getProfileResolution();
        const profileDir = resolution.dir;
        if (!(await isDirectory(profileDir))) return sendJson(res, 503, { ok: false, error: "profile-not-found" });
        const scan = await scanProfile(profileDir);
        return sendJson(res, 200, { ok: true, ...scan, profileSource: resolution.source });
      }

      if (sub === "/fuse/backup") {
        if (method !== "POST") return methodNotAllowed(res, "POST");
        if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "cross-origin-forbidden" });
        const profileDir = getProfileDir();
        if (!(await isDirectory(profileDir))) return sendJson(res, 503, { ok: false, error: "profile-not-found" });
        let body;
        try { body = await readJsonBody(req); } catch (error) {
          return sendJson(res, error.status || 400, { ok: false, error: error.message || "invalid-json-body" });
        }
        const label = typeof body.label === "string" ? body.label : "manual";
        const created = await createBackupFuse(profileDir, label);
        const pruned = await pruneBackupFuses(profileDir, { keep: MAX_SNAPSHOTS });
        return sendJson(res, 200, {
          ok: true,
          snapshot: publicSnapshot(created),
          snapshots: await listBackupFuses(profileDir),
          pruned
        });
      }

      if (sub === "/fuse/rollback") {
        if (method !== "POST") return methodNotAllowed(res, "POST");
        if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: "cross-origin-forbidden" });
        const profileDir = getProfileDir();
        if (!(await isDirectory(profileDir))) return sendJson(res, 503, { ok: false, error: "profile-not-found" });
        let body;
        try { body = await readJsonBody(req); } catch (error) {
          return sendJson(res, error.status || 400, { ok: false, error: error.message || "invalid-json-body" });
        }
        const id = typeof body.snapshot === "string" ? body.snapshot : typeof body.id === "string" ? body.id : "";
        const snapshotDir = await resolveSnapshotDir(profileDir, id);
        if (!snapshotDir) return sendJson(res, 404, { ok: false, error: "snapshot-not-found" });
        const validation = await validateBackupFuse(snapshotDir);
        if (!validation.ok) {
          return sendJson(res, 409, {
            ok: false,
            error: "snapshot-invalid",
            problems: validation.problems
          });
        }
        const safety = await createBackupFuse(profileDir, "pre-rollback");
        const result = await rollbackBackupFuse(profileDir, snapshotDir);
        const pruned = await pruneBackupFuses(profileDir, {
          keep: MAX_SNAPSHOTS,
          preserve: [id, safety.id]
        });
        if (result.failed.length > 0) {
          return sendJson(res, 500, {
            ok: false,
            error: "rollback-partial",
            restored: result.restored,
            failed: result.failed,
            rolledBackAt: result.rolledBackAt,
            safetySnapshot: publicSnapshot(safety),
            snapshots: await listBackupFuses(profileDir),
            pruned
          });
        }
        return sendJson(res, 200, {
          ok: true,
          restored: result.restored,
          failed: [],
          rolledBackAt: result.rolledBackAt,
          safetySnapshot: publicSnapshot(safety),
          snapshots: await listBackupFuses(profileDir),
          pruned
        });
      }

      return sendJson(res, 404, { ok: false, error: "not-found" });
    } catch (error) {
      console.warn(`[dsh-souleval] api error: ${errorCode(error)}`);
      if (!res.headersSent) {
        try { sendJson(res, 500, { ok: false, error: "internal-error" }); } catch { /* already gone */ }
      } else {
        try { res.end(); } catch { /* already gone */ }
      }
    }
  }

  async function pageHandler(req, res) {
    try {
      const method = req.method || "GET";
      if (method !== "GET" && method !== "HEAD") {
        return sendText(res, 405, "Method Not Allowed", { allow: "GET, HEAD" });
      }
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname;
      if (pathname !== PAGE_PREFIX && pathname !== `${PAGE_PREFIX}/` && pathname !== `${PAGE_PREFIX}/index.html`) {
        return sendText(res, 404, "Not Found");
      }
      const html = await fs.readFile(CLIENT_FILE);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": PAGE_CSP,
        "content-length": html.length
      });
      res.end(method === "HEAD" ? undefined : html);
    } catch (error) {
      console.warn(`[dsh-souleval] page error: ${errorCode(error)}`);
      if (!res.headersSent) sendText(res, 500, "Internal Server Error");
      else try { res.end(); } catch { /* already gone */ }
    }
  }

  return {
    apiHandler,
    pageHandler,
    options: { catalogSources, syncTimeoutMs }
  };
}

/* ------------------------------------------------------------------ */
/* Cordis plugin entry                                                  */
/* ------------------------------------------------------------------ */

export const name = "dsh-souleval";
export const inject = ["webServer"];

export function apply(ctx, config = {}) {
  const runtime = createSoulevalRuntime(config);
  ctx.effect(() => {
    const disposeApi = ctx.webServer.register({
      kind: "prefix",
      path: API_PREFIX,
      handler: (req, res) => runtime.apiHandler(req, res)
    });
    const disposePage = ctx.webServer.register({
      kind: "prefix",
      path: PAGE_PREFIX,
      handler: (req, res) => runtime.pageHandler(req, res)
    });
    return () => {
      disposeApi();
      disposePage();
    };
  }, "dsh-souleval: routes");
}
