/* Lighthouse showpiece effects, layered over the app's own screens.
   Adapted from "Six interfaces" by Louis Raillé (free for commercial work).
   Rules: one WebGL effect runs at a time, nothing runs off screen or in the
   background, reduced motion gets still frames, and the app's own controls
   stay the source of truth (the sidebar presses the real filter buttons). */
(()=>{'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),lerp=(a,b,t)=>a+(b-a)*t,ease=t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2;
const spr=(o,k,to,dt,st=170,da=19)=>{const v='v'+k;o[v]=(o[v]||0)+((to-o[k])*st-(o[v]||0)*da)*dt;o[k]+=o[v]*dt};
const still=matchMedia('(prefers-reduced-motion:reduce)');
const el=(t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!=null)e.innerHTML=h;return e};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const root=document.documentElement;
const hsl=(n,a=1)=>`hsl(${getComputedStyle(root).getPropertyValue('--'+n).trim()} / ${a})`;
const rgb=(()=>{const c=el('canvas');c.width=c.height=1;const x=c.getContext('2d',{willReadFrequently:true});return n=>{x.fillStyle=hsl(n);x.fillRect(0,0,1,1);return[...x.getImageData(0,0,1,1).data].slice(0,3).map(v=>v/255)}})();
const db=n=>{try{return JSON.parse(localStorage.getItem('lighthouse.db.'+n)||'[]')}catch{return[]}};
const path=()=>(location.hash.replace(/^#/,'')||'/').split('?')[0];
const syncVars=()=>root.style.setProperty('--fx-night',getComputedStyle(root).getPropertyValue('--night'));

/* ---------- WebGL ---------- */
const VS='#version 300 es\nout vec2 v;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0,1);}';
const HEAD=`#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform vec2 R,I,M;uniform vec3 A,B;uniform float T,P;uniform sampler2D bg,aux,tx;
vec2 cover(vec2 p){float s=max(R.x/I.x,R.y/I.y);return (p-R*.5)/(I*s)+.5;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
`;
function GL(cv,fs,alpha){
  const g=cv.getContext('webgl2',{alpha:!!alpha,antialias:false,powerPreference:'low-power'});if(!g)return null;
  const p=g.createProgram();for(const[t,s]of[[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,HEAD+fs]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS)){console.error('fx shader',g.getShaderInfoLog(h));return null}g.attachShader(p,h)}
  g.linkProgram(p);g.useProgram(p);g.bindVertexArray(g.createVertexArray());
  const L={},u=n=>L[n]??(L[n]=g.getUniformLocation(p,n));let n=0;const slots={};
  const bind=k=>{const s=slots[k]??(slots[k]={i:n++,t:g.createTexture()});g.activeTexture(g.TEXTURE0+s.i);g.bindTexture(g.TEXTURE_2D,s.t);g.uniform1i(u(k),s.i);for(const w of[g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,w,g.MIRRORED_REPEAT);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR)};
  return{g,f:(k,...a)=>g['uniform'+a.length+'f'](u(k),...a),
    img(k,m,size){bind(k);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,m);g.generateMipmap(g.TEXTURE_2D);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);if(size)g.uniform2f(u('I'),m.width,m.height)},
    data(k,w,h,a){bind(k);g.texImage2D(g.TEXTURE_2D,0,g.RG16F,w,h,0,g.RG,g.FLOAT,a)},
    draw(){g.viewport(0,0,cv.width,cv.height);g.drawArrays(g.TRIANGLES,0,3)},
    end(){g.getExtension('WEBGL_lose_context')?.loseContext()}};
}

/* ---------- Engine ---------- */
const live=new Map();let raf=0,last=0,T0=performance.now();
const io=new IntersectionObserver(es=>{for(const e of es){const f=live.get(e.target);if(f)f.seen=e.isIntersecting?e.intersectionRect.height*e.intersectionRect.width:0}kick()},{threshold:[0,.15,.35,.55,.75,1]});
function size(f){const c=f.cv;if(!c)return;const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;f.W=w;f.H=h;const d=Math.min(devicePixelRatio||1,f.gl?1.5:2),a=Math.round(w*d),b=Math.round(h*d);if(c.width!==a||c.height!==b){c.width=a;c.height=b;f.dirty=true}}
const ro=new ResizeObserver(es=>{for(const e of es){const f=live.get(e.target);if(f)size(f)}kick()});
function add(host,f){f.host=host;f.seen=0;f.dirty=true;live.set(host,f);size(f);io.observe(host);ro.observe(host);return f}
function drop(host){const f=live.get(host);if(!f)return;live.delete(host);io.unobserve(host);ro.unobserve(host);f.gl?.end?.();f.end?.()}
function frame(now){raf=0;if(document.hidden)return;const dt=Math.min(.033,(now-last)/1000||.016);last=now;const t=(now-T0)/1000;
  let top=null;for(const f of live.values())if(f.gl&&f.seen&&(!top||f.seen>top.seen))top=f;
  let any=false;
  for(const f of live.values()){if(!f.seen)continue;const run=!f.gl||f===top;
    if(still.matches){if(f.dirty){size(f);f.tick(.016,1.2,true);f.dirty=false}continue}
    if(run||f.dirty){f.tick(dt,t);f.dirty=false}any=true}
  if(any)kick()}
function kick(){if(!raf&&!document.hidden)raf=requestAnimationFrame(frame)}
document.addEventListener('visibilitychange',()=>{last=performance.now();kick()});
const at=(h,e)=>{const r=h.getBoundingClientRect(),p=e.touches?e.touches[0]:e;return[p.clientX-r.left,p.clientY-r.top]};
/* touch keeps arriving while the page scrolls; pointer events cover the mouse */
function feel(h,move,leave,down){
  h.addEventListener('touchstart',e=>{const p=at(h,e);(down||move)(...p);kick()},{passive:true});
  h.addEventListener('touchmove',e=>{move(...at(h,e));kick()},{passive:true});
  for(const k of['touchend','touchcancel'])h.addEventListener(k,()=>leave(),{passive:true});
  h.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'){move(...at(h,e));kick()}});
  h.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse')(down||move)(...at(h,e))});
  h.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')leave()});
}

