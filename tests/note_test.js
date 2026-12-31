// movedNote() from talk.js with stand-ins: which words each case shows.
const fs=require('fs'),src=fs.readFileSync(process.argv[2],'utf8'),m=src.match(/const carry = \{\};[\s\S]*?\n\}\n/);
let n=0; const ok=(t,x)=>{n+=!x;console.log(x?'pass':'FAIL',t)};
const f=new Function('setup','onPC','clean','acctName','loadChat',m[0]+';return movedNote;')({handover:true},true,s=>s,x=>({account3:'Ben'})[x]||x,()=>{});
ok('copy',f({acct:'account3'},{copy:true,twin:false})[2]===undefined&&/live copy.*in Ben/.test(f({acct:'account3'},{copy:true})[1]));
ok('twin',f({},{copy:true,twin:true})[0]=='twin');
ok('out',/moves to the account/.test(f({out:true},{})[1]));
const o=f({id:'x',offer:'account3'},{}); ok('offer button',o[0]=='offer'&&o[1]=='Carry on in Ben'&&typeof o[2]=='function');
o[2](); ok('after pressing: says where it goes',/next message carries it on in Ben/.test(f({id:'x',offer:'account3'},{})[1]));
ok('plain session: nothing',f({id:'y'},{})===undefined);
console.log('failed:',n);
