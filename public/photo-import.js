'use strict';
const el = id => document.getElementById(id);
function node(tag,text) { const e=document.createElement(tag); if(text!=null)e.textContent=text; return e; }
const photos=[];
let token='', busy=false;
try { token=JSON.parse(localStorage.getItem('foodlog_session')||'{}')?.token||''; } catch {}
const now=new Date();
const localDay=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
const queryDay=new URLSearchParams(location.search).get('day');
const fallback=FoodPhoto.validDay(queryDay)?queryDay:localDay;
async function api(suffix,body) {
  const response=await fetch('/api/meal-photos'+suffix,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  if(!response.ok) { const err=await response.json().catch(()=>({})); throw new Error(err.error||(response.status===401?'Sign in to FoodLog to continue.':'Unable to load meal photos.')); }
  return response.json();
}
function button(label,fn) {const b=node('button',label);b.type='button';b.onclick=fn;return b;}
function field(label,control) {const l=node('label',label);l.append(control);return l;}
function display() {
  const host=el('rows');host.replaceChildren();
  for(const p of photos){
    const row=node('div');row.className='row';
    const img=node('img');img.src=p.url;img.alt='';const main=node('div');
    main.append(node('strong',p.file.name),node('p',p.info.takenLocal?'Taken '+p.info.takenLocal.replace('T',' ')+(p.info.utcOffset?' '+p.info.utcOffset:''):'Camera time unavailable'));
    if(el('gps').checked && p.info.latitude!=null)main.append(node('small',p.info.latitude.toFixed(4)+', '+p.info.longitude.toFixed(4)));
    const controls=node('div');controls.className='meta';
    const date=node('input');date.type='date';date.value=p.day;date.onchange=()=>{p.day=date.value;};
    const meal=node('select');for(const tag of ['',...FoodPhoto.meals]){const opt=node('option',tag||'Unclassified');opt.value=tag;meal.append(opt);}
    meal.value=p.meal||'';meal.onchange=()=>{p.meal=meal.value;};if(p.info.takenLocal)meal.options[0].disabled=true;
    date.disabled=meal.disabled=busy||p.saved;
    controls.append(field('Diary day',date),field('Meal',meal));main.append(controls);
    if(p.status)main.append(node('small',p.status));row.append(img,main);
    if(!busy&&!p.saved)row.append(button('Remove',()=>{photos.splice(photos.indexOf(p),1);URL.revokeObjectURL(p.url);display();}));
    host.append(row);
  }
  const count=photos.filter(p=>!p.saved).length;
  el('save').hidden=!count;el('save').disabled=busy||!token;el('save').textContent='Save '+count+' photo'+(count===1?'':'s');
  el('gps').disabled=el('files').disabled=busy;
}
async function compress(url){
  const img=new Image();img.src=url;await img.decode();
  const scale=Math.min(1,1024/Math.max(img.naturalWidth,img.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.62);
}
el('files').onchange=async e=>{
  const files=Array.from(e.target.files);e.target.value='';busy=true;display();
  try {for(const file of files){
    let raw;try{raw=await exifr.parse(file,{reviveValues:false});}catch{}
    const info=FoodPhoto.metadata(raw);photos.push({file,url:URL.createObjectURL(file),key:crypto.randomUUID(),info,day:info.takenLocal?.slice(0,10)||fallback,meal:info.mealTag,status:'',saved:false});
  }}finally{busy=false;display();}
};
el('gps').onchange=display;
el('save').onclick=async()=>{
  if(busy)return;busy=true;display();const gps=el('gps').checked;
  try{for(const p of photos.filter(x=>!x.saved)){
    try{if(!FoodPhoto.validDay(p.day))throw new Error('Choose a diary date.');
      await api('',{...p.info,day:p.day,mealTag:p.meal||null,latitude:gps?p.info.latitude:null,longitude:gps?p.info.longitude:null,importKey:p.key,image:await compress(p.url)});
      p.saved=true;p.status='Saved · Ready to scan';
    }catch(e){p.status=e.message;}display();
  }await refresh();}finally{busy=false;display();}
};
async function refresh(){
  const host=el('saved');if(!token){el('account').append(node('span','Sign in from your diary to save photos. '),Object.assign(node('a','Open diary'),{href:'/app'}));host.textContent='Sign in to view saved photos.';return;}
  try{const history=await api('');host.replaceChildren();if(!history.length)host.textContent='Your saved photos will appear here.';
    for(const p of history){const row=node('div');row.className='row';const main=node('div');
      main.append(node('strong',p.mealTag||'Meal photo'),node('p',p.day+' · '+(p.takenLocal?p.takenLocal.slice(11,16)+(p.utcOffset?' '+p.utcOffset:''):'Camera time unavailable')+' · '+(p.scanned?'Scanned':'Awaiting scan')));
      if(p.latitude!=null)main.append(node('small',p.latitude.toFixed(4)+', '+p.longitude.toFixed(4)));
      const controls=node('div');controls.className='controls';const detail=node('div');
      controls.append(button('View photo',async e=>{const b=e.currentTarget;b.disabled=true;try{const v=await api('/'+p.id);const img=node('img');img.className='preview';img.alt='Saved meal';img.src=v.image;detail.replaceChildren(img);}catch(err){detail.textContent=err.message;}finally{b.disabled=false;}}),
        button(p.scanned?'View reading':'Scan photo',async e=>{const b=e.currentTarget;b.disabled=true;try{const v=await api('/'+p.id+'/scan',{});b.textContent='View reading';logLink.hidden=false;detail.replaceChildren(node('p',v.summary));for(const item of v.items||[])detail.append(node('p',item.name+' · '+item.calories+' kcal'));}catch(err){detail.textContent=err.message;}finally{b.disabled=false;}}));
      const logLink=Object.assign(node('a','Review and log to diary'),{href:'/app?reading='+encodeURIComponent(p.id)});
      logLink.hidden=!p.scanned;controls.append(logLink);
      main.append(controls,detail);row.append(main);host.append(row);}
  }catch(e){host.textContent=e.message;}
}
refresh();
