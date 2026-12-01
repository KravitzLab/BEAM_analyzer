'use strict';
const $=id=>document.getElementById(id);let files=[],key=[],metrics=[],fits=[],groups=[],analysisRows=[],plotCSV=[],statsCSV=[],currentTraces=[],lastPlotLayout=null;let trimCfg={mode:'none',hours:72,limited:false},dataDirty=true;const colors=['#38ad86','#c693e1','#388e80','#9a69b8','#d19637','#4e647a','#d47aab','#587d46','#8f7967','#5f98ab'];let groupColors={},selectedGroups={},xCols=[],hueCols=[];const twoGroupPalette=['#38ad86','#c693e1'];
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function fmt(x,n=3){if(x===null||x===undefined||!Number.isFinite(+x))return '—';return Number(x).toFixed(n)}function qName(s){return String(s||'').replace(/^.*[\\/]/,'')}function stem(s){return qName(s).replace(/\.[^/.]+$/,'')}function prefix(s){return stem(s).replace(/_\d{8}(?:\d{2}(?:\d{2})?)?$/,'')}function num(x){if(x===undefined||x===null||x==='')return NaN;return Number(String(x).replace(/%/g,'').trim())}function hour(d){return d.getHours()}function dateFormat(d){return d?`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`:''}function parseDate(s){if(!s)return null;if(s instanceof Date)return isNaN(s)?null:s;const txt=String(s).trim();let d;if(/^\d{4}-\d\d-\d\d/.test(txt)){let iso=txt.replace(' ','T');d=new Date(iso);if(!isNaN(d))return d}d=new Date(txt);return isNaN(d)?null:d}function midnightAtOrAfter(d){return firstClockStart(d,0)}function firstClockStart(d,clockHour){if(!d)return null;let start=new Date(d.getFullYear(),d.getMonth(),d.getDate(),clockHour,0,0,0);if(start.getTime()<d.getTime())start.setDate(start.getDate()+1);return start}function analysisStart(f){if(trimCfg.mode==='none')return f.first;if(trimCfg.mode==='last'&&trimCfg.limited)return new Date(Math.max(+f.first,+f.last-analysisPlotHours()*3600000));return trimCfg.mode==='shared'?firstClockStart(f.first,0):firstClockStart(f.first,Number(trimCfg.mode))}
// Shared hours align each recording to its first available midnight.
// Retain consecutive elapsed-hour bins only when every recording has data.
let sharedHourBins=new Set(), sharedWindowHours=0, commonAvailableHours=0;
function commonContiguousBins(mode){
 if(!files.length)return 0;
 let shared=null;
 for(const f of includedFiles()){
  const origin=mode==='none'?f.first:mode==='shared'?firstClockStart(f.first,0):firstClockStart(f.first,Number(mode));
  if(!origin)return 0;
  const bins=new Set(f.rows.filter(r=>r.dt>=origin).map(r=>Math.floor((r.dt-origin)/3600000)));
  shared=shared===null?bins:new Set([...shared].filter(x=>bins.has(x)));
 }
 if(!shared)return 0;let n=0;while(shared.has(n))n++;
 return n;
}
function updateSharedHours(){
 sharedHourBins=new Set();sharedWindowHours=0;
 if(!files.length||$('trimMode').value!=='shared')return;
 // Only consecutive shared hourly bins from the beginning are included.
 const n=commonContiguousBins('shared');
 sharedWindowHours=n;
 sharedHourBins=new Set(Array.from({length:n},(_,i)=>i));
}
function updateDurationLimit(){
 const sel=$('trimMode').value,slider=$('windowHours'),limit=$('limitDuration');
 limit.disabled=sel==='shared'||sel==='last';
 if(sel==='last')limit.checked=true;
 const available=['none','last'].includes(sel)?Math.ceil(Math.max(0,...includedFiles().map(f=>(f.last-f.first)/3600000))):commonContiguousBins(sel);
 commonAvailableHours=available;
 if(!files.length){slider.max=168;slider.min=6;slider.disabled=true;return;}
 const maxHours=Math.min(168,Math.floor(available/6)*6);
 slider.max=String(Math.max(6,maxHours));
 slider.disabled=sel==='shared'||!limit.checked||available<6;
 if(+slider.value>maxHours && maxHours>=6)slider.value=String(maxHours);
 if(available<6 && sel!=='shared')slider.value='6';
}
function analysisPlotHours(){
 if(trimCfg.mode==='shared')return sharedWindowHours;
 if(!trimCfg.limited){
  return includedFiles().reduce((hours,file)=>{
   const span=Math.floor((file.last-analysisStart(file))/3600000)+1;
   return Math.max(hours,span);
  },1);
 }
 return Math.max(1,Math.min(trimCfg.hours,commonAvailableHours||trimCfg.hours));
}function download(name,text,mime='text/csv;charset=utf-8'){const b=new Blob([text],{type:mime}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)}function csv(rows){return Papa.unparse(rows,{header:true,skipEmptyLines:false,escapeFormulae:true})}function table(node,rows,max=250){if(!rows.length){$(node).innerHTML='<p style="padding:12px">No rows to display.</p>';return}const cols=[...new Set(rows.flatMap(r=>Object.keys(r)))];$(node).innerHTML=`<table><thead><tr>${cols.map(c=>`<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,max).map(r=>`<tr>${cols.map(c=>`<td>${escapeHtml(r[c]??'')}</td>`).join('')}</tr>`).join('')}</tbody></table>${rows.length>max?`<p style="padding:8px">Showing ${max} of ${rows.length.toLocaleString()} rows. Export CSV for all data.</p>`:''}`}
function log(msg,kind=''){const el=$('message');const success=kind!=='error'&&/^Loaded \d+ CSV\(s\) into \d+ recordings/.test(msg);el.textContent=(success?'✓ ':'')+msg;el.classList.toggle('upload-success',success);el.classList.toggle('upload-error',kind==='error');el.style.color=kind==='error'?'#b63e3e':'#187553'}function notify(id,msg,warn=false){$(id).textContent=msg;$(id).classList.toggle('warn',warn)}function jump(panel, view='Circadian') {
 const destination = document.querySelector(`.nav[data-panel="${panel}"]${panel === 'plots' ? `[data-view="${view}"]` : ''}`);
 if (!destination) return;
 beamView = view;
 const sidebars = {upload:'uploadSidebarOptions',keyPanel:'keySidebarOptions',selection:'selectionSidebarOptions',quality:'qualitySidebarOptions',plots:'plotSidebarOptions'};
 for (const [page, sidebar] of Object.entries(sidebars)) $(sidebar).classList.toggle('hidden',page!==panel);
 document.querySelectorAll('.nav').forEach(button=>{
  button.classList.toggle('active',button===destination);
  if(button===destination)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 });
 document.querySelectorAll('.panel').forEach(section=>section.classList.toggle('active',section.id===panel));
 $('statisticsSection').hidden=panel!=='plots'||view!=='Circadian';
 $('metricsOptions').hidden=panel!=='plots'||view!=='Circadian';
 $('correlationOptions').hidden=panel!=='plots'||view!=='Correlations';
 $('correlationSummary').hidden=panel!=='plots'||view!=='Correlations';
 $('dashboardGrid').dataset.view=view;
 document.querySelector('.app-scroll').scrollTop=0;
 refreshWorkspace();
 if(panel==='plots')generateDashboard();
}
document.querySelectorAll('.nav').forEach(button=>button.onclick=()=>jump(button.dataset.panel,button.dataset.view));
$('goToPlots').onclick=()=>jump('plots');
function mapParsed(rows,src){if(!rows.length)return[];let cols=Object.keys(rows[0]);let dtcol=cols.find(c=>c.trim().toLowerCase()==='datetime');if(!dtcol)throw Error(`Missing datetime column: ${src}`);return rows.filter(r=>r&&Object.values(r).some(x=>String(x??'').trim()!=='')).map(r=>{let d=parseDate(r[dtcol]);if(!d)return null;return {data:r,dt:d,source:src}}).filter(Boolean)}
async function upload(append,providedFiles=null){let list=providedFiles||[...$('fileInput').files];if(!list.length){log('Choose one or more CSV/ZIP files first.','error');return}log('Reading files and concatenating recordings…');await new Promise(r=>setTimeout(r,30));try{let collected=new Map();if(append)for(let f of files)collected.set(prefix(f.filename),f.rows.slice());let inputCount=0,invalid=0;async function parseOne(name,text){let result=Papa.parse(text,{header:true,skipEmptyLines:true,transformHeader:h=>h.trim()});if(result.errors.length && !result.data.length)throw Error(`${name}: CSV parse error`);let rr=mapParsed(result.data,name);invalid+=result.data.length-rr.length;let p=prefix(name);if(!collected.has(p))collected.set(p,[]);collected.get(p).push(...rr);inputCount++}for(let f of list){if(f.name.toLowerCase().endsWith('.zip')){let zip=await JSZip.loadAsync(f);for(let member of Object.values(zip.files)){if(member.dir||!member.name.toLowerCase().endsWith('.csv'))continue;await parseOne(qName(member.name),await member.async('string'))}}else if(f.name.toLowerCase().endsWith('.csv'))await parseOne(f.name,await f.text())}if(!inputCount)throw Error('No CSV files found');let next=[];for(let [p,rs] of [...collected].sort((a,b)=>a[0].localeCompare(b[0]))){rs.sort((a,b)=>a.dt-b.dt);let seen=new Set(),unique=[],duplicates=0;for(let r of rs){let stable=Object.entries(r.data).filter(([k])=>k!=='source_file'&&k!=='file_id').sort((a,b)=>a[0].localeCompare(b[0]));let sig=JSON.stringify(stable);if(!seen.has(sig)){seen.add(sig);unique.push(r)}else duplicates++}if(!unique.length)continue;next.push({filename:p+'.csv',rows:unique,duplicates,device:unique.find(r=>r.data.device_id)?.data.device_id||p.match(/BEAM\d+/i)?.[0]||'',first:unique[0]?.dt,last:unique.at(-1)?.dt})}if(!next.length)throw Error('No valid dated observations');let oldKey=key;files=next;if(!append){
 $('trimMode').value='none';$('limitDuration').checked=false;$('windowHours').value=72;
 activityScale='auto';statUnit='Recording';inactivityThreshold=1;
}key=files.map(f=>{let previous=oldKey.find(k=>k.filename===f.filename);return previous?{...previous,device_id:f.device}:({filename:f.filename,device_id:f.device,Mouse_ID:'',Gene:'',Genotype:'',Exclude:'0',Notes:'',match_status:'No key'})});applyTrim();renderAll();log(`Loaded ${inputCount} CSV(s) into ${files.length} recordings; ${invalid} rows with invalid dates discarded.`);if(pendingKeyRows){matchStagedKeyRows(pendingKeyRows,pendingKeyFilename)}refreshQC();return true}catch(err){log('Error: '+err.message,'error');console.error(err);return false}}
$('fileInput').addEventListener('change',async()=>{
 const input=$('fileInput');
 const provided=[...input.files];
 input.value='';
 if(provided.length)await importWorkspaceFiles(provided);
});
$('replaceBtn').onclick=()=>importWorkspaceFiles([...$('fileInput').files]);
$('clearBtn').onclick=()=>{
 files=[];key=[];metrics=[];analysisRows=[];fits=[];statsCSV=[];
 pendingKeyRows=null;pendingKeyFilename='';setKeyUploadStatus('');
 $('appendUpload').checked=false;
 applyTrim();renderAll();refreshQC();log('Recordings cleared.');
};
function trimmed(f){let start=analysisStart(f);if(!start)return [];if(trimCfg.mode==='shared'){return f.rows.filter(r=>sharedHourBins.has(Math.floor((r.dt-start)/3600000)))}if(!trimCfg.limited)return trimCfg.mode==='none'?f.rows:f.rows.filter(r=>r.dt>=start);let end=new Date(start.getTime()+analysisPlotHours()*3600000);return f.rows.filter(r=>r.dt>=start&&(trimCfg.mode==='last'?r.dt<=end:r.dt<end))}function activeRows(f){return isExcluded(f.filename)?[]:trimmed(f)}function durationInfo(){return files.map(f=>{let rr=activeRows(f),first=rr[0]?.dt,last=rr.at(-1)?.dt;return {filename:f.filename,'Original first':dateFormat(f.first),'Original last':dateFormat(f.last),'Original span (h)':fmt((f.last-f.first)/3600000,1),'Retained first':dateFormat(first),'Retained last':dateFormat(last),'Retained span (h)':first?fmt((last-first)/3600000,1):0,'Rows kept':rr.length,'Rows dropped':f.rows.length-rr.length}})}function applyTrim(){
 updateSharedHours();
 updateDurationLimit();
 trimCfg={mode:$('trimMode').value,hours:Math.max(6,+$('windowHours').value||72),limited:$('limitDuration').checked};
 const shared=trimCfg.mode==='shared';
 $('durationValue').textContent=shared
  ? (sharedWindowHours?`${sharedWindowHours} shared hours`:'No shared hours')
  : !trimCfg.limited?'Full recording'
    : commonAvailableHours<6&&files.length?`${commonAvailableHours} hours available`:`${trimCfg.hours} hours`;
 $('plotHours').value=analysisPlotHours();
 dataDirty=true;metrics=[];analysisRows=[];
 table('durationTable',durationInfo());refreshCounters();notify('analysisMessage','Analysis window changed.');
}

$('windowHours').addEventListener('input',()=>{$('durationValue').textContent=`${$('windowHours').value} hours`});
for(const id of ['trimMode','limitDuration','windowHours'])$(id).addEventListener('change',()=>{
 applyTrim();refreshQC();generateDashboard();
});
applyTrim();
for(const id of ['lightsOff','activityColumn'])$(id).addEventListener('change',()=>{dataDirty=true;generateDashboard()});
async function zipData(trim){if(!files.length)return;let z=new JSZip();for(let f of files){let rr=trim?activeRows(f):f.rows;z.file(f.filename,csv(rr.map(r=>({...r.data,datetime:dateFormat(r.dt),source_file:r.source}))))}download(trim?'BEAM_trimmed.zip':'BEAM_concatenated.zip',await z.generateAsync({type:'blob'}),'application/zip')}
$('exportCombined').onclick=()=>zipData(false);$('exportTrimmed').onclick=()=>zipData(true);
function renderKey(){let cols=[...new Set(key.flatMap(k=>Object.keys(k)))].sort((a,b)=>Number(b==='Exclude')-Number(a==='Exclude'));$('keyTable').innerHTML=key.length?'<table><thead><tr>'+cols.map(c=>'<th'+(c==='Exclude'?' class="exclude-cell"':'')+'>'+escapeHtml(c)+'</th>').join('')+'</tr></thead><tbody>'+key.map((r,i)=>'<tr class="'+(isExcluded(r.filename)?'excluded-row':'')+'">'+cols.map(c=>c==='Exclude'?'<td class="exclude-cell"><input type="checkbox" data-row="'+i+'" data-field="Exclude" '+(keyExcluded(r)?'checked':'')+' aria-label="Exclude '+escapeHtml(r.filename)+'"></td>':'<td><input data-row="'+i+'" data-field="'+escapeHtml(c)+'" value="'+escapeHtml(r[c]??'')+'" '+(['filename','device_id','match_status'].includes(c)?'readonly':'')+'></td>').join('')+'</tr>').join('')+'</tbody></table>':'<p>Load recordings before editing metadata.</p>';for(const e of $('keyTable').querySelectorAll('input:not([readonly])'))e.onchange=()=>{const k=key[+e.dataset.row];if(e.dataset.field!=='Exclude')k[e.dataset.field]=e.value;if(e.dataset.field==='Exclude'){setRecordingExclusion(k,e.checked);return}dataDirty=true;metrics=[];analysisRows=[];refreshGroupColumns();buildGroups()}}
function refreshGroupColumns(useDefault=true){let options=[...new Set(key.flatMap(k=>Object.keys(k)))].filter(c=>!['filename','device_id','match_status','Exclude','Notes'].includes(c));if(useDefault&&!xCols.length){const k=['Group','Genotype'].find(c=>options.includes(c)&&new Set(key.map(r=>r[c]).filter(Boolean)).size>1);if(k)xCols=[k]}xCols=xCols.filter(c=>options.includes(c));hueCols=hueCols.filter(c=>options.includes(c));$('availableColumns').innerHTML=options.map(c=>`<option>${escapeHtml(c)}</option>`).join('');$('xColumns').innerHTML=xCols.map(c=>`<option>${escapeHtml(c)}</option>`).join('');$('hueColumns').innerHTML=hueCols.map(c=>`<option>${escapeHtml(c)}</option>`).join('');syncQuickGroupOptions(options)}
$('addColumn').onclick=()=>{let c=$('newColumn').value.trim();if(!c||!key.length)return; if(key.some(k=>Object.hasOwn(k,c))){notify('keyMessage','Column already exists.',true);return}for(let k of key)k[c]='';renderKey();refreshGroupColumns();$('newColumn').value=''};
$('resetKey').onclick=()=>{pendingKeyRows=null;pendingKeyFilename='';setKeyUploadStatus('');key=files.map(f=>({filename:f.filename,device_id:f.device,Mouse_ID:'',Gene:'',Genotype:'',Exclude:'0',Notes:'',match_status:'No key'}));applyTrim();renderKey();refreshGroupColumns();buildGroups();refreshQC()};
$('exportKey').onclick=()=>{if(key.length)download('BEAM_metadata_key.csv',csv(key))};
let pendingKeyRows=null,pendingKeyFilename='';function setKeyUploadStatus(text,kind=''){let el=$('keyUploadStatus');el.textContent=text;el.hidden=!text;el.className='key-upload-status'+(kind?' '+kind:'')}
async function importKeyFiles(input) {
 if(!input.length)return;
 if(input.length!==1){
  setKeyUploadStatus('Choose one metadata key at a time.','bad');
  return;
 }
 const file=input[0];
 const picker=$('keyInput');
 if(picker.disabled)return;
 picker.disabled=true;
 try{
  let rows;
  if(/\.xlsx?$/i.test(file.name)){
   const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});
   rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{defval:''});
  }else if(/\.csv$/i.test(file.name)){
   rows=Papa.parse(await file.text(),{header:true,skipEmptyLines:true}).data;
  }else{
   throw Error('Choose a CSV or Excel file.');
  }
  if(!rows.length)throw Error('Key contains no rows');
  const normalized=normalizeMetadataKey(rows);
  pendingKeyRows=rows;
  pendingKeyFilename=file.name;
  if(files.length){
   matchStagedKeyRows(rows,file.name,normalized);
   generateDashboard();
  }else{
   setKeyUploadStatus('Loaded '+file.name+'; waiting for recordings','good');
  }
 }catch(error){
  setKeyUploadStatus('Key import failed: '+error.message,'bad');
 }finally{
  picker.disabled=false;
 }
}

$('keyInput').addEventListener('change',event=>{
 const picker=event.currentTarget;
 const input=[...picker.files];
 picker.value='';
 importKeyFiles(input);
});

function normalizeMetadataKey(rows){
 const normalized=rows.map(canonicalKey);
 if(!normalized.some(row=>row.filename||row.Mouse_ID))throw Error('Key must contain Filename, File or Mouse_ID');
 return normalized;
}

function matchStagedKeyRows(rows,name,normalized=normalizeMetadataKey(rows)){
 const columns=[...new Set(normalized.flatMap(Object.keys))];let matched=0,ambiguous=0;
 key=files.map(f=>{const hits=matchKey(f,normalized),found=hits.length===1?hits[0]:null;if(found)matched++;if(hits.length>1)ambiguous++;return {...Object.fromEntries(columns.map(c=>[c,found?.[c]??''])),filename:f.filename,device_id:f.device,Mouse_ID:found?.Mouse_ID??'',Gene:found?.Gene??'',Genotype:found?.Genotype??'',Exclude:found?.Exclude??'0',Notes:found?.Notes??'',match_status:found?'Matched':hits.length?'Ambiguous':'Unmatched'}});
 dataDirty=true;metrics=[];analysisRows=[];refreshGroupColumns();applyTrim();renderAll();refreshQC();
 setKeyUploadStatus(name+': '+matched+'/'+files.length+' matched; '+ambiguous+' ambiguous',matched===files.length?'good':'bad');
 notify('keyMessage','Review unmatched or ambiguous metadata before analysis.',matched!==files.length);
}
function opt(id,items){$(id).innerHTML=items.map(x=>`<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')}
function refreshActivityCols(){let cols=[...new Set(files.flatMap(f=>f.rows.slice(0,1).flatMap(r=>Object.keys(r.data))))];let cur=$('activityColumn').value; $('activityColumn').innerHTML='<option value="auto">Auto-detect</option>'+cols.filter(c=>c.toLowerCase().includes('activ')).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');if([...$('activityColumn').options].some(o=>o.value===cur))$('activityColumn').value=cur}
function activityCol(){if($('activityColumn').value!=='auto')return $('activityColumn').value;let cols=[...new Set(files.flatMap(f=>f.rows.slice(0,1).flatMap(r=>Object.keys(r.data))))];let candidates=['activity_percent','Activity_percent','Activity %','activity%','activity','Activity'];return candidates.find(c=>cols.includes(c))||cols.find(c=>c.toLowerCase().includes('activity'))||null}
function activityMultiplier(col,f){const mode=activityScale;if(mode==='fraction')return 100;if(mode==='percent')return 1;const rows=f?f.rows:includedFiles().flatMap(f=>f.rows);let max=-Infinity;for(const r of rows){const v=num(r.data[col]);if(Number.isFinite(v))max=Math.max(max,v)}return max>=0&&max<=1.00001?100:1}
function zstats(arr){let n=arr.length,m=arr.reduce((a,b)=>a+b,0)/n;let sd=n>1?Math.sqrt(arr.reduce((a,b)=>a+(b-m)**2,0)/(n-1)):NaN;return {mean:m,sd,n}}function normalizedGeno(s){s=String(s||'').trim().toLowerCase();return /^(wt|wildtype|wild.type|control|ctrl|con)$/.test(s)?'WT':s==='het'?'Het':s==='hom'?'Hom':s==='hemi'?'Hemi':s}
function solve3(A,b){let a=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<3;i++){let idx=i;for(let j=i+1;j<3;j++)if(Math.abs(a[j][i])>Math.abs(a[idx][i]))idx=j;[a[i],a[idx]]=[a[idx],a[i]];if(Math.abs(a[i][i])<1e-12)return null;let c=a[i][i];for(let k=i;k<4;k++)a[i][k]/=c;for(let j=0;j<3;j++)if(j!==i){let v=a[j][i];for(let k=i;k<4;k++)a[j][k]-=v*a[i][k]}}return a.map(r=>r[3])}
function cosFit(hourly){let dat=hourly.map((y,h)=>({h,y})).filter(z=>Number.isFinite(z.y));if(dat.length<4)return null;let sd=zstats(dat.map(d=>d.y)).sd;if(!sd||sd<1e-12)return null;let xx=Array.from({length:3},()=>[0,0,0]),xy=[0,0,0];for(let d of dat){let w=2*Math.PI*d.h/24,v=[1,Math.cos(w),Math.sin(w)];for(let i=0;i<3;i++){xy[i]+=v[i]*d.y;for(let j=0;j<3;j++)xx[i][j]+=v[i]*v[j]}}let beta=solve3(xx,xy);if(!beta)return null;let [mesor,B,C]=beta,amp=Math.hypot(B,C),phase=Math.atan2(-C,B),pzt=(((-phase)%(2*Math.PI)+2*Math.PI)%(2*Math.PI))*24/(2*Math.PI),peakSigned=((pzt+12)%24)-12;let fitted=dat.map(d=>mesor+B*Math.cos(2*Math.PI*d.h/24)+C*Math.sin(2*Math.PI*d.h/24));let mean=zstats(dat.map(d=>d.y)).mean,ssTot=dat.reduce((s,d)=>s+(d.y-mean)**2,0),ssErr=dat.reduce((s,d,i)=>s+(d.y-fitted[i])**2,0);return {mesor,B,C,amp,range:Math.max(...fitted)-Math.min(...fitted),pzt,peakSigned,r2:ssTot>0?1-ssErr/ssTot:NaN,n:dat.length}}
let analysisUsesWT=false;
function runAnalysis(){
 if(!files.length){notify('analysisMessage','Load files first.',true);return;}
 const col=activityCol();
 if(!col){analysisRows=[];metrics=[];fits=[];notify('analysisMessage','Could not find an activity column.',true);return;}
 const light=Number($('lightsOff').value),raw=[];
 for(const f of includedFiles()){
  const mul=activityMultiplier(col,f);const k=key.find(x=>x.filename===f.filename)||{};
  for(const r of activeRows(f)){
   const v=num(r.data[col]);if(!Number.isFinite(v)||v*mul<0||v*mul>100)continue;
   raw.push({filename:f.filename,dt:r.dt,activity:v*mul,rawActivity:v,meta:k,
    Gene:String(k.Gene||'').trim(),Genotype_norm:normalizedGeno(k.Genotype)});
  }
 }
 if(!raw.length){analysisRows=[];metrics=[];fits=[];notify('analysisMessage','No valid activity observations in selected interval.',true);return;}
 const wt=new Map();
 for(const r of raw)if(r.Genotype_norm==='WT'){
  if(!wt.has(r.Gene))wt.set(r.Gene,[]);wt.get(r.Gene).push(r.activity);
 }
 const ref=new Map([...wt].map(([g,vals])=>[g,zstats(vals)]));
 // Use a single common metric scale across ALL recordings in every plot.
 // If even one recording lacks a valid WT reference, use raw percent for all.
 analysisUsesWT=raw.every(r=>{const stat=ref.get(r.Gene);return !!stat&&Number.isFinite(stat.sd)&&stat.sd>0;});
 for(const r of raw){
  const stat=ref.get(r.Gene);
  r.z=analysisUsesWT?(r.activity-stat.mean)/stat.sd:NaN;
  r.zt=(hour(r.dt)-light+24)%24;
  r.phase=r.zt<12?'Night':'Day';
 }
 analysisRows=raw;metrics=[];fits=[];
 for(const f of includedFiles()){
  const mul=activityMultiplier(col,f);const rows=raw.filter(r=>r.filename===f.filename),k=key.find(x=>x.filename===f.filename)||{};
  const byH=Array.from({length:24},()=>[]),rawH=Array.from({length:24},()=>[]);
  for(const r of rows){
   if(Number.isFinite(r.z))byH[r.zt].push(r.z);
   rawH[r.zt].push(r.activity);
  }
  const hz=byH.map(a=>a.length?zstats(a).mean:NaN);
  const hr=rawH.map(a=>a.length?zstats(a).mean:NaN);
  const series=analysisUsesWT?hz:hr;
  const fit=cosFit(series);
  const phaseMean=(phase,useWT)=>{
   const vals=rows.filter(r=>r.phase===phase&&Number.isFinite(useWT?r.z:r.activity)).map(r=>useWT?r.z:r.activity);
   return vals.length?zstats(vals).mean:NaN;
  };
  const m={...k,filename:f.filename,
   Mean_activity:rows.length?zstats(rows.map(r=>r.activity)).mean:NaN,
   Night_z:phaseMean('Night',analysisUsesWT),
   Day_z:phaseMean('Day',analysisUsesWT),
   MESOR_z:fit?.mesor??NaN,Amplitude_z:fit?.range??NaN,
   Acrophase_ZT_signed:fit?.peakSigned??NaN,Cosinor_R2:fit?.r2??NaN,
   Analysis_scale:analysisUsesWT?'WT-referenced z-score':'Raw activity (%)',
   Fit_Status:fit?'ok':'insufficient_points_or_variation',
   N_hours_used:fit?.n??series.filter(Number.isFinite).length,...extraBeamMetrics(rows,f,col,mul)};
  if(rows.length)metrics.push(m);
  if(rows.length)fits.push({filename:f.filename,z:hz,raw:hr,fit});
 }
 dataDirty=false;
 table('metricsTable',metrics.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='number'?fmt(v,4):v]))));
 opt('cosFile',files.map(f=>f.filename));
 if($('cosPlot').offsetWidth>0)plotCos();
 notify('analysisMessage',`Analyzed ${files.length} recordings and ${raw.length.toLocaleString()} observations. ${analysisUsesWT?'WT-referenced z-scores':'Raw activity (%) used for day/night and cosinor metrics (no complete WT reference)'}. Cosinor fits: ${fits.filter(f=>f.fit).length}/${files.length}.`,false);
 refreshCounters();
}
$('runAnalysis').onclick=runAnalysis;
function plotCos(){let f=fits.find(f=>f.filename===$('cosFile').value);if(!f)return;let ax=$('cosAxis').value,ys=f[ax];let data=[{x:[...Array(24).keys()],y:ys,mode:'markers+lines',name:'Mean by ZT hour',marker:{size:7,color:colors[0]},line:{color:colors[0]}}];if(ax==='z'&&f.fit){let xs=Array.from({length:241},(_,i)=>i/10);data.push({x:xs,y:xs.map(x=>f.fit.mesor+f.fit.B*Math.cos(x*2*Math.PI/24)+f.fit.C*Math.sin(x*2*Math.PI/24)),name:`Cosinor (R²=${fmt(f.fit.r2,2)})`,mode:'lines',line:{color:'#bd644a',width:2}})}Plotly.react('cosPlot',data,layoutBase('ZT (hours)',ax==='z'?'WT-referenced activity (z)':'Activity (%)',{shapes:[{type:'rect',xref:'x',yref:'paper',x0:0,x1:12,y0:0,y1:1,fillcolor:'#e8eaef',line:{width:0},layer:'below'}]}),{responsive:true,displaylogo:false})}
$('cosFile').onchange=plotCos;$('cosAxis').onchange=plotCos;
$('exportMetrics').onclick=()=>metrics.length?download('BEAM_metrics.csv',csv(metrics)):notify('analysisMessage','Run analysis first.',true);$('exportData').onclick=()=>analysisRows.length?download('BEAM_analysis_data.csv',csv(analysisRows.map(r=>({...r.meta,filename:r.filename,datetime:dateFormat(r.dt),Activity_percent:r.activity,z_WTref:r.z,ZT_hr:r.zt,phase:r.phase})))):notify('analysisMessage','Run analysis first.',true);
function selected(id){return [...$(id).selectedOptions].map(o=>o.value)}function addSelected(which){let arr=which==='x'?xCols:hueCols;for(let c of selected('availableColumns'))if(!arr.includes(c))arr.push(c);refreshGroupColumns()}
$('addX').onclick=()=>addSelected('x');$('addHue').onclick=()=>addSelected('hue');$('removeGroups').onclick=()=>{let xs=selected('xColumns'),hs=selected('hueColumns');xCols=xCols.filter(c=>!xs.includes(c));hueCols=hueCols.filter(c=>!hs.includes(c));refreshGroupColumns()};$('xUp').onclick=()=>{let name=selected('xColumns')[0],i=xCols.indexOf(name);if(i>0)[xCols[i-1],xCols[i]]=[xCols[i],xCols[i-1]];refreshGroupColumns();$('xColumns').value=name};$('xDown').onclick=()=>{let name=selected('xColumns')[0],i=xCols.indexOf(name);if(i>=0&&i<xCols.length-1)[xCols[i],xCols[i+1]]=[xCols[i+1],xCols[i]];refreshGroupColumns();$('xColumns').value=name};
// Put control groups first, regardless of capitalization, in plots and summaries.
function isControlGroup(label){return String(label).split(/\s*\|\s*/).some(part=>/^(?:wt|wild[\s_-]*type|control|ctrl|con)$/i.test(part.trim()));}
function compareGroupNames(a,b){return Number(isControlGroup(b))-Number(isControlGroup(a))||String(a).localeCompare(String(b));}
function grp(k,cols){return cols.length?cols.map(c=>String(k[c]??'').trim().toUpperCase()||'UNK').join(' | '):'ALL'}function assignDefaultGroupColors(names){if(names.length===2){for(let i=0;i<2;i++)if(!groupColors[names[i]])groupColors[names[i]]=twoGroupPalette[i];return}for(let [i,n] of names.entries())if(!groupColors[n])groupColors[n]=colors[i%colors.length]}function buildGroups(){const activeX=xCols.some(c=>key.some(k=>String(k[c]??'').trim()))?xCols:[];groups=key.filter(k=>!isExcluded(k.filename)).map(k=>({filename:k.filename,Group:grp(k,activeX),Hue:grp(k,hueCols)}));let names=[...new Set(groups.map(g=>g.Group))].sort(compareGroupNames);assignDefaultGroupColors(names);for(let n of names)if(selectedGroups[n]===undefined)selectedGroups[n]=true;renderGroupChecks();table('groupTable',groups);refreshCounters();notify('groupMessage',`${groups.length} recordings across ${names.length} X groups. X hierarchy: ${xCols.join(' → ')||'ALL'}; hue: ${hueCols.join(' → ')||'None'}. Default colors: ${names.length===2?'teal vs lavender':'distinct group palette'}.`)}$('buildGroups').onclick=buildGroups;
function renderGroupChecks(){let names=[...new Set(groups.map(g=>g.Group))].sort(compareGroupNames);$('groupChecks').innerHTML=names.length?names.map(n=>`<div class="groupRow"><input type="checkbox" data-group="${escapeHtml(n)}" ${selectedGroups[n]?'checked':''}><input type="color" data-color="${escapeHtml(n)}" value="${groupColors[n]}"><span class="small" title="${escapeHtml(n)}">${escapeHtml(n)}</span></div>`).join(''):'<span class="small">Build groups first.</span>';for(let e of $('groupChecks').querySelectorAll('input[type=checkbox]'))e.onchange=()=>{selectedGroups[e.dataset.group]=e.checked;generateDashboard()};for(let e of $('groupChecks').querySelectorAll('input[type=color]'))e.onchange=()=>{groupColors[e.dataset.color]=e.value;saveSettings();generateDashboard()};opt('referenceGroup',names)}
function refreshCounters(){$('nFiles').textContent=files.length;$('nRows').textContent=files.reduce((a,f)=>a+activeRows(f).length,0).toLocaleString();$('nGroups').textContent=[...new Set(groups.map(g=>g.Group))].length;$('nAnalyzed').textContent=fits.filter(f=>f.fit).length}
function renderFiles(){table('filesTable',files.map(f=>({filename:f.filename,device_id:f.device,'Rows':f.rows.length,'First date':dateFormat(f.first),'Last date':dateFormat(f.last)})));table('durationTable',durationInfo())}function renderAll(){renderFiles();renderKey();refreshGroupColumns();refreshActivityCols();refreshCounters();buildGroups()}
function layoutBase(x,y,extra={}){return {margin:{l:76,r:27,t:26,b:66},paper_bgcolor:'#fff',plot_bgcolor:'#fff',font:{family:'Arial, sans-serif',size:14,color:'#25374c'},xaxis:{title:{text:x,font:{size:16}},showgrid:false,zeroline:false,showline:true,linewidth:1,linecolor:'#444'},yaxis:{title:{text:y,font:{size:16}},showgrid:false,zeroline:false,showline:true,linewidth:1,linecolor:'#444'},legend:{orientation:'h',y:-0.23,x:0},hovermode:'closest',...extra}}
function legacyBucketTquant(n){const v={1:12.706,2:4.303,3:3.182,4:2.776,5:2.571,6:2.447,7:2.365,8:2.306,9:2.262,10:2.228,11:2.201,12:2.179,13:2.160,14:2.145,15:2.131,16:2.120,17:2.110,18:2.101,19:2.093,20:2.086,21:2.080,22:2.074,23:2.069,24:2.064,25:2.060,26:2.056,27:2.052,28:2.048,29:2.045,30:2.042};return n<=0?NaN:n<=30?v[n]:n<60?2.0+(.042*(60-n)/30):1.96}
function nightBandsForStart(){const startHour=trimCfg.mode==='shared'?0:Number(trimCfg.mode);if(startHour===18)return [[0,12]];if(startHour===6)return [[12,24]];if(startHour===0)return [[0,6],[18,24]];return [];}
function multiNightShapes(lim){
 const out=[];
 const starts=includedFiles().filter(file=>selectedGroups[groups.find(g=>g.filename===file.filename)?.Group]).map(analysisStart);
 const lightsOff=+$('lightsOff').value;
 // Check clock time for each elapsed hour, including Shared hours. Shared
 // Every recording has the same midnight clock anchor, so night bands cover
 // the full 18:00-06:00 dark phase (rather than an intersection of offsets).
 let first=-1;
 for(let h=0;h<=lim;h++){
  let night=false;
  if(h<lim&&starts.length)night=starts.every(start=>{
   if(!start)return false;
   const clock=(start.getHours()+h)%24;
   return (clock-lightsOff+24)%24<12;
  });
  if(night&&first<0)first=h;
  if(!night&&first>=0){out.push({type:'rect',xref:'x',yref:'paper',x0:first,x1:h,y0:0,y1:1,fillcolor:'#e9ebee',line:{width:0},layer:'below'});first=-1;}
 }
 return out;
}function reduceActivity(timeKey){const limit=timeKey==='multi'?analysisPlotHours():24;let grouped=new Map(),data=[];for(let f of includedFiles()){let g=groups.find(x=>x.filename===f.filename)?.Group||'ALL';if(!selectedGroups[g])continue;let per=new Map();let start=analysisStart(f);for(let r of analysisRows.filter(x=>x.filename===f.filename)){let bin=timeKey==='zt'?(hour(r.dt)-(+$('lightsOff').value-12)+48)%24:Math.floor((r.dt-start)/3600000);if(timeKey==='multi'&&(bin<0||bin>=limit))continue;if(!per.has(bin))per.set(bin,[]);per.get(bin).push(r.activity)}for(let [t,v]of per){let mean=zstats(v).mean,k=g+'\u001f'+t;if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(mean);data.push({Group:g,filename:f.filename,Time:t,Activity_percent:mean})}}let agg=[];for(let [k,a]of grouped){let [g,t]=k.split('\u001f'),s=zstats(a),ci=s.n>=2?bucketTquant(s.n-1)*s.sd/Math.sqrt(s.n):NaN;agg.push({Group:g,Time:+t,mean:s.mean,n:s.n,ci95:ci,lower:s.mean-ci,upper:s.mean+ci})}return {agg,data}}
function makePlot(){if(!files.length){$('plotMessage').textContent='Upload data first.';return}if(!groups.length)buildGroups();if(dataDirty||!analysisRows.length)runAnalysis();if(!analysisRows.length)return;let type=$('plotType').value,trace=[],layout,records=[],extraShapes=[],gNames=[...new Set(groups.map(g=>g.Group))].filter(n=>selectedGroups[n]).sort(compareGroupNames);if(!gNames.length){$('plotMessage').textContent='Select at least one group.';return}if(type==='rolled'||type==='multiday'){let {agg,data}=reduceActivity(type==='rolled'?'zt':'multi');records=data;for(let g of gNames){let rows=agg.filter(r=>r.Group===g).sort((a,b)=>a.Time-b.Time),color=groupColors[g];let x=rows.map(r=>r.Time+(type==='multiday'?.5:0)),y=rows.map(r=>r.mean),n=new Set(data.filter(d=>d.Group===g).map(d=>d.filename)).size;if(!rows.length)continue;trace.push({x,y,mode:'lines',connectgaps:false,name:`${g} (n=${n})`,line:{color,width:2.5}});if(type==='rolled'){let good=rows.filter(r=>Number.isFinite(r.ci95));if(good.length)trace.push({x:good.map(r=>r.Time),y:good.map(r=>r.upper),mode:'lines',line:{width:0},showlegend:false,hoverinfo:'skip'},{x:good.map(r=>r.Time),y:good.map(r=>r.lower),mode:'lines',line:{width:0},fill:'tonexty',fillcolor:hexRGBA(color,.13),showlegend:false,hoverinfo:'skip'})}}if(type==='rolled'){extraShapes=[{type:'rect',xref:'x',yref:'paper',x0:12,x1:24,y0:0,y1:1,fillcolor:'#e9ebee',line:{width:0},layer:'below'}];layout=layoutBase('Zeitgeber time (ZT)','Activity (%)',{xaxis:{title:{text:'Zeitgeber time (ZT)'},range:[0,24],dtick:6,showgrid:false,zeroline:false,showline:true,linecolor:'#444'},shapes:extraShapes})}else{let lim=analysisPlotHours();extraShapes=multiNightShapes(lim);layout=layoutBase('Time (days)','Activity (%)',{shapes:extraShapes,xaxis:{title:{text:'Time (days)'},tickvals:Array.from({length:Math.ceil(lim/24)+1},(_,i)=>i*24),ticktext:Array.from({length:Math.ceil(lim/24)+1},(_,i)=>String(i)),range:[0,lim],showgrid:false,showline:true,linecolor:'#444'}})}}else if(type==='individual'){records=[];for(let f of files){let g=groups.find(x=>x.filename===f.filename)?.Group||'ALL';if(!selectedGroups[g])continue;let rr=analysisRows.filter(r=>r.filename===f.filename),s=rr.length?rr[0].dt:null;if(!s)continue;let per=new Map();for(let r of rr){let x=Math.floor((r.dt-s)/3600000);if(!per.has(x))per.set(x,[]);per.get(x).push(r.activity)}let dat=[...per].map(([x,a])=>({x,y:zstats(a).mean})).sort((a,b)=>a.x-b.x);trace.push({x:dat.map(r=>r.x),y:dat.map(r=>r.y),mode:'lines',name:stem(f.filename),line:{color:groupColors[g],width:1.7}});records.push(...dat.map(x=>({...x,filename:f.filename,Group:g}))) }layout=layoutBase('Hours from recording start','Activity (%)')}else{let metric=$('plotMetric').value;records=metrics.map(m=>({filename:m.filename,Group:groups.find(g=>g.filename===m.filename)?.Group||'ALL',Hue:groups.find(g=>g.filename===m.filename)?.Hue||'ALL',value:m[metric]})).filter(r=>selectedGroups[r.Group]&&Number.isFinite(r.value));for(let [i,g] of gNames.entries()){let d=records.filter(r=>r.Group===g);if(!d.length)continue;trace.push({type:'box',x:d.map(()=>g),y:d.map(r=>r.value),name:g,boxpoints:'all',jitter:.4,pointpos:0,marker:{color:groupColors[g],size:9,line:{color:'#333',width:.65}},line:{color:groupColors[g],width:1.5},fillcolor:hexRGBA(groupColors[g],.22),showlegend:false,hovertext:d.map(r=>r.filename),hovertemplate:'%{hovertext}<br>%{y:.3f}<extra></extra>'})}layout=layoutBase('Group',metric.replaceAll('_',' '));layout.xaxis.categoryorder='array';layout.xaxis.categoryarray=gNames;compare(records,gNames)}if(type!=='metric')table('statsTable',[]);plotCSV=records;currentTraces=trace;lastPlotLayout=layout;Plotly.react('chart',trace,layout,{responsive:true,displaylogo:false,toImageButtonOptions:{format:'svg',filename:'BEAM_plot',height:650,width:1050,scale:1}});$('plotMessage').textContent=`Plotted ${gNames.length} groups, ${records.length.toLocaleString()} data points. Mouse/file is the independent observation for grouped means and comparisons.`}
function hexRGBA(hex,a){let h=hex.replace('#','');return`rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${a})`}
// Numerical Recipes incomplete beta, Student-t CDF, two-sided Welch t test.
function logGamma(z){let p=[0.99999999999980993,676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-.13857109526572012,9.9843695780195716e-6,1.5056327351493116e-7];if(z<.5)return Math.log(Math.PI)-Math.log(Math.sin(Math.PI*z))-logGamma(1-z);z--;let x=p[0];for(let i=1;i<p.length;i++)x+=p[i]/(z+i);let t=z+7.5;return .5*Math.log(2*Math.PI)+(z+.5)*Math.log(t)-t+Math.log(x)}function betacf(a,b,x){let qab=a+b,qap=a+1,qam=a-1,c=1,d=1-qab*x/qap;if(Math.abs(d)<1e-30)d=1e-30;d=1/d;let h=d;for(let m=1;m<=200;m++){let m2=2*m,aa=m*(b-m)*x/((qam+m2)*(a+m2));d=1+aa*d;if(Math.abs(d)<1e-30)d=1e-30;c=1+aa/c;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;h*=d*c;aa=-(a+m)*(qab+m)*x/((a+m2)*(qap+m2));d=1+aa*d;if(Math.abs(d)<1e-30)d=1e-30;c=1+aa/c;if(Math.abs(c)<1e-30)c=1e-30;d=1/d;let del=d*c;h*=del;if(Math.abs(del-1)<3e-12)break}return h}function ibeta(a,b,x){if(x<=0)return 0;if(x>=1)return 1;let f=Math.exp(logGamma(a+b)-logGamma(a)-logGamma(b)+a*Math.log(x)+b*Math.log(1-x));return x<(a+1)/(a+b+2)?f*betacf(a,b,x)/a:1-f*betacf(b,a,1-x)/b}function welch(a,b){let A=zstats(a),B=zstats(b),vA=A.sd*A.sd/A.n,vB=B.sd*B.sd/B.n,den=vA+vB;if(A.n<2||B.n<2||!Number.isFinite(den)||den<=0)return {p:NaN,t:NaN,df:NaN};let t=(A.mean-B.mean)/Math.sqrt(den),df=den*den/(vA*vA/(A.n-1)+vB*vB/(B.n-1)),p=ibeta(df/2,.5,df/(df+t*t));return {t,df,p}}
function compare(rows,names){let mode=$('statsMode').value;if(mode==='none'){statsCSV=[];table('statsTable',[]);return}let refs=mode==='ref'?names.filter(n=>n!==$('referenceGroup').value).map(n=>[$('referenceGroup').value,n]):names.flatMap((a,i)=>names.slice(i+1).map(b=>[a,b]));statsCSV=refs.map(([a,b])=>{let A=rows.filter(r=>r.Group===a).map(r=>r.value),B=rows.filter(r=>r.Group===b).map(r=>r.value),t=welch(A,B);return {Group_A:a,Group_B:b,n_A:A.length,n_B:B.length,mean_A:A.length?zstats(A).mean:NaN,mean_B:B.length?zstats(B).mean:NaN,t:t.t,df:t.df,p_uncorrected:t.p}});table('statsTable',statsCSV.map(r=>({...r,mean_A:fmt(r.mean_A),mean_B:fmt(r.mean_B),t:fmt(r.t),df:fmt(r.df,1),p_uncorrected:Number.isFinite(r.p_uncorrected)?r.p_uncorrected.toPrecision(3):'—'})))}
$('makePlot').onclick=makePlot;$('savePNG').onclick=()=>{if(currentTraces.length)Plotly.downloadImage('chart',{format:'png',width:1200,height:750,scale:2,filename:'BEAM_plot'})};$('saveSVG').onclick=()=>{if(currentTraces.length)Plotly.downloadImage('chart',{format:'svg',width:1200,height:750,filename:'BEAM_plot'})};$('exportPlotCSV').onclick=()=>{if(plotCSV.length)download('BEAM_plot_data.csv',csv(plotCSV))};$('exportStats').onclick=()=>{if(statsCSV.length)download('BEAM_comparison_statistics.csv',csv(statsCSV))};$('plotType').onchange=()=>{$('plotMetric').disabled=$('plotType').value!=='metric';$('referenceGroup').disabled=$('plotType').value!=='metric';$('statsMode').disabled=$('plotType').value!=='metric'};$('plotType').onchange();

