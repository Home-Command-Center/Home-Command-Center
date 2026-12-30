import { readFile } from "node:fs/promises";
export async function loadRuntimeSecrets(env = process.env) {
  for (const name of ["PGPASSWORD", "TOKEN_ENCRYPTION_KEY"]) {
    if (env[name] || !env[name + "_FILE"]) continue;
    let value;
    try {
      value = (await readFile(env[name + "_FILE"], "utf8")).replace(/\n$/, "");
    } catch {
      throw new Error(
        `Cannot read ${name}_FILE; restore the deployment secrets volume.`,
      );
    }
    if (!value || /[\r\n\0]/.test(value))
      throw new Error(`Invalid ${name}_FILE contents.`);
    if (
      name === "TOKEN_ENCRYPTION_KEY" &&
      Buffer.from(value, "base64").length !== 32
    )
      throw new Error("TOKEN_ENCRYPTION_KEY_FILE must encode 32 bytes.");
    env[name] = value;
  }
}
