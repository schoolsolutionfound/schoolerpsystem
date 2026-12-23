export interface Attachment {
  name: string;
  url: string;
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif']);

export function fileExtension(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export const isImageName = (name: string): boolean => IMAGE_EXTENSIONS.has(fileExtension(name));

/** Homework photos live in their own storage folder, so they count as images whatever they are called. */
export const isImageAttachment = (file: Attachment): boolean =>
  isImageName(file.name) || /homework_images(%2F|\/)/i.test(file.url);

/** MaterialCommunityIcons name for a file. */
export function fileIcon(name: string) {
  const ext = fileExtension(name);
  if (isImageName(name)) return 'file-image-outline' as const;
  if (ext === 'pdf') return 'file-pdf-box' as const;
  if (['doc', 'docx', 'odt', 'rtf', 'txt'].includes(ext)) return 'file-document-outline' as const;
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'file-table-outline' as const;
  if (['ppt', 'pptx', 'odp'].includes(ext)) return 'file-presentation-box' as const;
  if (['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext)) return 'file-video-outline' as const;
  if (['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(ext)) return 'file-music-outline' as const;
  return 'file-outline' as const;
}

export const attachmentCountLabel = (count: number): string => (count === 1 ? '1 attachment' : `${count} attachments`);
