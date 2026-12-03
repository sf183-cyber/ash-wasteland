import { SHEET_FILE, SHEET_SIZE, SPRITE_ATLAS } from './spriteAtlas';

export { SHEET_FILE, SHEET_SIZE };
export type SheetKey = keyof typeof SHEET_FILE;
export interface SpriteRef {
  sheet: SheetKey;
  box: readonly [number, number, number, number];
  scale: number;
}

export const SPRITE_BOX: Record<string, SpriteRef> = SPRITE_ATLAS;
export const SPRITE_IDS = Object.keys(SPRITE_BOX);

/** Recovery path for invalid or unrecognised saved enemy IDs. */
export function getSprite(id: string): SpriteRef {
  return Object.hasOwn(SPRITE_BOX, id) ? SPRITE_BOX[id] : SPRITE_ATLAS.cultist;
}
