/* 年度报告导出纯逻辑：分段计划、PDF 单页图片封装、Obsidian 笔记（可单元测试，零 DOM 依赖）。 */
import { annualMarkdown } from './annual.js';

export function segmentPlan(width,height,{segmentHeight=1250}={}){
  const w=Math.max(1,Math.floor(Number(width)||1)),h=Math.max(1,Math.floor(Number(height)||1));
  const segH=Math.max(200,Math.floor(Number(segmentHeight)||1250));
  const out=[];
  for(let y=0,index=0;y<h;y+=segH,index++){
    const sh=Math.min(segH,h-y);
    out.push({index,x:0,y,width:w,height:sh,offsetY:y});
  }
  return out;
}
function ascii(str){return new TextEncoder().encode(str);}
function concatBytes(parts){
  const total=parts.reduce((n,p)=>n+p.length,0);
  const out=new Uint8Array(total);let at=0;
  for(const p of parts){out.set(p,at);at+=p.length;}
  return out;
}
/* 把单张 JPEG 像素嵌入最小 PDF 1.4（DCTDecode），无需第三方库；页面按比例缩放至指定宽度。 */
export function buildAnnualPdf(jpegBytes,width,height,{pageWidth=595.28}={}){
  if(!(jpegBytes instanceof Uint8Array)||!jpegBytes.length)throw new Error('缺少 JPEG 图片数据');
  const w=Math.max(1,Math.floor(Number(width)||1)),h=Math.max(1,Math.floor(Number(height)||1));
  const pw=Number(pageWidth)>0?Number(pageWidth):595.28;
  const ph=pw*h/w;
  const f=n=>Number(n).toFixed(2);
  const parts=[];const offsets=[0];let pos=0;
  const push=u8=>{parts.push(u8);pos+=u8.length;};
  const pushStr=s=>push(ascii(s));
  const obj=(id,bodyParts)=>{offsets[id]=pos;pushStr(id+' 0 obj\n');for(const b of bodyParts){if(typeof b==='string')pushStr(b);else push(b);}pushStr('\nendobj\n');};
  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>\n');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>\n');
  obj(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pw)} ${f(ph)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\n`);
  const imgHeader=`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`;
  obj(4,[imgHeader,jpegBytes,'\nendstream\n']);
  const content=`q ${f(pw)} 0 0 ${f(ph)} 0 0 cm /Im0 Do Q\n`;
  obj(5,`<< /Length ${content.length} >>\nstream\n${content}endstream\n`);
  const xrefPos=pos;
  const count=6;
  let xref='xref\n0 '+count+'\n0000000000 65535 f \n';
  for(let i=1;i<count;i++)xref+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  pushStr(xref);
  pushStr('trailer\n<< /Size '+count+' /Root 1 0 R >>\nstartxref\n'+xrefPos+'\n%%EOF\n');
  return concatBytes(parts);
}
export function annualObsidianImageName(year,kind='长图'){return '年度学习报告-'+year+'-'+kind+'.png';}
export function annualObsidianNote(report,{privacy={},imageName,now=Date.now()}={}){
  const r=report||{};
  const date=new Date(now).toISOString().slice(0,10);
  const img=imageName||annualObsidianImageName(r.year);
  const body=annualMarkdown(r,privacy);
  const front=['---',`title: ${JSON.stringify(String(r.year)+' 年度学习报告')}`,'tags:','  - 年度报告','  - 学习打卡',`year: ${r.year}`,`generated: ${date}`,'privacy:','  health: '+(privacy.health?'hidden':'shown'),'  course: '+(privacy.course?'hidden':'shown'),'---',''].join('\n');
  return {filename:'年度学习报告-'+r.year+'.md',content:front+body+'\n\n![[attachments/'+img+']]\n',imageName:img,attachmentPath:'attachments/'+img};
}
