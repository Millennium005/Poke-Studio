# The door itself: bad signatures, old messages, junk, big messages, hidden sessions, closing.
import os,sys,tempfile,time,json,http.client,base64
os.environ['STUDIO_STORE']=tempfile.mkdtemp(); os.environ['STUDIO_TUNNEL']=os.path.join(os.path.dirname(os.path.abspath(__file__)),'faketunnel.cmd')
sys.path.insert(0,sys.argv[1]); import crew,link
n=0
def ok(name,x):
    global n; n+=not x; print('pass' if x else 'FAIL',name)
A=dict(id='secret-1',section='o1',title='Secret thing',state='working',age=3,now='Editing x',ask=None,text='PRIVATE WORDS',feed=['F'],cwd='C:/private')
B=dict(A,id='open-2',title='Open thing'); C=dict(A,id='copy-3',title='Copy thing')
crew.owned['copy-3']=dict(parent='secret-1'); link.hide('secret-1',True)
link.office=lambda:dict(sections=[dict(id='o1',name='Account 1',who='ana',acct='account2',use=dict(hour=5))],agents=[A,B,C])
link.invite()
for _ in range(50):
    if link.now['code']: break
    time.sleep(.1)
raw=link.now['code'][5:]; key=base64.urlsafe_b64decode(raw+'='*(-len(raw)%4))[:24]; port=link.door.server_address[1]
def go(body,sig=None,path='/link',method='POST',side=b'guest'):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=5); b=body if isinstance(body,bytes) else json.dumps(body).encode()
    try: c.request(method,path,b,{'X-Sig':sig if sig is not None else link.sign(key,side,b)}); r=c.getresponse(); return r.status,r.read(),r.getheader('X-Sig')
    except (ConnectionAbortedError,ConnectionResetError): return 404,b'',None      # refused before all of it was read: Windows may cut the line before the answer is seen
me=dict(n=1,steps=[[7,3,'down',False]],away=False,look='Red',name='Dan\n<b>')
st,b,sig=go(dict(t=10,me=me,have='',v='',office=None)); d=json.loads(b)
ok('signed message gets a signed answer',st==200 and sig==link.sign(key,b'host',b) and d['t']==10)
ok('hidden session and its copy stay out',[a['title'] for a in d['office']['agents']]==['Open thing'])
ok('no words, files, account folders or usage go out',not any(w in b.decode() for w in('PRIVATE','C:/','account2','open-2','feed','use')))
ok('friend tidied',link.peers['0'*16]['me']['name']=='Dan <b>' )
ok('same message again: refused',go(dict(t=10,me=me))[0]==404)
ok('wrong key: refused',go(dict(t=11,me=me),sig='0'*64)[0]==404)
ok('no key: refused',go(dict(t=11,me=me),sig='')[0]==404)
ok("host's own signature can't be used as a guest's",go(dict(t=11,me=me),side=b'host')[0]==404)
ok('other pages: refused',go(dict(t=11),path='/api/agents')[0]==404 and go(b'',path='/',method='GET')[0]==404 and go(dict(t=11),path='/api/say')[0]==404)
ok('too big: refused',go(b'x'*70000)[0]==404)
ok('not json: refused',go(b'hello')[0]==404 and go(b'[1]')[0]==404 and go(dict(t='5'))[0]==404)
for i,junk in enumerate([dict(me=5),dict(me=dict(n=2,steps=[[99,3,'down',0]])),dict(me=dict(n=2,steps='x')),dict(office=dict(sections=[1],agents=[dict(id='../x',section='0',state='working')])),dict(office=5),dict(office=dict(sections=[dict(name=5)],agents=[None]))]):
    st=go(dict(junk,t=20+i))[0]; ok('odd content %d is dropped, no crash'%i,st==200 and link.peers['0'*16]['me']['n']==1)
ok('nothing of the odd office stuck',not (link.peers['0'*16]['office'] or {}).get('agents'))
d=json.loads(go(dict(t=40,have=link.mine['v']))[1]); ok('office is not sent twice',d['office'] is None or json.loads(go(dict(t=41,have=link.mine['v']))[1])['office'] is None)
for bad in ('','POKE-abc','POKE-'+base64.urlsafe_b64encode(key+b'https://evil.example.com').decode().rstrip('='),'POKE-'+base64.urlsafe_b64encode(key+b'https://a.trycloudflare.com@evil.com').decode().rstrip('='),'POKE-'+base64.urlsafe_b64encode(key+b'http://127.0.0.1:80').decode().rstrip('=')):
    try: link.join(bad); ok('bad code refused '+bad[:9],False)
    except ValueError: ok('bad code refused '+bad[:9],True)
link.off(); time.sleep(.8)
try: r=go(dict(t=50))[0]
except OSError: r='closed'
ok('closed link answers nobody',r in('closed',404))
print('failed:',n,flush=True); os._exit(n)