// Group membership is counted per combined recording, never per activity row.
function renderAnalysisGroupSummary(){
 const dest=$('analysisGroupSummary');if(!dest)return;
 if(!files.length){dest.innerHTML='';return;}
 const lookup=new Map(groups.map(g=>[g.filename,g.Group]));
 const counts=new Map();
 for(const f of includedFiles()){const label=lookup.get(f.filename)||'ALL';if(!selectedGroups[label])continue;counts.set(label,(counts.get(label)||0)+1)}
 dest.innerHTML=[...counts.entries()].sort((a,b)=>compareGroupNames(a[0],b[0])).map(([label,n])=>{
   const color=groupColors[label]||colors[0];
   return `<span class="group-chip"><span class="group-swatch" style="background:${color}"></span><strong>${escapeHtml(label)}</strong><span class="group-count">n = ${n} ${n===1?'file':'files'}</span></span>`;
 }).join('');
}
// Fast grouping and compact dashboard
let dashboardPlotIds=[],dashboardBusy=false,dashboardNeedsRefresh=false,dashboardRecords=[];
function syncQuickGroupOptions(options){
 const choices=['',...options];
 for(const id of ['quickGroup','quickGroupSecond','plotQuickGroup','plotQuickGroupSecond']){
  const el=$(id);if(!el)continue;
  const current=el.value;
  el.innerHTML=choices.map(v=>`<option value="${escapeHtml(v)}">${v?escapeHtml(v):(id.endsWith('Second')?'None':'All recordings')}</option>`).join('');
  el.value=choices.includes(current)?current:'';
 }
 for(const id of ['quickGroup','plotQuickGroup'])$(id).value=xCols[0]||'';
 for(const id of ['quickGroupSecond','plotQuickGroupSecond'])$(id).value=xCols[1]||'';
}
function setQuickGroup(first,second){
 xCols=[first,second].filter((v,i,a)=>v&&a.indexOf(v)===i);
 refreshGroupColumns(false);buildGroups();renderAnalysisGroupSummary();
}
for(const [a,b] of [['quickGroup','quickGroupSecond'],['plotQuickGroup','plotQuickGroupSecond']]){
 $(a).onchange=()=>{setQuickGroup($(a).value,$(b).value);generateDashboard()};
 $(b).onchange=()=>{setQuickGroup($(a).value,$(b).value);generateDashboard()};
}



