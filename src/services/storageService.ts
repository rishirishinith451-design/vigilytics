import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, FIREBASE_STORAGE_BUCKET, storage } from '../firebase';

export interface UploadedAttachmentResult {
  uploaded: boolean;
  storagePath?: string;
  downloadUrl?: string;
  reason?: string;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function sanitizeFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'document'
  );
}

/**
 * Attempts a real authenticated upload to Firebase Storage under /users/{uid}/uploads/{fileId}.
 * Never fakes success: if Firebase Storage is not activated in Console or rules block access,
 * returns { uploaded: false, reason } cleanly so inline AI analysis can still proceed.
 */
export async function uploadClinicalAttachment(file: File): Promise<UploadedAttachmentResult> {
  const user = auth.currentUser;
  if (!user || !FIREBASE_STORAGE_BUCKET) {
    return { uploaded: false, reason: 'User not authenticated or Storage bucket unavailable.' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { uploaded: false, reason: 'File exceeds the 10 MB Firebase Storage limit.' };
  }

  const safeName = `${Date.now().toString(36)}_${sanitizeFilename(file.name)}`;
  const storagePath = `users/${user.uid}/uploads/${safeName}`;
  const storageRef = ref(storage, storagePath);

  try {
    const snapshot = await uploadBytes(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    const downloadUrl = await getDownloadURL(snapshot.ref);
    return {
      uploaded: true,
      storagePath,
      downloadUrl,
    };
  } catch (err: any) {
    const code = String(err?.code || '');
    return {
      uploaded: false,
      reason:
        code === 'storage/unauthorized'
          ? 'Firebase Storage rules have not been deployed or permission was denied.'
          : err?.message || 'Firebase Storage upload unavailable.',
    };
  }
}
