# One host, several guests on one code: who sees whom, full house, leaving, an old (version 2) studio on either side.
import os,sys,tempfile,time,json,http.client,base64,subprocess
TUN=tempfile.gettempdir().replace('\\','/')+'/studio_test_tunnel.cmd'; NEW=sys.argv[1]; OLD=sys.argv[2]
if len(sys.argv)>3:      # one studio, told what to do line by line
    os.environ.update(STUDIO_STORE=tempfile.mkdtemp(),STUDIO_TUNNEL=TUN,STUDIO_LINK_TEST='1'); sys.path.insert(0,NEW); import link
    name=sys.argv[3]; link.call_me(name); link.office=lambda:dict(sections=[dict(id='s%d'%i,name='%s %d'%(name,i),who=name) for i in range(5)],agents=[dict(id=name+'x',section='s4',title=name+' works',state='working',age=1,now='',ask=None)])
    for l in sys.stdin:
        o=json.loads(l)
        try: r=eval(o['do'],dict(link=link,time=time))
        except Exception as e: r='ERR '+str(e)
        print(json.dumps(r,default=str),flush=True)
    link.off(); os._exit(0)
open(TUN,'w').write('@echo https://aaa-bbb.trycloudflare.com\n@ping -n 90 127.0.0.1 >nul\n')
n=0
def ok(t,x,more=''):
    global n; n+=not x; print('pass' if x else 'FAIL',t,'' if x else more,flush=True)
class S:
    def __init__(s,name,code=NEW): s.p=subprocess.Popen([sys.executable,'-u',__file__,code,OLD,name],stdin=subprocess.PIPE,stdout=subprocess.PIPE); s.k=0; s.at=(7,3); s.away=False; s.floor=''; s.old=code==OLD
    def do(s,x): s.p.stdin.write((json.dumps(dict(do=x))+'\n').encode()); s.p.stdin.flush(); return json.loads(s.p.stdout.readline())
    def go(s,x,y,away=None,floor=''):
        s.k+=1; s.at=(x,y); s.floor=floor; s.away=s.away if away is None else away
    def see(s):
        me=dict(n=s.k,steps=[[s.at[0],s.at[1],'down',False]],away=s.away,floor=s.floor,look='Red',name='')
        return s.do('link.page(%r)'%dict(have='' if s.old else {},me=me))
def tick(*l):
    for _ in range(4):
        for s in l: s.see()
        time.sleep(.2)
    return [s.see() for s in l]
who=lambda r:{p['name']:p['at'] for p in r['people']}
H,A,B,O=S('Mil'),S('Dan'),S('Eve'),S('Old',OLD)
H.do('link.invite()')
for _ in range(60):
    c=H.do("link.now['code']")
    if c: break
    time.sleep(.1)
key=base64.urlsafe_b64decode(c[5:]+'='*(-len(c[5:])%4))[:24]; port=H.do('link.door.server_address[1]')
code='POKE-'+base64.urlsafe_b64encode(key+b'http://127.0.0.1:%d'%port).decode().rstrip('=')
for s in (A,B): s.do('link.join(%r)'%code)
h,a,b=tick(H,A,B)
ok('host sees both',set(who(h))=={'Dan','Eve'},str(h)); ok('guests see host and each other',set(who(a))=={'Mil','Eve'} and set(who(b))=={'Mil','Dan'},str(who(a)))
ok('own ids differ',a['id'] and b['id'] and a['id']!=b['id'] and h['id']=='')
ok('everyone starts on their own floor',who(h)=={'Dan':a['id'],'Eve':b['id']} and who(a)['Mil']=='')
A.go(5,20,True); B.go(3,33,True); H.go(8,8); h,a,b=tick(H,A,B)
ok('all on the host floor',set(who(h).values())|set(who(a).values())|set(who(b).values())=={''},str([who(h),who(a),who(b)]))
ok('a step in the 5th office arrives everywhere',[p['steps'][-1][:2] for r in (h,a) for p in r['people'] if p['name']=='Eve']==[[3,33],[3,33]])
ok('guests get the host floor only, five offices',[f['id'] for f in a['floors']]==[''] and len(a['floors'][0]['office']['sections'])==5 and a['floors'][0]['office']['agents'][0]['section']=='4')
ok('host can visit each guest',{f['id'] for f in h['floors']}=={a['id'],b['id']})
H.go(7,3,True,a['id']); A.go(7,4,False); h,a,b=tick(H,A,B); ok('host visits Dan: Eve knows they are both away',who(b)=={'Mil':a['id'],'Dan':a['id']} and who(a)['Mil']==a['id'],str(who(b)))
H.go(7,3,False); A.go(7,4,True); O.do('link.join(%r)'%code); O.go(9,9,True); time.sleep(.5); h,a,b,o=tick(H,A,B,O)
ok('an old studio can still join, and everyone sees it',who(h).get('Old')=='' and who(a).get('Old')=='' ,str(who(h))); ok('the old studio sees the host',o['up'] and o['me']['name']=='Mil' and not o['me']['away'])
O.do('link.off()'); B.do('link.off()'); time.sleep(8.3); h,a=tick(H,A); ok('who leaves is gone for all',set(who(h))=={'Dan'} and set(who(a))=={'Mil'},str(who(h)))
import hmac,hashlib
def post(d,i):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=5); x=json.dumps(dict(d,id=i)).encode(); c.request('POST','/link',x,{'X-Sig':hmac.new(key,b'guest'+x,hashlib.sha256).hexdigest()}); r=c.getresponse(); return r.status,r.read()
me=dict(n=1,steps=[[7,3,'down',False]],away=True,look='',name='X')
r=[post(dict(t=5,me=me),'%016x'%i) for i in range(1,9)]; ok('eight at once, the ninth hears it is full',sum(b'"full"' in x[1] for x in r)==1 and all(x[0]==200 for x in r),str([x[0] for x in r]))
ok('old message of a guest: refused',post(dict(t=5,me=me),'%016x'%1)[0]==404)
r=post(dict(t=6,me=dict(me,name='<b>'),people=[dict(me,id='',at='')]),'%016x'%1); ok("a guest can't speak for others",r[0]==200 and b'"X"' in r[1])
big=len(r[1]); ok('answer stays small enough',big<60000,str(big))
E3=S('Late'); E3.do('link.join(%r)'%code); time.sleep(1); l=E3.see(); ok('a real studio is told it is full',l['role'] is None and 'full' in l['error'],str(l)[:200])
H.do('link.off()'); time.sleep(.3); h=H.see(); ok('closed: nobody there',h['people']==[] and not h['up'])
# an old host, a new guest
O.do('link.invite()')
for _ in range(60):
    c=O.do("link.now['code']")
    if c: break
    time.sleep(.1)
key=base64.urlsafe_b64decode(c[5:]+'='*(-len(c[5:])%4))[:24]; port=O.do('link.door.server_address[1]')
B.do('link.join(%r)'%('POKE-'+base64.urlsafe_b64encode(key+b'http://127.0.0.1:%d'%port).decode().rstrip('='))); B.go(4,4,True); O.go(6,6,False); time.sleep(.5); o,b=tick(O,B)
ok('new guest at an old studio',o['up'] and o['me']['name']=='Eve' and o['me']['away'] and who(b)=={'Old':''} and len(b['floors'])==1,str(b)[:300])
for s in (H,A,B,O,E3): s.do('link.off()'); s.p.stdin.close()
print('failed:',n,flush=True); os._exit(n)