/* ---------- Drawn scenes (no photos) ---------- */
function seabed(w,h){ // raked seabed with stones, in theme colours
  const c=el('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
  x.fillStyle=hsl('night');x.fillRect(0,0,w,h);
  let g=x.createRadialGradient(w*.95,h*.02,0,w*.95,h*.02,h*.75);g.addColorStop(0,hsl('beacon',.5));g.addColorStop(1,hsl('beacon',0));x.fillStyle=g;x.fillRect(0,0,w,h);
  g=x.createRadialGradient(0,h,0,0,h,h*.8);g.addColorStop(0,hsl('sea',.55));g.addColorStop(1,hsl('sea',0));x.fillStyle=g;x.fillRect(0,0,w,h);
  const st=[[.86,.60,.15],[.97,.70,.10],[.06,.93,.12]];
  const d=(X,Y)=>{let m=1e9;for(const s of st)m=Math.min(m,Math.hypot(X-s[0]*w,(Y-s[1]*h)*1.15)-s[2]*w);return m};
  x.lineWidth=1.6;
  for(let y=-20;y<h+40;y+=9){x.beginPath();for(let X=0;X<=w;X+=6){let Y=y+Math.sin(X*.011+y*.006)*16;const q=d(X,Y);if(q<90)Y+=(Y>h*.62?1:-1)*(90-q)*.32;X?x.lineTo(X,Y):x.moveTo(X,Y)}x.strokeStyle=hsl('paper',(y/9|0)%2?.15:.07);x.stroke()}
  for(const s of st){const X=s[0]*w,Y=s[1]*h,r=s[2]*w;x.save();x.translate(X,Y);x.scale(1,.86);g=x.createRadialGradient(-r*.3,-r*.45,r*.1,0,0,r);g.addColorStop(0,hsl('sea',.38));g.addColorStop(.75,hsl('night',1));g.addColorStop(1,hsl('night',1));x.fillStyle=hsl('night');x.beginPath();x.arc(0,0,r,0,7);x.fill();x.globalAlpha=.75;x.fillStyle=g;x.fill();x.globalAlpha=1;x.strokeStyle=hsl('paper',.1);x.lineWidth=2;x.stroke();x.restore()}
  return c}
function tower(w,h,name){ // lighthouse at dusk, with the person's name
  const c=el('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
  let g=x.createLinearGradient(0,0,0,h);g.addColorStop(0,hsl('night'));g.addColorStop(.5,hsl('plum'));g.addColorStop(.72,hsl('beacon'));g.addColorStop(.73,hsl('sea'));g.addColorStop(1,hsl('night'));x.fillStyle=g;x.fillRect(0,0,w,h);x.fillStyle=hsl('night',.42);x.fillRect(0,0,w,h);
  const cx=w*.74,ly=h*.26;x.globalCompositeOperation='screen';
  for(const[a,s]of[[Math.PI-.05,.17],[.12,.2]]){g=x.createRadialGradient(cx,ly,0,cx,ly,w*.85);g.addColorStop(0,'rgba(255,240,205,.95)');g.addColorStop(1,'rgba(255,225,170,0)');x.fillStyle=g;x.beginPath();x.moveTo(cx,ly);x.arc(cx,ly,w,a-s,a+s);x.fill()}
  g=x.createRadialGradient(cx,ly,0,cx,ly,h*.3);g.addColorStop(0,'#fff6dc');g.addColorStop(.3,hsl('beacon-on-night',.8));g.addColorStop(1,hsl('beacon',0));x.fillStyle=g;x.fillRect(0,0,w,h);x.globalCompositeOperation='source-over';
  const s=h/300;x.fillStyle=hsl('night');x.beginPath();x.moveTo(cx-24*s,h*.86);x.lineTo(cx-13*s,h*.34);x.lineTo(cx+13*s,h*.34);x.lineTo(cx+24*s,h*.86);x.fill();x.fillRect(cx-20*s,h*.32,40*s,7*s);x.beginPath();x.moveTo(cx-14*s,h*.2);x.lineTo(cx,h*.13);x.lineTo(cx+14*s,h*.2);x.fill();x.fillStyle='#fff3cf';x.fillRect(cx-9*s,h*.2,18*s,h*.12);
  x.fillStyle=hsl('night');x.beginPath();x.ellipse(cx,h*.92,w*.3,h*.12,0,0,7);x.fill();
  const words=(name||'Lighthouse').trim().split(/\s+/).slice(0,2);x.fillStyle=hsl('paper');x.textBaseline='alphabetic';
  let fs=h*.2;const ff=getComputedStyle(root).getPropertyValue('--font-poster');const F=()=>x.font=`700 ${fs}px ${ff}`;F();const W=Math.max(...words.map(q=>x.measureText(q.toUpperCase()).width));if(W>w*.5){fs*=w*.5/W;F()}
  words.forEach((q,i)=>x.fillText(q.toUpperCase(),w*.06,h*.36+i*fs*1.02));return c}

/* ---------- 1 · Water, behind the Home header ---------- */
function water(sec){
  const cv=el('canvas','fx-cv');cv.setAttribute('aria-hidden','true');sec.prepend(cv);
  const gl=GL(cv,`
void main(){vec2 p=v*R,e=1./vec2(96.,128.);
float a=texture(aux,v-vec2(e.x,0)).r,b=texture(aux,v+vec2(e.x,0)).r,f=texture(aux,v-vec2(0,e.y)).r,g=texture(aux,v+vec2(0,e.y)).r,m=texture(aux,v).r;
vec2 n=vec2(a-b,f-g);float lap=a+b+f+g-4.*m;
n+=(vec2(noise(p*.02+T*.25),noise(p*.02-T*.22+9.))-.5)*.05;
vec2 s=p+n*120.;
vec3 w=vec3(texture(bg,cover(s+n*16.)).r,texture(bg,cover(s)).g,texture(bg,cover(s-n*16.)).b);
w*=1.+clamp(-lap*4.,-.45,1.3);
vec2 L=vec2(R.x*1.02,-R.y*.04),q=p+n*90.-L;float an=atan(q.y,q.x),sw=2.25+.62*sin(T*.45);
float beam=smoothstep(.20,0.,abs(an-sw))*exp(-length(q)/(R.y*.95));w+=B*beam*.42;
vec3 N=normalize(vec3(n*5.,1.));float sp=pow(max(dot(N,normalize(vec3(-.45,-.6,.72))),0.),80.),s2=pow(max(dot(N,normalize(vec3(.6,-.3,.6))),0.),50.);
float am=smoothstep(.02,.16,length(n));w+=am*(sp*.75+s2*B*.55);
w*=mix(.62,1.,smoothstep(.25,.95,v.x));
o=vec4(w,1);}`);
  if(!gl){cv.remove();sec.classList.add('fx-hero');return}
  sec.classList.add('fx-hero');
  const W=96,H=128,h=new Float32Array(W*H),q=new Float32Array(W*H),up=new Float32Array(W*H*2);let px=null,py,acc=0,rain=.6;
  const f=add(sec,{cv,gl,
    theme(){gl.img('bg',seabed(512,640),1);gl.f('B',...rgb('beacon-on-night'));f.dirty=true},
    tick(dt,t,once){
      if(once){poke(f.W*.7,f.H*.35,11,1.6)}
      rain-=dt;if(rain<0&&!once){rain=1.1+Math.random()*1.7;poke(Math.random()*f.W,Math.random()*f.H,4+Math.random()*3,.9)}
      acc+=dt;let n=0;while((acc>1/90&&n++<4)||(once&&n++<26)){acc-=1/90;for(let j=1;j<H-1;j++)for(let i=j*W+1,e=j*W+W-1;i<e;i++)q[i]=(q[i]+((h[i-1]+h[i+1]+h[i-W]+h[i+W])*.25-h[i])*.62)*.988;for(let i=0;i<h.length;i++)h[i]=(h[i]+q[i])*.998}acc=Math.min(acc,.05);
      for(let i=0;i<h.length;i++)up[i*2]=h[i];gl.data('aux',W,H,up);gl.f('R',f.W,f.H);gl.f('T',t);gl.draw()}});
  function poke(x,y,r,a){const X=x/f.W*W,Y=y/f.H*H;for(let j=Math.max(1,Y-r|0);j<Math.min(H-1,Y+r+1);j++)for(let i=Math.max(1,X-r|0);i<Math.min(W-1,X+r+1);i++){const d=Math.hypot(i-X,j-Y)/r;if(d<1)h[j*W+i]-=a*(.5+.5*Math.cos(d*3.1416))}}
  feel(sec,(x,y)=>{if(px!==null){const d=Math.hypot(x-px,y-py),n=Math.min(10,Math.ceil(d/6));for(let i=1;i<=n;i++)poke(lerp(px,x,i/n),lerp(py,y,i/n),4,Math.min(.4,.07+d*.02))}px=x;py=y},()=>{px=null},(x,y)=>{px=x;py=y;poke(x,y,7,1.8)});
  f.theme();
}

/* ---------- 2 · Frost, over the next deadline ---------- */
function frost(sec){
  const next=db('Opportunity').filter(o=>new Date(o.deadline)>Date.now()).sort((a,b)=>new Date(a.deadline)-new Date(b.deadline))[0];if(!next)return;
  const box=el('div','fx-frost',`<div class="in"><div class="top"><p class="rm-label">Closes first</p><p class="poster" style="font-size:1.25rem;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(next.title)}</p></div><div class="n" role="timer"></div><div class="ft"><p>Wipe the frost to see the time left</p><a href="#/opportunities/${encodeURIComponent(next.id)}">Open brief</a></div></div>`);
  box.dataset.swipeIgnore='';const cv=el('canvas','fx-cv');cv.setAttribute('aria-hidden','true');box.append(cv);
  sec.insertBefore(box,sec.children[1]||null);
  const num=$('.n',box);let was='';const tick=()=>{const g=Math.max(0,new Date(next.deadline)-Date.now()),v=[g/864e5,g%864e5/36e5,g%36e5/6e4,g%6e4/1e3].map(n=>String(Math.floor(n)).padStart(2,'0')),k=v.join();if(k!==was){was=k;num.innerHTML=v.map((n,i)=>`<span>${n}<small>${['Days','Hrs','Min','Sec'][i]}</small></span>`).join('');num.setAttribute('aria-label',`${+v[0]} days ${+v[1]} hours ${+v[2]} minutes left`)}};tick();
  const W=90,H=60,m=new Float32Array(W*H*2);
  const k=el('canvas');k.width=720;k.height=480;const x=k.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,720,480);x.lineCap='round';
  let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const grow=(px,py,a,len,w,al,d)=>{const cur=(rnd()-.5)*.05,st=len/9;x.strokeStyle=`rgba(255,255,255,${al})`;x.lineWidth=w;x.beginPath();x.moveTo(px,py);for(let i=0;i<9;i++){a+=cur+(rnd()-.5)*.05;px+=Math.cos(a)*st;py+=Math.sin(a)*st;x.lineTo(px,py);if(d&&rnd()<.75){x.stroke();grow(px,py,a+(rnd()<.5?-1:1)*(.55+rnd()*.35),len*(.28+rnd()*.3),w*.7,al*.75,d-1);x.strokeStyle=`rgba(255,255,255,${al})`;x.lineWidth=w;x.beginPath();x.moveTo(px,py)}}x.stroke()};
  for(let i=0;i<46;i++){const e=rnd(),s=rnd();const[a,b,c]=e<.35?[s*720,0,1.57]:e<.55?[0,s*480,0]:e<.75?[720,s*480,3.14]:[s*720,480,-1.57];grow(a,b,c+(rnd()-.5)*1.5,110+rnd()*210,1.5+rnd()*1.3,.35+rnd()*.45,2)}
  const gl=GL(cv,`
vec3 drops(vec2 p,float cell,float wet){vec2 g=floor(p/cell),f=fract(p/cell)-.5;float h=hash(g+cell),h2=hash(g+71.+cell);vec2 of=(vec2(h,h2)-.5)*.5;float r=(.13+.27*h2*h2)*step(h,wet*.7)*smoothstep(0.,.35,wet);vec2 q=f-of;float d=length(q);if(r<.01||d>r)return vec3(0);float z=d/r;return vec3(q/r*z,smoothstep(1.,.8,z));}
void main(){vec2 p=v*R,mw=texture(aux,v).rg;float n=noise(p*.045)*.6+noise(p*.13)*.4;
float fr=smoothstep(.62,.12,mw.r+(n-.5)*.5);
float band=smoothstep(.27,.40,v.y)*smoothstep(.83,.70,v.y);
float cr=texture(tx,v).r,ed=min(min(v.x,1.-v.x)*R.x,min(v.y,1.-v.y)*R.y),cov=smoothstep(95.,5.,ed+n*40.);
vec3 ice=mix(A,vec3(.80,.88,.98),.34+.34*n)+cr*(.10+.4*cov)*vec3(.85,.93,1.);
float al=fr*mix(.16+.36*cov*cr+.10*n,.93,band);
float lip=smoothstep(.1,.5,fr)*smoothstep(.98,.5,fr)*band;ice+=lip*.14;
vec3 c=ice*al;
vec3 d=drops(p,15.,mw.g*(1.-mw.r*.9)),d2=drops(p+7.,8.,mw.g*.8*(1.-mw.r*.9));if(d2.z>d.z)d=d2;
if(d.z>0.){float k=d.z*smoothstep(.02,.2,mw.g)*band;float hl=smoothstep(.5,0.,length(d.xy-vec2(-.38,-.42)));c=mix(c,vec3(.75,.85,.95)*(.14+hl*.8),k*.5);al=max(al,k*.32+hl*k*.5);}
o=vec4(c,clamp(al,0.,1.));}`,1);
  if(!gl){cv.remove();$('.ft p',box).textContent=next.studio||'';const t=setInterval(()=>box.isConnected?tick():clearInterval(t),1e3);return}
  const wipe=(X,Y,r)=>{const cx=X/f.W*W,cy=Y/f.H*H,rx=r/f.W*W,ry=r/f.H*H;for(let j=Math.max(0,cy-ry|0);j<=Math.min(H-1,cy+ry+1);j++)for(let i=Math.max(0,cx-rx|0);i<=Math.min(W-1,cx+rx+1);i++){const d=Math.hypot((i-cx)/rx,(j-cy)/ry);if(d<1){const s=1-d*d,K=(j*W+i)*2;m[K]=Math.max(m[K],Math.min(1,s*1.9));m[K+1]=Math.max(m[K+1],Math.min(1,s*1.9))}}};
  let px=null,py,shown=0;
  const f=add(box,{cv,gl,theme(){gl.img('tx',k);gl.f('A',...rgb('sea'));f.dirty=true},
    tick(dt,t,once){tick();
      if(once)m.fill(1); // reduced motion: no frost to wipe
      else if(!shown){shown=1;for(let i=0;i<=24;i++)wipe(f.W*(.05+.4*i/24),f.H*(.53+.05*Math.sin(i/4)),27)}
      const a=Math.exp(-dt/5),b=Math.exp(-dt/8);if(!once)for(let i=0;i<m.length;i+=2){m[i]*=a;m[i+1]*=b}
      gl.data('aux',W,H,m);gl.f('R',f.W,f.H);gl.draw()}});
  if(still.matches){$('.ft p',box).textContent=next.studio||'';const t=setInterval(()=>box.isConnected?tick():clearInterval(t),1e3)}
  feel(box,(X,Y)=>{if(px!==null){const n=Math.min(14,Math.ceil(Math.hypot(X-px,Y-py)/7));for(let i=1;i<=n;i++)wipe(lerp(px,X,i/n),lerp(py,Y,i/n),34)}px=X;py=Y},()=>{px=null},(X,Y)=>{px=X;py=Y;wipe(X,Y,44)});
  f.theme();
}

/* ---------- 3 · Glass folders, one per application status ---------- */
const TONE={Signed:'beacon',Sent:'sea',Interview:'plum',Replied:'sage',Declined:'muted-foreground'};
function folders(grid){
  const box=el('div'),wrap=el('div','fx-folders'),note=el('p','fx-note');note.setAttribute('aria-live','polite');box.append(wrap,note);grid.before(box);
  let sig='',F=[],open=null;
  const read=()=>$$(':scope > article',grid).map(a=>({a,s:$('span.rounded-full.border',a)?.textContent.trim()||'Signed',t:$('h2',a)?.textContent||'',u:$('h2+p',a)?.textContent||''}));
  const filter=()=>{let n=0;for(const r of read()){const hide=open&&r.s!==open;r.a.toggleAttribute('data-fx-hide',!!hide);if(!hide)n++}
    F.forEach(f=>f.btn.setAttribute('aria-pressed',f.n===open));note.textContent=open?`Showing ${n} ${open.toLowerCase()}. Tap the folder again for all.`:'Tap a folder to fan out its applications.'};
  const sync=()=>{const R=read(),k=R.map(r=>r.s+r.t).join('|');if(k===sig)return;sig=k;
    const by=new Map();for(const r of R)by.set(r.s,[...(by.get(r.s)||[]),r]);if(open&&!by.has(open))open=null;
    const ord=Object.keys(TONE);wrap.textContent='';
    F=[...by].sort((a,b)=>(ord.indexOf(a[0])+1||9)-(ord.indexOf(b[0])+1||9)).map(([n,L])=>{const e=el('div','fx-fold','<div class="bk"></div>');e.style.setProperty('--c',`var(--${TONE[n]||'sea'})`);
      const cs=L.slice(0,4).map(r=>{const c=el('button','cd',`<b>${esc(r.t)}</b><i>${esc(r.u)}</i>`);c.type='button';c.tabIndex=-1;c.setAttribute('aria-label',`Go to ${r.t}`);c.onclick=()=>{if(open!==n){open=n;filter();kick();return}r.a.scrollIntoView({behavior:still.matches?'auto':'smooth',block:'center'})};e.append(c);return{e:c,x:0,y:0,r:0,s:1}});
      const btn=el('button','fr',`<b>${esc(n)}</b><span>${L.length} ${L.length===1?'application':'applications'}</span>`);btn.type='button';btn.onclick=()=>{open=open===n?null:n;filter();kick()};e.append(btn);wrap.append(e);return{n,e,btn,cs,k:0}});
    filter()};
  const f=add(box,{sync,tick(dt,t,once){for(const q of F){const op=q.n===open,n=q.cs.length,m=(n-1)/2,S=(o,k,to,a,b)=>once?o[k]=to:spr(o,k,to,dt,a,b);
      S(q,'k',op?1:0,150,17);q.btn.style.transform=`perspective(700px) rotateX(${(-17*q.k).toFixed(2)}deg)`;
      q.cs.forEach((c,i)=>{c.e.tabIndex=op?0:-1;const sp=Math.min(34,70/n);S(c,'x',op?(i-m)*sp:0,150,17+i);S(c,'y',op?-44-8*Math.sin((i+.5)/n*3.14):-30-(n-1-i)*6,150,17+i);S(c,'r',op?(i-m)*(22/n):0,150,17);S(c,'s',op?1:1-(n-1-i)*.04,170,20);
        c.e.style.transform=`translate(${c.x.toFixed(2)}px,${c.y.toFixed(2)}px) rotate(${c.r.toFixed(2)}deg) scale(${c.s.toFixed(3)})`})}
      if(once)f.dirty=false}});
  box.addEventListener('click',()=>{f.dirty=true;kick()});sync();
}

/* ---------- 4 · Folding sidebar for filters ---------- */
const IC={menu:'<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h10M18 17h2"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="17" r="2"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',fold:'<path d="M15 6l-6 6 6 6"/>',dot:'<circle cx="12" cy="12" r="3.5"/>',all:'<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'};
const ic=k=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
function sidebar(anchor,hide,model,title){ // model() => {items:[{t,ic,on,go}],rail:[{t,on,go}]}
  hide.forEach(e=>e.setAttribute('data-fx-src',''));
  const btn=el('button','fx-open');btn.type='button';btn.setAttribute('aria-haspopup','dialog');anchor.prepend(btn);
  const scrim=el('div','fx-scrim'),sb=el('div','fx-sb');sb.setAttribute('role','dialog');sb.setAttribute('aria-label',title);sb.dataset.swipeIgnore='';document.body.append(scrim,sb);
  let st='shut',M,sig='',y0=72,step=46,hgt=0;const o={w:292,y:72,x:-320};
  const label=()=>{M=model();const a=M.items.find(i=>i.on)||M.items[0];btn.innerHTML=`${ic('menu')}<span>${esc(a?.t||'')}</span><em>${esc(M.rail.filter(r=>r.on).map(r=>r.t).join(' · '))}</em><u>${ic('fold').replace('M15 6l-6 6 6 6','M9 6l6 6-6 6')}</u>`;btn.setAttribute('aria-label',`${title}: ${a?.t||''}. Open`)};
  const draw=()=>{hgt=y0+Math.max(M.items.length,M.rail.length+1)*step+16;
    sb.innerHTML=`<div class="sc"><div style="height:${hgt}px"></div><svg class="wh" height="${hgt}" viewBox="0 0 292 ${hgt}"><path/></svg>
    <button type="button" class="r" data-fold style="top:16px" aria-label="Fold or unfold the sidebar"><span class="ic">${ic('menu')}</span><span class="tx"><b style="font-weight:600">${esc(title)}</b></span></button>
    ${M.items.map((a,i)=>`<button type="button" class="r it" data-i="${i}" aria-label="${esc(a.t)}" style="top:${y0+i*step}px"><span class="ic">${a.ic||ic(i?'dot':'all')}</span><span class="tx">${esc(a.t)}</span></button>`).join('')}
    <div class="rail" style="height:${hgt-24}px"><button type="button" data-x aria-label="Close" style="top:4px">${ic('close')}</button>${M.rail.map((r,i)=>`<button type="button" data-r="${i}" aria-label="${esc(r.t)}" style="top:${56+i*48}px">${esc(r.s||r.t)}</button>`).join('')}</div></div>`;mark();o.y=y0+Math.max(0,M.items.findIndex(i=>i.on))*step};
  const mark=()=>{$$('.it',sb).forEach((e,i)=>{e.classList.toggle('on',!!M.items[i]?.on);e.setAttribute('aria-pressed',!!M.items[i]?.on)});$$('[data-r]',sb).forEach((e,i)=>e.setAttribute('aria-pressed',!!M.rail[i]?.on))};
  const set=s=>{const was=st;st=s;if(was==='shut'&&s!=='shut'){M=model();draw();sb.style.visibility='visible'}scrim.classList.toggle('on',s==='open');if(s==='shut')btn.focus({preventScroll:true});else if(was==='shut')$('[data-fold]',sb).focus({preventScroll:true});f.dirty=true;kick()};
  btn.onclick=()=>set('open');scrim.onclick=()=>set('shut');
  sb.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if('x'in b.dataset)return set('shut');if('fold'in b.dataset)return set(st==='open'?'rail':'open');
    const a=b.dataset.i!=null?M.items[b.dataset.i]:M.rail[b.dataset.r];a?.go();setTimeout(()=>f.sync(),60)});
  const key=e=>{if(e.key==='Escape'&&st!=='shut'){e.stopPropagation();set('shut')}};document.addEventListener('keydown',key,true);
  const f=add(btn,{sync(){const k0=JSON.stringify([M.items.map(i=>[i.t,i.on]),M.rail.map(i=>[i.t,i.on])]);const n=M.items.map(i=>i.t).join();label();const k=JSON.stringify([M.items.map(i=>[i.t,i.on]),M.rail.map(i=>[i.t,i.on])]);if(k===k0&&sig)return;sig=k;if(st!=='shut'){if(M.items.map(i=>i.t).join()!==n)draw();mark();f.dirty=true;kick()}},
    end(){document.removeEventListener('keydown',key,true);scrim.remove();sb.remove()},
    tick(dt,t,once){if(st==='shut'&&o.x<-318){sb.style.visibility='hidden';return}
      const S=(k,to,a,b)=>once?(o[k]=to,o['v'+k]=0):spr(o,k,to,dt,a,b);const cur=Math.max(0,M.items.findIndex(i=>i.on));
      S('w',st==='rail'?68:292,130,20);S('x',st==='shut'?-330:0,150,24);S('y',y0+cur*step,230,24);
      sb.style.width=o.w.toFixed(1)+'px';sb.style.transform=`translate(${o.x.toFixed(1)}px,-50%)`;
      const w=o.w,j=clamp((w-252)/36),q=clamp((w-120)/130),sh=Math.min(10,Math.abs(o.vy||0)*.012);$$('.tx',sb).forEach(e=>e.style.opacity=q);$('.rail',sb).style.visibility=w<240?'hidden':'visible';
      const Y=o.y-sh/2,B=o.y+44+sh/2,X=228,r=lerp(22,14,q),R=Math.min(X+2,w-12),k=j*18,c=(1-j)*r,b=hgt-12;
      let d=`M${12+r} ${Y}H${R-c-k}`+(k>1?`Q${X} ${Y} ${X} ${Y-k}V${B+k}Q${X} ${B} ${R-c-k} ${B}`:`Q${R} ${Y} ${R} ${Y+c}V${B-c}Q${R} ${B} ${R-c} ${B}`)+`H${12+r}Q12 ${B} 12 ${B-r}V${Y+r}Q12 ${Y} ${12+r} ${Y}Z`;
      d+=`M${X} 32Q${X} 12 ${X+20} 12H${X+32}Q${X+52} 12 ${X+52} 32V${b-20}Q${X+52} ${b} ${X+32} ${b}H${X+20}Q${X} ${b} ${X} ${b-20}Z`;$('.wh path',sb).setAttribute('d',d)}});
  /* the button can scroll away while the sidebar is open */
  const seen=Object.getOwnPropertyDescriptor(f,'seen');let sv=seen.value;Object.defineProperty(f,'seen',{get:()=>st!=='shut'||sb.style.visibility==='visible'?Math.max(1,sv):0,set:v=>{sv=v}});
  label();
}
const pressed=b=>/\bbg-foreground\b/.test(b.className)||b.getAttribute('aria-pressed')==='true';
function briefFilters(box){const row=box.children[0],last=box.children[box.children.length-1];if(!row||!$('button',row))return;
  const items=()=>$$('button',row).map(b=>({t:b.textContent.trim(),ic:$('svg',b)?.outerHTML,on:pressed(b),go:()=>b.click()}));
  const short={'All':'All','Jobs':'Jobs','Contracts':'Deals','Best fit':'Fit','Closing first':'Soon'};
  sidebar(box,[row,last],()=>({items:items(),rail:$$('button',last).map(b=>({t:b.textContent.trim(),s:short[b.textContent.trim()],on:pressed(b),go:()=>b.click()}))}),'Filter briefs')}
