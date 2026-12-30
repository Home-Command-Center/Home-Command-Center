export type Cipher = { iv: string; ciphertext: string };
export type Envelope = {
  format: 1;
  iterations: 600000;
  salt: string;
  passwordWrap: Cipher;
  recoveryWrap: Cipher;
  content: Cipher;
};
const encode = (bytes: Uint8Array<ArrayBuffer>) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const decode = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const random = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));
const aad = new TextEncoder().encode("home-command-center:vault:v1");
function available() {
  if (!globalThis.crypto?.subtle)
    throw new Error(
      "The private vault needs HTTPS (or localhost). Use a trusted HTTPS connection on phones and remote devices.",
    );
}
async function keyFromPassword(password: string, salt: string) {
  available();
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: decode(salt), iterations: 600000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function importKey(bytes: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}
async function encrypt(
  key: CryptoKey,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Cipher> {
  const iv = random(12);
  return {
    iv: encode(iv),
    ciphertext: encode(
      new Uint8Array(
        await crypto.subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: aad },
          key,
          bytes,
        ),
      ),
    ),
  };
}
async function decrypt(key: CryptoKey, cipher: Cipher) {
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(cipher.iv), additionalData: aad },
      key,
      decode(cipher.ciphertext),
    ),
  );
}
export async function createVault(password: string) {
  available();
  if (password.length < 12)
    throw new Error("Use a vault password of at least 12 characters.");
  const raw = random(32),
    recovery = random(32),
    salt = encode(random(16)),
    key = await importKey(raw);
  const envelope: Envelope = {
    format: 1,
    iterations: 600000,
    salt,
    passwordWrap: await encrypt(await keyFromPassword(password, salt), raw),
    recoveryWrap: await encrypt(await importKey(recovery), raw),
    content: await encrypt(key, new TextEncoder().encode("")),
  };
  return { envelope, key, recoveryKey: encode(recovery) };
}
export async function unlockVault(envelope: Envelope, password: string) {
  available();
  const raw = await decrypt(
    await keyFromPassword(password, envelope.salt),
    envelope.passwordWrap,
  );
  const key = await importKey(raw);
  return {
    key,
    text: new TextDecoder().decode(await decrypt(key, envelope.content)),
  };
}
export async function saveVault(
  envelope: Envelope,
  key: CryptoKey,
  text: string,
): Promise<Envelope> {
  return {
    ...envelope,
    content: await encrypt(key, new TextEncoder().encode(text)),
  };
}
export async function recoverVault(
  envelope: Envelope,
  recoveryKey: string,
  password: string,
) {
  available();
  if (password.length < 12)
    throw new Error("Use a new password of at least 12 characters.");
  const raw = await decrypt(
      await importKey(decode(recoveryKey.trim())),
      envelope.recoveryWrap,
    ),
    salt = encode(random(16));
  const next: Envelope = {
    ...envelope,
    salt,
    passwordWrap: await encrypt(await keyFromPassword(password, salt), raw),
  };
  const key = await importKey(raw);
  return {
    envelope: next,
    key,
    text: new TextDecoder().decode(await decrypt(key, next.content)),
  };
}
