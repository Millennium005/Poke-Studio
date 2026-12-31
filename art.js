// The work on a Bidoof's screen: the texture file or the 3D model it is making right now, read again the moment it is saved.
// The model viewer: physically based light and materials, shadows, skeleton + face animations, orbit / zoom / pan. WebGL 2, no libraries.
const cv3 = document.createElement('canvas'), G = cv3.getContext('webgl2', {antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
const models = {}, FULL = '+';      // file id (+ for the big view) -> the loaded model
const view = {yaw: -.45, pitch: .16, zoom: 1, pan: [0, 0], spin: true, look: 'LIT', clip: -1, t: 0, play: true, loop: false, big: false, hot: true, was: false, mine: false};
const LOOKS = ['LIT', 'TEXTURE', 'CLAY', 'WIRE'];

// ---------------------------------------------------------------- 4x4 matrices, column major
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 16; c += 4) for (let r = 0; r < 4; r++) o[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3]; return o; };
const put3 = (m, p) => [0, 1, 2].map(r => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const norm3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const trs = ([x, y, z], [a, b, c, d], [i, j, k]) => [(1 - 2 * (b * b + c * c)) * i, 2 * (a * b + c * d) * i, 2 * (a * c - b * d) * i, 0, 2 * (a * b - c * d) * j, (1 - 2 * (a * a + c * c)) * j, 2 * (b * c + a * d) * j, 0, 2 * (a * c + b * d) * k, 2 * (b * c - a * d) * k, (1 - 2 * (a * a + b * b)) * k, 0, x, y, z, 1];
const lookAt = (e, t, u = [0, 1, 0]) => { const z = norm3(e.map((v, i) => v - t[i])), x = norm3(cross3(u, z)), y = cross3(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, e), -dot3(y, e), -dot3(z, e), 1]; };

// ---------------------------------------------------------------- shaders
let P3 = {}, blank, shadowTex, shadowFb, quad3; const SH = 2048;
if (G) {
  const VS = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec2 t;layout(location=3) in vec4 c;layout(location=4) in vec4 j;layout(location=5) in vec4 w;layout(location=6) in vec3 hot;out vec3 H;

uniform mat4 M,VP,L;uniform vec2 face[12];uniform int faces;uniform float skin;uniform highp sampler2D bones;uniform highp sampler2DArray shapes,tones;out vec3 W,N;out vec2 T;out vec4 C,S;
mat4 bone(float i){int k=int(i+.5);ivec2 a=ivec2((k%256)*4,k/256);return mat4(texelFetch(bones,a,0),texelFetch(bones,a+ivec2(1,0),0),texelFetch(bones,a+ivec2(2,0),0),texelFetch(bones,a+ivec2(3,0),0));}
vec3 nd(float b){uint k=floatBitsToUint(b);return (vec3(k>>18&511u,k>>9&511u,k&511u)-256.)/127.5;}
void main(){H=hot;vec3 q=p,nn=n;vec4 cc=c;for(int i=0;i<faces;i++){ivec3 a=ivec3(gl_VertexID%1024,gl_VertexID/1024,int(face[i].x));vec4 d=texelFetch(shapes,a,0);q+=d.xyz*face[i].y;nn+=nd(d.w)*face[i].y;cc+=texelFetch(tones,a,0)*face[i].y;}mat4 m=M;
if(skin>.5){float s=w.x+w.y+w.z+w.w;m=(bone(j.x)*w.x+bone(j.y)*w.y+bone(j.z)*w.z+bone(j.w)*w.w)*(1./max(s,1e-4));}
vec4 h=m*vec4(q,1.);W=h.xyz;N=transpose(inverse(mat3(m)))*nn;T=t;C=cc;S=L*h;gl_Position=VP*h;}`;
  const FS = `#version 300 es
precision highp float;precision highp int;precision highp sampler2DShadow;
in vec3 W,N,H;in vec2 T;in vec4 C,S;out vec4 O;uniform float heat;
// Where the last save changed it: sculpted orange, painted blue, smoothed green.
vec3 warm(vec3 c){vec3 h=clamp(H*heat,0.,1.);c=mix(c,vec3(.45,.85,.35),h.z*.5*(1.-h.x)*(1.-h.y));c=mix(c,vec3(.16,.62,1.),h.y*.8*(1.-h.x*.7));return mix(c,vec3(1.,.4,.06),h.x*.85);}
uniform sampler2D base,orm,bump,shine;uniform sampler2DShadow dark;uniform vec4 tint,has,look,uvt;uniform vec3 eye,glow,sun;uniform float metal,rough,scale,cut,spec,hasN,srgb,soft,twoSide,small;
float shade(float nl){vec3 s=S.xyz/S.w*.5+.5;if(s.x<0.||s.y<0.||s.x>1.||s.y>1.||s.z>1.)return 1.;float b=.0012+.004*(1.-nl),r=0.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)r+=texture(dark,vec3(s.xy+vec2(x,y)*1.4/${SH}.,s.z-b));return r/9.;}
vec3 toLin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 toS(vec3 c){return mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));}
// A photo studio around the model: bright softbox above, cooler sides, dim floor.
vec3 room(vec3 d,float r){float up=d.y*.5+.5;vec3 c=mix(vec3(.20,.19,.19),vec3(.62,.66,.74),smoothstep(0.,1.,up));float w=mix(.05,.7,r);
c+=vec3(1.9,1.8,1.65)*smoothstep(1.-w-.12,1.-w*.25+.02,dot(d,normalize(vec3(-.45,.75,.5))))*(1.-r*.72);c+=vec3(.55,.68,.95)*smoothstep(1.-w-.1,1.,dot(d,normalize(vec3(.9,.25,-.4))))*(1.-r*.6);return c;}
vec3 lamp(vec3 n,vec3 v,vec3 l,vec3 col,vec3 alb,vec3 f0,float a){vec3 h=normalize(l+v);float nl=max(dot(n,l),0.),nv=max(dot(n,v),1e-3),nh=max(dot(n,h),0.),vh=max(dot(v,h),0.),a2=a*a,d=nh*nh*(a2-1.)+1.;
float D=a2/(3.14159*d*d),V=.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-4);vec3 F=f0+(1.-f0)*pow(1.-vh,5.);return (alb*(1.-F)/3.14159+D*V*F)*col*nl;}
void main(){vec2 uv=T*uvt.zw+uvt.xy;vec4 b=has.x>.5?texture(base,uv):vec4(1.);b.a*=tint.a*C.a;if(b.a<cut)discard;
vec3 v=normalize(eye-W),g=normalize(cross(dFdx(W),dFdy(W))),n=hasN>.5&&dot(N,N)>1e-12?normalize(N):g;if(hasN<.5){if(dot(g,v)<0.)n=-g;}else if(twoSide>.5&&!gl_FrontFacing)n=-n;
vec3 alb=has.x>.5?toLin(b.rgb):vec3(1.);alb*=srgb>.5?tint.rgb*C.rgb:vec3(1.);
if(look.y>.5){O=vec4(warm(toS(alb)),soft>.5?b.a:1.);return;}
if(look.w>.5){O=vec4(.3,1.,.6,.32);return;}
vec3 em=glow;float r=rough,m=metal,sp=spec;if(has.y>.5){vec3 q=texture(orm,uv).rgb;r*=q.g;m*=q.b;}
if(has.z>.5){vec3 d1=dFdx(W),d2=dFdy(W);vec2 u1=dFdx(uv),u2=dFdy(uv);vec3 p2=cross(d2,n),p1=cross(n,d1),t=p2*u1.x+p1*u2.x,o=p2*u1.y+p1*u2.y;float k=inversesqrt(max(max(dot(t,t),dot(o,o)),1e-20));vec3 q=texture(bump,uv).xyz*2.-1.;q.xy*=scale;n=normalize(t*k*q.x-o*k*q.y*-1.+n*q.z);}
if(has.w>.5)em*=toLin(texture(shine,uv).rgb);if(look.z>.5){alb=vec3(.55);r=.75;m=0.;sp=1.;em=vec3(0.);b.a=1.;}
r=clamp(r,.06,1.);vec3 f0=mix(vec3(.04*sp),alb,m),dif=alb*(1.-m);float nl=max(dot(n,sun),0.),sh=shade(nl),nv=max(dot(n,v),0.);
vec3 c=lamp(n,v,sun,vec3(3.5,3.35,3.1)*sh,dif,f0,r*r)+lamp(n,v,normalize(vec3(.85,.3,.5)),vec3(.75,.85,1.05),dif,f0,r*r)+lamp(n,v,normalize(vec3(.35,.55,-.95)),vec3(1.5,1.6,1.9),dif,f0,r*r);
vec3 F=f0+(max(vec3(1.-r),f0)-f0)*pow(1.-nv,5.);c+=dif*(1.-F)*room(n,1.)*.62+F*room(reflect(-v,n),r)*mix(1.,.55,r);c+=min(em,vec3(1.5));
c*=.92;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);O=vec4(warm(toS(clamp(c,0.,1.))),soft>.5?b.a:1.);}`;
  const FLOOR_V = `#version 300 es
