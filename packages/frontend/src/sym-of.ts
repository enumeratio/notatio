/** A symbol's name, written bare (`"x"`) or as its node (`{ sym: "θ" }`). No imports: modules that must load no engine use it. */
export const symOf = (node: unknown): string | undefined => {
  if (typeof node === "string") return node;
  const sym = (node as { sym?: unknown })?.sym;
  return typeof sym === "string" ? sym : undefined;
};
