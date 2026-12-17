/**
 * Public URLs of library images. Isomorphic (no server imports). Variants are generated at
 * these widths at upload (smaller than the original only); the media route serves the
 * nearest available one, so a URL for any listed width always resolves.
 */
export const MEDIA_WIDTHS = [480, 960, 1920] as const;

export const MAX_VARIANT_WIDTH = 1920;

export const mediaUrl = (mediaId: string, width: number = 960) => `/media/${mediaId}/${width}`;

export const mediaSrcSet = (mediaId: string) => MEDIA_WIDTHS.map((w) => `${mediaUrl(mediaId, w)} ${w}w`).join(", ");
