const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const read=p=>readFileSync(resolve(__dirname,'..',p),'utf8');

test('public article account switches invalidate the current permission snapshot and remount by article',()=>{
 const detail=read('features/explore/ArticleDetail.tsx');
 assert.match(detail,/const accountKey = String\(user\?\.id \?\? 'anonymous'\)/);
 assert.match(detail,/key=\{`\$\{accountKey\}:\$\{slug\}`\}/);
 assert.match(detail,/latestScopeRef\.current\.generation = generation\.current/);
});
