import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OfficeParser} from 'officeparser';
import {extract,ingestBuffer} from '../ingest.mjs';
import {Graph} from '../store.mjs';

function pdfFixture(){
  const stream='BT /F1 12 Tf 50 750 Td (Payroll compliance evidence for Acme) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let content='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(content));content+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const offset=Buffer.byteLength(content);content+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`;
  return Buffer.from(content);
}

test('extracts HTML and RTF without markup instructions executing',async()=>{
  const html=await extract(Buffer.from('<html><body><h1>Company research</h1><p>Payroll compliance evidence</p></body></html>'),'research.html');
  assert.match(html.body,/Payroll compliance evidence/);
  const rtf=await extract(Buffer.from('{\\rtf1\\ansi Research findings about payroll}'),'research.rtf');
  assert.match(rtf.body,/Research findings/);
});
for(const ext of ['pdf','docx','pptx','xlsx','odt','odp','ods','epub']) test('extracts and stores '+ext.toUpperCase()+' with original bytes and citations',async t=>{
  // Generate real container-format fixtures, then exercise the full public ingestion path.
  const ast=await OfficeParser.parseOffice(Buffer.from('<html><body><h1>Research</h1><p>Payroll compliance evidence for Acme</p></body></html>'),{fileType:'html'});
  const bytes=ext==='pdf'?pdfFixture():Buffer.from((await ast.to(ext)).value);
  const graph=new Graph(':memory:');t.after(()=>graph.close());graph.importWorkspace({accountOwnerId:'owner',workspaceId:'workspace',companies:[{id:'acme',name:'Acme'}]},'owner');
  const id=await ingestBuffer(graph,'acme','report.'+ext,bytes);
  const doc=graph.db.prepare('SELECT * FROM documents WHERE id=?').get(id);
  assert.match(doc.body,/Payroll compliance evidence/);assert.deepEqual(Buffer.from(doc.original),bytes);
  assert.ok(graph.search('acme','compliance').some(p=>p.document_id===id&&p.citation));
});
test('rejects corrupt and unsupported files without partial inserts',async t=>{
  const graph=new Graph(':memory:');t.after(()=>graph.close());graph.importWorkspace({accountOwnerId:'o',workspaceId:'w',companies:[{id:'c',name:'C'}]},'o');
  const before=graph.stats();await assert.rejects(ingestBuffer(graph,'c','bad.pdf',Buffer.from('broken')));assert.deepEqual(graph.stats(),before);
  await assert.rejects(extract(Buffer.alloc(25*1024*1024+1),'huge.txt'),/25 MB/);
  await assert.rejects(extract(Buffer.from([255,254,0]),'bad.txt'));
});
