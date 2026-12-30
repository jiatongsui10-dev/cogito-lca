import JSZip from 'jszip';

// Writes a plain Excel workbook. Numbers stay numbers, and text is never read as a formula.
const esc=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const column=i=>{let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
export async function workbook(sheets){
  const zip=new JSZip(),head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pack='http://schemas.openxmlformats.org/package/2006';
  const type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  zip.file('[Content_Types].xml',head+`<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${type}worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels',head+`<Relationships xmlns="${pack}/relationships"><Relationship Id="r1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml',head+`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s,i)=>`<sheet name="${esc(s.name.replace(/[\\/?*[\]:]/g,' ').slice(0,31))}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels',head+`<Relationships xmlns="${pack}/relationships">${sheets.map((_,i)=>`<Relationship Id="r${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`);
  sheets.forEach((s,i)=>zip.file(`xl/worksheets/sheet${i+1}.xml`,head+`<worksheet xmlns="${main}"><cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="40" width="18" customWidth="1"/></cols><sheetData>${s.rows.map((r,y)=>`<row r="${y+1}">${r.map((v,x)=>{
    if(v===null||v===undefined||v==='')return '';const at=column(x)+(y+1);
    return typeof v==='number'&&Number.isFinite(v)?`<c r="${at}"><v>${v}</v></c>`:`<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${esc(v).slice(0,32000)}</t></is></c>`;}).join('')}</row>`).join('')}</sheetData></worksheet>`));
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
