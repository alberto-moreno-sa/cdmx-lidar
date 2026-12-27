/**
 * cx.ts — Join class names, skipping the falsy ones.
 *
 * The package's components only ever combine fixed strings with a
 * conditional or two; there are no conflicting utilities to merge, so this
 * does without clsx and tailwind-merge.
 */
export const cx = (
  ...parts: Array<string | false | null | undefined>
): string => parts.filter(Boolean).join(" ");
