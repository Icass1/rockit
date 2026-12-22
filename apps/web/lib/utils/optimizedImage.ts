import { getImageProps } from "next/image";

/**
 * Address of an image resized for ``width`` CSS pixels, sharp on dense screens.
 * For components shared with mobile, which take an address instead of rendering
 * the web app's image component.
 */
export function optimizedImage(src: string, width: number): string {
    return getImageProps({ src, width, height: width, alt: "" }).props.src;
}
