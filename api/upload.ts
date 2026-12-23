import { storage, auth } from '../firebaseConfig';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { AppError } from '../utils/errorHandler';

export async function uploadProfilePictureApi(uri: string): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('User must be logged in to upload a profile picture.', 'UNAUTHORIZED', 401);
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    const storageRef = ref(storage, `profile_pics/${currentUser.uid}_${Date.now()}.jpg`);
    // Phones can hand over a blob with no type; storage.rules only accepts images.
    const contentType = blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
    await uploadBytes(storageRef, blob, { contentType });
    const downloadUrl = await getDownloadURL(storageRef);
    return downloadUrl;
  } catch (error: any) {
    console.error('Upload API Storage Error:', error);
    throw new AppError('Failed to upload profile picture to storage.', 'STORAGE_UPLOAD_ERROR', 500);
  }
}

/** Generic document upload for Settings → Form Fields "document" type fields. */
export async function uploadDocumentApi(uri: string, fileName: string): Promise<{ name: string; url: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('User must be logged in to upload documents', 'UNAUTHORIZED', 401);
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    const safeName = (fileName || 'document').replace(/[^\w.\-]+/g, '_');
    const storageRef = ref(storage, `profile_docs/${currentUser.uid}/${Date.now()}_${safeName}`);
    await uploadBytes(storageRef, blob);
    const downloadUrl = await getDownloadURL(storageRef);
    return { name: fileName || safeName, url: downloadUrl };
  } catch (error: any) {
    console.error('Document Upload Error:', error);
    throw new AppError('Failed to upload document to storage.', 'STORAGE_UPLOAD_ERROR', 500);
  }
}

const IMAGE_FOLDER_LIMIT = 10 * 1024 * 1024;

/** Uploads one homework attachment of any type and returns the link students open. */
export async function uploadHomeworkFileApi(
  uri: string,
  fileName: string,
  mimeType?: string
): Promise<{ name: string; url: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError('User must be logged in to upload files', 'UNAUTHORIZED', 401);
  }

  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    const name = (fileName || 'file').slice(-200);
    const safeName = name.replace(/[^\w.\-]+/g, '_');
    const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    // Phones can hand over a blob with no type, so fall back to what the picker said.
    const contentType = blob.type || mimeType || 'application/octet-stream';
    const folder =
      contentType.startsWith('image/') && blob.size < IMAGE_FOLDER_LIMIT ? 'homework_images' : 'homework_files';
    const storageRef = ref(storage, `${folder}/${currentUser.uid}/${unique}_${safeName}`);
    await uploadBytes(storageRef, blob, { contentType });
    return { name, url: await getDownloadURL(storageRef) };
  } catch (error: any) {
    console.error('Homework File Upload Error:', error);
    throw new AppError('Failed to upload homework file to storage.', 'STORAGE_UPLOAD_ERROR', 500);
  }
}