function setSelect(s,v){Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,v);s.dispatchEvent(new Event('change',{bubbles:true}))}
function dailyFilters(cat){const row=cat.parentElement,box=row.parentElement,sorts=$$('select',row)[1];
  const where=()=>$$('button',box).filter(b=>['Anywhere','Remote','On-site'].includes(b.textContent.trim()));
  const chips=where(),bar=chips[2]?.nextElementSibling;sidebar(box,[row,...chips,...(bar&&bar.tagName!=='BUTTON'?[bar]:[])],()=>{let ops=[...cat.options];
    return{items:ops.map(o=>({t:o.textContent.trim(),on:cat.value===o.value,go:()=>setSelect(cat,o.value)})),
      rail:[...where().map(b=>({t:b.textContent.trim(),s:{Anywhere:'Any',Remote:'Rem','On-site':'Site'}[b.textContent.trim()],on:pressed(b),go:()=>b.click()})),...(sorts?[...sorts.options].map(o=>({t:o.textContent.trim(),s:/fit/i.test(o.textContent)?'Fit':'New',on:sorts.value===o.value,go:()=>setSelect(sorts,o.value)})):[])]}},'Filter jobs')}

/* ---------- 5 · Fluted glass ---------- */
function flute(before,h,cap,progress){
  const box=el('div','fx-flute');box.dataset.swipeIgnore='';box.style.height=h+'px';const cv=el('canvas','fx-cv');cv.setAttribute('aria-hidden','true');box.append(cv,el('p','',esc(cap)));
  const gl=GL(cv,`
void main(){vec2 p=v*R;float w=15.,id=floor(p.x/w),f=fract(p.x/w);
float near=clamp(exp(-pow((p.x-M.x)/105.,4.))*P,0.,1.);float clr=smoothstep(M.y-.04,M.y-.14,v.x);near=max(near,clr);
float S=1.-near,cx=(id+.5)*w,k=1.,lens=f-.5;lens*=mix(1.,6.*(1.+2.8*lens*lens),S);
vec3 a=vec3(0);float W=0.;for(int i=-4;i<=4;i++){float j=float(i),r=hash(p+j)-.5;vec2 s=vec2(cx+lens*k*w+(j+r)*1.3*S+sin(T*.5)*4.*S,p.y+(j+r)*2.4*S);float g=exp(-j*j*.12);a+=texture(bg,cover(s)).rgb*g;W+=g;}a/=W;
float sh=smoothstep(0.,.1,f)*smoothstep(1.,.8,f);a*=mix(1.,.55+.5*sh,S);a+=vec3(.8,.88,.9)*smoothstep(.08,.16,f)*smoothstep(.28,.16,f)*.07*S;
a*=1.-.55*smoothstep(.72,1.,v.y);o=vec4(a,1);}`);
  if(!gl)return;
  before.before(box);const o={x:0,p:0,c:0};let tx=0,tp=0,idle=0;
  const name=()=>{try{return JSON.parse(localStorage.getItem('lighthouse.profile')||'{}').name}catch{}};let nm=null;
  const f=add(box,{cv,gl,theme(){nm=name();gl.img('bg',tower(900,Math.round(900*h/350),nm),1);f.dirty=true},
    sync(){if(name()!==nm)f.theme()},
    tick(dt,t,once){idle+=dt;if(!tp&&idle>1.2){tx=f.W*(.5+.5*Math.sin(t*.5))}const pr=progress?progress():0;
      if(once){o.x=f.W*.3;o.p=1;o.c=pr}else{spr(o,'x',tx,dt,60,13);spr(o,'p',tp||.97,dt,50,13);spr(o,'c',pr,dt,120,20)}
      gl.f('R',f.W,f.H);gl.f('M',o.x,o.c*1.2);gl.f('P',clamp(o.p));gl.f('T',t);gl.draw()}});
  feel(box,x=>{tx=x;tp=1;idle=0},()=>{tp=0;idle=0});document.fonts?.ready.then(()=>live.has(box)&&f.theme());f.theme();
}

