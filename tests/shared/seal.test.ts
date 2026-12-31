import { expect, it } from 'vitest';
import { newCode, readCode, showCode } from '../../src/shared/code';
import { bytesOf, pairKeys, seal, textOf, unseal } from '../../src/shared/seal';

it('a code survives being shown, read aloud and typed back', () => {
  for (let i = 0; i < 200; i++) {
    const code = newCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{20}$/);
    expect(readCode(` ${showCode(code).toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l')} `)).toBe(code);
  }
  expect(new Set(Array.from({ length: 500 }, newCode)).size).toBe(500);
});
it('a part of a code, or one with a letter no code has, is refused', () => {
  const code = newCode();
  for (const bad of ['', code.slice(1), `${code}0`, `U${code.slice(1)}`]) expect(readCode(bad)).toBeNull();
});
it('base64url round trips every length and matches the platform', () => {
  for (let n = 0; n < 70; n++) {
    const bytes = crypto.getRandomValues(new Uint8Array(n));
    expect(textOf(bytes)).toBe(btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    expect([...bytesOf(textOf(bytes))]).toEqual([...bytes]);
  }
});
it('only the same code opens a record, and only under its own id', async () => {
  const [ours, same, other] = await Promise.all(['A', 'A', 'B'].map((c) => pairKeys(c.repeat(20))));
  const blob = await seal(ours!.key, 'id-1', { note: 'Dinner é 🍜' });
  expect(await unseal(same!.key, 'id-1', blob)).toEqual({ note: 'Dinner é 🍜' });
  await expect(unseal(other!.key, 'id-1', blob)).rejects.toThrow();
  await expect(unseal(ours!.key, 'id-2', blob)).rejects.toThrow();
  await expect(unseal(ours!.key, 'id-1', blob.slice(0, -2) + 'AA')).rejects.toThrow();
  expect(ours!.token).toBe(same!.token);
  expect(ours!.token).toMatch(/^[\w-]{43}$/);
  expect(ours!.token).not.toBe(other!.token);
  expect(await seal(ours!.key, 'id-1', 1)).not.toBe(await seal(ours!.key, 'id-1', 1));
});
