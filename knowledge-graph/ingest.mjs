import { extname, basename } from 'node:path';
import { readFile } from 'node:fs/promises';

export const MAX_BYTES=25*1024*1024;
export async function extract(buffer,name) {
  if(buffer.length>MAX_BYTES) throw Error('Document exceeds 25 MB');
  const ext=extname(name).toLowerCase();
  if(['.txt','.md','.csv','.tsv','.json','.jsonl','.xml','.yaml','.yml','.log'].includes(ext)) {
    const body=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    return {body,metadata:{format:ext,locator:'character offsets'}};
  }
  if(!['.pdf','.docx','.pptx','.xlsx','.odt','.odp','.ods','.rtf','.html','.htm','.epub'].includes(ext)) throw Error('Unsupported format. Convert legacy DOC/PPT/XLS or images to searchable PDF or a supported format.');
  const { OfficeParser }=await import('officeparser');
  const ast=await OfficeParser.parseOffice(buffer,{fileType:ext==='.htm'?'html':ext.slice(1),ocr:false,extractAttachments:false,decompressionLimits:{maxUncompressedBytes:64*1024*1024,maxXmlElements:200000,maxTableCells:100000}});
  const {value:body}=await ast.to('text');
  if(!body?.trim()) throw Error('No extractable text. Scanned documents need OCR before ingestion.');
  return {body,metadata:{format:ext,locator:'extracted text character offsets'}};
}
export async function ingestBuffer(graph,companyId,name,buffer,source=name) {
  const {body,metadata}=await extract(buffer,name);
  return graph.atomic(()=>graph.document({companyId,title:basename(name),source,body,metadata,original:buffer}));
}
export async function ingestFile(graph,companyId,path) {
  const buffer=await readFile(path);return ingestBuffer(graph,companyId,basename(path),buffer,path);
}
