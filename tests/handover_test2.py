# Every rule of the hand over, with stand-in chats: no Claude, no account.
import os,sys,time,tempfile
os.environ['STUDIO_STORE']=tempfile.mkdtemp()
sys.path.insert(0,sys.argv[1]); import crew
T=time.time; said=[]
def setup(use):
    crew.status.clear();crew.usage.clear();crew.spent.clear();crew.chats.clear();crew.owned.clear();said.clear()
    for a,(h,w) in use.items(): crew.status[a]=dict(ok=True,org='o'+a); crew.usage['o'+a]=dict(hour=h,week=w,at=T(),hour_ends='',week_ends='')
class In:
    closed=False
    def close(s): s.closed=True
class C(crew.Chat):
    def __init__(s,acct,busy):
        import threading
        s.id='s%d'%len(crew.chats); s.acct=acct; s.busy=busy; s.asks={}; s.partial=s.error=s.tip=''; s.err=b''; s.last=T(); s.sent=[]; s.leaving=None; s.cut=False; s.out=0; s.later=0; s.tools=set(); s.mid=s.ran=False
        s.p=type('P',(),{})(); s.p.stdin=In(); s.p.poll=lambda:None; s.int=0
        crew.chats[s.id]=s; crew.owned[s.id]=dict(acct=acct)
    def interrupt(s): s.int+=1
    def feed(s,*ds):
        import json; s.p.stdout=[json.dumps(d).encode() for d in ds]; s.p.wait=lambda *a:None; s.p.poll=lambda:None
        b=s.busy; crew.Chat.listen(s)
orig_say=crew.say; crew.say=lambda sid,t,acct,*a,**k: said.append((sid,acct,t[:25]))
use=lambda i:dict(type='assistant',message=dict(content=[dict(type='tool_use',id=i)]))
res=lambda i:dict(type='user',message=dict(content=[dict(type='tool_result',tool_use_id=i)]))
n=0
def ok(name,x):
    global n; n+=not x; print('pass' if x else 'FAIL',name)
A=dict(a=(97,69),b=(64,12),c=(1,47),d=(0,0))
setup(A); c=C('a',True); crew.pass_on(c); ok('busy: waits for step, roomiest is d',c.leaving=='d' and not said)
import types
orig=crew.Chat.listen
def feed(c,*ds):
    import json
    keep=[]
    def lines():
        for d in ds: yield json.dumps(d).encode()
        keep.append((c.busy,c.cut,c.error,c.out))
    c.p.stdout=lines(); c.p.wait=lambda *a:None; orig(c); return keep[0]
