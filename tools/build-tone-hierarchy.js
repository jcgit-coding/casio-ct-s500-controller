// Regenerates docs/JERARQUIA_TONOS.md from eq.js (partMixPenalty). Usage: node tools/build-tone-hierarchy.js
const fs=require('fs'),vm=require('vm');
const root=require('path').join(__dirname,'..');
const ctx={console,localStorage:{getItem:()=>null,setItem(){}},document:{getElementById:()=>null,querySelectorAll:()=>[],addEventListener(){} ,querySelector:()=>null},window:{},navigator:{},setTimeout,Pitch:{},Virtual:{isVirtual:()=>false},activePart:'U1'};
ctx.window=ctx; vm.createContext(ctx);
const src='var currentTone={U1:null,U2:null,L:null};\n'+fs.readFileSync(root+'/raw_tones.js','utf8')+'\n'+fs.readFileSync(root+'/eq.js','utf8')+'\n;globalThis.__x={db,partMixPenalty,currentTone,TONE_ROLE,ROLE_CLASS};';
try{vm.runInContext(src,ctx);}catch(e){console.log('ERR',e.message);process.exit(1);}
const {db,partMixPenalty,currentTone,TONE_ROLE}=ctx.__x;
let rows=['# Jerarquía de volumen por tono (generado por tools/build-tone-hierarchy.js)','','Penalización de volumen respecto al tono más fuerte de las tres partes: 0 = voz principal, 12 = apoyo sostenido, 22 = pad. Generado desde `eq.js` (`partMixPenalty`).',''];
const tot={0:0,12:0,22:0};
db.forEach(c=>{rows.push('## '+c.category,'');const g={0:[],12:[],22:[]};
 c.tones.forEach(t=>{currentTone.U1=t;const p=partMixPenalty('U1');tot[p]++;g[p].push(t.name);});
 [0,12,22].forEach(p=>{if(g[p].length)rows.push('- **'+(p===0?'100 (principal)':p===12?'88 (apoyo)':'78 (pad)')+'** ('+g[p].length+'): '+g[p].join(', '));});rows.push('');});
rows.splice(4,0,'Total: '+tot[0]+' principales, '+tot[12]+' de apoyo, '+tot[22]+' pads.','');
fs.writeFileSync(root+'/docs/JERARQUIA_TONOS.md',rows.join('\n'));
console.log(JSON.stringify(tot));
