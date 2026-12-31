/** The one outside address the app may contact. The policy in vite.config.ts, the code scan and the tests all read it from here. */
export const SYNC_SERVER: string = 'https://budget-sync.tfitchett.workers.dev';
/** The server's public key for notifications. Its private half is a secret on the server. */
export const PUSH_KEY: string = 'BFSFFNrG16vOd_wXhpfI-u2AtqfCvFtllgz8ZPJAvzIhcs1U99zZo4QmDUH8XfvF6kCrd0_tdIKRltf3sKTHWag';