function miniLayout(x,y,opts={}){return {paper_bgcolor:'#fff',plot_bgcolor:'#fff',margin:{l:51,r:13,t:43,b:37},font:{family:'Arial, sans-serif',size:10,color:'#344255'},xaxis:{title:{text:x,font:{size:11}},showgrid:false,zeroline:false,showline:true,linecolor:'#9ca5b1',tickfont:{size:9}},yaxis:{title:{text:y,font:{size:11}},showgrid:false,zeroline:false,showline:true,linecolor:'#9ca5b1',tickfont:{size:9}},legend:{orientation:'h',x:0,y:1.22,xanchor:'left',yanchor:'bottom',font:{size:9}},showlegend:true,hovermode:'closest',...opts}};
function miniMetric(metric,label){
 let names=[...new Set(groups.map(g=>g.Group))].filter(g=>selectedGroups[g]).sort(compareGroupNames);
 const source=statisticalMetrics();
 let traces=[];
 for(let g of names){let vals=source.map(m=>({m,v:m[metric]})).filter(r=>groupFor(r.m)===g&&Number.isFinite(r.v));if(!vals.length)continue;
 traces.push({type:'box',x:vals.map(()=>g),y:vals.map(r=>r.v),name:g,boxpoints:'all',jitter:.35,pointpos:0,marker:{color:groupColors[g],size:5,line:{color:'#333',width:.45}},line:{color:groupColors[g],width:1.2},fillcolor:hexRGBA(groupColors[g],.17),showlegend:false,hovertext:vals.map(r=>r.m.filename),hovertemplate:'%{hovertext}<br>%{y:.3f}<extra></extra>'});}
 // One recording is one independent observation; two-sided Welch test, uncorrected.
 // Annotate only if there are exactly two populated groups (no ambiguous multi-group p-value).
 let observed=names.map(g=>({g,values:source.filter(m=>groupFor(m)===g&&Number.isFinite(m[metric])).map(m=>m[metric])})).filter(g=>g.values.length);
 let pLabel='', pValue=NaN;
 if(observed.length===2){
  const result=welch(observed[0].values,observed[1].values);
  pValue=result.p;
  if(Number.isFinite(result.p))pLabel=result.p<0.001?'raw p < 0.001':`raw p = ${result.p.toFixed(3)}`;
  else pLabel='p = n/a';
 }
 let topAnnotations=pLabel?[{text:pLabel,xref:'paper',yref:'paper',x:.5,y:1,xanchor:'center',yanchor:'bottom',yshift:7,showarrow:false,font:{family:'Arial, sans-serif',size:11,color:pValue<.05?significantColor():'#56657a'}}]:[];
 return {traces,layout:miniLayout('',label,{margin:{l:55,r:10,t:pLabel?43:12,b:65},annotations:topAnnotations,xaxis:{tickangle:names.some(n=>n.length>9)?-30:0,showgrid:false,showline:true,linecolor:'#9ca5b1',tickfont:{size:9}},showlegend:false})};
}
function miniTimeseries(mode){
 const lim=mode==='rolled'?24:analysisPlotHours();
 let {agg}=reduceActivity(mode==='rolled'?'zt':'multi'),names=[...new Set(groups.map(g=>g.Group))].filter(g=>selectedGroups[g]).sort(compareGroupNames);
 let tr=[];
 for(let g of names){let observed=agg.filter(r=>r.Group===g);if(!observed.length)continue;const lookup=new Map(observed.map(r=>[r.Time,r]));let v=Array.from({length:Math.ceil(lim)},(_,Time)=>lookup.get(Time)||{Time,mean:null,ci95:NaN,upper:null,lower:null});
 tr.push({x:v.map(r=>r.Time),y:v.map(r=>r.mean),mode:'lines',name:g,line:{width:1.8,color:groupColors[g]},connectgaps:false});
 if(v.some(r=>Number.isFinite(r.ci95)))tr.push({x:v.map(r=>r.Time),y:v.map(r=>Number.isFinite(r.ci95)?r.upper:null),mode:'lines',line:{width:0},connectgaps:false,showlegend:false,hoverinfo:'skip'},{x:v.map(r=>r.Time),y:v.map(r=>Number.isFinite(r.ci95)?Math.max(0,r.lower):null),mode:'lines',line:{width:0},connectgaps:false,fill:'tonexty',fillcolor:hexRGBA(groupColors[g],.12),showlegend:false,hoverinfo:'skip'});
 }
 let shapes=[];
 if(mode==='rolled')shapes.push({type:'rect',xref:'x',yref:'paper',x0:12,x1:24,y0:0,y1:1,fillcolor:'#e9ebee',line:{width:0},layer:'below'});
 else shapes.push(...multiNightShapes(lim));
 return {traces:tr,layout:miniLayout(mode==='rolled'?'Zeitgeber time (h)':'Hours from midnight','Activity (%)',{shapes,xaxis:{title:{text:mode==='rolled'?'Hours since lights on (ZT)':'Elapsed hours',font:{size:11}},range:[0,lim],dtick:mode==='rolled'?6:24,showgrid:false,showline:true,linecolor:'#9ca5b1',tickfont:{size:9}},legend:{orientation:'h',x:0,y:1.08,xanchor:'left',yanchor:'bottom',font:{size:9}},margin:{l:51,r:13,t:47,b:37}})};
}
async function generateDashboard(){
 if(!$('plots').classList.contains('active'))return;
 if(dashboardBusy){dashboardNeedsRefresh=true;return;}
 if(typeof Plotly==='undefined'){$('dashboardStatus').classList.add('error');$('dashboardStatus').textContent='Plotting library could not load. Check your internet connection and reload the page.';return;}
 if(!files.length){dashboardPlotIds=[];resetCorrelationPicker();refreshDashboardButtons();$('analysisGroupSummary').replaceChildren();$('dashboardStatus').classList.remove('error');$('dashboardStatus').textContent='Upload BEAM data or load the sample to generate plots.';$('dashboardGrid').innerHTML='';$('dashboardStats').innerHTML='';dashboardPlotIds=[];return;}
 dashboardBusy=true;
 dashboardPlotIds=[];refreshDashboardButtons();
 $('dashboardStatus').classList.remove('error');$('dashboardStatus').textContent='Generating dashboard…';await new Promise(r=>setTimeout(r,35));
 try{
  if(!$('plots').classList.contains('active'))return;
  if(!groups.length)buildGroups();renderAnalysisGroupSummary();if(dataDirty||!analysisRows.length)runAnalysis();
  if(!analysisRows.length){resetCorrelationPicker();$('dashboardGrid').innerHTML='';dashboardPlotIds=[];$('dashboardStats').innerHTML='';$('dashboardStatus').classList.add('error');$('dashboardStatus').textContent=emptyReason();return;}
  const view=beamView;
  const charts=view==='Correlations'?renderCorrelationMatrix():renderCircadianDashboard();
  dashboardPlotIds=charts.map((_,i)=>'dashboardPlot'+i);
  for(let i=0;i<charts.length;i++){
   const chart=charts[i]();
   await Plotly.newPlot(dashboardPlotIds[i],chart.traces,themedLayout(chart.layout),{responsive:true,displaylogo:false,displayModeBar:false});
  }
  if(view==='Circadian')renderDashboardStats();
  $('dashboardStatus').textContent='';
 }catch(err){dashboardPlotIds=[];console.error(err);$('dashboardStatus').classList.add('error');$('dashboardStatus').textContent='Plotting failed: '+err.message+' — Check data columns and trim settings. Adjust your settings to retry.';}
 finally{dashboardBusy=false;refreshDashboardButtons();if(dashboardNeedsRefresh){dashboardNeedsRefresh=false;generateDashboard();}}
}
async function downloadDashboardPlots(format){
 if(!dashboardPlotIds.length){await generateDashboard();if(!dashboardPlotIds.length)return;}
 $('dashboardStatus').textContent=`Preparing ${format.toUpperCase()} plots…`;
 try{const ids=[...dashboardPlotIds];const view=beamView;const z=new JSZip();for(let i=0;i<ids.length;i++){
  if(format==='pdf')Plotly.Fx?.unhover?.($(ids[i]));let uri=await Plotly.toImage(ids[i],{format:format==='pdf'?'svg':format,width:1100,height:650,scale:format==='png'?2:1});
  if(format==='pdf'){const svg=new DOMParser().parseFromString(await (await fetch(uri)).text(),'image/svg+xml').documentElement;svg.querySelectorAll('title,desc,.hoverlayer,.hovertext,.modebar').forEach(e=>e.remove());const doc=new jspdf.jsPDF({orientation:'landscape',unit:'pt',format:[1100,650]});await doc.svg(svg,{x:0,y:0,width:1100,height:650});z.file('BEAM_plot_'+String(i+1).padStart(2,'0')+'.pdf',doc.output('arraybuffer'))}else if(format==='svg')z.file(`BEAM_plot_${String(i+1).padStart(2,'0')}.svg`,decodeURIComponent(uri.split(',')[1]));
  else z.file(`BEAM_plot_${String(i+1).padStart(2,'0')}.png`,uri.split(',')[1],{base64:true});
 }
 z.file('Analysis_settings.json',JSON.stringify(settingsManifest(),null,2));download(`BEAM_${view.toLowerCase()}_${format}.zip`,await z.generateAsync({type:'blob'}),'application/zip');
 $('dashboardStatus').textContent=`Exported ${ids.length} ${format.toUpperCase()} plots.`;
 }catch(err){$('dashboardStatus').textContent='Plot export failed: '+err.message;console.error(err)}
}
$('downloadDashboard').onclick=()=>downloadDashboardPlots('png');
$('downloadDashboardSVG').onclick=()=>downloadDashboardPlots('pdf');
$('downloadDashboardData').onclick=()=>{if(metrics.length)download('BEAM_dashboard_metrics.csv',csv(statisticalMetrics()));else $('dashboardStatus').textContent='No metrics available.'};
renderAll();

// Bundled demo: exactly the example recordings and metadata key supplied with this version.