/* ---------- 6 · Thinking dots ---------- */
const TAU=Math.PI*2,GA=2.39996,wv=(d,w)=>Math.exp(-d*d*w),fib=(i,n)=>{const y=1-2*(i+.5)/n,r=Math.sqrt(1-y*y),a=i*GA;return[Math.cos(a)*r,y,Math.sin(a)*r]};
const SH={
  reading(i,n,t){const k=9,j=i%k,a=(i/k|0)/Math.ceil(n/k)*TAU+t*.3*(j%2?1:-1),p=(j+.5)/k*Math.PI,y=-Math.cos(p),r=Math.sin(p);return[Math.cos(a)*r,y,Math.sin(a)*r,.22+.9*wv(y-(((t*.5)%1)*2.6-1.3),14)]},
  weighing(i,n,t){const r=i%3,a=(i/3|0)/(n/3)*TAU,x=Math.cos(a),y=Math.sin(a),q=t*(.7+r*.25)+r*1.05,c=Math.cos(q),s=Math.sin(q);return r==0?[x,y*s*.9,y*c,.7]:r==1?[x*c,y,x*s,.55]:[x*s,x*c,y,.4+.6*wv(Math.sin(a-t*2)-1,6)]},
  searching(i,n,t){const p=fib(i,n),a=t*1.3,s=[Math.cos(a)*.8,Math.sin(t*.9)*.6,Math.sin(a)*.8],d=Math.hypot(p[0]-s[0],p[1]-s[1],p[2]-s[2]);return[...p,.3+1.1*wv(d,3.2)]},
  drafting(i,n,t){const a=i/n*TAU,b=i*GA*3.1+t*.6,R=.66,r=.33,h=((a/TAU-t*.22)%1+1)%1;return[Math.cos(a)*(R+r*Math.cos(b)),r*Math.sin(b),Math.sin(a)*(R+r*Math.cos(b)),.2+.95*h*h*h]},
  listening(i,n,t){const k=7,per=n/28;let j=0,q=i;while(j<k-1&&q>=per*(j+1)){q-=per*(j+1);j++}const r=(j+1)/k,a=q/(per*(j+1))*TAU+j,w=Math.sin(r*7-t*4.2);return[Math.cos(a)*r*1.05,w*.13*(1.2-r),Math.sin(a)*r*1.05,.32+.75*clamp(w)]},
  converging(i,n,t){const p=fib(i,n),u=(t*.36)%1,k=u<.45?1:u<.72?1-ease((u-.45)/.27):ease((u-.72)/.28),d=.04+1.02*Math.max(0,k+(((i*37)%17)/17-.5)*.3*Math.sin(k*3.14));return[p[0]*d,p[1]*d,p[2]*d,.42+.4*(1-k)]}};
