export function hasControlCharacters(value: string): boolean {
  return [...value].some(
    (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
  );
}

/** Return a valid HTTP(S) URL, or leave untrusted source text unlinked. */
export function httpUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed) || hasControlCharacters(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Decode a repository route without allowing URL schemes or path traversal. */
export function sourcePath(value: string): string | null {
  try {
    const path = decodeURIComponent(value).replace(/^\.\//, "");
    if (/[\\:%?#]/.test(path) || hasControlCharacters(path) || !/\.(md|csv)$/i.test(path))
      return null;
    if (path.split("/").some((part) => !part || part === "." || part === "..")) return null;
    return path;
  } catch {
    return null;
  }
}

export function sourceRoute(path: string, fragment = ""): string {
  return `#/${path.split("/").map(encodeURIComponent).join("/")}${fragment ? `#${encodeURIComponent(fragment)}` : ""}`;
}

/** Repository links point at tracked schemas. In the dashboard they open the staged registers. */
export function stagedRegisterPath(path: string): string {
  return path.replace(/^templates\/local\/([^/]+\.csv)$/, "local/$1");
}
