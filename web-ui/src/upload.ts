import { type StoredFile, uploadFile } from "./api";

const MAX_SIDE = 1600;
const MAX_BYTES = 10 * 1024 * 1024; // The backend's limit.

export async function upload(file: File): Promise<StoredFile> {
  const data = file.type.startsWith("image/") ? await shrinkPhoto(file) : file;
  if (data.size > MAX_BYTES) throw new Error(`${file.name} is bigger than 10 MB.`);
  return uploadFile(file.name, data);
}

/**
 * Shrinks a photo so it uploads quickly. Redrawing it also drops hidden
 * details, such as where it was taken.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  const unreadable = new Error(`Couldn't open ${file.name}. Try a JPEG or PNG.`);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw unreadable;
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // JPEG has no transparency.
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(unreadable)), "image/jpeg", 0.88);
  });
}
