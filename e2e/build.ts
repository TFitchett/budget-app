import { readdir, readFile } from 'node:fs/promises';

/**
 * The built app as it sits in `dist/`, read from disk. The Playwright web server builds it before
 * the specs run, so this is the build under test.
 */

/** Every file in `dist/`, as a path relative to it with forward slashes (`assets/index-….js`). */
export async function builtFiles(): Promise<string[]> {
  return (await readdir('dist', { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/\\/g, '/').replace(/^dist\//, ''))
    .sort();
}

/** The built service worker's text. */
export function builtWorker(): Promise<string> {
  return readFile('dist/sw.js', 'utf8');
}

/** Words the minifier never chooses as names: the keywords short enough to look like one. */
const SHORT_KEYWORDS = new Set(['do', 'if', 'in', 'of']);

/**
 * Renames the minifier's names (identifiers of one or two characters, outside strings and not
 * after a `.`) to `v1`, `v2`, … in order of first appearance. The minifier picks those names
 * afresh on every build, and an unrelated source change can swap two of them, so only the order
 * in which names appear, and where each recurs, carries meaning. Strings and template text are
 * left alone; code inside `${…}` is renamed.
 */
export function renameMinifiedNames(code: string): string {
  const names = new Map<string, string>();
  const rename = (name: string) => {
    if (!names.has(name)) names.set(name, `v${names.size + 1}`);
    return names.get(name)!;
  };
  let out = '';
  let i = 0;
  const codeUntil = (stop: string | null) => {
    while (i < code.length) {
      const ch = code[i]!;
      if (stop !== null && ch === stop) return;
      if (ch === '"' || ch === "'") {
        const end = indexOfClosing(ch);
        out += code.slice(i, end + 1);
        i = end + 1;
      } else if (ch === '`') {
        out += ch;
        i += 1;
        while (i < code.length && code[i] !== '`') {
          if (code[i] === '\\') { out += code.slice(i, i + 2); i += 2; continue; }
          if (code[i] === '$' && code[i + 1] === '{') {
            out += '${';
            i += 2;
            codeUntil('}');
          }
          out += code[i] ?? '';
          i += 1;
        }
        out += code[i] ?? '';
        i += 1;
      } else if (/[A-Za-z_$]/.test(ch)) {
        const name = /^[A-Za-z_$][\w$]*/.exec(code.slice(i))![0];
        // A property after a `.` keeps its name; a spread (`...e`) does not count as one.
        const afterDot = /(?<!\.)\.\s*$/.test(out);
        out += name.length <= 2 && !afterDot && !SHORT_KEYWORDS.has(name) ? rename(name) : name;
        i += name.length;
      } else {
        out += ch;
        i += 1;
      }
    }
  };
  const indexOfClosing = (quote: string) => {
    let j = i + 1;
    while (j < code.length && code[j] !== quote) j += code[j] === '\\' ? 2 : 1;
    return j;
  };
  codeUntil(null);
  return out;
}

/**
 * The built worker with everything that changes from build to build taken out, one statement per
 * line so a diff reads: precache revisions and hashed file names become placeholders, the
 * precache entries are sorted (the build lists them in file-name order, which moves with the
 * hashes), and the minifier's names are renamed in order of first appearance.
 */
export function normalizeWorker(sw: string): string {
  const placeheld = sw
    .replace(/revision:"[0-9a-f]{32}"/g, 'revision:"<revision>"')
    .replace(/assets\/([\w.-]+?)-[\w-]{8}\.(js|css)/g, 'assets/$1-<hash>.$2')
    .replace(/workbox-[0-9a-f]{8}/g, 'workbox-<hash>');
  const list = /precacheAndRoute\(\[(\{url:[^\]]*\})\]/.exec(placeheld);
  if (!list) throw new Error('dist/sw.js has no precacheAndRoute list');
  const sorted = list[1]!.split(/(?<=\}),(?=\{url:)/).sort().join(',');
  return renameMinifiedNames(placeheld.replace(list[1]!, sorted))
    .replace(/;/g, ';\n')
    .replace(/\},\{url:/g, '},\n{url:')
    .trim() + '\n';
}

/** The addresses in the built service worker's precache manifest, relative to the app (`index.html`). */
export async function precacheList(): Promise<string[]> {
  return [...(await builtWorker()).matchAll(/\burl:"([^"]+)"/g)].map((m) => m[1]!).sort();
}
