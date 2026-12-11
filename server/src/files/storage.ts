import { type Bucket, Storage } from "@google-cloud/storage";

let bucket: Bucket | null = null;

/** The private Cloud Storage bucket that holds uploaded files. */
function getBucket(): Bucket {
  const name = process.env.STORAGE_BUCKET;
  if (!name) {
    throw new Error("Add STORAGE_BUCKET to server/.env, then restart the backend.");
  }
  // Signs in with `gcloud auth application-default login`, or as the service on Cloud Run.
  bucket ??= new Storage().bucket(name);
  return bucket;
}

export async function saveObject(id: string, data: Buffer, type: string): Promise<void> {
  await getBucket().file(id).save(data, { contentType: type, resumable: false });
}

export async function readObject(id: string): Promise<Buffer> {
  const [data] = await getBucket().file(id).download();
  return data;
}

export async function deleteObject(id: string): Promise<void> {
  await getBucket().file(id).delete({ ignoreNotFound: true });
}
