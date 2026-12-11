import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Manager} from '../lib/manager.js';
const catalog=JSON.parse(await readFile(new URL('../catalog.json',import.meta.url),'utf8'));
test('proposal installs and updates visible companion Skills through the same dependency plan',async t=>{
 const home=await mkdtemp(join(tmpdir(),'pf-companions-'));t.after(()=>rm(home,{recursive:true,force:true}));
 let latest='b'.repeat(40);
 const m=new Manager({home,catalog,resolveCommit:async()=>latest,resolveRelease:async()=>({version:'0.2.0',tag:'v0.2.0'}),download:async(p,d)=>{await mkdir(d,{recursive:true});await writeFile(join(d,'SKILL.md'),`---\nname: ${p.id}\n---\n`);}});
 m.start('install',['planners-proposal']);await m.running;assert.equal(m.job.state,'done',m.job.message);
 for(const id of ['sparkling','storytelling','slide-copy']) {
  assert.ok((await m.state()).installed[id]);
  const entry=catalog.packages.find(p=>p.id===id);
  assert.equal(entry.internal,false);
  assert.equal(entry.hidden,false);
 }
 latest='c'.repeat(40);
 m.start('update',['planners-proposal']);await m.running;assert.equal(m.job.state,'done',m.job.message);
 for(const id of ['sparkling','storytelling','slide-copy'])assert.equal((await m.state()).installed[id].revision,latest);
});
test('settings renders invocation names for all public skills and still hides hidden entries',async()=>{
 const {runInNewContext}=await import('node:vm');let plugin,hook=0;
 const packages=[...catalog.packages.map(p=>({...p,ownership:'absent'})),{id:'hidden-companion',title:'隐藏项',description:'hidden',dependencies:[],internal:false,hidden:true,ownership:'absent'}];
 const data={packages,environment:{node:'24.21.0',pythonReady:false},plugin:null};
 const React={createElement:(type,props,...children)=>({type,props,children}),useState:initial=>[hook++===0?data:initial,()=>{}],useRef:current=>({current}),useEffect:()=>{}};
 runInNewContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),{URL,window:{location:{href:'http://localhost/'}},__ModuleLoader__:{load:({factory})=>{plugin=factory(()=>React);}}});
 const tree=JSON.stringify(plugin.Page());
 assert.ok(!tree.includes('hidden-companion'));
 assert.ok(!tree.includes('video-manager'));
 for(const id of ['planners-proposal','planners-bypage','planners-methods','planners-board','planners-note','editor','sparkling','storytelling','slide-copy','keywords','planning-before-create-skill','video-craft'])assert.ok(tree.includes(id),`missing ${id}`);
});
test('catalog excludes retired packages and resolves every declared dependency',()=>{
 const ids=new Set(catalog.packages.map(p=>p.id));
 for(const retired of ['planners-source-index','planners-report-kit','video-idea-system','planners-proposal-system','planners-doc-workbench','planners-md','planners-ppt-hell','video-manager','planners-method-wiki'])assert.equal(ids.has(retired),false,`retired id still in catalog: ${retired}`);
 for(const required of ['planners-review-core','planners-note','planners-fact-check','planners-proposal','planners-bypage','planners-methods','planners-board','keywords','planning-before-create-skill','sparkling','storytelling','slide-copy'])assert.equal(ids.has(required),true,`missing required id: ${required}`);
 for(const pkg of catalog.packages)for(const dep of pkg.dependencies)assert.equal(ids.has(dep),true,`${pkg.id} depends on missing ${dep}`);
 const board=catalog.packages.find(p=>p.id==='planners-board');
 assert.equal(board.runtime,'ppt');
 assert.equal(board.internal,false);
 assert.equal(board.hidden,false);
 const note=catalog.packages.find(p=>p.id==='planners-note');
 assert.equal(note.internal,false);
 assert.equal(note.hidden,false);
 assert.match(catalog.packages.find(p=>p.id==='editor').description,/opt-in/);
});
test('installed rows show an accessible checkmark instead of a disabled checkbox',async()=>{
 const {runInNewContext}=await import('node:vm');let plugin,hook=0;
 const data={packages:[{id:'existing',title:'已有能力',ownership:'external'},{id:'managed',title:'托管能力',ownership:'managed'},{id:'new',title:'新能力',ownership:'absent',available:true}],environment:{node:'24',pythonReady:false},plugin:null};
 const React={createElement:(type,props,...children)=>({type,props,children}),useState:initial=>[hook++===0?data:initial,()=>{}],useRef:current=>({current}),useEffect:()=>{}};
 runInNewContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),{URL,window:{location:{href:'http://localhost/'}},__ModuleLoader__:{load:({factory})=>{plugin=factory(()=>React);}}});
 const nodes=[];function visit(x){if(!x||typeof x!=='object')return;if(Array.isArray(x)){x.forEach(visit);return;}nodes.push(x);x.children?.forEach(visit);}visit(plugin.Page());
 assert.equal(nodes.filter(n=>n.props?.role==='img'&&n.children.includes('✅')).length,2);
 assert.equal(nodes.filter(n=>n.type==='input'&&n.props.type==='checkbox').length,1);
});
test('settings shows the plugin version row, self-update buttons and the diagnostic entry',async()=>{
 const {runInNewContext}=await import('node:vm');let plugin,hook=0;
 const data={packages:[],environment:{node:'24.21.0',pythonReady:false},reviewReady:true,lastSelfUpdate:null,plugin:{version:'0.2.0',commit:'a'.repeat(40),mode:'github',spec:'github:thePlannerIvan/planners-form',profile:'desktop',profileDir:'/tmp/profile',latestVersion:'0.2.1',latestCommit:'b'.repeat(40),updateAvailable:true,canSelfUpdate:true,error:null}};
 const React={createElement:(type,props,...children)=>({type,props,children}),useState:initial=>[hook++===0?data:initial,()=>{}],useRef:current=>({current}),useEffect:()=>{}};
 runInNewContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),{URL,window:{location:{href:'http://localhost/'}},__ModuleLoader__:{load:({factory})=>{plugin=factory(()=>React);}}});
 const tree=JSON.stringify(plugin.Page());
 for(const text of ['插件版本','v0.2.0','最新 v0.2.1','更新插件','复制更新指令','复制修复指令给 Agent'])assert.ok(tree.includes(text),`missing ${text}`);
});
test('an old server that has no plugin field shows an explicit restart notice',async()=>{
 const {runInNewContext}=await import('node:vm');let plugin,hook=0;
 const data={packages:[],environment:{node:'24.21.0',pythonReady:false}};
 const React={createElement:(type,props,...children)=>({type,props,children}),useState:initial=>[hook++===0?data:initial,()=>{}],useRef:current=>({current}),useEffect:()=>{}};
 runInNewContext(await readFile(new URL('../lib/client.js',import.meta.url),'utf8'),{URL,window:{location:{href:'http://localhost/'}},__ModuleLoader__:{load:({factory})=>{plugin=factory(()=>React);}}});
 assert.match(JSON.stringify(plugin.Page()),/仍在运行旧版插件服务/);
});
