#!/usr/bin/env node
// Blocks secrets and household data from being committed.
//
//   node scripts/check-secrets.mjs            scan staged files (pre-commit)
//   node scripts/check-secrets.mjs --all      scan every tracked file
//   node scripts/check-secrets.mjs FILE...    scan the given files
//
// A line that is a known false positive can end with: secret-scan:allow
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";

// Files that must never be committed, whatever they contain.
const BLOCKED_FILES = [
  [/(^|\/)\.env(\.(?!example$)[^/]+)?$/, "environment file (.env)"],
  [/(^|\/)backups\//, "backup directory"],
  [/^docs\/internal\//, "internal document"],
  [/\.(dump|sql\.gz|bak|backup)$/i, "database dump or backup"],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, "private key or certificate store"],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, "SSH private key"],
  [/home-vault-recovery[^/]*\.json$/i, "vault recovery key"],
  [/household-export[^/]*\.json$/i, "household data export"],
  [/(^|\/)secrets\.json$/, "generated secrets file"],
  [/\.(sqlite|sqlite3|db)$/i, "database file"],
];

// Content that looks like a real credential.
const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key ID"],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, "Google API key"],
  [/\bGOCSPX-[0-9A-Za-z_-]{20,}/, "Google OAuth client secret"],
  [/\bya29\.[0-9A-Za-z_-]{20,}/, "Google OAuth access token"],
  [/\b1\/\/0[0-9A-Za-z_-]{30,}/, "Google OAuth refresh token"],
  [/\bgh[pousr]_[0-9A-Za-z]{36,}\b/, "GitHub token"],
  [/\bgithub_pat_[0-9A-Za-z_]{40,}\b/, "GitHub fine-grained token"],
  [/\bxox[baprs]-[0-9A-Za-z-]{10,}/, "Slack token"],
  [/\bsk_live_[0-9A-Za-z]{20,}/, "Stripe live key"],
  [/\bsk-(ant-|proj-)?[0-9A-Za-z_-]{32,}/, "API secret key"],
  [
    /\beyJ[0-9A-Za-z_-]{10,}\.eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}/,
    "JSON Web Token",
  ],
  [/postgres(ql)?:\/\/[^:\s/]+:[^@\s]{6,}@/, "database URL with password"],
  [
    /\b(TOKEN_ENCRYPTION_KEY|[A-Z_]*CLIENT_SECRET|SETUP_TOKEN)\s*[=:]\s*["']?[0-9A-Za-z+/_=-]{20,}/,
    "app secret value",
  ],
];

const PLACEHOLDER =
  /replace-with|example|changeme|your[-_]|xxxx|<[^>]+>|\$\{|ci-test-password/i;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
}

function stagedContent(file) {
  return execFileSync("git", ["show", `:${file}`], {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
}

const args = process.argv.slice(2);
let files, read;
try {
  if (args.includes("--all")) {
    files = git(["ls-files", "-z"]);
    read = (f) => readFileSync(f, "utf8");
  } else if (args.length) {
    files = args;
    read = (f) => readFileSync(f, "utf8");
  } else {
    files = git([
      "diff",
      "--cached",
      "--name-only",
      "--diff-filter=ACMR",
      "-z",
    ]);
    read = stagedContent;
  }
} catch (e) {
  console.error("Secret check could not list files:", e.message);
  process.exit(2);
}

const findings = [];
for (const file of files) {
  const blocked = BLOCKED_FILES.find(([re]) => re.test(file));
  if (blocked) {
    findings.push(`${file}: ${blocked[1]} must not be committed`);
    continue;
  }
  if (!args.length || args.includes("--all")) {
    // Skip lockfiles and large or binary files.
    if (basename(file) === "pnpm-lock.yaml") continue;
  }
  let text;
  try {
    if (read !== stagedContent && statSync(file).size > 2 * 1024 * 1024)
      continue;
    text = read(file);
  } catch {
    continue;
  }
  if (text.includes("\0")) continue; // binary
  text.split("\n").forEach((line, i) => {
    if (line.includes("secret-scan:allow")) return;
    for (const [re, label] of PATTERNS) {
      const m = line.match(re);
      if (m && !PLACEHOLDER.test(m[0]))
        findings.push(`${file}:${i + 1}: possible ${label}`);
    }
  });
}

if (findings.length) {
  console.error("\n✖ Secret check failed:\n");
  for (const f of findings) console.error("  " + f);
  console.error(
    "\nRemove the secret (and rotate it if it was real), or unstage the file." +
      "\nFor a false positive, add `secret-scan:allow` to the end of that line.\n",
  );
  process.exit(1);
}
console.log(`✓ Secret check passed (${files.length} file(s)).`);