c.leaving='d'; s=feed(c,use('1'),use('2'),res('1')); ok('one of two commands done: not yet',c.int==0)
c.busy=True; s=feed(c,res('2')); ok('all done: stops there',c.int==1 and s[1])
c.busy=True; s=feed(c,dict(type='result',is_error=True,result='interrupted')); ok('no error shown for that stop',s==(False,True,'',0))
crew.pass_on(c); ok('carries on at d',said==[('s0','d','This conversation was jus')])
setup(A); c=C('a',False); crew.pass_on(c); ok('idle: moves without a message',not said and crew.owned['s0']['acct']=='d' and c.p.stdin.closed)
setup(A); c=C('a',True); c.asks={'q':1}; crew.pass_on(c); ok('question open: stays',c.leaving is None and not said)
setup(A); c=C('b',True); crew.pass_on(c); ok('64%: stays',c.leaving is None)
setup(dict(a=(97,0),b=(92,0))); c=C('a',True); crew.pass_on(c); ok('nowhere with room: stays',c.leaving is None)
setup(dict(a=(10,96),b=(3,5))); c=C('a',True); crew.pass_on(c); ok('week full counts too',c.leaving=='b')
setup(A); crew.usage['od']['at']-=1000; c=C('a',True); crew.pass_on(c); ok('old numbers are not trusted',c.leaving=='c')
setup(dict(a=(50,5),b=(3,5))); c=C('a',True); s=feed(c,dict(type='result',is_error=True,result="You've hit your session limit · resets 2:30am")); crew.pass_on(c); ok('limit hit early: moves',s[3]>0 and said and said[0][1]=='b')
setup(dict(a=(50,5),b=(96,5))); c=C('a',True); feed(c,dict(type='result',is_error=True,result="You've hit your session limit")); crew.pass_on(c); ok('limit hit, no room: waits',not said)
crew.spent['oa']-=2000; crew.usage['oa'].update(hour=0,at=T()+1); crew.pass_on(c); ok('after the reset: carries on at home',said and said[0][1]=='a')
setup(A); c=C('a',True); s=feed(c,dict(type='result',is_error=True,result='prompt exceeds context limit')); ok('other errors are not a limit',s[3]==0)
setup(A); crew.set_handing(False); c=C('a',True); crew.pass_on(c); ok('switched off: stays',c.leaving is None); crew.set_handing(True); ok('switch is remembered',crew.handing())
setup(A); c=C('a',False); c.cut=True; c.send=lambda o:None; c.stop(); ok('you pressed stop: not restarted',not c.cut and not c.out)
ev=lambda t:dict(type='stream_event',event=dict(type=t))
setup(A); c=C('a',True); c.leaving='d'; feed(c,ev('message_start'),use('1'),res('1')); ok('first of two finishes before the second is announced: not yet',c.int==0)
c.busy=True; feed(c,use('2'),ev('message_stop')); ok('second still running: not yet',c.int==0)
c.busy=True; feed(c,res('2')); ok('both done: stops there, once',c.int==1)
setup(A); c=C('a',True); c.leaving='d'; feed(c,ev('message_start'),use('1'),res('1'),ev('message_stop')); ok('only one, done before the message ended: stops at its end',c.int==1)
setup(A); c=C('a',True); c.leaving='d'; feed(c,ev('message_start'),ev('message_stop')); ok('only words, no command: lets it finish',c.int==0)
import json
json.dump(['dan'],open(os.path.join(crew.STORE,'others.json'),'w'))
setup(A); crew.status['a']['email']='Dan@x.test'; c=C('a',True); crew.pass_on(c); ok("from someone else's account: never",c.leaving is None)
setup(A); crew.status['a']['email']='Dan@x.test'; c=C('a',False); c.out=T(); crew.pass_on(c); ok("someone else's limit hit: waits, not moved",not said and crew.owned['s0']['acct']=='a')
setup(A); crew.status['d']['email']='dan@x.test'; c=C('a',True); crew.pass_on(c); ok("to someone else's account: never, takes the next",c.leaving=='c')
# ---- sessions of the Claude app (crew.app_pass_on, offer, app_twins): stand-in logs, nothing real is copied
made=[]
def fake_say(sid,t,acct,log=None,model=None,mode=None,cwd=None,pictures=(),extra=None):
    made.append(dict(sid=sid,acct=acct,text=t,log=log,mode=mode,extra=extra)); cid='copy%d'%len(made); crew.owned[cid]=dict(extra or {},parent=sid,acct=acct,at=T()); return cid
crew.say=fake_say
def app(**k): return dict(dict(id='app1',org='oa',name=None,state='done',cwd='C:/x',limit=T()-60,size=100),**k)
def setup2(use=A):
    setup(use); made.clear(); crew.app_tried.clear()
    for a in crew.status: crew.status[a]['email']=a+'@x.test'
