# The burgundy office stays the friend's, whatever else is going on. Stand-in accounts only.
import os,sys,tempfile,json
S=tempfile.mkdtemp(); os.environ.update(STUDIO_STORE=S,STUDIO_LOGS=S+'/none/*.jsonl',STUDIO_RECORDS=S+'/none/*.json',STUDIO_CLAUDE='C:/none.exe',STUDIO_PHONE_PORT='8871')
sys.path.insert(0,sys.argv[1]); sys.argv=['studio.py']; import studio,crew
n=0
def ok(t,x):
    global n; n+=not x; print('pass' if x else 'FAIL',t)
def go(secs,busy,others=['Dan'],home=()):
    json.dump(others,open(S+'/others.json','w')); studio.sections[:]=[dict(id=i,name=i,who=w) for i,w in secs]; studio.who.clear(); crew.status.clear(); out=[]
    for h in home: crew.status[h]=dict(ok=True,org=h,email=dict(secs)[h]+'@x')
    for k,(o,age) in enumerate(busy): studio.who['s%d'%k]=(o,None); out.append(dict(id='s%d'%k,state='done',age=age))
    studio.agents=lambda:[dict(a) for a in out]
    return studio.office()
ids=lambda o:[s['id'] for s in o['sections']]
L=[('a','ann'),('d','dan'),('b','bob'),('c','cat'),('other',None),('e','eve'),('f','fay')]
o=go(L,[('a',1),('b',2),('c',3)]); ok('Dan has nothing running: still upper right',ids(o)==['a','d','b','c'] and o['sections'][1]['kept'])
o=go(L,[('d',1),('a',2)]); ok('Dan busy',ids(o)==['a','d'] and [a['section'] for a in o['agents']].count('d')==1)
o=go(L,[('d',1)]); ok('only Dan busy: not pushed to the upper left',ids(o)[1]=='d' and len(ids(o))==2)
o=go(L,[]); ok('nobody busy',ids(o)[1]=='d')
o=go(L,[('a',9),('b',8),('c',7),('e',6),('f',5),('other',1)]); ok('six others: five rooms, Dan upper right',len(ids(o))==5 and ids(o)[1]=='d' and 'other' not in ids(o)); ok('chairs of the fifth',o['sections'][4]['seats']==[20,21,22,23])
o=go([('d','dan')]+L[:1]+L[2:],[('a',1),('b',2)]); ok('first in the list, still upper right',ids(o)==['a','d','b'])
o=go(L,[('a',1),('b',2)],others=[]); ok('nobody named: the old order',ids(o)==['a','b'] and not any(s.get('kept') for s in o['sections']))
o=go(L,[('a',1),('b',5),('c',2),('f',3)],home=['b','e']); ok('signed-in accounts first',ids(o)==['a','d','b','c','e'])
json.dump({'dan':['Zero','Dax']},open(S+'/trainers.json','w')); o=go(L,[]); ok('the trainer names',o['sections'][1]['trainer']==['Zero','Dax'])
open(S+'/trainers.json','w').write('{'); o=go(L,[]); ok('a broken names file does no harm',o['sections'][1]['trainer']==[])
ok('seats by room',[s['seats'][0] for s in go(L,[('a',1),('b',2),('c',3)])['sections']]==[0,3,8,12])
import shutil; shutil.rmtree(S,ignore_errors=True); print('failed:',n,flush=True); os._exit(n)
