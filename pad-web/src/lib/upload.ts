/**
 * A coin's picture, from a file on the visitor's device: cut square from its middle, made small,
 * then sent to this site's own upload address, which answers with where it now lives.
 */
const SIDE = 512;
export const PICTURE_TYPES = "image/png,image/jpeg,image/webp";

async function square(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const cut = Math.min(bitmap.width, bitmap.height), side = Math.min(SIDE, cut);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot prepare the picture.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - cut) / 2, (bitmap.height - cut) / 2, cut, cut, 0, 0, side, side);
  bitmap.close?.();
  const as = (type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  // WebP where the browser can write it, JPEG where it cannot
  const webp = await as("image/webp", 0.88);
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await as("image/jpeg", 0.9);
  if (jpeg) return jpeg;
  throw new Error("This browser cannot prepare the picture.");
}

/** Sends a picture and returns the address it was saved at. Throws with a sentence a person can read. */
export async function uploadPicture(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPEG or WebP picture.");
  if (file.size > 12 * 1024 * 1024) throw new Error("That file is too large. Choose one under 12 MB.");
  let small: Blob;
  try { small = await square(file); } catch { throw new Error("That file could not be read as a picture."); }
  let res: Response;
  try { res = await fetch("/api/upload", { method: "POST", headers: { "content-type": small.type }, body: small }); } catch { throw new Error("The picture could not be sent. Check your connection."); }
  const answer = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
  if (!res.ok || !answer?.url) throw new Error(answer?.error ?? "The picture could not be saved. Try again.");
  return answer.url;
}
