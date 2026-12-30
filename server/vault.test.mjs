import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createVault,
  unlockVault,
  saveVault,
  recoverVault,
} from "../src/vault-crypto.ts";
const altered = (value) => {
  const bytes = Buffer.from(value, "base64");
  bytes[0] ^= 1;
  return bytes.toString("base64");
};
test("vault encrypts, rejects wrong passwords, recovers without original password, and detects tampering", async () => {
  const made = await createVault("a separate vault password");
  const encrypted = await saveVault(
    made.envelope,
    made.key,
    "A private thought that must never reach the server.",
  );
  assert.equal(JSON.stringify(encrypted).includes("private thought"), false);
  assert.equal(
    (await unlockVault(encrypted, "a separate vault password")).text,
    "A private thought that must never reach the server.",
  );
  await assert.rejects(() => unlockVault(encrypted, "an incorrect password"));
  const recovered = await recoverVault(
    encrypted,
    made.recoveryKey,
    "a new separate password",
  );
  assert.equal(
    recovered.text,
    "A private thought that must never reach the server.",
  );
  assert.equal(
    (await unlockVault(recovered.envelope, "a new separate password")).text,
    recovered.text,
  );
  await assert.rejects(() =>
    unlockVault(recovered.envelope, "a separate vault password"),
  );
  const tampered = structuredClone(encrypted);
  tampered.content.ciphertext = altered(tampered.content.ciphertext);
  await assert.rejects(() =>
    unlockVault(tampered, "a separate vault password"),
  );
});
test("large vaults encrypt without overflowing the encoder stack", async () => {
  const made = await createVault("another vault password");
  const content = "x".repeat(100000);
  const saved = await saveVault(made.envelope, made.key, content);
  assert.equal(
    (await unlockVault(saved, "another vault password")).text,
    content,
  );
});
test("vault keys are non-extractable and each content save uses a fresh IV", async () => {
  const made = await createVault("a synthetic vault password"),
    first = await saveVault(made.envelope, made.key, "Synthetic private text"),
    second = await saveVault(first, made.key, "Synthetic private text");
  assert.equal(made.key.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey("raw", made.key));
  assert.equal(Buffer.from(made.recoveryKey, "base64").length, 32);
  assert.notEqual(first.content.iv, second.content.iv);
  assert.notEqual(first.content.ciphertext, second.content.ciphertext);
  assert.deepEqual(second.passwordWrap, made.envelope.passwordWrap);
  assert.equal(
    JSON.stringify(second).includes("Synthetic private text"),
    false,
  );
  assert.equal(JSON.stringify(second).includes(made.recoveryKey), false);
});
test("tampering with IVs or wrapped keys fails authenticated decryption", async () => {
  const made = await createVault("a synthetic tamper password");
  for (const field of ["passwordWrap", "content"])
    for (const part of ["iv", "ciphertext"]) {
      const changed = structuredClone(made.envelope);
      changed[field][part] = altered(changed[field][part]);
      await assert.rejects(() =>
        unlockVault(changed, "a synthetic tamper password"),
      );
    }
  const changed = structuredClone(made.envelope);
  changed.recoveryWrap.ciphertext = altered(changed.recoveryWrap.ciphertext);
  await assert.rejects(() =>
    recoverVault(changed, made.recoveryKey, "a synthetic replacement password"),
  );
  await assert.rejects(() =>
    recoverVault(
      made.envelope,
      altered(made.recoveryKey),
      "a synthetic replacement password",
    ),
  );
});
test("creation and recovery enforce password policy; recovery preserves content and its existing recovery key", async () => {
  await assert.rejects(() => createVault("short"), /at least 12/);
  const made = await createVault("a synthetic original password"),
    saved = await saveVault(made.envelope, made.key, "Synthetic recovery text");
  await assert.rejects(
    () => recoverVault(saved, made.recoveryKey, "short"),
    /at least 12/,
  );
  const recovered = await recoverVault(
    saved,
    made.recoveryKey,
    "a synthetic replacement password",
  );
  assert.equal(recovered.text, "Synthetic recovery text");
  assert.notEqual(recovered.envelope.salt, saved.salt);
  assert.deepEqual(recovered.envelope.content, saved.content);
  assert.deepEqual(recovered.envelope.recoveryWrap, saved.recoveryWrap);
  const again = await recoverVault(
    recovered.envelope,
    made.recoveryKey,
    "another synthetic password",
  );
  assert.equal(again.text, "Synthetic recovery text");
});
