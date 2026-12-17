/** Client-safe types of the media module. */
export interface MediaDTO {
  id: string;
  ownerUserId: string;
  originalName: string;
  mime: string;
  size: number;
  width: number;
  height: number;
  alt: string;
  caption: string;
  title: string;
  credit: string;
  tags: string[];
  createdAt: string;
}

export interface MediaListItem extends MediaDTO {
  /** Number of posts (working or live copy) using the image. */
  usageCount: number;
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
