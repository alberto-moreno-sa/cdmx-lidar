import type { BufferAttribute } from "three";

/**
 * Once uploaded, an attribute nobody reads or rewrites needs no copy on this
 * side. three itself reads the positions once, for the bounding sphere it
 * sorts and culls by: have that computed before handing them over.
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
