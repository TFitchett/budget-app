// The Node names the end-to-end specs use, declared here because the project carries no
// @types/node (and adds no packages). Playwright runs the specs in Node, where all of them exist.
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>;
  export function readFile(path: string): Promise<Uint8Array>;
  export function writeFile(path: string, data: string): Promise<void>;
  export interface Dirent { name: string; parentPath: string; isFile(): boolean }
  export function readdir(path: string, options: { recursive: true; withFileTypes: true }): Promise<Dirent[]>;
}

declare module 'node:crypto' {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: 'hex'): string;
  }
  export function createHash(algorithm: 'sha256'): Hash;
}

declare module 'node:http' {
  export interface IncomingMessage { url?: string }
  export interface ServerResponse {
    writeHead(status: number, headers?: Record<string, string>): this;
    end(body?: string | Uint8Array): this;
  }
  export interface Server {
    listen(port: number, host: string, callback: () => void): this;
    address(): { port: number };
    closeAllConnections(): void;
    close(callback: () => void): this;
  }
  export function createServer(handler: (request: IncomingMessage, response: ServerResponse) => void): Server;
}

declare const process: { env: Record<string, string | undefined> };

declare const Buffer: {
  from(text: string): Uint8Array;
  alloc(size: number, fill: number): Uint8Array;
};
// Playwright's own types name Buffer as a type.
type Buffer = Uint8Array;
