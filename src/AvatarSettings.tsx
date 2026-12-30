import { useState } from "react";
import { request } from "./api";

// Friendly picks for a profile picture (M4-7).
const avatarEmoji = [
  "🦊",
  "🐼",
  "🐯",
  "🐨",
  "🦁",
  "🐸",
  "🐙",
  "🦄",
  "🐢",
  "🐝",
  "🦖",
  "🐬",
  "🌻",
  "🚀",
  "⚽",
  "🎨",
];
export default function AvatarSettings({
  memberId,
  onSaved,
}: {
  memberId: string;
  onSaved: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(source: string, file?: File, emoji?: string) {
    setBusy(true);
    setError("");
    try {
      let image: string | undefined;
      if (file) {
        if (file.size > 5000000) throw Error("Choose a photo under 5 MB.");
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const scale = Math.max(256 / bitmap.width, 256 / bitmap.height);
        canvas
          .getContext("2d")!
          .drawImage(
            bitmap,
            (256 - bitmap.width * scale) / 2,
            (256 - bitmap.height * scale) / 2,
            bitmap.width * scale,
            bitmap.height * scale,
          );
        bitmap.close();
        image = canvas.toDataURL("image/webp", 0.85).split(",")[1];
      }
      await request("/members/" + memberId + "/avatar", "PUT", {
        source,
        image,
        emoji,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="avatar-panel">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="avatar-sources">
        <button disabled={busy} onClick={() => void save("initials")}>
          Initials
        </button>
        <button disabled={busy} onClick={() => void save("gravatar")}>
          Gravatar
        </button>
        <button disabled={busy} onClick={() => void save("illustration")}>
          Illustration
        </button>
        <label className="upload-button">
          Upload photo
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void save("upload", file);
            }}
          />
        </label>
      </div>
      <div className="avatar-emoji" role="group" aria-label="Pick an emoji">
        {avatarEmoji.map((e) => (
          <button
            type="button"
            key={e}
            disabled={busy}
            aria-label={"Use " + e + " as picture"}
            onClick={() => void save("emoji", undefined, e)}
          >
            {e}
          </button>
        ))}
      </div>
      <small className="fine">
        Gravatar is looked up by the server from an email hash. Photos are
        resized and their metadata removed. Emoji and initials use the
        member&apos;s colour.
      </small>
    </div>
  );
}
