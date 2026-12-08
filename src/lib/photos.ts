import { supabase, PHOTOS_BUCKET } from "../supabase";

export type Photo = { dataBase64: string; mimeType: string };

/** Read a File into a base64 photo (replaces the Muse SDK's fileToBase64). */
export function fileToBase64(file: File): Promise<Photo> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const comma = result.indexOf(",");
      resolve({ dataBase64: result.slice(comma + 1), mimeType: file.type || "image/jpeg" });
    };
    reader.onerror = () => reject(new Error("Could not read that photo."));
    reader.readAsDataURL(file);
  });
}

/**
 * Shrink a photo so it fits the free tier: at most 1600px on the long edge,
 * re-encoded as JPEG at 0.85 quality. Phone photos are often 3–5 MB each
 * and Supabase's free tier holds 1 GB of storage in total, so uploading
 * them raw would burn through it in a few hundred photos. Falls back to
 * the original file if anything goes wrong.
 */
export async function downscalePhoto(file: File): Promise<Photo> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1 && file.type === "image/jpeg") {
      bitmap.close();
      return fileToBase64(file);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) throw new Error("encode failed");
    return fileToBase64(new File([blob], "photo.jpg", { type: "image/jpeg" }));
  } catch {
    return fileToBase64(file);
  }
}

function base64ToBlob(photo: Photo): Blob {
  const binary = atob(photo.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: photo.mimeType });
}

function randomSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Upload a photo to the `photos` bucket and return its storage path.
 * `prefix` mirrors the prototype's blob prefixes: recipes, reviews,
 * posts, avatars, covers. The path (not a URL) is what the database
 * stores; public URLs are built from it with photoUrl().
 */
export async function uploadPhoto(
  photo: Photo | undefined,
  prefix: string,
): Promise<string | null> {
  if (!photo) return null;
  const ext = photo.mimeType.includes("png")
    ? "png"
    : photo.mimeType.includes("webp")
      ? "webp"
      : "jpg";
  const path = `${prefix}/${randomSuffix()}.${ext}`;
  const { error } = await supabase.storage
    .from(PHOTOS_BUCKET)
    .upload(path, base64ToBlob(photo), { contentType: photo.mimeType, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}