function dots(host,cv,shape,{n=420,cy=.5,scale=.4,onShape}={}){
  const X=cv.getContext('2d'),P=new Float32Array(n*4);let cur=null,prev=null,mix=1,mx=-1e4,my=-1e4,col='#fff',hot='#fc8';
  const proj=(p,ry,rx)=>{const a=Math.cos(ry),b=Math.sin(ry),x=p[0]*a+p[2]*b,z=p[2]*a-p[0]*b,c=Math.cos(rx),s=Math.sin(rx),y=p[1]*c-z*s,w=z*c+p[1]*s,f=2.8/(2.8-w);return[x*f,y*f,w]},tilt=k=>k==='listening'?-.85:k==='drafting'?-.6:-.28;
  const f=add(host,{cv,theme(){col=hsl('paper');hot=hsl('beacon-on-night');f.dirty=true},sync(){const s=shape();if(s!==cur){prev=cur??s;cur=s;mix=prev===s?1:0;onShape?.(s);f.dirty=true;kick()}},
    tick(dt,t,once){if(cur===null)f.sync();const s=cv.width/f.W;X.setTransform(s,0,0,s,0,0);X.clearRect(0,0,f.W,f.H);mix=once?1:Math.min(1,mix+dt/1.15);
      const ox=f.W/2,oy=f.H*cy,R=Math.min(f.W,f.H)*scale;
      for(let i=0;i<n;i++){const dl=((i*7919)%n)/n*.35,m=ease(clamp((mix-dl)/.65));let a=SH[cur](i,n,t),b=a,q=proj(a,t*.45,tilt(cur));
        if(m<1){b=SH[prev](i,n,t);const z=proj(b,t*.45,tilt(prev)),w=1+.45*Math.sin(m*3.14);q=[lerp(z[0],q[0],m)*w,lerp(z[1],q[1],m)*w,lerp(z[2],q[2],m)]}
        const j=i*4,gx=q[0]*R,gy=q[1]*R;if(once){P[j]=gx;P[j+1]=gy}else{let dx=P[j]-(mx-ox),dy=P[j+1]-(my-oy),d=dx*dx+dy*dy,fx=(gx-P[j])*210,fy=(gy-P[j+1])*210;if(d<3600){const k=(1-d/3600)*3600/(Math.sqrt(d)+6);fx+=dx*k;fy+=dy*k}
          P[j+2]=(P[j+2]+fx*dt)*Math.exp(-21*dt);P[j+3]=(P[j+3]+fy*dt)*Math.exp(-21*dt);P[j]+=P[j+2]*dt;P[j+1]+=P[j+3]*dt}
        const g=lerp(b[3],a[3],m);X.fillStyle=g>.85?hot:col;X.globalAlpha=clamp(g*(.68+.45*q[2]));X.beginPath();X.arc(ox+P[j],oy+P[j+1],Math.max(.5,1.35*(1+.38*q[2])),0,TAU);X.fill()}X.globalAlpha=1}});
  feel(host,(x,y)=>{mx=x;my=y},()=>{mx=my=-1e4});f.theme();f.sync();return f}
