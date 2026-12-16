import { encodePng } from "./png";

/** A PNG of this size, of one gray, made the way PNG says: real enough for any reader. */
export function png(width: number, height: number): Uint8Array {
	return encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(128) }, 1);
}