precision highp float;layout(location=0) in vec2 q;uniform mat4 VP,L;uniform vec4 f;out vec3 W;out vec4 S;out vec2 Q;void main(){Q=q;W=vec3(f.x+q.x*f.w,f.y,f.z+q.y*f.w);S=L*vec4(W,1.);gl_Position=VP*vec4(W,1.);}`;
  const FLOOR_F = `#version 300 es
precision highp float;precision highp sampler2DShadow;in vec3 W;in vec4 S;in vec2 Q;out vec4 O;uniform sampler2DShadow dark;uniform float cell;uniform vec3 line;void main(){vec3 s=S.xyz/S.w*.5+.5;float r=0.;for(int x=-3;x<=3;x++)for(int y=-3;y<=3;y++)r+=texture(dark,vec3(s.xy+vec2(x,y)*2.2/${SH}.,s.z-.002));r/=49.;if(s.x<0.||s.y<0.||s.x>1.||s.y>1.)r=1.;
float d=1.-smoothstep(.35,1.,length(Q));vec2 g=abs(fract(W.xz/cell-.5)-.5)/fwidth(W.xz/cell);float l=1.-min(min(g.x,g.y),1.);O=vec4(mix(vec3(.02,.03,.05),line,l*.8*r),d*max((1.-r)*.62,l*.22));}`;
  const BACK_F = `#version 300 es
precision highp float;in vec2 Q;out vec4 O;uniform vec3 mid,edge;void main(){float d=length(Q*vec2(.8,1.)-vec2(0.,.15));vec3 c=mix(mid,edge,smoothstep(0.,1.25,d));c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5)/255.;O=vec4(c,1.);}`;
  const BACK_V = `#version 300 es
layout(location=0) in vec2 q;out vec2 Q;void main(){Q=q;gl_Position=vec4(q,0.,1.);}`;
  const DARK_F = `#version 300 es
