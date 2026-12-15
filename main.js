const {Plugin,PluginSettingTab,Setting,Notice,MarkdownRenderer,Component,setIcon}=require('obsidian');
const fs=require('fs'),io=fs.promises,path=require('path'),cp=require('child_process');
const extAudio=['wav','mp3','flac'],extX=['jpg','jpeg','png','heic','webp','pdf','mp4','mov'];
const config=`%Image::ExifTool::UserDefined = ('Image::ExifTool::XMP::Main'=>{mpnote=>{SubDirectory=>{TagTable=>'Image::ExifTool::UserDefined::mpnote'}}});
%Image::ExifTool::UserDefined::mpnote=(GROUPS=>{0=>'XMP',1=>'XMP-mpnote',2=>'Other'},NAMESPACE=>{mpnote=>'urn:media-properties:note:1.0/'},WRITABLE=>'string',Properties=>{});1;`;
const audio=String.raw`import sys,json,os
from mutagen.flac import FLAC
from mutagen.wave import WAVE
from mutagen.mp3 import MP3
from mutagen.id3 import TIT2,TPE1,TXXX,COMM
p=sys.argv[1]; ext=p.rsplit('.',1)[1].lower(); a={'flac':FLAC,'wav':WAVE,'mp3':MP3}[ext](p)
x=json.load(sys.stdin); w=x is not None
if w and a.tags is None: a.add_tags()
t=a.tags if a.tags is not None else {}
if ext=='flac':
 if w:
  for k,v in zip(['title','artist','keywords','description','mpnote_properties'],[x['title'],x['author'],x['tags'],x['note'],x['custom']]):
   if v:t[k]=v
   elif k in t:del t[k]
  a.save()
 def get(k):return t.get(k,[''])[0]
 out=[get('title'),get('artist'),t.get('keywords',[]),get('description') or (get('comment') if not get('mpnote_properties') else ''),get('mpnote_properties')]
else:
 def val(k):return list(t[k].text) if k in t else []
 def first(k):return (val(k) or [''])[0]
 if w:
  for key,cl,v in [('TIT2',TIT2,x['title']),('TPE1',TPE1,x['author']),('TXXX:KEYWORDS',TXXX,x['tags']),('TXXX:MPNOTE_PROPERTIES',TXXX,x['custom']),('COMM::eng',COMM,x['note'])]:
   if key in t:del t[key]
   if v:
    kw={'encoding':3,'text':v}
    if cl==TXXX:kw['desc']=key.split(':')[1]
    if cl==COMM:kw.update(desc='',lang='eng')
    t.add(cl(**kw))
  a.save(v2_version=4)
 out=[first('TIT2'),first('TPE1'),val('TXXX:KEYWORDS'),first('COMM::eng'),first('TXXX:MPNOTE_PROPERTIES')]
print(json.dumps(dict(zip(['title','author','tags','note','custom'],out))))`;
let bundledExif;
function bin(name){return ['/opt/homebrew/bin','/usr/local/bin',process.env.HOME+'/.local/bin','/usr/bin',...(process.env.PATH||'').split(':')].map(d=>path.join(d,name)).find(f=>path.isAbsolute(f)&&fs.existsSync(f))}
function run(name,args,input=''){return new Promise((resolve,reject)=>{const bundled=name==='exiftool';if(bundled&&!fs.existsSync(bundledExif))return reject(Error('내장 ExifTool 파일을 찾지 못했습니다.'));const file=bundled?'/usr/bin/perl':bin(name);if(bundled)args=[bundledExif,...args];if(!file)return reject(Error(name+' 필요 · 설치되지 않음'));const c=cp.execFile(file,args,{timeout:120000,maxBuffer:16777216,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1'}},(err,out,stderr)=>{if(err||/^(error|warning):/im.test(stderr))reject(Error((stderr||out||err.message).trim().slice(-360)));else resolve(out)});c.stdin.on('error',()=>{});c.stdin.end(input)})}
const arr=v=>v==null?[]:Array.isArray(v)?v:[v];
async function xmp(file,ext,x,cfg){const args=cfg?['-config',cfg]:['-config',''];args.push('-charset','UTF8');const video=['mp4','mov'].includes(ext);if(x){let opts=['-overwrite_original_in_place','-XMP-dc:Title-x-default='+x.title,'-XMP-dc:Creator='+x.author,'-XMP-dc:Description-x-default='+x.note,'-XMP-mpnote:Properties='+x.custom,...(x.tags.length?x.tags:['']).map(k=>'-XMP-dc:Subject='+k)];if(video)opts.push('-Keys:Title='+x.title,'-Keys:Artist='+x.author,'-Keys:Description='+x.note,'-Keys:Keywords='+x.tags.join(', '),'-ItemList:Title='+x.title,'-ItemList:Artist='+x.author,'-ItemList:Description='+x.note);if(ext==='pdf')opts.push('-PDF:Title='+x.title,'-PDF:Author='+x.author,'-PDF:Subject='+x.note);if(['jpg','jpeg'].includes(ext))opts.push('-EXIF:Artist='+x.author);await run('exiftool',[...args,...opts,file]);return}
const [o]=JSON.parse(await run('exiftool',[...args,'-j','-G1','-s','-XMP:all','-Title','-Author','-Artist','-Description','-Keywords','-Subject','-ImageDescription','-Caption-Abstract','-By-line','-ObjectName','-UserComment','-Encryption','-SignatureFlags',file]));const pick=(...keys)=>keys.map(k=>o[k]).find(v=>v!=null);const custom=o['XMP-mpnote:Properties']||o['XMP-mpnote:properties']||'';const get=(k,...keys)=>pick('XMP-dc:'+k,...(custom?[]:keys));return {title:get('Title','ItemList:Title','Keys:Title','PDF:Title','IPTC:ObjectName')||'',author:arr(get('Creator','IFD0:Artist','PDF:Author','ItemList:Artist','Keys:Artist','IPTC:By-line'))[0]||'',tags:embeddedTags(o),note:get('Description','PDF:Subject','IPTC:Caption-Abstract','IFD0:ImageDescription','ItemList:Description','Keys:Description','ExifIFD:UserComment')||'',custom,locked:!!(o['PDF:Encryption']||o['PDF:SignatureFlags'])}}
async function mkv(file,x,dir){const xml=await run('mkvextract',[file,'tags']);const doc=new DOMParser().parseFromString(xml.trim()||'<Tags/>','application/xml');if(doc.documentElement.nodeName!=='Tags')throw Error('MKV 태그 XML 오류');const add=(parent,k,v='')=>{const n=doc.createElement(k);n.textContent=v;parent.appendChild(n);return n};let group=[...doc.querySelectorAll('Tag')].find(g=>!g.querySelector('TrackUID,EditionUID,ChapterUID,AttachmentUID')&&['50',undefined].includes(g.querySelector('TargetTypeValue')?.textContent));if(!group){group=add(doc.documentElement,'Tag');add(group,'Targets')}let result={};for(const [key,label] of Object.entries({title:'TITLE',author:'ARTIST',tags:'KEYWORDS',note:'DESCRIPTION',custom:'MPNOTE_PROPERTIES'})){const nodes=[...group.children].filter(n=>n.nodeName==='Simple'&&n.querySelector('Name')?.textContent===label);const values=nodes.map(n=>n.querySelector('String')?.textContent||'');result[key]=key==='tags'?values:values[0]||'';if(x){nodes.forEach(n=>n.remove());for(const v of arr(x[key]).filter(Boolean)){const s=add(group,'Simple');add(s,'Name',label);add(s,'String',v)}}}if(x){const f=path.join(dir,'tags.xml');await io.writeFile(f,new XMLSerializer().serializeToString(doc));await run('mkvpropedit',[file,'--tags','all:'+f])}return result}
async function metadata(file,x=null,dir=null){const ext=path.extname(file).slice(1).toLowerCase();if(extX.includes(ext))return xmp(file,ext,x,dir?path.join(dir,'note.config'):null);if(extAudio.includes(ext))return JSON.parse(await run('python3',['-B','-c',audio,file],JSON.stringify(x)));if(ext==='mkv')return mkv(file,x,dir);throw Error(ext+' · 파일 내부 저장 미지원')}
const stamp=s=>[s.dev,s.ino,s.size,s.mtimeMs].join(':');const fields=[['title','제목'],['author','작성자'],['tags','태그']];const unpack=o=>{let rows=[];if(o.custom){const z=JSON.parse(o.custom);if(z.version!==1||!Array.isArray(z.rows))throw Error('사용자 속성 형식 확인 필요');rows=z.rows}return {...o,rows}};
const macTool=(exe,args,input)=>new Promise((resolve,reject)=>{const child=cp.execFile('/usr/bin/'+exe,args,{encoding:'buffer',timeout:30000,maxBuffer:8388608},(err,out,stderr)=>err?reject(Error(String(stderr||err.message).trim()||err.message)):resolve(out));child.stdin.on('error',()=>{});child.stdin.end(input)});
const attrKey={tags:'com.apple.metadata:_kMDItemUserTags',note:'com.apple.metadata:kMDItemFinderComment'};
async function getMac(f,key){const names=(await macTool('xattr',[f])).toString().split('\n');if(!names.includes(key))return null;const hex=await macTool('xattr',['-px',key,f]);if(key===attrKey.note){const s=(await macTool('plutil',['-convert','xml1','-o','-','-'],Buffer.from(hex.toString().replace(/\s/g,''),'hex'))).toString();const m=s.match(/<string>([\s\S]*?)<\/string>/);if(!m)throw Error('기존 Finder 주석 형식 확인 필요');return m[1].replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')}return JSON.parse((await macTool('plutil' ,['-convert','json','-o','-','-'],Buffer.from(hex.toString().replace(/\s/g,''),'hex'))).toString())}
async function setMac(f,key,val){if(val.length===0){if(await getMac(f,key)!==null)await macTool('xattr',['-d',key,f]);return}const blob=await macTool('plutil',['-convert','binary1','-o','-','-'],JSON.stringify([val]));const single=await macTool('plutil',['-extract','0','binary1','-o','-','-'],blob);await macTool('xattr',['-wx',key,single.toString('hex'),f]);if(JSON.stringify(await getMac(f,key))!==JSON.stringify(val))throw Error('Finder 확인 실패')}
async function finderSync(f,r,old){const warnings=[];const names=t=>t.replace(/\n\d$/,'');const current=(await getMac(f,attrKey.tags))||[];const merged=current.filter(t=>!old.tags.includes(names(t))||r.tags.includes(names(t)));for(const t of r.tags)if(!merged.some(u=>names(u)===t))merged.push(t+'\n0');if(JSON.stringify(current)!==JSON.stringify(merged))await setMac(f,attrKey.tags,merged);const memo=await getMac(f,attrKey.note);if(memo&&memo!==old.note&&memo!==r.note)warnings.push('기존 Finder 주석 유지');else if(Buffer.byteLength(r.note)>4096)warnings.push('긴 메모는 파일 내부에만 기록');else if((memo||'')!==r.note)await setMac(f,attrKey.note,r.note);return warnings.join(' · ')}
async function write(v){const f=v.file,stat=await io.lstat(f);if(!stat.isFile())throw Error('일반 파일이 아닙니다. 심볼릭 링크에는 기록하지 않습니다.');if(stat.nlink!==1)throw Error('하드 링크 파일은 보호됩니다.');if(stamp(stat)!==v.stamp)throw Error('다른 곳에서 원본이 변경되어 편집 내용을 유지했습니다.');const r=v.r;const keys=r.rows.filter(a=>a.key.trim()).map(a=>a.key.trim());if(new Set(keys).size!==keys.length)throw Error('중복된 속성 이름');const x={title:r.title,author:r.author,tags:r.tags,note:r.note,custom:JSON.stringify({version:1,rows:r.rows.filter(a=>a.key.trim()&&!a.defaultOnly).map(({key,type,value})=>({key,type,value}))})};if(r.rows.some(a=>!a.key.trim()&&String(a.value)))throw Error('속성 이름을 입력하세요');if(Buffer.byteLength(JSON.stringify(x))>90000)throw Error('메타데이터가 너무 큽니다');const dir=await io.mkdtemp(path.join(path.dirname(f),'.mp-work-'));try{const tmp=path.join(dir,'media'+path.extname(f));await macTool('ditto',[f,tmp]);const old=await metadata(f);if(old.locked)throw Error('보호된 파일');await io.writeFile(path.join(dir,'note.config'),config);await metadata(tmp,x,dir);const verify=async file=>{const check=await metadata(file,null,dir);for(const k of Object.keys(x))if(JSON.stringify(check[k])!==JSON.stringify(x[k]))throw Error(k+' 재확인 불일치')};await verify(tmp);if(v.finder&&process.platform==='darwin'){try{v.warning=await finderSync(tmp,x,old)}catch(e){v.warning='Finder 동기화 실패: '+e.message}}const last=await io.lstat(f);if(!last.isFile()||last.nlink!==1||stamp(last)!==v.stamp)throw Error('저장 중 원본이 변경되어 교체를 중단했습니다.');if(last.ctimeMs!==stat.ctimeMs){const e=Error('저장 중 파일 속성이 변경되었습니다.');e.retryMac=true;throw e}await io.rename(tmp,f);try{await verify(f);v.stamp=stamp(await io.stat(f))}catch(e){throw Error('교체 후 확인 실패: '+e.message)}return true}finally{await io.rm(dir,{recursive:true,force:true})}}
const types={text:['T','텍스트'],number:['#','숫자'],date:['◷','날짜'],checkbox:['☑','체크박스'],list:['≡','목록'],tags:['＃','태그']};
function el(parent,tag,cls='',text=''){const x=parent.ownerDocument.createElement(tag);x.className=cls;x.textContent=text;parent.appendChild(x);return x}
function button(p,label,title,fn){const b=el(p,'button','',label);b.type='button';b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;return b}
function field(p,value,hint,fn,cls='',type='text'){const x=el(p,'input',cls);x.type=type;x.placeholder=hint;x.setAttribute('aria-label',hint);x.value=value;x.oninput=()=>fn(x.value);return x}
const opts={indexMedia:false,finder:true,props:true,notes:true,showStatus:true,wide:false,size:46,font:100,gap:3};
const extras={date:['촬영·생성일','DateTimeOriginal CreateDate MediaCreateDate CreationDate DateRecorded Date'],rights:['저작권','Copyright Rights'],camera:['카메라','Model'],lens:['렌즈','LensModel LensID'],size:['해상도','ImageSize'],duration:['재생 시간','Duration'],fps:['프레임 속도','VideoFrameRate'],codec:['코덱','CompressorName CompressorID VideoCodec AudioFormat Compression'],album:['앨범','Album'],genre:['장르','Genre'],track:['트랙 번호','TrackNumber Track'],rate:['샘플레이트','SampleRate AudioSampleRate'],subject:['주제','PDF:Subject'],pages:['페이지 수','PageCount'],creator:['제작 도구','CreatorTool PDF:Creator Producer']};
const groups={'이미지':['jpg','jpeg','heic','png','webp'],'동영상':['mp4','mov','mkv'],'오디오':['mp3','flac','wav'],'PDF':['pdf']};
Object.assign(extras,{gps:['위치','GPSPosition GPSCoordinates'],rating:['별점','Rating'],iso:['ISO','ISO'],artistAlbum:['앨범 아티스트','AlbumArtist Band'],composer:['작곡가','Composer'],cover:['앨범 아트','Picture CoverArt'],year:['발매 연도','Year DateTimeOriginal Date'],bitrate:['비트레이트','AvgBitrate AudioBitrate'],channels:['채널','AudioChannels NumChannels'],modified:['수정일','ModifyDate'],aperture:['조리개','FNumber'],shutter:['셔터 속도','ExposureTime']});
const catalog={};function rank(ext,high,medium,low){let o=catalog[ext]={};for(const [i,line] of [high,medium,low].entries())for(const k of line.split(' ').filter(Boolean))o[k]=['◎','○','△'][i]}
for(const ext of ['jpg','jpeg','heic'])rank(ext,'tags date camera lens gps rights size','title author rating creator iso aperture shutter','');
for(const ext of ['png','webp'])rank(ext,'size creator','title author tags rights','date camera lens gps rating');
for(const ext of ['mp4','mov','mkv'])rank(ext,'duration size fps codec creator '+(ext==='mkv'?'title genre':ext==='mov'?'gps date':'title date'),'author rights bitrate channels '+(ext==='mp4'?'tags gps genre':ext==='mov'?'tags title':'date'),' '+(ext==='mkv'?'tags gps':ext==='mov'?'genre':''));
for(const ext of ['mp3','flac'])rank(ext,'title author album artistAlbum genre year track cover duration rate','composer rights bitrate channels','tags');
rank('wav','duration rate channels','title author date rights','tags album artistAlbum genre year track cover composer');rank('pdf','title author tags date modified pages creator','subject rights','rating');
const formats=Object.fromEntries(Object.entries(catalog).map(([k,v])=>[k,Object.keys(v).join(' ')]));
const extension=d=>path.extname(d.path).slice(1).toLowerCase();
function optionsFor(p,ext){return {tags:true,...p.data.visible?.[ext]}}
function defaultsFor(p,ext,r){const defs=p.data.templates?.[ext]||[];for(const t of defs)if(t.on!==false&&!r.rows.some(a=>a.key===t.key))r.rows.push({defaultOnly:true,key:t.key,type:t.type,value:t.type==='checkbox'?false:t.type==='list'?[]:''})}
function advanced(p,root){const adv=el(root,'div','mp-advanced');let ext=p.app.workspace.getActiveFile()?.extension?.toLowerCase();if(!catalog[ext])ext='mp4';const nav=el(adv,'div','mp-categories'),formatsBar=el(adv,'div','mp-categories'),where=el(adv,'div');
 function refresh(){p.settings();for(const d of p.docs.values())if(extension(d)===ext){const defs=p.data.templates?.[ext]||[];d.r.rows=d.r.rows.filter(a=>!a.defaultOnly||!defs.every(t=>t.on===false||t.key!==a.key));defaultsFor(p,ext,d.r);p.inspect(d);for(const v of p.views.values())if(v.d===d)p.render(v)}p.status()}
 function draw(){nav.replaceChildren();formatsBar.replaceChildren();where.replaceChildren();for(const [name,all] of Object.entries(groups)){const active=all.includes(ext);button(nav,name,name,()=>{ext=all[0];draw()}).classList.toggle('mod-cta',active);if(active)for(const fmt of all)button(formatsBar,'.'+fmt,fmt,()=>{ext=fmt;draw()}).classList.toggle('mod-cta',fmt===ext)}
 const visible=optionsFor(p,ext);const defs=(p.data.templates??={})[ext]??=[];el(where,'h4','','기본 사용자 속성 · .'+ext);el(where,'small','','새로 여는 파일에도 빈 항목을 표시합니다. 해제해도 이미 기록한 값은 유지됩니다.');for(const t of defs)new Setting(where).setName(t.key).setDesc(types[t.type][1]).addToggle(sw=>sw.setValue(t.on!==false).onChange(on=>{t.on=on;refresh()})).addExtraButton(b=>b.setIcon('trash-2').setTooltip('기본 목록에서만 제거').onClick(()=>{defs.splice(defs.indexOf(t),1);refresh();draw()}));
 const form=el(where,'form','mp-new');const name=field(form,'','속성 이름',()=>{});const kind=el(form,'select','dropdown');for(const k of ['text','number','date','list','checkbox'])el(kind,'option','',types[k][1]).value=k;el(form,'button','','추가').type='submit';form.onsubmit=e=>{e.preventDefault();const key=name.value.trim();if(!key||['tags','title','author','제목','작성자','태그','아티스트','__proto__','constructor','prototype'].includes(key)||defs.some(t=>t.key===key))return new Notice('중복되지 않는 이름을 입력하세요.');defs.push({key,type:kind.value,on:true});refresh();draw()};
 const available=new Map();
 for(const doc of p.docs.values())if(extension(doc)===ext)for(const row of doc.r.rows){
   const key=row.key.trim();
   if(key&&!defs.some(t=>t.key===key))available.set(key,row.type);
 }
 if(available.size)new Setting(where).setName('열린 파일의 속성 가져오기').setDesc('이름과 형식만 가져옵니다.').addDropdown(drop=>{
   drop.addOption('','속성 선택');
   for(const key of available.keys())drop.addOption(key,key);
   drop.onChange(key=>{if(available.has(key)){name.value=key;kind.value=available.get(key)}});
 });
 el(where,'h4','','표시할 메타데이터');el(where,'small','','◎ 핵심　○ 일반　△ 선택 · 활용도 추천이며 사용 통계가 아닙니다. 잠긴 항목은 파일에 값이 있을 때만 표시합니다.');const labels={tags:'태그',title:'제목',author:extAudio.includes(ext)?'아티스트':'작성자'};
 for(const [key,mark] of Object.entries(catalog[ext])){const item=new Setting(where).setName(mark+'　'+(labels[key]||extras[key][0]));if(extras[key])setIcon(el(item.nameEl,'span','mp-lock'),'lock');item.addToggle(sw=>sw.setValue(!!visible[key]).onChange(on=>{visible[key]=on;(p.data.visible??={})[ext]=visible;refresh()}))}}
 draw()}
function controls(p,root){const group=el(root,'details','mp-general');el(group,'summary','','화면과 Finder 연동');for(const [k,label] of Object.entries({finder:'Finder 태그·주석 연동',props:'속성 표시',notes:'메모 표시',wide:'전체 너비',showStatus:'하단 상태 표시'}))new Setting(group).setName(label).addToggle(t=>t.setValue(p.o[k]).onChange(b=>{p.o[k]=b;p.settings();p.status()}));for(const [k,label,min,max] of [['size','노트 높이 (%)',18,82],['font','본문 크기 (%)',75,150],['gap','속성 행 여백 (px)',0,12]])new Setting(group).setName(label).addSlider(s=>{if(k==='size')p.heightSlider=s;s.setLimits(min,max,1).setValue(p.o[k]).setDynamicTooltip().onChange(n=>{p.o[k]=n;p.settings()})});el(group,'small','','입력을 멈추면 원본 파일을 수정합니다. Finder 연동은 Mac의 별도 확장 속성입니다. 서명된 PDF에는 사용하지 마세요.');new Setting(root).setName('열지 않은 미디어의 태그와 백링크도 포함').setDesc('시작할 때 이미지·MP4·MOV·PDF의 태그와 메모를 메모리로 읽습니다. iCloud 파일이 내려받아질 수 있습니다. 끄면 이번 세션에 연 파일만 표시합니다.').addToggle(t=>t.setValue(!!p.o.indexMedia).onChange(on=>{p.o.indexMedia=on;p.settings();p.refreshTagScope()}));advanced(p,root)}
class Prefs extends PluginSettingTab{constructor(a,p){super(a,p);this.p=p}display(){this.containerEl.empty();controls(this.p,this.containerEl)}hide(){this.p.heightSlider=null}}
// Properties from Obsidian's installed editor. Keep the private API in one place.
const nativeTypes = {list:'multitext', text:'text', date:'date', number:'number', checkbox:'checkbox', tags:'tags'};
function tagKey(value) {
  return String(value).trim().replace(/^#+/, '').normalize('NFC').toLowerCase();
}
function uniqueTags(values) {
  const tags = new Map();
  for (const value of values) {
    const key = tagKey(value);
    if (key && !tags.has(key)) tags.set(key, String(value).trim().replace(/^#+/, ''));
  }
  return [...tags.values()];
}
// Session-only index. The attachment stays the sole source of stored tags.
class MediaTags {
  constructor(onUpdate=()=>{}) {this.files=new Map();this.onUpdate=onUpdate}
  set(file,values){
    const names=uniqueTags(values||[]).filter(t=>!/[\s#"()]/u.test(t)&&!/^\d+$/.test(t));
    const expanded=new Map();
    for(const name of names){
      let parent='';
      for(const part of name.split('/')){
        if(!part)break;
        parent=parent?parent+'/'+part:part;
        expanded.set(tagKey(parent),parent);
      }
    }
    if(expanded.size)this.files.set(file,expanded);
    else if(!this.files.delete(file))return;
    this.onUpdate();
  }
  rename(from,to){
    const next=new Map();
    for(const [file,tags] of this.files){
      if(file===from||file.startsWith(from+'/')){
        if(to)next.set(to+file.slice(from.length),tags);
      }else next.set(file,tags);
    }
    this.files=next;this.onUpdate();
  }
  drop(file){this.rename(file,null)}
  counts(core){
    const merged={...core};
    const names=new Map(Object.keys(core).map(k=>[tagKey(k),k]));
    for(const tags of this.files.values())for(const [key,label] of tags){
      const display=names.get(key)||'#'+label;
      names.set(key,display);merged[display]=(merged[display]||0)+1;
    }
    return merged;
  }
  paths(tag){const key=tagKey(tag);return [...this.files].filter(([,tags])=>tags.has(key)).map(([name])=>name)}
  search(query){
    const tag=/^tag:#?([^\s#"()]+)$/u.exec(query);
    if(!tag)return query;
    const paths=this.paths(tag[1]);
    if(!paths.length)return query;
    const escape=s=>s.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&').replace(/ /g,'\\x20').replace(/"/g,'\\x22');
    return `${query} OR path:/^(?:${paths.map(escape).join('|')})$/`;
  }
}

// Scope the extra results to the Tags view and attachment fields, not the vault cache.
function scopedAPI(original,methods){
  return new Proxy(original,{get(target,key){
    if(Object.hasOwn(methods,key))return methods[key];
    const value=Reflect.get(target,key,target);
    return typeof value==='function'?value.bind(target):value;
  }});
}
function makeTagApp(app,index){
  const metadataCache=scopedAPI(app.metadataCache,{
    getTags(){return index.counts(app.metadataCache.getTags?.() || Object.fromEntries(vaultTags(app).map(t=>[t,1])))}
  });
  const internalPlugins=scopedAPI(app.internalPlugins,{
    getEnabledPluginById(id){
      const plugin=app.internalPlugins.getEnabledPluginById(id);
      if(!plugin||id!=='global-search')return plugin;
      return scopedAPI(plugin,{openGlobalSearch:(query,...rest)=>plugin.openGlobalSearch(index.search(query),...rest)});
    }
  });
  return scopedAPI(app,{metadataCache,internalPlugins});
}
function embeddedTags(item){
  const xmp=item['XMP-dc:Subject'];
  if(xmp!=null)return arr(xmp).map(String);
  if(item['XMP-mpnote:Properties']||item['XMP-mpnote:properties'])return [];
  const other=item['IPTC:Keywords']??item['PDF:Keywords']??item['ItemList:Keywords']??item['Keys:Keywords'];
  return arr(other).flatMap(t=>String(t).split(/[,;]/)).map(t=>t.trim()).filter(Boolean);
}
async function scanEmbeddedTags(plugin){
  const {app,mediaTags}=plugin;
  const files=app.vault.getFiles().filter(f=>extX.includes(f.extension.toLowerCase())&&!f.path.includes('.mp-work-'));
  let failures=0;
  for(let start=0;start<files.length&&!plugin.dead&&plugin.o.indexMedia;start+=24){
    const batch=new Map();
    for(const file of files.slice(start,start+24)){
      if(plugin.docs.has(file.path))continue;
      batch.set(app.vault.adapter.getFullPath(file.path).normalize('NFC'),file.path);
    }
    if(!batch.size)continue;
    try{
      const args=['-config','','-j','-G1','-s','-XMP-dc:Subject','-XMP-dc:Description','-XMP-mpnote:all','-IPTC:Keywords','-PDF:Keywords','-ItemList:Keywords','-Keys:Keywords',...batch.keys()];
      const items=JSON.parse(await run('exiftool',args));
      if(plugin.dead||!plugin.o.indexMedia)return;
      for(const item of items){
        const file=batch.get(item.SourceFile.normalize('NFC'));
        if(!file||plugin.docs.has(file)||!app.vault.getAbstractFileByPath(file))continue;
        mediaTags.set(file,embeddedTags(item));
        plugin.indexNote(file,String(item['XMP-dc:Description']||''));
      }
    }catch(e){failures++;console.warn('Media Properties tag scan',e.message)}
  }
  if(failures&&!plugin.dead)new Notice('일부 파일의 태그를 가져오지 못했습니다.');
}
function installTagIntegration(plugin){
  const {app}=plugin;
  const attached=new Set();let timer;
  const refresh=view=>view.requestUpdateTags?.();
  function release(view){
    if(view.app===plugin.tagApp){view.app=app;refresh(view)}
    attached.delete(view);
  }
  function sync(){
    if(plugin.dead||!plugin.tagApp)return;
    const active=new Set(app.workspace.getLeavesOfType('tag').map(leaf=>leaf.view));
    for(const view of attached)if(!active.has(view)||!plugin.mediaTags.files.size)release(view);
    if(!plugin.mediaTags.files.size)return;
    for(const view of active){
      if(!view?.requestUpdateTags)continue;
      if(!attached.has(view)){
        if(view.app!==app)continue;
        const field=Object.getOwnPropertyDescriptor(view,'app');
        if(!field?.writable)continue;
        view.app=plugin.tagApp;attached.add(view);
      }
      refresh(view);
    }
  }
  const schedule=()=>{if(!plugin.dead){clearTimeout(timer);timer=setTimeout(sync,60)}};
  const index=plugin.mediaTags=new MediaTags(schedule);
  plugin.refreshTagScope=()=>{
    if(plugin.dead)return;
    if(!plugin.o.indexMedia){
      plugin.clearScannedNotes();
      for(const file of index.files.keys())if(!plugin.docs.has(file))index.files.delete(file);
      schedule();return;
    }
    if(!plugin.scanning)plugin.scanning=scanEmbeddedTags(plugin).finally(()=>{plugin.scanning=null});
  };
  app.workspace.onLayoutReady(()=>{if(plugin.o.indexMedia)plugin.refreshTagScope()});
  if(app.internalPlugins?.getEnabledPluginById&&app.metadataCache?.getTags)plugin.tagApp=makeTagApp(app,index);
  plugin.registerEvent(app.workspace.on('layout-change',schedule));
  plugin.registerEvent(app.vault.on('delete',file=>index.drop(file.path)));
  plugin.registerEvent(app.vault.on('rename',(file,old)=>index.rename(old,file.path)));
  plugin.register(()=>{clearTimeout(timer);for(const view of attached)release(view);index.files.clear()});
}

function propertyNames(plugin, input, view) {
  const {AbstractInputSuggest}=require('obsidian');
  if(!AbstractInputSuggest||!plugin.app.metadataTypeManager?.getAllProperties)return;
  class Names extends AbstractInputSuggest {
    getSuggestions(query){
      const used=new Set(['tags','title','author',...view.d.r.rows.map(a=>a.key.toLowerCase())]);
      const all=Object.values(plugin.app.metadataTypeManager.getAllProperties());
      return all.filter(item=>typeof item.name==='string'&&!used.has(item.name.toLowerCase())&&item.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0,25);
    }
    renderSuggestion(item,element){element.textContent=item.name}
    selectSuggestion(item){this.close();input.value=item.name;input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}))}
  }
  const suggest=new Names(plugin.app,input);
  (view.nameSuggests??=[]).push(suggest);
}
function closeSuggestions(view){
  view.suggest?.close();view.suggest=null;
  for(const suggest of view.nameSuggests||[])suggest.close();
  view.nameSuggests=[];
}
function vaultTags(app) {
  const cache=app.metadataCache;
  if(typeof cache.getTags==='function')return Object.keys(cache.getTags());
  const {getAllTags}=require('obsidian');
  const tags=new Set();
  for(const file of app.vault.getMarkdownFiles()){
    const record=cache.getFileCache(file);
    if(record)for(const tag of getAllTags(record)||[])tags.add(tag);
  }
  return [...tags];
}
function renderCompatibleField(plugin,view,container,type,model,key,changed){
  const {AbstractInputSuggest}=require('obsidian');
  const assign=value=>{model[key]=value;changed()};
  if(type==='checkbox'){
    const box=el(container,'input');box.type='checkbox';box.checked=model[key];
    box.onchange=()=>assign(box.checked);return;
  }
  if(!Array.isArray(model[key])){
    field(container,model[key]??'','값 없음',value=>assign(type==='number'&&value!==''?Number(value):value),'metadata-input-text',type);return;
  }
  const tags=type==='tags',box=el(container,'div','multi-select-container');
  const input=field(box,'','추가',()=>{},'multi-select-input');
  function paint(){
    for(const child of box.querySelectorAll('.multi-select-pill'))child.remove();
    model[key].forEach((name,index)=>{
      const pill=el(box,'div','multi-select-pill');
      const label=el(pill,'span','multi-select-pill-content',name);
      if(tags)label.onclick=()=>(plugin.tagApp||plugin.app).internalPlugins?.getEnabledPluginById?.('global-search')?.openGlobalSearch?.('tag:#'+tagKey(name));
      const remove=button(pill,'',name+' 제거',()=>{assign(model[key].filter((_,i)=>i!==index));paint()});
      remove.className='clickable-icon multi-select-pill-remove-button';setIcon(remove,'x');
      box.insertBefore(pill,input);
    });
  }
  function commit(raw){
    const incoming=raw.split(/[,\n]/).map(t=>t.trim()).filter(Boolean);
    const values=model[key].concat(incoming);
    const next=tags?uniqueTags(values):[...new Set(values)];
    input.value='';
    if(next.length!==model[key].length){assign(next);paint()}
  }
  if(tags&&AbstractInputSuggest){
    class Tags extends AbstractInputSuggest {
      getSuggestions(query){
        const taken=new Set(model[key].map(tagKey));
        const q=tagKey(query);
        return vaultTags(plugin.tagApp||plugin.app).filter(t=>tagKey(t).includes(q)&&!taken.has(tagKey(t))).slice(0,30);
      }
      renderSuggestion(tag,element){element.textContent=tag}
      selectSuggestion(tag){commit(tag);this.close()}
    }
    const suggest=new Tags(plugin.app,input);
    view.suggest=suggest;
  }
  input.onkeydown=e=>{if(!e.defaultPrevented&&!e.isComposing&&['Enter',','].includes(e.key)){e.preventDefault();commit(input.value)}};
  input.onblur=()=>{if(input.value)commit(input.value)};
  paint();
}
function mountProperty(plugin, view, container, key, type, model, fieldName, changed) {
  const kind = nativeTypes[type];
  const original = model[fieldName];
  const input = Array.isArray(original) ? original.slice() : original;
  let ready = false;
  try {
    const widget = plugin.app.metadataTypeManager?.getWidget?.(kind);
    if (widget?.type !== kind || typeof widget.render !== 'function') return false;
    container.dataset.propertyType = kind;
    const context = {
      app:type==='tags'?(plugin.tagApp||plugin.app):plugin.app, key, sourcePath:view.d.path, hoverSource:'media-properties',
      blur:()=>container.ownerDocument.activeElement?.blur?.(),
      onChange(value) {
        if (!ready || plugin.dead || !view.panel.contains(container) || view.d.r.locked) return;
        if (Array.isArray(original) && value != null && !Array.isArray(value)) return;
        let next = value ?? (Array.isArray(original) ? [] : type==='checkbox' ? false : '');
        if (type==='tags') next = uniqueTags(next);
        if (type==='number' && next!=='' && !Number.isFinite(next)) return;
        if (JSON.stringify(next)===JSON.stringify(model[fieldName])) return;
        model[fieldName] = Array.isArray(next) ? next.slice() : next;
        changed();
      }
    };
    widget.render(container, input==='' && ['date','number'].includes(type) ? null : input, context);
    if (!container.hasChildNodes()) return false;
    container.classList.add('mp-native');
    ready = true;
    return true;
  } catch (error) {
    container.replaceChildren();
    console.warn('Media Properties: using compatible input for '+kind, error);
    return false;
  }
}
// Use Obsidian's own link formatter so duplicate names follow the vault's path rules.
function bindVaultDrop(app, text, doc){
  function files(){
    const drag=app.dragManager?.draggable;
    const list=drag?.type==='files'?drag.files:drag?.type==='file'?[drag.file]:[];
    return (list||[]).filter(f=>f?.extension&&app.vault.getAbstractFileByPath(f.path)===f);
  }
  text.ondragover=event=>{
    if(doc.r.locked||!files().length)return;
    event.preventDefault();event.stopPropagation();
    if(event.dataTransfer)event.dataTransfer.dropEffect='link';
  };
  text.ondrop=event=>{
    const targets=files();
    if(!targets.length||doc.r.locked)return;
    event.preventDefault();event.stopPropagation();
    const value=targets.map(f=>app.fileManager.generateMarkdownLink(f,doc.path)).join('\n');
    const start=text.selectionStart,end=text.selectionEnd;
    text.focus();text.setRangeText(value,start,end,'end');
    text.oninput();
  };
}

// Only retain notes containing internal references. Never write to resolvedLinks.
function mediaRefs(note){
  const refs=[];
  const pattern=/```[\s\S]*?```|`[^`\n]*`|\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]|\[[^\]\n]*\]\((<[^>]+>|(?:[^()\s]|\([^()]*\))+)\)/g;
  for(const m of note.matchAll(pattern)){
    if(!m[1]&&!m[2]||note[m.index-1]==='\\')continue;
    let link=(m[1]||m[2].replace(/^<|>$/g,'')).split('#')[0].trim();
    if(!link||/^(?:[a-z]+:|\/\/)/i.test(link))continue;
    if(m[2])try{link=decodeURIComponent(link)}catch{continue}
    refs.push({link,range:[m.index,m.index+m[0].length]});
  }
  return refs;
}
function installMediaBacklinks(plugin){
  const {app}=plugin, notes=new Map(), hooks=new Map();
  let timer;
  function show(pane,target){
    if(!target||pane.backlinkCollapsed||plugin.dead)return;
    const dom=pane.backlinkDom;
    for(const [source,{note,refs}] of notes){
      const file=app.vault.getAbstractFileByPath(source);
      if(!file||file===target)continue;
      const content=refs.filter(ref=>app.metadataCache.getFirstLinkpathDest(ref.link,source)===target).map(ref=>ref.range);
      if(content.length&&(!pane.passSearchFilter||pane.passSearchFilter(file,note)))
        dom.addResult(file,{content,properties:[]},note);
    }
    pane.backlinkCountEl.textContent=String(dom.getMatchCount());dom.changed();
  }
  function restore(pane){
    const {original,wrapped,own}=hooks.get(pane);
    if(pane.recomputeBacklink===wrapped){
      if(own)pane.recomputeBacklink=original;else delete pane.recomputeBacklink;
      if(pane.file&&pane.backlinkCountEl?.isConnected)pane.recomputeBacklink(pane.file);
    }
    hooks.delete(pane);
  }
  function sync(){
    const panes=new Set(app.workspace.getLeavesOfType('backlink').map(l=>l.view?.backlink));
    for(const pane of hooks.keys())if(!panes.has(pane)||!notes.size)restore(pane);
    if(!notes.size)return;
    for(const pane of panes){
      const dom=pane?.backlinkDom;
      if(!dom?.addResult||!dom.getMatchCount||!dom.changed||!pane.backlinkCountEl||typeof pane.recomputeBacklink!=='function')continue;
      if(!hooks.has(pane)){
        const original=pane.recomputeBacklink;
        function wrapped(target){
          const result=original.call(this,target);
          try{show(this,target)}catch(error){console.warn('Media Properties: backlinks',error)}
          return result;
        }
        hooks.set(pane,{original,wrapped,own:Object.hasOwn(pane,'recomputeBacklink')});
        pane.recomputeBacklink=wrapped;
      }
      if(pane.file)pane.recomputeBacklink(pane.file);
    }
  }
  function refresh(){clearTimeout(timer);if(!plugin.dead)timer=setTimeout(sync,120)}
  plugin.indexNote=(source,note)=>{
    if(plugin.dead||notes.get(source)?.note===note)return;
    const refs=mediaRefs(note||'');
    if(refs.length)notes.set(source,{note,refs});else if(!notes.delete(source))return;
    refresh();
  };
  plugin.clearScannedNotes=()=>{for(const source of notes.keys())if(!plugin.docs.has(source))notes.delete(source);refresh()};
  function move(from,to){
    for(const [source,data] of [...notes])if(source===from||source.startsWith(from+'/')){
      notes.delete(source);if(to)notes.set(to+source.slice(from.length),data);
    }
    refresh();
  }
  plugin.registerEvent(app.vault.on('rename',(f,old)=>move(old,f.path)));
  plugin.registerEvent(app.vault.on('delete',f=>move(f.path,null)));
  plugin.registerEvent(app.workspace.on('layout-change',refresh));
  plugin.registerEvent(app.workspace.on('file-open',refresh));
  plugin.register(()=>{clearTimeout(timer);for(const pane of hooks.keys())restore(pane);notes.clear()});
}

module.exports=class Media extends Plugin{
 async onload(){bundledExif=path.join(this.app.vault.adapter.getFullPath(this.manifest.dir||this.app.vault.configDir+'/plugins/'+this.manifest.id),'tools','exiftool','exiftool');this.data=(await this.loadData())||{};this.o={...opts,...this.data.options};delete this.o.write;delete this.o.backup;this.views=new Map();this.docs=new Map();installMediaBacklinks(this);installTagIntegration(this);this.noteStatus=this.addStatusBarItem();this.noteStatus.classList.add('mp-status');this.noteStatus.style.display='none';this.q=Promise.resolve();this.addSettingTab(new Prefs(this.app,this));const w=this.app.workspace;const sync=()=>{this.status();clearTimeout(this.timer);this.timer=setTimeout(()=>this.scan(),100)};for(const e of ['active-leaf-change','layout-change','file-open'])this.registerEvent(w.on(e,sync));w.onLayoutReady(sync);this.registerEvent(this.app.vault.on('rename',sync));this.registerEvent(this.app.vault.on('modify',f=>{const d=this.docs.get(f.path);if(d&&!d.busy&&d.loaded){io.stat(d.file).then(s=>{if(!d.busy&&stamp(s)!==d.stamp){if(!d.dirty)this.loadFile(d);else{d.changed=true;this.refresh(d)}}}).catch(()=>{})}}))}
 settings(){for(const v of this.views.values())this.style(v);this.data.options={...this.o};clearTimeout(this.delay);this.delay=setTimeout(()=>this.persist(),300)}
 persist(){this.delay=null;this.q=this.q.then(()=>this.saveData(this.data)).catch(()=>new Notice('설정 저장 실패'))}
 divider(v){
  const g=v.grip=el(v.host,'div','mp-divider');v.host.insertBefore(g,v.panel);
  g.tabIndex=0;g.title='위아래로 드래그 · 두 번 클릭하면 기본 높이';
  for(const [k,x] of Object.entries({role:'separator','aria-orientation':'horizontal','aria-label':'노트 높이 (%)','aria-valuemin':18,'aria-valuemax':82}))g.setAttribute(k,x);
  const set=n=>{this.o.size=Math.min(82,Math.max(18,Math.round(n)));this.settings();this.heightSlider?.setValue(this.o.size)};
  g.onpointerdown=e=>{if(e.button!==0||!e.isPrimary)return;e.preventDefault();g.setPointerCapture(e.pointerId);const start=e.clientY,h=Math.max(1,v.host.clientHeight),size=this.o.size;v.host.classList.add('mp-drag');g.onpointermove=ev=>{if(ev.pointerId===e.pointerId)set(size+(start-ev.clientY)*100/h)}};
  g.onlostpointercapture=()=>{g.onpointermove=null;v.host.classList.remove('mp-drag')};g.ondblclick=()=>set(opts.size);
  g.onkeydown=e=>{const delta=e.shiftKey?10:2;const keys={ArrowUp:this.o.size+delta,ArrowDown:this.o.size-delta,Home:18,End:82,Enter:opts.size};if(Object.hasOwn(keys,e.key)){e.preventDefault();e.stopPropagation();set(keys[e.key])}};
 }
 style(v){const {panel:p,d}=v;if(!v.grip)this.divider(v);v.grip.setAttribute('aria-valuenow',this.o.size);for(const [k,a] of Object.entries({size:this.o.size+'%',font:this.o.font+'%',gap:this.o.gap+'px',width:this.o.wide?'100%':'var(--file-line-width, 700px)'}))p.style.setProperty('--mp-'+k,a);p.classList.toggle('mp-no-props',!this.o.props);p.classList.toggle('mp-no-note',!this.o.notes);this.showSaveState(v)}
 showSaveState({d,msg}){
   if(!msg)return;
   let state=d.warning||'';
   if(d.loading)state='읽는 중…';
   else if(d.error)state=d.error;
   else if(d.r.locked)state='읽기 전용';
   else if(d.changed)state='외부 변경 감지 · 자동 저장 중지. 편집 내용을 복사한 뒤 파일을 다시 여세요.';
   if(msg.textContent!==state)msg.textContent=state;
   msg.title=state;
   msg.classList.toggle('mp-warn',!!(d.error||d.warning||d.changed));
 }
 refresh(d){
   if(this.dead)return;
   for(const view of this.views.values())if(view.d===d)this.showSaveState(view);
   if(!d.dirty&&!d.loading&&!d.busy&&!d.error&&![...this.views.values()].some(v=>v.d===d)){
     if(this.docs.get(d.path)===d)this.docs.delete(d.path);
   }
   clearTimeout(this.countTimer);
   this.countTimer=setTimeout(()=>{if(!this.dead)this.status()},120);
 }
 detach(v){
   closeSuggestions(v);v.grip?.remove();
   v.host.classList.remove('mp-drag','mp-host');
   if(v.comp)this.removeChild(v.comp);
   v.panel.remove();v.media.classList.remove('mp-media');
   this.views.delete(v.leaf);
   if(v.d.dirty&&!v.d.error&&!v.d.changed)this.flush(v.d);
   this.refresh(v.d);
 }
 scan(){if(this.dead)return;let live=new Set();this.app.workspace.iterateAllLeaves(leaf=>{const view=leaf.view,f=view.file;if(!f||leaf.isDeferred||!['image','audio','video','pdf'].includes(view.getViewType()))return;const media=view.contentEl||view.containerEl?.querySelector('.view-content');if(!media?.parentElement)return;live.add(leaf);const old=this.views.get(leaf);if(old&&old.d.path===f.path&&old.panel.parentElement===media.parentElement&&old.media===media)return;if(old)this.detach(old);const host=media.parentElement;host.classList.add('mp-host');media.classList.add('mp-media');const panel=el(host,'div','mp-panel');let d=this.docs.get(f.path);if(!d){d={path:f.path,file:this.app.vault.adapter.getFullPath(f.path),r:{title:'',author:'',tags:[],rows:[],note:''}};this.docs.set(f.path,d);this.loadFile(d)}const v={leaf,host,panel,media,d};this.views.set(leaf,v);this.render(v)});for(const v of [...this.views.values()])if(!live.has(v.leaf))this.detach(v);this.status()}
 autosave(d){if(!d.loaded||d.r.locked||d.loading)return;d.revision=(d.revision||0)+1;d.dirty=true;d.saved=false;d.error='';clearTimeout(d.timer);d.timer=setTimeout(()=>this.flush(d),900);this.refresh(d)}
 flush(d){clearTimeout(d.timer);if(d.busy||!d.loaded||!d.dirty||d.changed||d.r.locked)return d.task;const rev=d.revision;const snapshot={...d,r:JSON.parse(JSON.stringify(d.r)),finder:this.o.finder!==false};d.busy=true;this.refresh(d);
 d.task=(async()=>{try{for(let i=0;;i++){try{await write(snapshot);break}catch(e){if(!e.retryMac||i>=2)throw e;await new Promise(resolve=>setTimeout(resolve,200))}}d.stamp=snapshot.stamp;d.warning=snapshot.warning||'';d.error='';d.dirty=rev!==d.revision;d.saved=!d.dirty;if(!this.dead){this.mediaTags.set(d.path,snapshot.r.tags);this.indexNote(d.path,snapshot.r.note);this.inspect(d)}if(process.platform==='darwin')macTool('mdimport',['-i',d.file]).catch(()=>{})}catch(e){d.error='자동 저장 실패 · '+e.message;d.saved=false;d.dirty=true;new Notice(d.error)}finally{d.busy=false;this.refresh(d);if(rev!==d.revision&&!d.changed)this.flush(d)}})();return d.task}
 status(){const bar=this.noteStatus;if(!bar)return;const v=this.views.get(this.app.workspace.activeLeaf);bar.style.display='none';if(!this.o.showStatus||!v||v.d.loading)return;const {r}=v.d,options=optionsFor(this,extension(v.d));const count=fields.filter(([k])=>options[k]).length+r.rows.filter(x=>x.key.trim()).length+(v.d.extra||[]).length;const text=r.note||'';const words=text.trim()?text.trim().split(/\s+/u).length:0;bar.replaceChildren();bar.style.display='flex';const props=el(bar,'span','mp-stat',count+'개 속성');props.title='선택한 표시 속성 및 이름이 있는 사용자 속성';props.onclick=()=>{if(this.o.props){v.closed=!v.closed;this.render(v)}};const mode=el(bar,'span','mp-stat');setIcon(mode,v.preview?'book-open':'pencil');mode.title=v.preview?'편집':'읽기 보기';mode.onclick=()=>{v.preview=!v.preview;this.render(v)};el(bar,'span','',words+'개 단어');el(bar,'span','',Array.from(text).length+'개 문자')}
 async inspect(d){const ticket=d.ticket=(d.ticket||0)+1;d.extra=[];const ext=extension(d),o=optionsFor(this,ext);const keys=(formats[ext]||'').split(' ').filter(k=>extras[k]&&o[k]);if(!keys.length)return;const tags=[...new Set(keys.flatMap(k=>extras[k][1].split(' ')))];try{const [result]=JSON.parse(await run('exiftool',['-config','','-j','-G1','-s',...tags.map(k=>'-'+k),d.file]));if(ticket!==d.ticket)return;for(const k of keys){const [label,names]=extras[k];for(const name of names.split(' ')){const found=Object.entries(result).find(([key])=>key===name||key.endsWith(':'+name));if(found&&found[1]!=null){d.extra.push([label,String(found[1])]);break}}}}catch(e){if(ticket!==d.ticket)return;new Notice('선택한 속성을 읽지 못했습니다: '+e.message)}for(const v of this.views.values())if(v.d===d&&v.extraBox?.isConnected)this.extraRows(v);this.status()}
 extraRows(v){v.extraBox.replaceChildren();for(const [label,value] of v.d.extra||[]){const line=el(v.extraBox,'div','metadata-property');const key=el(line,'div','metadata-property-key');const lock=el(key,'span','mp-lock');setIcon(lock,'lock');lock.title='읽기 전용';el(key,'span','mp-label',label);el(line,'div','metadata-property-value mp-static',value)}}
 async loadFile(d){clearTimeout(d.timer);this.inspect(d);d.error='';d.loaded=false;d.busy=false;d.loading=true;this.refresh(d);try{const s=stamp(await io.stat(d.file));const r=unpack(await metadata(d.file));if(s!==stamp(await io.stat(d.file)))throw Error('읽는 중 원본이 변경됐습니다. 파일을 다시 열어 주세요.');d.stamp=s;d.r=r;this.mediaTags.set(d.path,r.tags);this.indexNote(d.path,r.note);defaultsFor(this,extension(d),r);d.warning='';d.loaded=true;d.changed=d.dirty=d.saved=false}catch(e){d.error=e.message.includes('mutagen')?'Python mutagen 필요':e.message}finally{d.loading=false;this.redraw(d)}}
 redraw(d){for(const v of this.views.values())if(v.d===d)this.render(v)}
 render(v){
   this.status();
   const {panel:p,d}=v,r=d.r;
   const oldScroll=p.scrollTop;
   if(v.comp){this.removeChild(v.comp);v.comp=null}
   p.replaceChildren();
   p.ownerDocument.defaultView.requestAnimationFrame(()=>{if(p.isConnected)p.scrollTop=oldScroll});
   const icon=(parent,id,label,fn)=>{
     const b=button(parent,'',label,fn);
     b.className='clickable-icon';setIcon(b,id);return b;
   };
   const confirm=t=>p.ownerDocument.defaultView.confirm(t);
   const change=()=>this.autosave(d);
   const update=()=>{change();this.redraw(d)};
   v.msg=el(p,'div','mp-msg');
   v.msg.setAttribute('role','status');
 closeSuggestions(v);
 this.style(v);
 const main=el(p,'div','mp-body');if(d.loading)return;if(!d.loaded)return;main.inert=!!r.locked;
 const props=el(main,'div','metadata-container');const heading=el(props,'div','metadata-properties-heading');const toggle=()=>{v.closed=!v.closed;props.classList.toggle('is-collapsed',v.closed);content.hidden=v.closed;heading.setAttribute('aria-expanded',String(!v.closed));setIcon(arrow,v.closed?'chevron-right':'chevron-down')};const arrow=el(heading,'span','collapse-indicator');setIcon(arrow,v.closed?'chevron-right':'chevron-down');el(heading,'span','metadata-properties-title','속성');heading.tabIndex=0;heading.setAttribute('role','button');heading.setAttribute('aria-expanded',String(!v.closed));heading.onclick=toggle;heading.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle()}};const content=el(props,'div','metadata-content');content.hidden=!!v.closed;props.classList.toggle('is-collapsed',!!v.closed);{const ext=extension(d),shown=optionsFor(this,ext);const list=el(content,'div','metadata-properties');const row=(key,type,obj,k,i)=>{const line=el(list,'div','metadata-property');line.dataset.propertyType=type;
const touch=()=>{if(i!=null)delete obj.defaultOnly;change()};const left=el(line,'div','metadata-property-key');const ico={text:'text',date:'calendar',tags:'tags',checkbox:'check-square',number:'hash',list:'list'};const pick=icon(left,ico[type]||'text',types[type]?.[1]||type,()=>{if(i==null)return;const {Menu}=require('obsidian');const menu=new Menu();for(const t of ['text','number','list','date','checkbox'])menu.addItem(item=>item.setTitle(types[t][1]).setIcon(ico[t]).onClick(()=>{if(type!==t&&(!String(obj.value)||confirm('형식을 변경하면 이 값이 초기화됩니다. 계속할까요?'))){delete obj.defaultOnly;obj.type=t;obj.value=t==='list'?[]:t==='checkbox'?false:'';update()}}));const rect=pick.getBoundingClientRect();menu.showAtPosition({x:rect.left,y:rect.bottom})});if(i==null)el(left,'span','mp-label',key);else field(left,key,'이름',t=>{obj.key=t;touch()},'metadata-property-key-input');const val=el(line,'div','metadata-property-value');
if(i!=null)propertyNames(this,left.querySelector('input'),v);
line.dataset.propertyKey=(i==null?k:key).toLowerCase();
if(!mountProperty(this,v,val,i==null?k:key,type,obj,k,touch)){
  renderCompatibleField(this,v,val,type,obj,k,touch);
}
if(i!=null){this.rowActions({line,icon,obj,index:i,rows:r.rows,confirm,update})}
};
this.renderPropertyList({v,r,fields,shown,row,list,content,ext,p,update});}
this.renderNote({v,d,r,main,p,icon,change});
}
rowActions({line,icon,obj,index:i,rows,confirm,update}){
  icon(line,'x','속성 삭제',()=>{
    if(String(obj.value)&&!confirm('속성을 삭제할까요?'))return;
    rows.splice(i,1);update();
  });
}
renderPropertyList({v,r,fields,shown,row,list,content,ext,p,update}){
  for(const [k,label] of fields){
    if(!shown[k])continue;
    const name=k==='author'&&extAudio.includes(ext)?'아티스트':label;
    row(k==='tags'?'tags':name,k==='tags'?'tags':'text',r,k);
  }
  v.extraBox=el(list,'div','mp-extra');this.extraRows(v);
  r.rows.forEach((a,i)=>row(a.key,a.type,a,'value',i));
  button(content,'＋ 속성 추가','아이콘을 눌러 형식 변경',()=>{
    r.rows.push({type:'text',key:'',value:''});
    this.redraw(v.d);
    const keys=p.querySelectorAll('.metadata-property-key-input');
    keys[keys.length-1]?.focus();
  }).className='metadata-add-button';
}
renderNote({v,d,r,main,p,icon,change}){
 const note=el(main,'div','mp-note');icon(note,v.preview?'pencil':'book-open',v.preview?'편집':'읽기 보기',()=>{v.preview=!v.preview;this.render(v)});if(v.preview){v.comp=this.addChild(new Component());const dest=el(note,'div','markdown-rendered');MarkdownRenderer.render(this.app,r.note||'메모 없음',dest,d.path,v.comp).catch(console.error)}else{const text=el(note,'textarea','mp-text');bindVaultDrop(this.app,text,d);text.onkeydown=e=>{if(e.isComposing||!(e.metaKey||e.ctrlKey)||e.altKey)return;let key=e.key.toLowerCase();if(!['b','i','k','s'].includes(key))return;e.preventDefault();e.stopPropagation();if(key==='s'){this.flush(d);return}const a=text.selectionStart,b=text.selectionEnd,sel=text.value.slice(a,b),mark=key==='b'?'**':key==='i'?'*':'[';text.setRangeText(mark+sel+(key==='k'?']()':mark),a,b,'end');if(key==='k')text.setSelectionRange(b+3,b+3);else text.setSelectionRange(a+mark.length,b+mark.length);text.oninput()};text.value=r.note;text.placeholder='';const resize=()=>{text.style.height='auto';text.style.height=text.scrollHeight+6+'px'};text.oninput=e=>{r.note=text.value;resize();if(!e?.isComposing)change();else clearTimeout(d.timer)};text.oncompositionend=()=>text.oninput();text.onblur=()=>{if(d.dirty&&!d.error)this.flush(d)};p.ownerDocument.defaultView.requestAnimationFrame(resize)}}
 onunload(){this.dead=true;clearTimeout(this.countTimer);for(const d of this.docs.values())if(d.dirty&&!d.error)this.flush(d);clearTimeout(this.timer);if(this.delay){clearTimeout(this.delay);this.persist()}for(const v of [...this.views.values()])this.detach(v)}
};