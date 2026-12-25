const UUID_SUFFIX_RE =
  /[-_\s]+[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TRAILING_TOKEN_RE = /([-_\s]+)([a-z0-9]{6,64})$/i;

function looksLikeHashToken(token: string): boolean {
  const hasDigit = /\d/.test(token);
  const hasLetter = /[a-z]/i.test(token);
  const isHex = /^[0-9a-f]+$/i.test(token);

  // Long hex digests (MD5/SHA-1/SHA-256/etc., 16+ chars)
  if (isHex && token.length >= 16) {
    return true;
  }

  // Short-to-medium hex hashes (6-15 chars) that contain both digits and hex letters
  // (e.g. a3f9c2b1, 9f8e7d6c) — avoids stripping years (2026) or English words (facade)
  if (isHex && hasDigit && hasLetter && token.length >= 6) {
    return true;
  }

  // Alphanumeric random suffixes (e.g. Vercel Blob / nanoid / storage hashes, 8+ chars)
  // Must contain both letters and digits and not look like a course code (e.g. cs101, math2040)
  if (hasDigit && hasLetter && token.length >= 8) {
    const isCourseCodeLike = /^[a-z]{2,6}\d{3,4}[a-z]?$/i.test(token);
    if (!isCourseCodeLike) {
      return true;
    }
  }

  return false;
}

/**
 * Strips the `.pdf` extension and any trailing UUID or generated hash suffix
 * from a document filename or stored title, while preserving legitimate words,
 * years, and course/chapter numbers.
 */
export function cleanDocumentTitle(raw: string): string {
  const withoutExt = raw.trim().replace(/\.pdf$/i, "").trim();
  if (!withoutExt) return "document";

  let cleaned = withoutExt;

  for (let pass = 0; pass < 2; pass++) {
    if (UUID_SUFFIX_RE.test(cleaned)) {
      const candidate = cleaned.replace(UUID_SUFFIX_RE, "").trim();
      if (candidate) {
        cleaned = candidate;
        continue;
      }
    }

    const match = cleaned.match(TRAILING_TOKEN_RE);
    if (match) {
      const token = match[2];
      if (looksLikeHashToken(token)) {
        const candidate = cleaned.slice(0, cleaned.length - match[0].length).trim();
        if (candidate) {
          cleaned = candidate;
          continue;
        }
      }
    }

    break;
  }

  return cleaned || withoutExt;
}