function radar(btn){const wrap=btn.parentElement,disc=wrap.firstElementChild;if(!disc)return;const cv=el('canvas','fx-cv');cv.setAttribute('aria-hidden','true');disc.insertBefore(cv,disc.firstChild);
  dots(wrap,cv,()=>/Scanning/.test(btn.textContent)?'converging':/found/.test(btn.textContent)?'listening':'searching',{n:460,scale:.41})}
function thinking(before,h,shape,say){const box=el('div','fx-dots');box.style.height=h+'px';box.setAttribute('role','status');const cv=el('canvas','fx-cv');cv.setAttribute('aria-hidden','true');const p=el('p');p.append(el('span','fx-shim'));box.append(cv,p);before.before(box);
  dots(box,cv,shape,{cy:.43,scale:.33,n:360,onShape:s=>{p.firstChild.textContent=say[s]}});return box}

/* ---------- Settings switch ---------- */
const on=()=>localStorage.getItem('lighthouse.fx')!=='off';
function toggle(sec){const b=el('section','glass mt-4 rounded-[26px] p-6 fx-toggle',`<div><p class="poster" style="font-size:1.05rem">Showpiece effects</p><p class="text-[12.5px] font-light text-muted-foreground" style="margin-top:4px">${on()?'On. Turn them off to save battery.':'Off. Turn them on for water, frost, glass and dots.'}</p></div><button type="button">${on()?'Turn off':'Turn on'}</button>`);b.id='fx-toggle';
  $('button',b).onclick=()=>{localStorage.setItem('lighthouse.fx',on()?'off':'on');location.reload()};sec.before(b)}

