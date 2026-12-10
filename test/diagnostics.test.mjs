import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSnapshot,renderFixPrompt,renderUpdatePrompt,scrub} from '../lib/diagnostics.js';
import {forAll,gen} from './property.mjs';
const plugin={version:'0.2.0',commit:'3ab093c51fe6b371deddf09b1da699041677b40a',mode:'github',spec:'github:thePlannerIvan/planners-form',profile:'desktop',profileDir:'/Users/ivan/.dsh/profiles/desktop',latestVersion:'0.2.1',latestCommit:'b'.repeat(40),updateAvailable:true,canSelfUpdate:true};
const snapshot=buildSnapshot({plugin,environment:{pythonReady:false,lastPythonError:null},review:{ready:true},paths:{root:'/Users/ivan/.dsh/planners-form',skills:'/Users/ivan/.dsh/planners-form/skills',mounts:'/Users/ivan/.dsh/skills',stateFile:'/Users/ivan/.dsh/planners-form/state.json',staging:'/Users/ivan/.dsh/planners-form/staging',python:'/Users/ivan/.dsh/planners-form/python'},skills:{installed:{'planners-review-core':{revision:'a'.repeat(40),installedAt:'2026-10-20T00:00:00.000Z'}},updates:{},checkErrors:{},rows:[{id:'planners-review-core',ownership:'managed',installedRevision:'a'.repeat(40),update:null,checkError:'HTTP 403 token=abc123'}]},job:{state:'error',message:'Authorization: Bearer nope',logTail:'line1\nline2'},lastSelfUpdate:null,errors:['token=secret-value']});
test('snapshot is explicit, redacted and free of credentials',()=>{
 assert.equal(snapshot.redacted,true);
 assert.equal(snapshot.plugin.version,'0.2.0');
 const serialized=JSON.stringify(snapshot);
 assert.equal(serialized.includes('abc123'),false);
 assert.equal(serialized.includes('secret-value'),false);
 assert.equal(serialized.includes('Bearer nope'),false);
 assert.equal(serialized.includes('nope'),false);
});
test('fix prompt includes facts, paths and classified repair instructions with no placeholders',()=>{
 const prompt=renderFixPrompt(snapshot);
 for(const text of ['任务：修复本机 Planners Form','/Users/ivan/.dsh/planners-form/state.json','## 6. 分类处置','## 7. 验收标准'])assert.ok(prompt.includes(text),`missing ${text}`);
 assert.equal(/\{\{[^}]+\}\}/.test(prompt),false);
 assert.equal(prompt.includes('abc123'),false);
});
test('update prompt names the exact target spec and both supported paths',()=>{
 const prompt=renderUpdatePrompt(snapshot);
 assert.match(prompt,/github:thePlannerIvan\/planners-form#b{40}/);
 assert.match(prompt,/plugin_manager/);
 assert.match(prompt,/runtime\/cli\/bin\/dsh/);
 assert.match(prompt,/restart-required/);
 assert.equal(/\{\{[^}]+\}\}/.test(prompt),false);
});
test('scrub removes credential-shaped text from messages',()=>{
 assert.equal(scrub('token=abc cookie=def password: ghi').includes('abc'),false);
 assert.equal(scrub('https://x.test/api?token=zzz&key=yyy').includes('zzz'),false);
});
test('a local preview ahead of the latest release is described as such, with a readable install mode',()=>{
 const preview=buildSnapshot({plugin:{...plugin,ahead:true,mode:'file',spec:'file:/tmp/preview.tgz'},environment:{},review:{},paths:{},skills:{},job:{},lastSelfUpdate:null,errors:[]});
 const text=renderFixPrompt(preview);
 assert.match(text,/本地预览版，新于最新发布/);
 assert.match(text,/本地文件包（file:\/tmp\/preview\.tgz）/);
 assert.equal(text.includes('不要要求用户联系插件作者'),false);
});
test('the fix prompt ends with an email fallback for unfixable or optimization cases',()=>{
 const text=renderFixPrompt(snapshot);
 assert.match(text,/## 9\. 修不好或发现可优化点时/);
 assert.match(text,/Lawyif@163\.com/);
 assert.match(text,/仍无法修复/);
 assert.match(text,/值得优化的地方/);
 assert.equal(text.includes('不要要求用户联系插件作者'),false);
});
test('the repair prompt does not contradict the email fallback and checks both skill roots',()=>{
 const text=renderFixPrompt(snapshot);
 assert.equal(text.includes('在不联系插件作者的前提下'),false);
 assert.match(text,/按第 9 节把诊断书发给作者/);
 assert.match(text,/"\/Users\/ivan\/\.dsh\/planners-form\/skills" "\/Users\/ivan\/\.dsh\/skills"/);
});

test('P7a: scrub never leaks multi-word auth headers, cookies, proxy URL credentials, or query secrets',()=>{
 const secretAlphabet='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
 const secretGen=gen.string(secretAlphabet,{min:8,max:24});
 const payloadGen=gen.record({
  scheme:gen.oneOf(['Bearer','Basic','Token','Digest']),
  authHeader:gen.oneOf(['Authorization','authorization','Proxy-Authorization','proxy-authorization']),
  authSecret:secretGen,
  cookieHeader:gen.oneOf(['Cookie','Set-Cookie','cookie','set-cookie']),
  cookieSecret1:secretGen,
  cookieSecret2:secretGen,
  proxyScheme:gen.oneOf(['http','https','socks5','socks5h','socks4','socks4a']),
  proxyUser:gen.string('abcdefghijklmnopqrstuvwxyz0123456789',{min:4,max:10}),
  proxyPass:secretGen,
  queryKey:gen.oneOf(['token','key','access_token','password','secret']),
  querySecret:secretGen,
  sep:gen.oneOf([': ',':','=']),
  nl:gen.oneOf(['\n','\r\n']),
 });
 forAll(payloadGen,sample=>{
  const log=[
   `GET /archive HTTP/1.1`,
   `Host: codeload.github.com`,
   `${sample.authHeader}${sample.sep}${sample.scheme} ${sample.authSecret}`,
   `${sample.cookieHeader}: sid=${sample.cookieSecret1}; csrf=${sample.cookieSecret2}; Path=/; HttpOnly`,
   `HTTPS_PROXY=${sample.proxyScheme}://${sample.proxyUser}:${sample.proxyPass}@proxy.corp.local:8080`,
   `https://example.test/api?foo=1&${sample.queryKey}=${sample.querySecret}&bar=2`,
   `{"Authorization": "Bearer ${sample.authSecret}", "status": 403}`,
   `Contact: Lawyif@163.com`,
  ].join(sample.nl);
  const cleaned=scrub(log);
  for(const leak of [sample.authSecret,sample.cookieSecret1,sample.cookieSecret2,sample.proxyPass,sample.querySecret]){
   assert.equal(cleaned.includes(leak),false,`leaked secret ${leak} in:\n${cleaned}`);
  }
  assert.ok(cleaned.includes('Host: codeload.github.com'),'must preserve non-secret headers');
  assert.ok(cleaned.includes('proxy.corp.local:8080'),'must preserve proxy host');
  assert.ok(cleaned.includes('Lawyif@163.com'),'must preserve support email');
  assert.ok(cleaned.includes('"status": 403'),'must preserve neighboring JSON fields');
  assert.equal(scrub(cleaned),cleaned,'scrub must be idempotent');
 },{runs:200});
});

test('scrub handles edge-case credential forms without corrupting safe text',()=>{
 assert.equal(scrub('https://ghp_SuperSecretToken99@github.com/org/repo.git').includes('SuperSecretToken99'),false);
 assert.equal(scrub('http://user:p@ssword99@proxy.test:8080/x').includes('ssword99'),false);
 assert.equal(scrub('HTTP 401 Authorization: Bearer eyJ_live_secret_123').includes('eyJ_live_secret_123'),false);
 assert.equal(scrub('Proxy-Authorization: Basic dXNlcjpwYXNzMTIz').includes('dXNlcjpwYXNzMTIz'),false);
 assert.equal(scrub('Cookie: a=secret_one; b=secret_two\nUser-Agent: test').includes('secret_two'),false);
 assert.ok(scrub('Cookie: a=secret_one; b=secret_two\nUser-Agent: test').includes('User-Agent: test'));
 assert.equal(scrub('https://example.test/path?password=pwSecret99&secret=secVal88&keep=ok').includes('pwSecret99'),false);
 assert.equal(scrub('https://example.test/path?password=pwSecret99&secret=secVal88&keep=ok').includes('secVal88'),false);
 assert.ok(scrub('https://example.test/path?password=pwSecret99&secret=secVal88&keep=ok').includes('keep=ok'));
 assert.equal(scrub('https://github.com/thePlannerIvan/planners-form'),'https://github.com/thePlannerIvan/planners-form');
 assert.equal(scrub('basic installation failed at step 2'),'basic installation failed at step 2');
});

test('buildSnapshot scrubs credentials from skills.checkErrors and lastSelfUpdate while preserving non-string fields',()=>{
 const bearer1='tok_CheckErrBearerSecret11';
 const proxyPass1='CheckProxyPass22';
 const bearer2='tok_SelfUpdateBearerSecret33';
 const proxyPass2='SelfUpdateProxyPass44';
 const cookieVal='SelfUpdateCookieSecret55';
 const snap=buildSnapshot({
  plugin,
  environment:{pythonReady:true,lastPythonError:null},
  review:{ready:true},
  paths:{root:'/Users/ivan/.dsh/planners-form',skills:'/Users/ivan/.dsh/planners-form/skills',mounts:'/Users/ivan/.dsh/skills',stateFile:'/Users/ivan/.dsh/planners-form/state.json',staging:'/Users/ivan/.dsh/planners-form/staging',python:'/Users/ivan/.dsh/planners-form/python'},
  skills:{
   installed:{},
   updates:{},
   checkErrors:{
    'planners-board':`HTTP 401 Authorization: Bearer ${bearer1}`,
    'planners-note':`connect ECONNREFUSED http://corpuser:${proxyPass1}@proxy.internal:8080`,
   },
   rows:[],
  },
  job:{state:'idle',message:null,logTail:''},
  lastSelfUpdate:{
   state:'error',
   target:'b'.repeat(40),
   message:`installBundle failed: Authorization: Bearer ${bearer2}`,
   stderr:`proxy failed via https://svc:${proxyPass2}@proxy.corp.test:3128`,
   error:`Cookie: sid=${cookieVal}`,
   attempts:2,
   retryable:false,
   exitCode:1,
   extra:null,
   finishedAt:'2026-12-09T12:00:00.000Z',
  },
  errors:[],
 });
 const serialized=JSON.stringify(snap);
 const fixPrompt=renderFixPrompt(snap);
 const updatePrompt=renderUpdatePrompt(snap);
 for(const secret of [bearer1,proxyPass1,bearer2,proxyPass2,cookieVal]){
  assert.equal(serialized.includes(secret),false,`snapshot leaked ${secret}`);
  assert.equal(fixPrompt.includes(secret),false,`fixPrompt leaked ${secret}`);
  assert.equal(updatePrompt.includes(secret),false,`updatePrompt leaked ${secret}`);
 }
 assert.ok(snap.skills.checkErrors['planners-note'].includes('proxy.internal:8080'));
 assert.equal(snap.lastSelfUpdate.state,'error');
 assert.equal(snap.lastSelfUpdate.target,'b'.repeat(40));
 assert.equal(snap.lastSelfUpdate.finishedAt,'2026-12-09T12:00:00.000Z');
 assert.equal(snap.lastSelfUpdate.attempts,2);
 assert.equal(snap.lastSelfUpdate.retryable,false);
 assert.equal(snap.lastSelfUpdate.exitCode,1);
 assert.equal(snap.lastSelfUpdate.extra,null);
});
