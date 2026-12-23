import { useInterfaceSize } from "../host/ui";
import { useState } from "react";
import { Platform } from "react-native";

const ALLOWED_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
]);
const MAX_BYTES = 5 * 1024 * 1024;

// Decode locally as an image and keep only rasterized pixels, never the original file.
export function UploadWeb({
  color,
  onImage,
}: {
  color: string;
  onImage: (png: string) => void;
}) {
  const { base } = useInterfaceSize();
  const [message, setMessage] = useState("");
  if (Platform.OS !== "web") return null;

  async function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    if (file.size > MAX_BYTES || !ALLOWED_TYPES.has(file.type)) {
      setMessage("Choose a PNG, JPEG, WebP or SVG up to 5 MB.");
      return;
    }
    const doc = input.ownerDocument;
    const img = doc.createElement("img");
    const url = URL.createObjectURL(file);
    setMessage("Reading icon...");
    try {
      img.src = url;
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw Error();
      const canvas = doc.createElement("canvas");
      canvas.width = canvas.height = 48;
      const context = canvas.getContext("2d");
      if (!context) throw Error();
      const scale = 48 / Math.max(img.naturalWidth, img.naturalHeight);
      const width = img.naturalWidth * scale;
      const height = img.naturalHeight * scale;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        img,
        (48 - width) / 2,
        (48 - height) / 2,
        width,
        height,
      );
      const png = canvas.toDataURL("image/png");
      if (!png.startsWith("data:image/png;base64,")) throw Error();
      onImage(png);
      setMessage("");
    } catch {
      setMessage("Could not read this image. Try a PNG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div style={{ color, fontSize: base, padding: 5 }}>
      <label
        style={{
          display: "block",
          padding: 8,
          textAlign: "center",
          border: "1px solid currentColor",
          borderRadius: 999,
          cursor: "pointer",
        }}
      >
        Upload image
        <input
          type="file"
          aria-label="Upload image"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
          onChange={(event) => void read(event.currentTarget)}
        />
      </label>
      {message && (
        <div role="status" style={{ marginTop: 6 }}>
          {message}
        </div>
      )}
    </div>
  );
}
