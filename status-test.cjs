'use strict';
// All fixtures live in memory. No user workbook is opened or modified.
const assert = require('node:assert/strict');
const {deflateRawSync} = require('node:zlib');
const {readTracker, MAX_BYTES} = require('./status.cjs');
const {workbook, parts, zip, arrange, xml, timestamp} = require('./workbook.cjs');
const source = require('./data/listings.json');

// Exercise ZIP method 8 with separate compressed and original lengths. Excel
// uses compressed XML rather than the writer's plain stored ZIP records.
function compressed(files){
  const raw=Buffer.from(zip(files)), chunks=[], entries=[];
  let central=raw.readUInt32LE(raw.length-6),offset=0;
  while(central<raw.length-22){
    const len=raw.readUInt16LE(central+28);
    const record=Buffer.from(raw.subarray(central,central+46+len));
    const pos=record.readUInt32LE(42), start=pos+30+len;
    const header=Buffer.from(raw.subarray(pos,start));
    const payload=deflateRawSync(raw.subarray(start,start+record.readUInt32LE(24)));
    header.writeUInt16LE(8,8);header.writeUInt32LE(payload.length,18);
    record.writeUInt16LE(8,10);record.writeUInt32LE(payload.length,20);
    record.writeUInt32LE(offset,42);
    chunks.push(header,payload);entries.push(record);
    offset+=header.length+payload.length;central+=record.length;
  }
  const end=Buffer.from(raw.subarray(-22));end.writeUInt32LE(offset,16);
  return Buffer.concat([...chunks,...entries,end]);
}
function test(){
  const sorted=arrange([...source.linkedin,...source.other]);
  const original=readTracker(workbook(source));
  assert.deepEqual(original.cv,source.cv);
  for(const key of ['linkedin','other']){
    assert.equal(original[key].length,sorted[key].length);
    for(const [i,row] of sorted[key].entries()){
      const result=original[key][i];
      assert.equal(result.status,'To review');
      for(const k of Object.keys(row)){
        if(!['age','observed','fit'].includes(k))assert.deepEqual(result[k],row[k],k+' at '+row.url);
      }
    }
  }
  const first={...source.linkedin[0],date:'2026-08-01T23:48:34.012Z',precision:'exact',
    description:'Review A & B <with details> "quoted" 😄', alternate:'https://example.com/view?ref=8&source=x'};
  const second={...source.other[0],status:'Shortlisted',date:'',precision:'unknown'};
  const sample={linkedin:[first],other:[second],cv:source.cv.slice(0,2)};
  const files=parts(sample,'Tracker');
  const a='xl/worksheets/sheet1.xml', b='xl/worksheets/sheet2.xml';
  files[a]=files[a].replace(/<c r="G4"[^>]*>.*?<\/c>/,'<c r="G4" s="3" t="s"><v>0</v></c>');
  files[b]=files[b].replace('Shortlisted','Interview');
  files['xl/sharedStrings.xml']='<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:si><x:r><x:t>App</x:t></x:r><x:r><x:t>li&#x65;d</x:t></x:r></x:si></x:sst>';
  files['xl/_rels/workbook.xml.rels']=files['xl/_rels/workbook.xml.rels'].replace('Target="worksheets/', 'Target="/xl/worksheets/');
  const round=readTracker(compressed(files));
  assert.equal(round.linkedin[0].status,'Applied');
  assert.equal(round.other[0].status,'Interview');
  assert.equal(round.other[0].precision,'unknown');
  assert.equal(round.linkedin[0].description,first.description);
  assert.equal(round.linkedin[0].alternate,first.alternate);
  assert.equal(timestamp(round.linkedin[0].date),timestamp(first.date));
  assert.deepEqual(readTracker(workbook(round)),round);
  const noRows={linkedin:[],other:[],cv:[]};
  assert.deepEqual(readTracker(workbook(noRows)),noRows);
  const mustFail=(key,find,replacement,why)=>{
    const edited=files[key].replace(find,replacement);
    assert.notEqual(edited,files[key]);
    assert.throws(()=>readTracker(zip({...files,[key]:edited})),why);
  };
  mustFail(b,'Interview','Unknown status',/status/i);
  mustFail(a,'<v>0</v>','<v>99999</v>',/shared string/i);
  mustFail(a,'<v>0</v>','<f>1+1</f><v>0</v>',/formula/i);
  mustFail(a,'Job category','Column X',/headers/i);
  mustFail(a,'<hyperlink ref="A4"','<hyperlink ref="A5"',/missing link/i);
  mustFail('xl/worksheets/_rels/sheet1.xml.rels','https://','file://',/unsafe/i);
  mustFail(a,'<sheetData>','<!DOCTYPE bad><sheetData>',/unsupported/i);
  mustFail('xl/workbook.xml','name="LinkedIn"','name="Unknown"',/unexpected sheet/i);
  const corrupt=Buffer.from(zip(files));
  corrupt[corrupt.indexOf('Interview')]^=1;
  assert.throws(()=>readTracker(corrupt),/corrupt/i);
  assert.throws(()=>readTracker(corrupt.subarray(0,-32)),/archive/i);
  assert.throws(()=>readTracker(Buffer.alloc(MAX_BYTES+1)),/MiB/);
  const large=Buffer.from(zip(files));
  large.writeUInt32LE(0x7fffffff,large.readUInt32LE(large.length-6)+24);
  assert.throws(()=>readTracker(large),/oversized/i);
  console.log('Tracker reader checks passed for inline and compressed shared strings, edited statuses, dates, links, invalid layouts and archive limits.');
}
if(require.main===module)test();
module.exports=test;
