#!/usr/bin/env node
/**
 * Audited, dry-run-first, reversible Apps Script deployment utility for HHXR.
 *
 * Usage:
 *   node scripts/apps-script/deploy-sheets.mjs --verify-only
 *   node scripts/apps-script/deploy-sheets.mjs --dry-run [--state UP]
 *   node scripts/apps-script/deploy-sheets.mjs --apply [--state UP]
 *   node scripts/apps-script/deploy-sheets.mjs --rollback <backup-file-path> [--apply]
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z\-_]{35}/,
  /-----BEGIN (?:RSA )?PRIVATE KEY-----/,
  /ya29\.[0-9A-Za-z\-_]{20,}/,
  /["'](?:client_secret|refresh_token|private_key)["']\s*:\s*["'][^"']+["']/i,
  /\b[0-9a-f]{64}\b/i,
];

export function sha256(str) {
  return `sha256:${createHash("sha256").update(str, "utf8").digest("hex")}`;
}

export function canonicalizeFiles(files) {
  const sorted = [...files]
    .map((f) => ({ name: f.name, type: f.type, source: f.source }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return JSON.stringify(sorted);
}

export function scanForSecrets(files) {
  const hits = [];
  for (const f of files) {
    for (const pat of SECRET_PATTERNS) {
      if (pat.test(f.source)) {
        hits.push({ file: f.name, pattern: String(pat) });
      }
    }
  }
  return hits;
}

export function loadTemplateFiles(sourceDir) {
  const entries = readdirSync(sourceDir, { withFileTypes: true });
  const files = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    const fullPath = path.join(sourceDir, ent.name);
    const source = readFileSync(fullPath, "utf8");
    if (ent.name === "appsscript.json") {
      files.push({ name: "appsscript", type: "JSON", source });
    } else if (ent.name.endsWith(".gs") || ent.name.endsWith(".js")) {
      files.push({
        name: ent.name.replace(/\.(gs|js)$/, ""),
        type: "SERVER_JS",
        source,
      });
    }
  }
  return files;
}

export function validateTargetManifest({ config, target, files }) {
  const errors = [];
  const manifestFile = files.find((f) => f.name === "appsscript" && f.type === "JSON");
  if (!manifestFile) {
    errors.push(`${target.id}: missing appsscript.json`);
    return errors;
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestFile.source);
  } catch {
    errors.push(`${target.id}: appsscript.json is invalid JSON`);
    return errors;
  }

  if (manifest.runtimeVersion !== "V8") {
    errors.push(`${target.id}: runtimeVersion must be "V8" (got ${manifest.runtimeVersion})`);
  }

  const scopes = Array.isArray(manifest.oauthScopes) ? manifest.oauthScopes : [];
  const allowed = new Set(config.allowedScopesByTemplate?.[target.template] || []);
  const forbiddenPatterns = (config.forbiddenScopePatterns || []).map(
    (p) => new RegExp(p)
  );

  for (const scope of scopes) {
    if (forbiddenPatterns.some((re) => re.test(scope))) {
      errors.push(`${target.id}: forbidden OAuth scope detected: ${scope}`);
    } else if (!allowed.has(scope)) {
      errors.push(`${target.id}: unapproved OAuth scope for template "${target.template}": ${scope}`);
    }
  }

  const secretHits = scanForSecrets(files);
  for (const hit of secretHits) {
    errors.push(`${target.id}: potential secret detected in ${hit.file}`);
  }

  return errors;
}

export function parseArgs(argv) {
  const opts = {
    verifyOnly: false,
    apply: false,
    dryRun: true,
    state: null,
    rollbackPath: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--verify-only") opts.verifyOnly = true;
    else if (a === "--apply") {
      opts.apply = true;
      opts.dryRun = false;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
      opts.apply = false;
    } else if (a === "--state" && argv[i + 1]) {
      opts.state = argv[++i].trim().toUpperCase();
    } else if (a === "--rollback" && argv[i + 1]) {
      opts.rollbackPath = argv[++i].trim();
    }
  }
  return opts;
}

export async function runDeployCli(argv, deps = {}) {
  const cwd = deps.cwd || process.cwd();
  const env = deps.env || process.env;
  const fetchFn = deps.fetchFn || fetch;
  const logger = deps.logger || console;
  const opts = parseArgs(argv);

  const configPath = path.join(cwd, "config", "apps-script-targets.json");
  if (!existsSync(configPath)) {
    throw new Error(`Missing target manifest: ${configPath}`);
  }

  const config = JSON.parse(readFileSync(configPath, "utf8"));
  if (config.schemaVersion !== 1 || !Array.isArray(config.targets)) {
    throw new Error("Invalid apps-script-targets.json schema.");
  }

  // Handle rollback mode
  if (opts.rollbackPath) {
    const absBackup = path.isAbsolute(opts.rollbackPath)
      ? opts.rollbackPath
      : path.join(cwd, opts.rollbackPath);
    if (!existsSync(absBackup)) {
      throw new Error(`Backup file not found: ${absBackup}`);
    }
    const backup = JSON.parse(readFileSync(absBackup, "utf8"));
    const restoreHash = sha256(canonicalizeFiles(backup.files || []));
    if (!opts.apply) {
      logger.log(
        JSON.stringify({
          mode: "rollback-dry-run",
          targetId: backup.targetId,
          restoreContentSha256: restoreHash,
          fileCount: (backup.files || []).length,
        })
      );
      return { exitCode: 0, mode: "rollback-dry-run", restoreHash };
    }

    const token = env.APPS_SCRIPT_ACCESS_TOKEN;
    if (!token) {
      throw new Error("APPS_SCRIPT_ACCESS_TOKEN is required for --rollback --apply.");
    }
    const res = await fetchFn(
      `https://script.googleapis.com/v1/projects/${encodeURIComponent(backup.scriptId)}/content`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ files: backup.files }),
      }
    );
    if (!res.ok) {
      throw new Error(`Rollback failed HTTP ${res.status}`);
    }
    return { exitCode: 0, mode: "rollback-apply", restoreHash };
  }

  const selectedTargets = opts.state
    ? config.targets.filter((t) => t.state.toUpperCase() === opts.state)
    : config.targets;

  if (selectedTargets.length === 0) {
    throw new Error(`No targets matched state="${opts.state}".`);
  }

  const allErrors = [];
  const prepared = [];

  for (const target of selectedTargets) {
    const srcAbs = path.join(cwd, target.sourceDir);
    if (!existsSync(srcAbs)) {
      allErrors.push(`${target.id}: sourceDir missing (${target.sourceDir})`);
      continue;
    }
    const files = loadTemplateFiles(srcAbs);
    const errs = validateTargetManifest({ config, target, files });
    allErrors.push(...errs);
    prepared.push({
      target,
      files,
      newHash: sha256(canonicalizeFiles(files)),
    });
  }

  if (allErrors.length > 0) {
    logger.error("Apps Script validation failed:");
    for (const e of allErrors) logger.error(`  - ${e}`);
    return { exitCode: 1, errors: allErrors };
  }

  if (opts.verifyOnly) {
    logger.log(
      JSON.stringify(
        {
          mode: "verify-only",
          targetsChecked: prepared.length,
          status: "OK",
          targets: prepared.map((p) => ({
            id: p.target.id,
            state: p.target.state,
            template: p.target.template,
            contentSha256: p.newHash,
          })),
        },
        null,
        2
      )
    );
    return { exitCode: 0, mode: "verify-only", count: prepared.length };
  }

  const runId = `deploy_${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`;
  const backupDir = path.join(cwd, ".apps-script-backups", runId);
  const auditPath = path.join(cwd, ".apps-script-backups", "audit-log.jsonl");
  const token = env.APPS_SCRIPT_ACCESS_TOKEN || "";

  const results = [];
  for (const item of prepared) {
    const scriptId = env[item.target.scriptIdEnv] || "";
    if (!scriptId || !token) {
      results.push({
        targetId: item.target.id,
        state: item.target.state,
        status: opts.dryRun ? "DRY_RUN_SKIPPED_NO_CREDS" : "FAILED_MISSING_ENV",
        newContentSha256: item.newHash,
        missingEnv: [
          !scriptId ? item.target.scriptIdEnv : null,
          !token ? "APPS_SCRIPT_ACCESS_TOKEN" : null,
        ].filter(Boolean),
      });
      continue;
    }

    const getRes = await fetchFn(
      `https://script.googleapis.com/v1/projects/${encodeURIComponent(scriptId)}/content`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!getRes.ok) {
      throw new Error(`Failed reading ${item.target.id}: HTTP ${getRes.status}`);
    }
    const liveData = await getRes.json();
    const liveFiles = Array.isArray(liveData.files) ? liveData.files : [];
    const prevHash = sha256(canonicalizeFiles(liveFiles));

    if (prevHash === item.newHash) {
      results.push({
        targetId: item.target.id,
        status: "UNCHANGED",
        previousContentSha256: prevHash,
        newContentSha256: item.newHash,
      });
      continue;
    }

    if (opts.dryRun) {
      results.push({
        targetId: item.target.id,
        status: "WOULD_UPDATE",
        previousContentSha256: prevHash,
        newContentSha256: item.newHash,
      });
      continue;
    }

    // Apply: snapshot backup first, update content, create immutable version, append audit log
    if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(backupDir, `${item.target.id}.json`);
    writeFileSync(
      backupFile,
      JSON.stringify({ runId, targetId: item.target.id, scriptId, files: liveFiles }, null, 2),
      "utf8"
    );

    const putRes = await fetchFn(
      `https://script.googleapis.com/v1/projects/${encodeURIComponent(scriptId)}/content`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ files: item.files }),
      }
    );
    if (!putRes.ok) {
      throw new Error(`Failed updating ${item.target.id}: HTTP ${putRes.status}`);
    }

    const verRes = await fetchFn(
      `https://script.googleapis.com/v1/projects/${encodeURIComponent(scriptId)}/versions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ description: `HHXR ${runId}` }),
      }
    );
    const verData = verRes.ok ? await verRes.json() : {};

    const auditEntry = {
      runId,
      mode: "apply",
      targetId: item.target.id,
      scriptIdHash: sha256(scriptId),
      previousContentSha256: prevHash,
      newContentSha256: item.newHash,
      versionCreated: verData.versionNumber || null,
      backupFile: path.relative(cwd, backupFile),
      status: "UPDATED",
      timestampIso: new Date().toISOString(),
    };
    appendFileSync(auditPath, `${JSON.stringify(auditEntry)}\n`, "utf8");
    results.push(auditEntry);
  }

  logger.log(JSON.stringify({ mode: opts.dryRun ? "dry-run" : "apply", runId, results }, null, 2));
  const hasApplyFailure = !opts.dryRun && results.some((r) => r.status === "FAILED_MISSING_ENV");
  return { exitCode: hasApplyFailure ? 1 : 0, mode: opts.dryRun ? "dry-run" : "apply", results };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  runDeployCli(process.argv.slice(2))
    .then((res) => process.exit(res.exitCode))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
