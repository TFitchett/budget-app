/** Pairing codes: 20 characters of Crockford's base 32 (no I, L, O or U), 100 random bits. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 20;

export function newCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(LENGTH))].map((b) => ALPHABET[b & 31]).join('');
}

/** `ABCD-EFGH-…`, easier to read across from one phone to the other. */
export const showCode = (code: string): string => code.match(/.{1,4}/g)?.join('-') ?? '';

/** The code a person typed or pasted, however they spaced it, or null when it is not a whole code. O reads as 0, and I and L as 1. */
export function readCode(text: string): string | null {
  const code = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}
