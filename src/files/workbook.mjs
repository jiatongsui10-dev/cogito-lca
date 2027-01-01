import JSZip from 'jszip';
import {invalid} from '../core/errors.mjs';

const escape=v=>String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const column=n=>{let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
// An Excel workbook from [{name,rows,widths}]. Text stays text, so no cell can start a formula.
export async function workbook(sheets){
  const zip=new JSZip(),names=new Set(),xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const list=sheets.map(s=>{let n=s.name.replace(/[\\/?*:[\]]/g,' ').slice(0,31),i=2;while(names.has(n.toLowerCase()))n=s.name.slice(0,27)+' '+i++;names.add(n.toLowerCase());return {...s,name:n};});
  zip.file('[Content_Types].xml',xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+list.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
  zip.file('_rels/.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml',xml+'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+list.map((s,i)=>'<sheet name="'+escape(s.name).replace(/"/g,'&quot;')+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels',xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+list.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(list.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>');
  zip.file('xl/styles.xml',xml+'<styleSheet xmlns="'+main+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  list.forEach((s,i)=>{
    if(s.rows.length>1048576)throw invalid('This table has too many rows for Excel');
    const body=s.rows.map((r,y)=>'<row r="'+(y+1)+'">'+r.map((v,x)=>{
      if(v===null||v===undefined||v==='')return '';
      const at=' r="'+column(x)+(y+1)+'"'+(y===(s.head??0)||s.bold?.includes(y)?' s="1"':'');
      return typeof v==='number'?Number.isFinite(v)?'<c'+at+'><v>'+v+'</v></c>':'':'<c'+at+' t="inlineStr"><is><t xml:space="preserve">'+escape(v).slice(0,32767)+'</t></is></c>';
    }).join('')+'</row>').join('');
    zip.file('xl/worksheets/sheet'+(i+1)+'.xml',xml+'<worksheet xmlns="'+main+'"><cols>'+(s.widths||[40,18,18,18,18,18]).map((w,k)=>'<col min="'+(k+1)+'" max="'+(k+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+body+'</sheetData></worksheet>');
  });
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
