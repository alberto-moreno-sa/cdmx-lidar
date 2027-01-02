import type { BufferAttribute } from "three";

/**
 * Frees the CPU copy once uploaded. The bounding sphere has to be computed
 * first.
 */
export const handOver = <T extends BufferAttribute>(attribute: T): T => {
  attribute.onUpload(() => {
    const Kind = attribute.array.constructor as new (
      length: number,
    ) => typeof attribute.array;
    attribute.array = new Kind(0);
  });
  return attribute;
};
