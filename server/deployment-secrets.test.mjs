import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  stat,
  readFile,
  writeFile,
  chmod,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeSecrets, readSecrets } from "../scripts/init-secrets.mjs";
import { loadRuntimeSecrets } from "./runtime-secrets.mjs";
async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), "hcc-secrets-unit-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
test("first boot creates strong private secrets and repeated initialization preserves both values", async (t) => {
  const directory = await fixture(t);
  await initializeSecrets(directory);
  const first = await readSecrets(directory);
  assert.equal(Buffer.from(first.POSTGRES_PASSWORD, "base64url").length, 32);
  assert.equal(Buffer.from(first.TOKEN_ENCRYPTION_KEY, "base64").length, 32);
  await Promise.all([
    initializeSecrets(directory),
    initializeSecrets(directory),
  ]);
  assert.deepEqual(await readSecrets(directory), first);
  assert.equal(
    (await stat(join(directory, "postgres_password"))).mode & 0o777,
    0o440,
  );
  assert.equal((await stat(directory)).mode & 0o777, 0o750);
});
test("existing explicit credentials are preserved and mismatch never silently rotates stored keys", async (t) => {
  const directory = await fixture(t),
    values = {
      POSTGRES_PASSWORD: "existing deployment password",
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    };
  await initializeSecrets(directory, values);
  assert.deepEqual(await readSecrets(directory), values);
  await assert.rejects(
    initializeSecrets(directory, {
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
    }),
    /differs from the persisted secret/,
  );
  assert.deepEqual(await readSecrets(directory), values);
});
test("corrupt, truncated or symlinked persisted secrets fail closed", async (t) => {
  const directory = await fixture(t);
  await initializeSecrets(directory);
  const key = join(directory, "calendar_token_key");
  await chmod(key, 0o600);
  await writeFile(key, "truncated");
  await assert.rejects(
    initializeSecrets(directory),
    /must encode exactly 32 bytes/,
  );
  assert.equal(await readFile(key, "utf8"), "truncated");
  await rm(key);
  await symlink(join(directory, "postgres_password"), key);
  await assert.rejects(initializeSecrets(directory), /Unsafe secret file/);
});
test("runtime file loading supports new containers and keeps explicitly configured existing deployments", async (t) => {
  const directory = await fixture(t);
  await initializeSecrets(directory);
  const values = await readSecrets(directory),
    env = {
      PGPASSWORD_FILE: join(directory, "postgres_password"),
      TOKEN_ENCRYPTION_KEY_FILE: join(directory, "calendar_token_key"),
    };
  await loadRuntimeSecrets(env);
  assert.equal(env.PGPASSWORD, values.POSTGRES_PASSWORD);
  assert.equal(env.TOKEN_ENCRYPTION_KEY, values.TOKEN_ENCRYPTION_KEY);
  const explicit = {
    PGPASSWORD: "legacy password",
    PGPASSWORD_FILE: "missing",
  };
  await loadRuntimeSecrets(explicit);
  assert.equal(explicit.PGPASSWORD, "legacy password");
  await assert.rejects(
    loadRuntimeSecrets({ PGPASSWORD_FILE: join(directory, "missing") }),
    /restore the deployment secrets volume/,
  );
  await writeFile(join(directory, "invalid_key"), "not-a-32-byte-key");
  await assert.rejects(
    loadRuntimeSecrets({
      TOKEN_ENCRYPTION_KEY_FILE: join(directory, "invalid_key"),
    }),
    /encode 32 bytes/,
  );
});
test("exported secrets restore exactly into a fresh volume without regenerating provider keys", async (t) => {
  const directory = await fixture(t),
    restored = await fixture(t);
  await initializeSecrets(directory);
  const archive = await readSecrets(directory);
  await initializeSecrets(restored, archive);
  assert.deepEqual(await readSecrets(restored), archive);
  await assert.rejects(
    initializeSecrets(restored, {
      POSTGRES_PASSWORD: "unexpected replacement",
    }),
    /automatic rotation is disabled/,
  );
});
