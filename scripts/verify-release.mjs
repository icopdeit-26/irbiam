import {readFile} from 'node:fs/promises';
import {verifyBundle} from '../src/release-bundle.mjs';
const [root,manifestPath,expectedSha]=process.argv.slice(2);
if(!root||!manifestPath||!expectedSha)throw Error('usage: npm run release:verify -- <extracted directory> <trusted manifest> <reviewed SHA>');
const result=await verifyBundle(root,JSON.parse(await readFile(manifestPath,'utf8')),expectedSha);
console.log('BUNDLE_VERIFIED '+JSON.stringify(result));
