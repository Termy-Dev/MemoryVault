import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

// A generated landscape exercises the importer without personal media.
const svg = '<svg width="960" height="640" xmlns="http://www.w3.org/2000/svg"><rect width="960" height="640" fill="#edc09f"/><circle cx="610" cy="210" r="95" fill="#fff1bc"/><path d="M0 470 Q260 180 560 420 T960 345 V640 H0Z" fill="#56827b"/><path d="M0 510 Q340 360 620 510 T960 450 V640 H0Z" fill="#244d4b"/></svg>';
await mkdir('inbox', { recursive: true });
await writeFile('inbox/demo-landscape.jpg', await sharp(Buffer.from(svg)).jpeg().toBuffer(), { flag: 'wx' });
console.log('Created inbox/demo-landscape.jpg');
