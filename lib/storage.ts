import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, link } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface ObjectWriter {
  putFile(key: string, stagedFile: string): Promise<void>;
}

// All keys come from the importer. Staging shares the vault filesystem so
// hard-link publication is atomic and never replaces an existing original.
export function localStorage(root: string): ObjectWriter {
  return { async putFile(key, stagedFile) {
    const target = join(root, key);
    await mkdir(dirname(target), { recursive: true });
    try {
      await link(stagedFile, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  } };
}

export async function stageOriginal(source: string, destination: string, maxBytes = Infinity) {
  const hash = createHash('sha256');
  let bytes = 0;
  const digest = new Transform({ transform(chunk, _, done) {
    hash.update(chunk);
    bytes += chunk.length;
    if (bytes > maxBytes) done(new Error('Staging byte budget exceeded'));
    else done(null, chunk);
  } });
  await pipeline(createReadStream(source), digest, createWriteStream(destination, { flags: 'wx' }));
  return { hash: hash.digest('hex'), bytes };
}
