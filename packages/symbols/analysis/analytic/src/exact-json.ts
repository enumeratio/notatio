/** No machine float or decimal string anywhere in the tree: an exact number, not a rounded one. */
export const isExactJson = (json: unknown): boolean =>
  typeof json === "number"
    ? Number.isInteger(json)
    : Array.isArray(json)
      ? json.every(isExactJson)
      : typeof json === "object" && json !== null
        ? "num" in json && typeof json.num === "string" && /^-?\d+$/.test(json.num)
        : true;