/* ---------- Mounting: follow the app's screens ---------- */
const done=new WeakSet(),once=(e,f)=>{if(e&&!done.has(e)){done.add(e);try{f(e)}catch(x){console.error('fx',x)}}};
function scan(){
  for(const h of [...live.keys()])if(!h.isConnected)drop(h);
  const p=path(),main=$('main');if(!main)return;
  if(p==='/settings'&&!$('#fx-toggle')){const s=$('main section.glass');if(s)toggle(s)}
  if(p.startsWith('/opportunities/')){const h=$('main aside button[aria-label="Apply to this brief"]');if(h)h.parentElement.dataset.swipeIgnore=''}
  if(!on())return;
  if(p==='/'){once($('h1.wordmark',main)?.closest('section'),water);once($$('h2.studio-heading',main).find(h=>h.textContent==='Closing soon')?.closest('section'),frost)}
  else if(p==='/applications')once($('article',main)?.parentElement,folders);
  else if(p.startsWith('/briefs'))once($('input[placeholder="Search briefs"]',main)?.closest('[data-swipe-ignore]'),briefFilters);
  else if(p==='/daily'){once($('select[aria-label="Category"]',main),dailyFilters);
    const sk=$('.animate-pulse',main)?.parentElement;once(sk,e=>{const b=thinking(e,210,()=>'reading',{reading:"Reading today's jobs…"});b.style.marginTop='24px';b.dataset.fxWhile='sk'});if(!sk)$$('[data-fx-while=sk]',main).forEach(e=>{drop(e);e.remove()})}
  else if(p==='/scan')once($('button[aria-label="Run an aerial scan"]',main),radar);
  else if(p==='/settings')once($('main section.glass'),s=>{flute($('#fx-toggle')||s,190,'Your name, behind the glass. Slide a finger across.');const b=$('.fx-flute',main);if(b)b.style.marginTop='22px'});
  else if(p.startsWith('/opportunities/')){const a=$('main aside');if(a){
    const h=$('button[aria-label="Apply to this brief"]',a);if(h)h.parentElement.dataset.swipeIgnore='';if(!h)$$('.fx-flute',a).forEach(e=>{if(e.dataset.at===p&&db('Application').some(x=>p.endsWith('/'+x.opportunity_id))){const b=thinking(e,168,()=>'converging',{converging:'Signed and sealed'});b.style.marginBottom='14px';setTimeout(()=>{drop(b);b.remove()},2200)}drop(e);e.remove()});once(h,()=>flute(h.parentElement.parentElement,168,'Swipe below to clear the glass and sign',()=>{const r=h.parentElement.getBoundingClientRect(),q=h.getBoundingClientRect();return clamp((q.left-r.left)/Math.max(1,r.width-q.width-2))}));$$('.fx-flute',a).forEach(e=>{e.style.marginBottom='14px';e.dataset.at=p});
    const busy=$$('button',a).find(b=>/Claude is writing/.test(b.textContent)),sign=/Signing your application/.test(a.textContent),box=$('[data-fx-while=work]',a);
    if((busy||sign)&&!box){const host=busy?busy.parentElement:$$('div',a).find(d=>d.children.length<3&&/^Signing your application$/.test(d.textContent.trim()));if(host){const t0=Date.now(),b=thinking(host,200,()=>sign?'converging':Date.now()-t0<2600?'reading':Date.now()-t0<5200?'weighing':'drafting',{reading:'Reading the brief…',weighing:'Weighing your details…',drafting:'Drafting your letter…',converging:'Signing and sealing…'});b.dataset.fxWhile='work';const iv=setInterval(()=>{const f=live.get(b);f?f.sync():clearInterval(iv)},700)}}
    else if(!(busy||sign)&&box){drop(box);box.remove()}}}
  for(const f of live.values())f.sync?.();kick()}
let q=0;const later=()=>{if(!q)q=setTimeout(()=>{q=0;scan()},50)};
const own=n=>n.nodeType===1&&/(^|\s)fx-/.test(n.className?.baseVal??n.className??'');
function start(){syncVars();new MutationObserver(ms=>{for(const m of ms){const t=m.target.nodeType===1?m.target:m.target.parentElement;if(!t?.closest('.fx-frost,.fx-folders,.fx-sb,.fx-dots,.fx-flute,.fx-open,.fx-note,[role=timer],[aria-label^="Clos"]')&&![...m.addedNodes].some(own)){later();return}}}).observe($('#root'),{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-pressed','class']});
  addEventListener('hashchange',later);addEventListener('lighthouse:theme',()=>{syncVars();setTimeout(()=>{syncVars();for(const f of live.values())f.theme?.();kick()},30)});later()}
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',start):start();
})();
