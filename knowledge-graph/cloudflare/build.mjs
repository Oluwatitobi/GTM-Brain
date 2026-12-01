import {mkdir,copyFile} from 'node:fs/promises';
const dest=new URL('../../dist/vendor/',import.meta.url);await mkdir(dest,{recursive:true});
for(const [src,name] of [
  ['../node_modules/officeparser/dist/officeparser.browser.mjs','officeparser.browser.mjs'],
  ['../node_modules/pdfjs-dist/build/pdf.worker.min.mjs','pdf.worker.min.mjs'],
  ['../node_modules/officeparser/LICENSE','officeparser-LICENSE.txt'],
  ['../node_modules/pdfjs-dist/LICENSE','pdfjs-LICENSE.txt']
])await copyFile(new URL(src,import.meta.url),new URL(name,dest));
console.log('Copied pinned browser document parser, PDF worker and licenses.');
