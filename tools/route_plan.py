"""Walkable-map reader and route planner for Boundless Black 2 test runs and video takes (2026-12-23).
Reads the game's own collision data, so a scripted walk never bumps into a wall, a person or a door.

  route_plan.py map <zone> [door]                    draw the zone around a door (# wall, ~ water, N person, D door, T script tile, o object)
  route_plan.py plan <zone> [tiles=24] [turns=1]     best straight walks from every door: door, start tile, moves, GEN5_INPUT text
  route_plan.py check <zone> <door> "1300-1530:down,1531-1700:right"   where that input would bump

Map cell (a/0/0/8, section 1): u16 w, u16 h (32x32), then 8 bytes a tile: u16 slope, u16 height, u16 kind, u16 flags; flags & 1 = blocked, kind 0x3F = water.
Walking takes 16 frames a tile. Doors come from boundless_zones.json; a save lands one tile south of a door (boundless_dev.py tp)."""
import json,os,struct,sys
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.join(HERE,'native_map')); sys.dont_write_bytecode=True
import romdata as R
FT=16; DIR=dict(up=(0,-1),down=(0,1),left=(-1,0),right=(1,0))
class Map:
    def __init__(s,zone):
        s.zone=zone; s.raw=R.zone(zone); s.w,s.h,s.cells,s.zl=R.matrix(s.raw['matrix']); s.c={}; s.doors=[]; s.obj={}; s.events()
    def cell(s,i):
        if i not in s.c:
            n=s.cells[i]
            if n==0xffffffff: s.c[i]=None
            else:
                m,sec=R.chunk(n); p=sec[1]; w,h=struct.unpack_from('<HH',p,0); s.c[i]=(w,h,p[4:4+w*h*8])
        return s.c[i]
    def tile(s,x,z):
        cx,cz=x//32,z//32
        if not(0<=cx<s.w and 0<=cz<s.h): return None
        c=s.cell(cz*s.w+cx)
        return struct.unpack_from('<4H',c[2],((z%32)*c[0]+x%32)*8) if c else None
    def zone_at(s,x,z): i=z//32*s.w+x//32; return s.zl[i] if s.zl and 0<=i<len(s.zl) else s.zone
    def events(s):
        f=R.narc('a/1/2/6')[struct.unpack_from('<H',s.raw['raw'],22)[0]]; nf,nn,nw,nt=f[4:8]; o=8
        o+=nf*20; s.npc=[]
        for i in range(nn):
            e=struct.unpack_from('<18H',f,o+i*36); s.npc.append(e); x,z=e[14],e[15]; rx,rz=min(e[10],8),min(e[11],8)
            for a in range(-rx,rx+1):
                for b in range(-rz,rz+1): s.obj[(x+a,z+b)]='N'
        o+=nn*36
        for i in range(nw): v=struct.unpack_from('<10H',f,o+i*20); s.obj[(v[4]//16,v[6]//16)]='D'
        o+=nw*20; s.trig=[struct.unpack_from('<11H',f,o+i*22) for i in range(nt) if o+(i+1)*22<=len(f)]
        for t in s.trig:
            for a in range(max(1,t[7])):
                for b in range(max(1,t[8])): s.obj.setdefault((t[5]+a,t[6]+b),'T')
    def ok(s,x,z):
        t=s.tile(x,z); return bool(t) and not t[3]&1 and t[2]!=0x3f and (x,z) not in s.obj
    def start(s,d): _,x,y,z=s.doors[d]; return x//16,z//16+1
    def char(s,x,z):
        t=s.tile(x,z); return ' ' if t is None else s.obj.get((x,z)) or ('#' if t[3]&1 else '~' if t[2]==0x3f else '.')
    def draw(s,x,z,rx=36,rz=16,path=()):
        for b in range(z-rz,z+rz+1): print(f'{b:4d} '+''.join('@' if (a,b)==(x,z) else '+' if (a,b) in path else s.char(a,b) for a in range(x-rx,x+rx+1)))
def run(m,x,z,d):
    n=0
    while m.ok(x+DIR[d][0],z+DIR[d][1]) and n<60: x+=DIR[d][0]; z+=DIR[d][1]; n+=1
    return n
def plan(m,want,turns):
    out=[]
    for d in range(len(m.doors)):
        x,z=m.start(d)
        if not m.ok(x,z): continue
        for a in DIR:
            n=run(m,x,z,a)
            if n>=want: out.append((0,d,[(a,want)]))
            if turns:
                for k in range(3,min(n,want-3)+1):
                    X,Z=x+DIR[a][0]*k,z+DIR[a][1]*k
                    for b in DIR:
                        if (DIR[b][0]==0)!=(DIR[a][0]==0) and run(m,X,Z,b)>=want-k: out.append((1,d,[(a,k),(b,want-k)]))
    best={}
    for t,d,p in sorted(out,key=lambda o:(o[0],abs(o[2][0][1]-want/2))): best.setdefault((d,tuple(q[0] for q in p)),(t,d,p))
    return list(best.values())
def text(p,f=1300):
    o=[]
    for d,n in p: o.append(f'{f}-{f+n*FT-1}:{d}'); f+=n*FT
    return ','.join(o)
def check(m,door,inp):
    x,z=m.start(door); f=None; path=[(x,z)]
    for e in inp.split(','):
        r,d=e.split(':'); a,b=map(int,r.split('-')); f=max(f or a,a)
        while f<=b:
            q=(x+DIR[d][0],z+DIR[d][1])
            if not m.ok(*q): print(f'BUMP at frame {f} going {d} into {m.char(*q)} at {q}'); f=b+1; break
            x,z=q; path.append(q); f+=FT
    print('ends at',(x,z),'after',len(path)-1,'tiles'); return path
if __name__=='__main__':
    a=sys.argv[1:]; m=Map(int(a[1]))
    if a[0]=='map': m.draw(*m.start(int(a[2]) if len(a)>2 else 0))
    elif a[0]=='check': p=check(m,int(a[2]),a[3]); m.draw(*p[0],path=set(p))
    else:
        for t,d,p in plan(m,int(a[2]) if len(a)>2 else 24,int(a[3]) if len(a)>3 else 1): print('door',d,'start',m.start(d),p,text(p))