setup2(); r=crew.app_pass_on(app()); ok('app: limit hit, done -> copy at the roomiest',r and made[0]['acct']=='d' and made[0]['log']==('C:/x','done'))
ok('app: copy starts on ASK FIRST, knows it is a copy',made[0]['mode']=='manual' and made[0]['extra']==dict(app=True,size=100) and 'copy' in made[0]['text'] and 'original stays' in made[0]['text'])
r=crew.app_pass_on(app()); ok('app: only once per session',r is None and len(made)==1)
setup2(); crew.app_pass_on(app(state='working')); crew.app_pass_on(app(state='quiet')); ok('app: working or quiet -> never',not made)
setup2(); crew.app_pass_on(app(limit=0)); ok('app: done without a limit -> not by itself',not made)
setup2(); crew.app_pass_on(app(limit=T()-3*3600)); ok('app: a limit from hours ago -> left alone',not made)
setup2(); crew.owned['app1']=dict(acct='a'); crew.app_pass_on(app()); ok("app: the studio's own session -> its own hand over",not made)
setup2(); crew.status['a']['email']='dan@x.test'; crew.app_pass_on(app()); ok("app: Dan's office -> never",not made)
setup2(); del crew.status['a']; crew.app_pass_on(app(name='dan')); ok("app: Dan's office by its name, not signed in -> never",not made)
setup2(); del crew.status['a']; crew.app_pass_on(app()); ok('app: office nobody can name -> never',not made)
setup2(); del crew.status['a']; crew.app_pass_on(app(name='a')); ok('app: office named by the list -> moves',len(made)==1)
setup2(); crew.status['d']['email']='dan@x.test'; crew.app_pass_on(app()); ok("app: never to Dan's account, takes the next",made and made[0]['acct']=='c')
os.rename(os.path.join(crew.STORE,'others.json'),os.path.join(crew.STORE,'others.off'))
setup2(); crew.app_pass_on(app()); ok("app: list of others' accounts unreadable -> never",not made)
os.rename(os.path.join(crew.STORE,'others.off'),os.path.join(crew.STORE,'others.json'))
setup2(); crew.set_handing(False); crew.app_pass_on(app()); ok('app: hand over switched off -> stays',not made); crew.set_handing(True)
setup2(dict(a=(40,5),b=(93,1))); crew.app_pass_on(app()); ok('app: no room anywhere -> stays in the app',not made)
setup2(dict(a=(40,5),b=(3,1))); c=C('a',True); crew.app_pass_on(app()); crew.pass_on(c); ok("app: its limit marks the account full, so the studio's own move on too",crew.full('oa')==100 and c.leaving=='b')
setup2(); crew.say=lambda *a,**k:(_ for _ in ()).throw(ValueError('its folder is gone')); crew.app_pass_on(app()); crew.say=fake_say; crew.app_pass_on(app()); ok('app: a failed copy waits 5 minutes before trying again',not made)
setup2(); crew.app_pass_on(app(org='oa')); ok('app: the account it came from is not a target',made and made[0]['acct']!='a')
setup2(dict(a=(97,5),b=(3,1))); ok('app: a finished one on a full account gets an offer',crew.offer(app(limit=0))=='b')
setup2(dict(a=(40,5),b=(3,1))); ok('app: ...not when its account has room',crew.offer(app(limit=0)) is None)
setup2(dict(a=(97,5),b=(3,1))); crew.status['a']['email']='dan@x.test'; ok("app: ...never on Dan's",crew.offer(app(limit=0)) is None)
setup2(dict(a=(97,5),b=(3,1))); ok('app: ...not for a working one',crew.offer(app(limit=0,state='working')) is None)
L=os.path.join(crew.STORE,'logs','proj'); os.makedirs(L); crew.LOGDIR=os.path.dirname(L)
lp=os.path.join(L,'app1.jsonl'); line=lambda d:open(lp,'a').write(json.dumps(d)+'\n')
line(dict(type='user',message=dict(content='make it'))); line(dict(type='assistant',isApiErrorMessage=True,error='rate_limit',message=dict(stop_reason='stop_sequence',content=[dict(type='text',text="You've hit your 5-hour limit")])))
size=os.path.getsize(lp)
setup2(); crew.app_pass_on(app(size=size)); cid='copy1'; c=C('d',True); crew.chats.pop(c.id); c.id=cid; crew.chats[cid]=c; c.send=lambda o:None
crew.app_twins(); ok('app: original quiet -> copy keeps going',c.int==0 and not crew.owned[cid].get('twin'))
line(dict(type='last-prompt',lastPrompt='x')); line(dict(type='cost-state')); line(dict(type='assistant',isSidechain=True,message=dict(content=[])))
crew.app_twins(); ok("app: the app's own notes don't count as waking up",c.int==0)
line(dict(type='user',message=dict(content='go on'))); crew.app_twins(); ok('app: original works again -> copy paused and marked',c.int==1 and crew.owned[cid]['twin'] and not c.cut)
crew.app_twins(); ok('app: ...only once',c.int==1)
import shutil; crew.say=orig_say
setup2(); crew.owned['copy9']=dict(parent='app1',app=True); crew.look=lambda a:None      # no real claude is asked anything
try: crew.say('app1','x','d',log=('C:/x','done'),extra=dict(app=True)); r='no'
except ValueError as e: r=str(e)
ok('app: say() refuses a second copy',r=='it was carried on already')
print('failed:',n)