precision highp float;in vec2 T;in vec4 C;uniform sampler2D base;uniform vec4 has,tint,uvt;uniform float cut;void main(){if(cut>0.&&(has.x>.5?texture(base,T*uvt.zw+uvt.xy).a:1.)*tint.a*C.a<cut)discard;}`;
  const make = (v, f) => { const p = G.createProgram(); for (const [t, s] of [[G.VERTEX_SHADER, v], [G.FRAGMENT_SHADER, f]]) { const h = G.createShader(t); G.shaderSource(h, s); G.compileShader(h); if (!G.getShaderParameter(h, G.COMPILE_STATUS)) console.error(G.getShaderInfoLog(h)); G.attachShader(p, h); } G.linkProgram(p); const u = {}; for (let i = 0; i < G.getProgramParameter(p, G.ACTIVE_UNIFORMS); i++) { const n = G.getActiveUniform(p, i).name; u[n] = G.getUniformLocation(p, n); }
    G.useProgram(p); ['base', 'orm', 'bump', 'shine', 'dark', 'bones', 'shapes', 'tones'].forEach((n, i) => u[n] && G.uniform1i(u[n], i)); return {p, u}; };
  P3 = {lit: make(VS, FS), dark: make(VS, DARK_F), floor: make(FLOOR_V, FLOOR_F), back: make(BACK_V, BACK_F)};
  quad3 = G.createVertexArray(); G.bindVertexArray(quad3); G.bindBuffer(G.ARRAY_BUFFER, G.createBuffer()); G.bufferData(G.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), G.STATIC_DRAW); G.enableVertexAttribArray(0); G.vertexAttribPointer(0, 2, G.FLOAT, false, 0, 0); G.bindVertexArray(null);
  blank = G.createTexture(); G.bindTexture(G.TEXTURE_2D, blank); G.texImage2D(G.TEXTURE_2D, 0, G.RGBA, 1, 1, 0, G.RGBA, G.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  shadowTex = G.createTexture(); G.bindTexture(G.TEXTURE_2D, shadowTex); G.texStorage2D(G.TEXTURE_2D, 1, G.DEPTH_COMPONENT24, SH, SH);
  for (const [k, v] of [[G.TEXTURE_MIN_FILTER, G.LINEAR], [G.TEXTURE_MAG_FILTER, G.LINEAR], [G.TEXTURE_COMPARE_MODE, G.COMPARE_REF_TO_TEXTURE], [G.TEXTURE_WRAP_S, G.CLAMP_TO_EDGE], [G.TEXTURE_WRAP_T, G.CLAMP_TO_EDGE]]) G.texParameteri(G.TEXTURE_2D, k, v);
  shadowFb = G.createFramebuffer(); G.bindFramebuffer(G.FRAMEBUFFER, shadowFb); G.framebufferTexture2D(G.FRAMEBUFFER, G.DEPTH_ATTACHMENT, G.TEXTURE_2D, shadowTex, 0); G.bindFramebuffer(G.FRAMEBUFFER, null);
}
const SUN = norm3([-.5, .9, .62]);

// ---------------------------------------------------------------- loading
const buf3 = (d, t = G.ARRAY_BUFFER) => { const b = G.createBuffer(); G.bindVertexArray(null); G.bindBuffer(t, b); G.bufferData(t, d, G.STATIC_DRAW); return b; };
async function tex3(blob, o = {}) {
  let im = await createImageBitmap(blob, {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}); const k = Math.min(1, (o.most || 2048) / Math.max(im.width, im.height));
  if (k < 1) { const b = await createImageBitmap(im, {resizeWidth: Math.max(1, im.width * k | 0), resizeHeight: Math.max(1, im.height * k | 0), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none'}); im.close(); im = b; }
  const t = G.createTexture(); G.activeTexture(G.TEXTURE0); G.bindTexture(G.TEXTURE_2D, t); G.texImage2D(G.TEXTURE_2D, 0, G.RGBA, G.RGBA, G.UNSIGNED_BYTE, im); im.close();
  if (!o.near) { G.generateMipmap(G.TEXTURE_2D); const a = G.getExtension('EXT_texture_filter_anisotropic'); if (a) G.texParameterf(G.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  G.texParameteri(G.TEXTURE_2D, G.TEXTURE_MIN_FILTER, o.near ? G.NEAREST : G.LINEAR_MIPMAP_LINEAR); G.texParameteri(G.TEXTURE_2D, G.TEXTURE_MAG_FILTER, o.near ? G.NEAREST : G.LINEAR);
  const [a, b] = o.wrap || [G.CLAMP_TO_EDGE, G.CLAMP_TO_EDGE]; G.texParameteri(G.TEXTURE_2D, G.TEXTURE_WRAP_S, a); G.texParameteri(G.TEXTURE_2D, G.TEXTURE_WRAP_T, b); return t;
}
const open3 = ab => { const n = new DataView(ab).getUint32(0, true); return [JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n))), 4 + n]; };
const BYTES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4};
const num = (ab, base, a) => { const dv = new DataView(ab, base + a.at), f = {5126: o => dv.getFloat32(o, true), 5123: o => dv.getUint16(o, true) / (a.norm ? 65535 : 1), 5121: o => dv.getUint8(o) / (a.norm ? 255 : 1), 5122: o => a.norm ? Math.max(-1, dv.getInt16(o, true) / 32767) : dv.getInt16(o, true), 5120: o => a.norm ? Math.max(-1, dv.getInt8(o) / 127) : dv.getInt8(o), 5125: o => dv.getUint32(o, true)}[a.type]; return (i, k) => f(i * a.step + k * BYTES[a.type]); };
const flat = (ab, base, a) => { const g = num(ab, base, a), o = new Float32Array(a.count * a.n); for (let i = 0; i < a.count; i++) for (let k = 0; k < a.n; k++) o[i * a.n + k] = g(i, k); return o; };
const attr = (l, a, b) => { if (!a) return; G.bindBuffer(G.ARRAY_BUFFER, b); G.enableVertexAttribArray(l); G.vertexAttribPointer(l, a.n, a.type, !!a.norm, a.step, a.off || 0); };

async function readGlb(ab, x) {
  const [h, base] = open3(ab), made = {}, m = {...h, glb: true, tex: [], bufs: []};
  const at = a => a && (made[a.at] ||= (m.bufs.push(buf3(new Uint8Array(ab, base + a.at, a.step * (a.count - 1) + BYTES[a.type] * a.n))), m.bufs.at(-1)));
  const tx = {}, load = async s => { if (!s) return null; const i = h.imgs[s.i], k = s.i + '/' + s.wrap + s.near; return tx[k] ||= tex3(new Blob([new Uint8Array(ab, base + i.at, i.size)], {type: i.mime}), s).then(t => (m.tex.push(t), t), () => null); };
  await Promise.all(h.mats.map(async t => { [t.tBase, t.tOrm, t.tBump, t.tShine] = await Promise.all([t.base, t.orm, t.bump, t.shine].map(load)); }));
  m.nodes.forEach((n, i) => n.i = i); m.world = []; m.skins.forEach(s => s.inv = s.ibm ? flat(ab, base, s.ibm) : null);
  for (const p of m.parts) {
    p.m = h.mats[p.mat]; p.vao = G.createVertexArray(); const idx = p.idx && buf3(new Uint8Array(ab, base + p.idx.at, p.count * BYTES[p.idx.type]), G.ELEMENT_ARRAY_BUFFER), bs = [p.pos, p.nrm, p.uv, p.col, p.jnt, p.wgt].map(at); if (idx) m.bufs.push(idx);
    G.bindVertexArray(p.vao); [p.pos, p.nrm, p.uv, p.col, p.jnt, p.wgt].forEach((a, l) => attr(l, a, bs[l])); if (idx) G.bindBuffer(G.ELEMENT_ARRAY_BUFFER, idx); G.bindVertexArray(null); p.type = p.idx?.type; p.hasIdx = !!p.idx;
    p.idxAt = p.idx && [base + p.idx.at]; p.near = [];
  }
  for (const c of m.clips) { c.len = 0; for (const k of c.ch) { k.T = flat(ab, base, k.t); k.V = flat(ab, base, k.v); c.len = Math.max(c.len, k.T.at(-1) || 0); } c.hold = holdAt(c); }
  pose(m, null, 0);
  // The model's size, measured in its resting pose.
  const pts = []; for (const p of m.parts) { const g = num(ab, base, p.pos), j = p.jnt && num(ab, base, p.jnt), w = p.wgt && num(ab, base, p.wgt), hop = Math.max(1, p.pos.count >> 9);
    for (let i = 0; i < p.pos.count; i += hop) { const v = [g(i, 0), g(i, 1), g(i, 2)]; if (p.skin == null) { pts.push(put3(m.world[p.node], v)); continue; } let k = 0; for (let q = 1; q < 4; q++) if (w(i, q) > w(i, k)) k = q; pts.push(put3(m.skins[p.skin].mats.slice(j(i, k) * 16, j(i, k) * 16 + 16), v)); } }
  m.base = base; m.raw = x.full ? ab : null; return Object.assign(m, bounds(pts));
}
function bounds(list) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of list) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return {lo, hi, mid: lo.map((v, i) => (v + hi[i]) / 2), size: Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2 || 1};
}

// ---- skeleton and animation
function sample(k, t, slerp) {
  const T = k.T, n = k.V.length / T.length / (k.how == 'CUBICSPLINE' ? 3 : 1), at = i => { const o = (k.how == 'CUBICSPLINE' ? i * 3 + 1 : i) * n; return k.V.subarray(o, o + n); };
  let i = 0; while (i < T.length - 1 && T[i + 1] <= t) i++; if (i >= T.length - 1 || t <= T[0] || k.how == 'STEP') return Array.from(at(i));
  const d = T[i + 1] - T[i], u = (t - T[i]) / d, a = at(i), b = at(i + 1); let o;
  if (k.how == 'CUBICSPLINE') { const m0 = k.V.subarray((i * 3 + 2) * n, (i * 3 + 3) * n), m1 = k.V.subarray((i + 1) * 3 * n, ((i + 1) * 3 + 1) * n), u2 = u * u, u3 = u2 * u; o = Array.from(a, (v, q) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * d * m0[q] + (3 * u2 - 2 * u3) * b[q] + (u3 - u2) * d * m1[q]); }
  else { const s = slerp && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1; o = Array.from(a, (v, q) => v + (b[q] * s - v) * u); }
  if (slerp) { const l = Math.hypot(...o) || 1; o = o.map(v => v / l); } return o;
}
// A saved expression eases in, stays, and eases back out. Picked in the viewer it should go in and stay: this finds the middle of its
// steady part. Clips that keep moving (talking, blinking, looking around, walking) have none and loop.
function holdAt(c) {
  if (!c.len || !c.ch.length || c.ch.some(k => k.path != 'weights')) return 0;
  const N = 60, at = i => c.ch.flatMap(k => sample(k, c.len * i / N)), far = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0), P = Array.from({length: N + 1}, (_, i) => at(i)), size = P.map(p => far(p, P[0])), most = Math.max(...size);
  if (!most || size[N] > most * .1) return 0; const top = P[size.indexOf(most)], near = P.map((p, i) => i).filter(i => far(P[i], top) < most * .05); return near.length > N * .45 ? c.len * (near[0] + near.at(-1)) / 2 / N : 0;
}
function pose(m, clip, t) {
  const now = {}, w = {}; if (clip) for (const k of clip.ch) { const v = sample(k, t, k.path == 'rotation'); if (k.path == 'weights') w[k.node] = v; else (now[k.node] ||= {})[k.path[0]] = v; }
  const done = m.world = []; const get = i => done[i] ||= (n => { const l = n.m && !now[i] ? n.m : trs(now[i]?.t || n.t || [0, 0, 0], now[i]?.r || n.r || [0, 0, 0, 1], now[i]?.s || n.s || [1, 1, 1]); return n.up < 0 ? l : mul(get(n.up), l); })(m.nodes[i]);
  m.nodes.forEach((_, i) => get(i));
  for (const s of m.skins) {
    const rows = Math.ceil(s.joints.length / 256), d = s.mats ||= new Float32Array(rows * 256 * 16);
    s.joints.forEach((j, i) => d.set(s.inv ? mul(done[j], s.inv.subarray(i * 16, i * 16 + 16)) : done[j], i * 16));
    if (!s.tex) { s.tex = G.createTexture(); m.tex.push(s.tex); G.activeTexture(G.TEXTURE5); G.bindTexture(G.TEXTURE_2D, s.tex); G.texParameteri(G.TEXTURE_2D, G.TEXTURE_MIN_FILTER, G.NEAREST); G.texParameteri(G.TEXTURE_2D, G.TEXTURE_MAG_FILTER, G.NEAREST); }
    G.activeTexture(G.TEXTURE5); G.bindTexture(G.TEXTURE_2D, s.tex); G.texImage2D(G.TEXTURE_2D, 0, G.RGBA32F, 1024, rows, 0, G.RGBA, G.FLOAT, d);
  }
  for (const p of m.parts) p.w = p.faces ? w[p.node] || p.rest : null;
}
// One face shape as two picture layers, a pixel a point: how far it moves and how its normal turns (3 x 9 bits, kept a plain number), and how its colour changes.
const quick = (ab, base, a) => {      // the same as num(), read straight from memory where the layout allows
  const b = BYTES[a.type]; if ((base + a.at) % b || a.step % b) return num(ab, base, a); const A = {5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}[a.type], v = new A(ab, base + a.at, (a.step * (a.count - 1)) / b + a.n), t = a.step / b, k = a.norm ? 1 / {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a.type] : 1; return (i, j) => v[i * t + j] * k;
};
function packShape(ab, base, s, F, U, B) {
  const p = quick(ab, base, s.pos), q = s.nrm && quick(ab, base, s.nrm), c = s.col && quick(ab, base, s.col), k9 = v => Math.max(0, Math.min(511, Math.round(v * 127.5) + 256)); B.fill(0);
  for (let i = 0; i < s.pos.count; i++) { const j = i * 4; F[j] = p(i, 0); F[j + 1] = p(i, 1); F[j + 2] = p(i, 2); U[j + 3] = 0x20000000 | (q ? k9(q(i, 0)) << 18 | k9(q(i, 1)) << 9 | k9(q(i, 2)) : 67240192); if (c) for (let k = 0; k < s.col.n; k++) B[j + k] = Math.max(-127, Math.min(127, Math.round(c(i, k) * 127))); }
}
function stackShapes(ab, base, list) {
  const h = Math.ceil(list[0].pos.count / 1024), U = new Uint32Array(1024 * h * 4), F = new Float32Array(U.buffer), B = new Int8Array(1024 * h * 4), t = [6, 7].map(u => { const t = G.createTexture(); G.activeTexture(G.TEXTURE0 + u); G.bindTexture(G.TEXTURE_2D_ARRAY, t); G.texStorage3D(G.TEXTURE_2D_ARRAY, 1, u == 6 ? G.RGBA32F : G.RGBA8_SNORM, 1024, h, list.length); G.texParameteri(G.TEXTURE_2D_ARRAY, G.TEXTURE_MIN_FILTER, G.NEAREST); G.texParameteri(G.TEXTURE_2D_ARRAY, G.TEXTURE_MAG_FILTER, G.NEAREST); return t; });
  list.forEach((s, i) => { packShape(ab, base, s, F, U, B); G.activeTexture(G.TEXTURE6); G.texSubImage3D(G.TEXTURE_2D_ARRAY, 0, 0, 0, i, 1024, h, 1, G.RGBA, G.FLOAT, F); G.activeTexture(G.TEXTURE7); G.texSubImage3D(G.TEXTURE_2D_ARRAY, 0, 0, 0, i, 1024, h, 1, G.RGBA, G.BYTE, B); }); return t;
}
const dropShapes = m => { (m.stacks || []).forEach(t => t.forEach(x => G.deleteTexture(x))); m.stacks = []; m.parts?.forEach(p => p.shape = null); m.clips?.forEach(c => c.faces = false); };
// The face shapes an animation uses are fetched when it is picked (the previous one's are let go); up to 12 blend at a time.
async function needFaces(m, id, v, clip) {
  if (clip.faces || clip.again > Date.now()) return; clip.faces = true; const want = new Set; for (const k of clip.ch) if (k.path == 'weights') { const n = k.V.length / k.T.length; k.V.forEach((x, i) => Math.abs(x) > .01 && want.add(Math.round(i % n))); }
  const miss = [...want]; dropShapes(m); clip.faces = true; if (!miss.length) { clip.wait = false; return; } clip.wait = true; m.on = clip;
  try { const r = await fetch(`/api/art/${id}?faces=${miss.slice(0, 64)}&v=${v}`), ab = await r.arrayBuffer(); if (!m.ready || m.on != clip) { clip.wait = false; return; } if (!r.ok) throw 0; const [h, base] = open3(ab), made = {}, by = {}; if (h.stamp != m.stamp) throw 0;      // saved again since: the new model is on its way
    for (const s of h.shapes) (by[s.part] ||= []).push(s);
    for (const k in by) { const id = by[k].map(s => s.pos.at).join(); if (!made[id]) m.stacks.push(made[id] = stackShapes(ab, base, by[k])); m.parts[k].shape = {t: made[id], at: Object.fromEntries(by[k].map((s, i) => [s.target, i]))}; } } catch { clip.faces = false; clip.again = Date.now() + 1500; }
  clip.wait = false; m.still = false;
}

// ---- Bedrock models: cubes and poly meshes on a skeleton
const about = (piv, r, sign) => {
  const [x, y, z] = r.map((d, i) => d * Math.PI / 180 * sign[i]), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  const X = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1], Y = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1], Z = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const m = [...I4], n = [...I4]; for (let i = 0; i < 3; i++) { m[12 + i] = piv[i]; n[12 + i] = -piv[i]; }
  return mul(mul(m, mul(Z, mul(Y, X))), n);
};
async function readGeo(j, skin) {
  const g = j['minecraft:geometry'][0], d = g.description, W = d.texture_width || 64, H = d.texture_height || 64, by = {}, out = [], pts = [];
  for (const b of g.bones || []) by[b.name] = b;
  const flip = p => [-p[0], p[1], p[2]];                      // Bedrock's x runs the other way
  const mat = b => b._m ||= mul(b.parent && by[b.parent] ? mat(by[b.parent]) : I4, b.rotation ? about(flip(b.pivot || [0, 0, 0]), b.rotation, [-1, -1, 1]) : I4);
  const TURN = p => [-p[0], p[1], -p[2]];                     // it faces north: turn it to the camera
  const tri = (m, q) => { const w = q.map(v => TURN(put3(m, v.p))), n = norm3(cross3(w[1].map((v, i) => v - w[0][i]), w[2].map((v, i) => v - w[0][i]))); w.forEach((v, i) => { pts.push(v); out.push(...v, ...(q[i].n ? norm3(TURN(put3([...m.slice(0, 12), 0, 0, 0, 1], q[i].n))) : n), q[i].u, q[i].v); }); };
  for (const b of g.bones || []) {
    const M = mat(b);
    for (const c of b.cubes || []) {
      const e = c.inflate ?? b.inflate ?? 0, [x, y, z] = c.origin, [w, h, l] = c.size, m = c.rotation ? mul(M, about(flip(c.pivot || [0, 0, 0]), c.rotation, [-1, -1, 1])) : M;
      const x0 = -(x + w) - e, x1 = -x + e, y0 = y - e, y1 = y + h + e, z0 = z - e, z1 = z + l + e, fw = Math.floor(w), fh = Math.floor(h), fl = Math.floor(l);
      let f = c.uv;
      if (Array.isArray(f)) { const [u, v] = f; f = {north: [u + fl, v + fl, fw, fh], east: [u, v + fl, fl, fh], south: [u + 2 * fl + fw, v + fl, fw, fh], west: [u + fl + fw, v + fl, fl, fh], up: [u + fl, v, fw, fl], down: [u + fl + fw, v + fl, fw, -fl]};
        if (c.mirror ?? b.mirror) { [f.east, f.west] = [f.west, f.east]; for (const k in f) f[k] = [f[k][0] + f[k][2], f[k][1], -f[k][2], f[k][3]]; } }
      else f = Object.fromEntries(Object.entries(f || {}).map(([k, a]) => [k, [...a.uv, ...(a.uv_size || [0, 0])]]));
      const Q = {north: [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], south: [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], east: [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], west: [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], up: [[x1, y1, z1], [x0, y1, z1], [x0, y1, z0], [x1, y1, z0]], down: [[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1]]};
      const nr = {north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0]};
      for (const k in f) if (Q[k]) { const [u, v, a, t] = f[k], c4 = [[u, v], [u + a, v], [u + a, v + t], [u, v + t]].map(([u, v], i) => ({p: Q[k][i], n: nr[k], u: u / W, v: v / H})); tri(m, [c4[0], c4[1], c4[2]]); tri(m, [c4[0], c4[2], c4[3]]); }
    }
    const pm = b.poly_mesh; if (!pm || !Array.isArray(pm.polys)) continue; const [uw, uh] = pm.normalized_uvs ? [1, 1] : [W, H];
    const vert = v => ({p: flip(pm.positions[v[0]]), n: pm.normals?.[v[1]] && flip(pm.normals[v[1]]), u: pm.uvs[v[2]][0] / uw, v: 1 - pm.uvs[v[2]][1] / uh});
    for (const q of pm.polys) for (let i = 1; i < q.length - 1; i++) tri(M, [vert(q[0]), vert(q[i]), vert(q[i + 1])]);
  }
  if (!pts.length) throw Error('This model has no shapes in it');
  const b = buf3(new Float32Array(out)), vao = G.createVertexArray(), t = skin ? await tex3(skin, {near: true, most: 8192}) : null; G.bindVertexArray(vao); G.bindBuffer(G.ARRAY_BUFFER, b); [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([l, n, o]) => { G.enableVertexAttribArray(l); G.vertexAttribPointer(l, n, G.FLOAT, false, 32, o); }); G.bindVertexArray(null);
  const M = {tint: [1, 1, 1, 1], metal: 0, rough: .85, spec: .5, alpha: 'MASK', cut: .1, two: true, glow: [0, 0, 0], power: 1, tBase: t, base: t && {uv: [0, 0, 1, 1]}};
  return {parts: [{m: M, vao, count: pts.length, node: 0, nrm: 1, uv: 1}], world: [I4], nodes: [{up: -1, m: I4}], skins: [], clips: [], bufs: [b], tex: t ? [t] : [], tris: pts.length / 3, whole: pts.length / 3, verts: pts.length, ...bounds(pts), bones: (g.bones || []).length};
}

const artUrl = x => `/api/art/${x.id}?v=${x.v}`;
async function loadModel(x, full) {
  const key = x.id + (full ? FULL : ''), m = models[key] ||= {key}, v = x.v + '/' + (x.skin?.v || ''); m.want = [x, full]; if (m.v == v || m.busy || !G) return m;
  m.busy = true; m.used = Date.now();
  try {
    const r = await fetch(artUrl(x) + (full && !x.geo ? '&full' : '')); if (!r.ok) throw Error((await r.json()).error);
    const n = x.geo ? await readGeo(await r.json(), x.skin && await (await fetch(artUrl(x.skin))).blob()) : await readGlb(await r.arrayBuffer(), {full});
    const again = m.ready, keep = again && m.clips?.[view.clip]?.name; free3(m); Object.assign(m, {still: false}, n, {ready: true, error: '', id: x.id, ver: x.v}); if (full && again) { view.clip = keep ? m.clips.findIndex(c => c.name == keep) : -1; m.fresh = performance.now(); } else if (full && view.keep && x.id == $('ws').querySelector('canvas')?.dataset.m?.slice(0, -1)) view.clip = n.clips.findIndex(c => c.name == view.keep);
    m.v = v; m.tries = 0;
  } catch (e) { m.error = String(e.message || e); m.tries = (m.tries || 0) + 1; if (m.tries > 6) m.v = v; else setTimeout(() => m.want && loadModel(...m.want), 400 * m.tries); }      // caught in the middle of a save: look again
  m.busy = false; if (m.want[0].v != x.v) loadModel(...m.want);
  const old = f => Object.keys(models).filter(k => models[k].ready && k.endsWith(FULL) == f).sort((a, b) => models[b].used - models[a].used).slice(f ? 2 : 6); for (const k of [...old(true), ...old(false)]) { free3(models[k]); delete models[k]; }
  if (full && m.ready && !x.geo && !x.plain && m.diffFor != x.v) findChanges(m, x);
  if (full) { bar3(); if (watching && watching != 'new') drawWatch(); } return m;
}
function free3(m) { if (!m.parts) return; dropShapes(m); m.bufs.forEach(b => G.deleteBuffer(b)); m.tex.forEach(t => G.deleteTexture(t)); m.parts.forEach(p => { G.deleteVertexArray(p.vao); if (p.wire) G.deleteBuffer(p.wire); if (p.wvao) G.deleteVertexArray(p.wvao); }); m.parts = m.raw = null; m.ready = false; }

// ---------------------------------------------------------------- drawing
function drawPart(m, p, o, wire) {
  const u = o.u, t = p.m; G.uniformMatrix4fv(u.M, false, p.skin == null ? m.world[p.node] : I4); G.uniform1f(u.skin, p.skin == null ? 0 : 1); if (p.skin != null) { G.activeTexture(G.TEXTURE5); G.bindTexture(G.TEXTURE_2D, m.skins[p.skin].tex); }
  G.bindVertexArray(p.vao);
  if (!p.col) G.vertexAttrib4f(3, 1, 1, 1, 1); const top = p.w && p.shape ? p.w.map((v, i) => [v, i]).filter(([v, i]) => Math.abs(v) > .001 && i in p.shape.at).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).slice(0, 12) : [];
  G.uniform1i(u.faces, top.length); if (top.length) { G.uniform2fv(u['face[0]'], top.flatMap(([v, i]) => [p.shape.at[i], v])); p.shape.t.forEach((t, i) => { G.activeTexture(G.TEXTURE6 + i); G.bindTexture(G.TEXTURE_2D_ARRAY, t); }); }
  G.uniform4f(u.has, t.tBase ? 1 : 0, t.tOrm ? 1 : 0, t.tBump && p.uv ? 1 : 0, t.tShine ? 1 : 0); G.uniform4f(u.tint, ...t.tint); G.uniform4f(u.uvt, ...(t.base?.uv || [0, 0, 1, 1])); G.uniform1f(u.cut, t.alpha == 'MASK' ? t.cut : 0);
  [t.tBase, t.tOrm, t.tBump, t.tShine].forEach((x, i) => { G.activeTexture(G.TEXTURE0 + i); G.bindTexture(G.TEXTURE_2D, x || blank); });
  if (u.metal) { G.uniform1f(u.metal, t.metal); G.uniform1f(u.rough, t.rough); G.uniform1f(u.spec, t.spec ?? 1); G.uniform1f(u.scale, t.bump?.scale ?? 1); G.uniform3f(u.glow, ...t.glow.map(v => v * t.power)); G.uniform1f(u.hasN, p.nrm ? 1 : 0); G.uniform1f(u.soft, t.alpha == 'BLEND' ? 1 : 0); G.uniform1f(u.srgb, 1); G.uniform1f(u.twoSide, t.two ? 1 : 0); }
  if (wire) { wireOf(m, p); G.drawElements(G.LINES, p.wn, G.UNSIGNED_INT, 0); if (p.hasIdx) G.bindBuffer(G.ELEMENT_ARRAY_BUFFER, p.own); else G.bindBuffer(G.ELEMENT_ARRAY_BUFFER, null); return; }
  if (p.hasIdx) G.drawElements(G.TRIANGLES, p.count, p.type, 0); else G.drawArrays(G.TRIANGLES, 0, p.count);
}
function wireOf(m, p) {      // triangle edges as lines, made the first time they are needed
  if (!p.wire) {
    p.own = G.getParameter(G.ELEMENT_ARRAY_BUFFER_BINDING); const A = {5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array}[p.type], I = p.hasIdx && m.raw ? new A(m.raw.slice(p.idxAt[0], p.idxAt[0] + p.count * BYTES[p.type])) : null, n = p.count - p.count % 3, o = new Uint32Array(n * 2);
    for (let i = 0, k = 0; i < n; i += 3) { const a = I ? I[i] : i, b = I ? I[i + 1] : i + 1, c = I ? I[i + 2] : i + 2; o[k++] = a; o[k++] = b; o[k++] = b; o[k++] = c; o[k++] = c; o[k++] = a; }
    p.wire = G.createBuffer(); G.bindBuffer(G.ELEMENT_ARRAY_BUFFER, p.wire); G.bufferData(G.ELEMENT_ARRAY_BUFFER, o, G.STATIC_DRAW); p.wn = o.length;
  } else G.bindBuffer(G.ELEMENT_ARRAY_BUFFER, p.wire);
}
function render3(m, w, h, c) {      // c = camera: yaw, pitch, zoom, pan, look, floor
  const R = m.size, tgt = [...m.mid], L = lookAt(m.mid.map((v, i) => v + SUN[i] * R * 3), m.mid), k = 1 / (R * 1.15), LP = mul([k, 0, 0, 0, 0, k, 0, 0, 0, 0, -1 / (R * 3), 0, 0, 0, -1, 1], L);
  if (cv3.width < w || cv3.height < h) { cv3.width = Math.max(cv3.width, w); cv3.height = Math.max(cv3.height, h); }
  G.enable(G.DEPTH_TEST); G.depthMask(true); G.disable(G.BLEND); G.depthFunc(G.LEQUAL);
  const draw = m.parts.filter(p => p.m.alpha != 'BLEND'), soft = m.parts.filter(p => p.m.alpha == 'BLEND');
  // the sun's view, for the shadows
  G.activeTexture(G.TEXTURE4); G.bindTexture(G.TEXTURE_2D, null); G.bindFramebuffer(G.FRAMEBUFFER, shadowFb); G.viewport(0, 0, SH, SH); G.clear(G.DEPTH_BUFFER_BIT); G.useProgram(P3.dark.p); G.uniformMatrix4fv(P3.dark.u.VP, false, LP); G.uniformMatrix4fv(P3.dark.u.L, false, LP); G.colorMask(false, false, false, false);
  G.disable(G.CULL_FACE); if (c.look == 'LIT' || c.look == 'CLAY') for (const p of draw) drawPart(m, p, P3.dark); G.colorMask(true, true, true, true); G.bindFramebuffer(G.FRAMEBUFFER, null); G.activeTexture(G.TEXTURE4); G.bindTexture(G.TEXTURE_2D, shadowTex);
  // the camera
  const fov = 30 * Math.PI / 180, fit = Math.min(1, w / h), dist = R / Math.sin(fov / 2) / fit * .92 / c.zoom, cy = Math.cos(c.pitch), dir = [Math.sin(c.yaw) * cy, Math.sin(c.pitch), Math.cos(c.yaw) * cy], side = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)], upv = cross3(dir, side);
  for (let i = 0; i < 3; i++) tgt[i] += (side[i] * c.pan[0] + upv[i] * c.pan[1]) * R; const eye = tgt.map((v, i) => v + dir[i] * dist), n = Math.max(dist - R * 2.2, dist * .02, R * .004), f = dist + R * 6, q = 1 / Math.tan(fov / 2);
  const VP = mul([q * h / w, 0, 0, 0, 0, q, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0], lookAt(eye, tgt));
  G.viewport(0, cv3.height - h, w, h); G.enable(G.SCISSOR_TEST); G.scissor(0, cv3.height - h, w, h); G.clear(G.COLOR_BUFFER_BIT | G.DEPTH_BUFFER_BIT); G.bindVertexArray(quad3); G.depthMask(false); G.disable(G.DEPTH_TEST); G.useProgram(P3.back.p); G.uniform3f(P3.back.u.mid, ...(c.back?.mid || [.2, .245, .32])); G.uniform3f(P3.back.u.edge, ...(c.back?.edge || [.065, .08, .115])); G.drawArrays(G.TRIANGLE_STRIP, 0, 4); G.enable(G.DEPTH_TEST); G.depthMask(true);
  const o = P3.lit, u = o.u; G.useProgram(o.p); G.uniformMatrix4fv(u.VP, false, VP); G.uniformMatrix4fv(u.L, false, LP); G.uniform3f(u.eye, ...eye); G.uniform3f(u.sun, ...SUN); G.uniform1f(u.heat, c.heat || 0); G.vertexAttrib4f(6, 0, 0, 0, 0);
  const set = l => G.uniform4f(u.look, 0, l == 'TEXTURE' ? 1 : 0, l == 'CLAY' || l == 'WIRE' ? 1 : 0, l == 'LINES' ? 1 : 0); set(c.look);
  const wire = c.look == 'WIRE'; if (wire) { G.enable(G.POLYGON_OFFSET_FILL); G.polygonOffset(1, 1); }
  for (const p of draw) { p.m.two || !p.nrm ? G.disable(G.CULL_FACE) : G.enable(G.CULL_FACE); drawPart(m, p, o); } G.disable(G.CULL_FACE); G.disable(G.POLYGON_OFFSET_FILL);
  G.enable(G.BLEND); G.blendFunc(G.SRC_ALPHA, G.ONE_MINUS_SRC_ALPHA); G.depthMask(false); if (wire) { set('LINES'); for (const p of draw) drawPart(m, p, o, true); }
  if (c.floor && c.pitch > -.02) { const s = P3.floor.u; G.useProgram(P3.floor.p); G.uniform3f(s.line, ...(c.back?.line || [.5, .6, .75])); G.bindVertexArray(quad3); G.uniformMatrix4fv(s.VP, false, VP); G.uniformMatrix4fv(s.L, false, LP); G.uniform4f(s.f, m.mid[0], m.lo[1] - R * .002, m.mid[2], R * 2.4); G.uniform1f(s.cell, 10 ** Math.floor(Math.log10(R)) * (R / 10 ** Math.floor(Math.log10(R)) > 4 ? 1 : .5)); G.drawArrays(G.TRIANGLE_STRIP, 0, 4); G.useProgram(o.p); }
  if (!wire) for (const p of soft) drawPart(m, p, o); G.depthMask(true); G.disable(G.BLEND); G.disable(G.SCISSOR_TEST); G.bindVertexArray(null);
}

// ---------------------------------------------------------------- what one Bidoof can show: its model, its texture, then the last picture it looked at
// The big view stands on the chat's own background colour, light or dark, so it has no edge.
let back3is = null; matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => back3is = null);
function back3() { if (back3is) return back3is; const s = getComputedStyle($('w')), hex = n => { const v = s.getPropertyValue(n).trim(); return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16) / 255); }, edge = hex('--pane'); return back3is = {edge, mid: edge.map(v => Math.min(1, v + .035)), line: hex('--grid'), css: s.getPropertyValue('--pane').trim(), dim: s.getPropertyValue('--dim').trim()}; }
const works = a => [...(a.art || []).map(x => ({...x, url: artUrl(x), when: ago(Math.max(0, Date.now() / 1000 - x.at))})), ...(a.pic ? [{kind: 'seen', name: 'What it last looked at', v: a.pic.v, url: shot(a), when: ago(secs(a.pic.at))}] : [])];
function show(e, a, x, big) {
  const k = a.id + x.kind + (x.kind == 'model' ? x.id : x.v + (x.id || '')); e.dataset.v = x.v;
  if (x.kind == 'model') {
    loadModel(x, big); if (e.dataset.k == k) return; e.dataset.k = k; const c = document.createElement('canvas'); c.dataset.m = x.id + (big ? FULL : ''); c.dataset.big = big ? 1 : ''; e.replaceChildren(c); if (big) { const before = e.querySelector('canvas')?.dataset.m; if (before) c.dataset.old = before; const same = before && e.dataset.who == watching; e.dataset.who = watching; view.keep = same ? models[before]?.clips?.[view.clip]?.name : null; if (!same) { reset3(); view.clip = -1; delete c.dataset.old; } view.was = false; e.replaceChildren(c); hold3(c); bar3(); models[x.id + FULL]?.diff && look3d(models[x.id + FULL]); } return;
  }
  if (e.dataset.k == k) return; e.dataset.k = k;
  if (x.kind == 'video') {
    const v = document.createElement('video'), old = big && e.dataset.vid == x.id && e.querySelector('video'), at = old ? old.currentTime : 0, was = old && !old.paused; e.dataset.vid = x.id; v.preload = big ? 'auto' : 'metadata'; v.playsInline = true; v.muted = !big; v.controls = big; v.loop = true; v.src = x.url + (big ? '' : '#t=0.5');
    v.onerror = () => { if (e.dataset.k == k) e.replaceChildren(big ? el('span', '', 'This video can’t play here yet. If it is still being made, it opens by itself when it is done.') : el('span', '', 'Video')); };
    if (big) { v.onloadedmetadata = () => { if (at && at < v.duration) v.currentTime = at; if (was) v.play().catch(() => {}); }; v.onplay = () => ac?.suspend(); v.onpause = () => { if (!document.hidden) ac?.resume(); }; } e.replaceChildren(v); return;
  }
  const m = new Image; m.alt = ''; m.className = x.kind; m.onload = () => { if (e.dataset.k == k) { if (m.naturalWidth <= 512 && x.kind == 'texture') m.classList.add('px'); e.replaceChildren(m); } }; m.src = x.url;
}
let last3 = 0, small3 = 0; const fps3 = [];
function spin(t) {
  requestAnimationFrame(spin); if (!G) return; const dt = Math.min(.1, (t - last3) / 1000), tiny = t - small3 > 100; last3 = t; if (tiny) small3 = t;
  for (const c of document.querySelectorAll('canvas[data-m]')) {
    const big = !!c.dataset.big; if (!big && !tiny || c.closest('[hidden]') || c.closest('.scr')?.style.visibility == 'hidden') continue;
    let m = models[c.dataset.m]; if (big && view.was && m?.diff) { const o = models[m.diff.was.id + FULL]; if (o?.ready) m = o; } if (big && !m?.ready && models[c.dataset.old]?.ready) m = models[c.dataset.old]; const r = c.getBoundingClientRect(); if (!r.width) continue; const q = big ? devicePixelRatio || 1 : 1 / S, w = Math.max(8, Math.round(r.width * q)), h = Math.max(8, Math.round(r.height * q));
    if (c.width != w || c.height != h) { c.width = w; c.height = h; } const x = c.getContext('2d', {alpha: false});
    if (!m?.ready) { x.fillStyle = big ? back3().css : '#10141c'; x.fillRect(0, 0, w, h); if (big) { x.fillStyle = back3().dim; x.textAlign = 'center'; x.font = `${14 * q}px "Segoe UI",system-ui,sans-serif`; x.fillText(m?.error && m.tries > 6 ? 'This model can’t be drawn' : 'Loading the model...', w / 2, h / 2); } continue; }
    m.used = Date.now();
    if (!big) { render3(m, w, h, {yaw: Math.sin(t / 2600) * .9, pitch: .16, zoom: 1.12, pan: [0, 0], look: 'LIT'}); x.drawImage(cv3, 0, 0, w, h, 0, 0, w, h); continue; }
    fly3(t); const clip = m.clips[view.clip]; if (clip) { needFaces(m, m.id, m.ver, clip); if (view.play && !clip.wait) view.t = clip.hold && !view.loop ? Math.min(view.t + dt, clip.hold) : (view.t + dt) % (clip.len || 1); pose(m, clip, view.t); m.still = false; } else if (!m.still) { pose(m, null, 0); m.still = true; }
    if (view.spin && !drag3.size) view.yaw += dt * .45; const t0 = performance.now(); render3(m, w, h, {...view, floor: true, back: back3(), heat: view.hot && m.diff ? .75 + .45 * Math.sin(t / 420) : 0}); x.drawImage(cv3, 0, 0, w, h, 0, 0, w, h); fps3.push(t); while (fps3[0] < t - 1000) fps3.shift();
  }
}
requestAnimationFrame(spin);

// ---------------------------------------------------------------- where the last save changed it
let flight = null;
async function findChanges(m, x) {
  m.diffFor = x.v; let ab; try { const r = await fetch(`/api/art/${x.id}?changes&v=${x.v}`); if (!r.ok) throw 0; if (r.headers.get('Content-Type').includes('json')) { m.diff = null; return sculpt(); } ab = await r.arrayBuffer(); } catch { m.diffFor = null; return; }      // saved again meanwhile: the next load asks again
  if (!m.ready || m.ver != x.v) return; const [h, base] = open3(ab), P = m.parts, c = [0, 0, 0], n = [0, 0, 0], pts = []; let sum = 0; if (h.stamp != m.stamp || h.parts.length != P.length) return;
  h.parts.forEach((d, i) => {
    if (d.at < 0 || d.n != P[i].pos.count) return; const u = new Uint8Array(ab, base + d.at, d.n * 4), p = P[i], b = buf3(u); m.bufs.push(b); G.bindVertexArray(p.vao); attr(6, {n: 3, type: G.UNSIGNED_BYTE, norm: true, step: 4}, b); G.bindVertexArray(null); if (!m.raw) return;
    const g = num(m.raw, m.base, p.pos), N = p.nrm && num(m.raw, m.base, p.nrm), j = p.jnt && num(m.raw, m.base, p.jnt), w = p.wgt && num(m.raw, m.base, p.wgt), hop = Math.max(1, d.n >> 13);
    for (let v = 0; v < d.n; v += hop) { const k = (u[v * 4] * 2 + u[v * 4 + 1] + u[v * 4 + 2] * .3) / 255 * hop; if (k < .1 * hop) continue; let M = m.world[p.node]; if (p.skin != null) { let q = 0; for (let a = 1; a < 4; a++) if (w(v, a) > w(v, q)) q = a; const s = j(v, q) * 16; M = m.skins[p.skin].mats.subarray(s, s + 16); }
      const at = put3(M, [g(v, 0), g(v, 1), g(v, 2)]); pts.push([at, k]); sum += k; at.forEach((x, a) => c[a] += x * k); if (N) { const t = [N(v, 0), N(v, 1), N(v, 2)]; for (let a = 0; a < 3; a++) n[a] += (M[a] * t[0] + M[4 + a] * t[1] + M[8 + a] * t[2]) * k; } }
  });
  m.diff = h; m.hotAt = performance.now(); if (sum) { const mid = c.map(v => v / sum), far = pts.map(([p]) => Math.hypot(...p.map((v, a) => v - mid[a]))).sort((a, b) => a - b), l = Math.hypot(...n) / sum; m.spot = {mid, r: far[far.length * .85 | 0] || m.size * .1, n: l > .2 ? norm3(n) : [0, 0, 1]}; }
  look3d(m); sculpt(); bar3();
}
// Turn the camera to the changed spot, and wear the expression that was changed. Not if you hold the camera yourself.
function look3d(m) {
  if (!m.spot || view.mine || !view.hot) return; const s = m.spot, e = m.diff.events[0]; if (e?.clip != null && m.clips[e.clip] && view.clip != e.clip) { view.clip = e.clip; view.t = 0; view.play = true; m.still = false; }
  const yaw = Math.max(-1.2, Math.min(1.2, Math.atan2(s.n[0], s.n[2]) * .8)), pitch = Math.max(-.1, Math.min(.6, Math.asin(Math.max(-1, Math.min(1, s.n[1]))) * .5)), cy = Math.cos(pitch), dir = [Math.sin(yaw) * cy, Math.sin(pitch), Math.cos(yaw) * cy], side = [Math.cos(yaw), 0, -Math.sin(yaw)], up = cross3(dir, side), off = s.mid.map((v, i) => v - m.mid[i]);
  flight = {from: {yaw: view.yaw, pitch: view.pitch, zoom: view.zoom, pan: [...view.pan]}, to: {yaw, pitch, zoom: Math.max(1, Math.min(6, m.size / (s.r * 3.2))), pan: [dot3(off, side) / m.size, dot3(off, up) / m.size]}, at: performance.now()}; view.spin = false;
}
function fly3(t) {
  if (!flight) return; const k = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : Math.min(1, (performance.now() - flight.at) / 1100), e = k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, {from: a, to: b} = flight, mix = (x, y) => x + (y - x) * e;
  view.yaw = mix(a.yaw, b.yaw); view.pitch = mix(a.pitch, b.pitch); view.zoom = a.zoom * (b.zoom / a.zoom) ** e; view.pan = [0, 1].map(i => mix(a.pan[i], b.pan[i])); if (k == 1) flight = null;
}
// The card over the model: what changed, in words.
const plain = s => s.replace(/^(Film|Mid|Shape)_/, '').replace(/_\d+$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
function sculpt() {
  const e = $('sculpt'), a = agents.find(a => a.id == watching), x = a && paneOn() && works(a)[stagePick], m = x?.kind == 'model' && models[x.id + FULL], d = m?.ready && m.diff; e.hidden = !d || !view.hot; if (e.hidden) { e.dataset.s = ''; return; }
  const sig = [x.id, m.v, view.was, a.state, a.now, ago(Math.max(0, Date.now() / 1000 - x.at))].join(); if (e.dataset.s == sig) return; e.dataset.s = sig; const big = n => n.toLocaleString('en'), by = {}; for (const v of d.events) { const n = v.name ? plain(v.name) : 'Whole model', o = by[n] ||= {shape: 0, paint: 0, smooth: 0, parts: new Set}; for (const k of ['shape', 'paint', 'smooth']) o[k] = Math.max(o[k], v[k]); v.parts.forEach(p => o.parts.add(p)); }
  const rows = Object.entries(by).slice(0, 3).map(([n, o]) => el('p', '', el('b', '', n), ...[['shape', 'sculpted'], ['paint', 'painted'], ['smooth', 'smoothed']].filter(([k]) => o[k]).map(([k, t]) => el('span', k, `${t} ${big(o[k])} points`)), el('small', '', [...o.parts].slice(0, 4).join(', '))));
  e.replaceChildren(el('h3', '', view.was ? 'Before: ' + d.was.name : 'Last change, ' + ago(Math.max(0, Date.now() / 1000 - x.at))), ...rows, el('small', '', `Compared with ${d.was.name}.${a.state == 'working' ? ' It is still working on it: ' + (a.now || 'thinking') + '.' : ''}`));
}
async function before3(m) { view.was = !view.was; if (view.was) { const w = m.diff.was; loadModel({kind: 'model', id: w.id, v: w.v, name: w.name, plain: true}, true); } bar3(); sculpt(); }

// ---------------------------------------------------------------- orbit, zoom, pan
const drag3 = new Map;
function reset3() { Object.assign(view, {yaw: -.45, pitch: .16, zoom: 1, pan: [0, 0], spin: true, mine: false}); flight = null; }
const turn3 = (dx, dy) => { view.spin = false; view.mine = true; flight = null; view.yaw -= dx * .008; view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + dy * .008)); }, zoom3 = k => (view.mine = true, flight = null, view.zoom = Math.max(.3, Math.min(25, view.zoom * k)));
const pan3 = (dx, dy, c) => { view.spin = false; view.mine = true; flight = null; const k = 1.05 / c.clientHeight * 2 / view.zoom; view.pan[0] -= dx * k; view.pan[1] += dy * k; };
function hold3(c) {
  c.style.touchAction = 'none'; c.title = 'Drag to turn, scroll to zoom, right-drag to move, double-click to reset';
  c.onpointerdown = e => { e.preventDefault(); document.activeElement?.blur?.(); try { c.setPointerCapture(e.pointerId); } catch {} drag3.set(e.pointerId, [e.clientX, e.clientY]); };
  c.onpointermove = e => { const p = drag3.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1];
    if (drag3.size == 2) { const o = [...drag3].find(([i]) => i != e.pointerId)[1], a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]); if (a > 5) zoom3(b / a); pan3(dx / 2, dy / 2, c); }
    else if (e.buttons & 6 || e.shiftKey) pan3(dx, dy, c); else turn3(dx, dy); drag3.set(e.pointerId, [e.clientX, e.clientY]); bar3(); };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = e => drag3.delete(e.pointerId); c.oncontextmenu = e => e.preventDefault(); c.ondblclick = () => { reset3(); bar3(); };
  c.addEventListener('wheel', e => { e.preventDefault(); const r = c.getBoundingClientRect(), k = Math.exp(-e.deltaY * .0012), was = view.zoom; zoom3(k); const g = 1 - was / view.zoom, z = 1.05 * 2 / r.height / was; view.pan[0] += (e.clientX - r.left - r.width / 2) * z * g; view.pan[1] -= (e.clientY - r.top - r.height / 2) * z * g; view.spin = false; bar3(); }, {passive: false});
}
// The row of buttons over the model.
function bar3() { sculpt();
  const e = $('bar'), a = agents.find(a => a.id == watching), x = a && paneOn() && works(a)[stagePick]; e.hidden = x?.kind != 'model'; if (e.hidden) return;
  const m = models[x.id + FULL], sig = [view.spin, view.look, view.clip, view.play, view.loop, view.big, view.hot, view.was, !!m?.diff, models[m?.diff?.was.id + FULL]?.ready, m?.ready, m?.v].join(); if (e.dataset.s == sig) return; e.dataset.s = sig;
  const b = (t, f, on) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.className = on ? 'on' : ''; b.onclick = () => { f(); bar3(); }; return b; }, row = [...LOOKS.map(l => b(l[0] + l.slice(1).toLowerCase(), () => view.look = l, view.look == l)), b('Spin', () => view.spin = !view.spin, view.spin), b('Reset', reset3), ...(m?.diff ? [b('Changes', () => { view.hot = !view.hot; if (view.hot) { view.mine = false; look3d(m); } sculpt(); }, view.hot), b(view.was && !models[m.diff.was.id + FULL]?.ready ? 'Loading...' : 'Before', () => before3(m), view.was)] : [])];
  if (m?.clips?.length) { const s = document.createElement('select'); s.setAttribute('aria-label', 'Animation'); s.append(new Option('No animation', -1), ...m.clips.map((c, i) => new Option(c.name.replace(/_/g, ' '), i))); s.value = view.clip; s.onchange = () => { view.mine = true; view.clip = +s.value; view.t = 0; view.play = true; m.still = false; s.blur(); bar3(); }; row.push(s); const c = m.clips[view.clip]; if (c?.hold) row.push(b('Again', () => { view.t = 0; view.play = true; }), b('Loop', () => { view.loop = !view.loop; view.play = true; }, view.loop)); if (c && (!c.hold || view.loop)) row.push(b(view.play ? 'Pause' : 'Play', () => view.play = !view.play)); }
  e.replaceChildren(...row);
}
const facts3 = x => { const m = models[x.id + FULL]; return m?.ready ? `, ${Math.round(m.tris).toLocaleString('en')} triangles${m.whole > m.tris ? ' of ' + m.whole.toLocaleString('en') : ''}` : ''; };
