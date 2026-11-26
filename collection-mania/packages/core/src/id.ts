import { v7 as uuidv7 } from "uuid";

/**
 * Client-generated RFC 9562 UUIDv7 string.
 */
export type UUID = string;

const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createId(): UUID {
  return uuidv7();
}

export function isUuidV7(value: string): boolean {
  return UUID_V7_REGEX.test(value);
}
