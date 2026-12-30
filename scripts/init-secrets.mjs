import { randomBytes } from "node:crypto";
import {
  mkdir,
  chmod,
  chown,
  lstat,
  readFile,
  writeFile,
  link,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const names = {
  POSTGRES_PASSWORD: "postgres_password",
  TOKEN_ENCRYPTION_KEY: "calendar_token_key",
};
function validate(name, value) {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length > 4096 ||
    /[\r\n\0]/.test(value)
  )
    throw new Error(`Invalid ${name}; restore a valid deployment secret.`);
  if (
    name === "TOKEN_ENCRYPTION_KEY" &&
    Buffer.from(value, "base64").length !== 32
  )
    throw new Error("TOKEN_ENCRYPTION_KEY must encode exactly 32 bytes.");
  return value;
}
export async function readSecrets(directory) {
  const result = {};
  for (const [name, file] of Object.entries(names)) {
    const path = join(directory, file),
      stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error(`Unsafe secret file: ${file}`);
    result[name] = validate(
      name,
      (await readFile(path, "utf8")).replace(/\n$/, ""),
    );
  }
  return result;
}
export async function initializeSecrets(
  directory,
  env = {},
  ownership = { uid: process.getuid?.(), gid: process.getgid?.() },
) {
  await mkdir(directory, { recursive: true, mode: 0o750 });
  const directoryStat = await lstat(directory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink())
    throw new Error("Unsafe secrets directory");
  if (ownership.uid !== undefined)
    await chown(directory, ownership.uid, ownership.gid);
  await chmod(directory, 0o750);
  // Validate supplied configuration before creating any file.
  for (const name of Object.keys(names))
    if (env[name]) validate(name, env[name]);
  for (const [name, file] of Object.entries(names)) {
    const path = join(directory, file);
    let exists = false;
    try {
      await lstat(path);
      exists = true;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (!exists) {
      const value =
        env[name] ||
        randomBytes(32).toString(
          name === "POSTGRES_PASSWORD" ? "base64url" : "base64",
        );
      const temporary = path + ".tmp-" + randomBytes(8).toString("hex");
      try {
        await writeFile(temporary, value + "\n", { flag: "wx", mode: 0o440 });
        if (ownership.uid !== undefined)
          await chown(temporary, ownership.uid, ownership.gid);
        try {
          await link(temporary, path);
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
        }
      } finally {
        await unlink(temporary).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
      }
    }
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error(`Unsafe secret file: ${file}`);
    const saved = validate(
      name,
      (await readFile(path, "utf8")).replace(/\n$/, ""),
    );
    if (env[name] && env[name] !== saved)
      throw new Error(
        `${name} differs from the persisted secret; automatic rotation is disabled. Restore matching configuration.`,
      );
    if (ownership.uid !== undefined)
      await chown(path, ownership.uid, ownership.gid);
    await chmod(path, 0o440);
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const directory = process.env.HCC_SECRETS_DIR || "/run/household-secrets";
  try {
    const mode = process.argv[2];
    if (mode === "--export") {
      console.log(
        JSON.stringify({ format: 1, ...(await readSecrets(directory)) }),
      );
    } else {
      let values = process.env;
      if (mode === "--import") {
        let input = "";
        for await (const chunk of process.stdin) {
          input += chunk;
          if (input.length > 16384) throw Error("Secret archive is too large");
        }
        const archive = JSON.parse(input);
        if (
          archive.format !== 1 ||
          Object.keys(names).some((name) => !archive[name])
        )
          throw Error("Invalid secret archive");
        values = Object.fromEntries(
          Object.keys(names).map((name) => [
            name,
            validate(name, archive[name]),
          ]),
        );
      } else if (mode) throw Error("Unknown secret initializer option");
      await initializeSecrets(directory, values, { uid: 0, gid: 1000 });
      console.log(
        mode === "--import"
          ? "Deployment secrets imported; values are not logged."
          : "Deployment secrets ready; existing values preserved.",
      );
    }
  } catch (error) {
    console.error(modeSafeError(error));
    process.exitCode = 1;
  }
}
function modeSafeError(error) {
  // Parser/system errors may include input; only report our bounded validation text.
  return error instanceof SyntaxError
    ? "Invalid secret archive JSON."
    : /^(Invalid |Unsafe |TOKEN_ENCRYPTION_KEY must|POSTGRES_PASSWORD differs|TOKEN_ENCRYPTION_KEY differs|Secret archive|Unknown secret)/.test(
          error.message,
        )
      ? error.message
      : "Deployment secrets could not be read or initialized. Check volume permissions and configuration.";
}
