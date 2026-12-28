// ?real=1 on a screen: the wood is drawn in linear light and developed once, at the very end, as a camera would. Never in the headset, where every
// material still finishes its own colour (see finish() in glsl.js).   ?bloom=0 leaves out the glow of the lens, ?exposure=fixed the exposure that follows the light
// Each frame is drawn smaller than the screen and a fraction of a dot aside, and the full picture is put together from many of them (RESOLVE).   ?taa=0 draws it whole, with MSAA
// ?internal=0.65 fixes how much smaller; otherwise fluid() in main.js chooses, and ?bench=1 takes 0.65
import * as THREE from 'three';
import { COMMON, FRAG_OUT, U, linear } from './glsl.js';
import { taa } from './lean.js';
import { benching } from './hud.js';
const q = new URLSearchParams(location.search),
  LEVELS = 5,
  BLOOM = 0.04, // how much of the light the lens spreads
  WIDE = 0.6, // how much of each size of glow comes from the next wider one
  LUM = 64, // the small picture the exposure is read from
  KEY = -5.5, // what counts as an ordinary night: the average log2 of the light in the wood
  FOLLOW = 0.5, // how much of a difference is evened out: a dark place must stay a darker place
  MOST = 1.5, // stops, when it gets brighter
  OPEN = 0.35, // and when it gets darker: the deep wood is lit by what glows there, and stays dark in between
  HALTON = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => [halton(i, 2) - 0.5, halton(i, 3) - 0.5]); // where in its dot each of eight frames looks
function halton(i, b) {
  let r = 0;
  for (let f = 1 / b; i; i = Math.floor(i / b), f /= b) r += f * (i % b);
  return r;
}
const VS = 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }',
  target = (w, h, o) =>
    new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      ...o,
    }),
  pass = (fs, uniforms, o) =>
    new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: 'varying vec2 vU;' + fs,
      uniforms,
      depthTest: false,
      depthWrite: false,
      ...o,
    });
// 13 looks in five overlapping squares, so that nothing small flickers on its way down. The first time each square counts less the brighter it is: one hot pixel is not a lamp
const DOWN = /* glsl */ `uniform sampler2D t; uniform vec2 uPx;
  vec3 s(float x,float y){ return texture2D(t,vU+vec2(x,y)*uPx).rgb; }
  void main(){ vec3 a=s(-2.,2.),b=s(0.,2.),c=s(2.,2.),d=s(-2.,0.),e=s(0.,0.),f=s(2.,0.),g=s(-2.,-2.),h=s(0.,-2.),i=s(2.,-2.);
    vec3 m=(s(-1.,1.)+s(1.,1.)+s(-1.,-1.)+s(1.,-1.))*.25, A=(a+b+d+e)*.25, B=(b+c+e+f)*.25, C=(d+e+g+h)*.25, D=(e+f+h+i)*.25;
#ifdef FIRST
#define W(x) 1./(1.+4.*dot(x,vec3(.2126,.7152,.0722)))
    float w=.5*W(m), wa=.125*W(A), wb=.125*W(B), wc=.125*W(C), wd=.125*W(D); gl_FragColor=vec4((m*w+A*wa+B*wb+C*wc+D*wd)/(w+wa+wb+wc+wd),1.);
#else
    gl_FragColor=vec4(m*.5+(A+B+C+D)*.125,1.);
#endif
  }`,
  UP = /* glsl */ `uniform sampler2D t; uniform vec2 uPx; vec3 s(float x,float y){ return texture2D(t,vU+vec2(x,y)*uPx).rgb; }
  void main(){ gl_FragColor=vec4((s(0.,0.)*4.+(s(1.,0.)+s(-1.,0.)+s(0.,1.)+s(0.,-1.))*2.+s(1.,1.)+s(-1.,1.)+s(1.,-1.)+s(-1.,-1.))/16.,${WIDE}); }`,
  // your own eyes (uEye) and the brightness you chose are taken out again, or the camera would undo them
  METER = /* glsl */ `uniform sampler2D t; uniform float uEye,uLight;
  void main(){ float s=0.; for(int y=0;y<4;y++) for(int x=0;x<4;x++) s+=log2(max(dot(textureLod(t,vU+(vec2(x,y)-1.5)/${4 * LUM}.,0.).rgb,vec3(.2126,.7152,.0722))/(uEye*uLight),1e-4)); gl_FragColor=vec4(s/16.); }`,
  // quick to close when it gets brighter, slow to open in the dark: nine tenths and more of the way in 1.5 s and in 6 s.   Something you ate never makes it close
  ADAPT = /* glsl */ `uniform sampler2D t,tWas; uniform float uDt,uTrip;
  void main(){ float was=texelFetch(tWas,ivec2(0),0).r, to=clamp((${KEY.toFixed(2)}-textureLod(t,vec2(.5),${Math.log2(LUM)}.).r)*${FOLLOW.toFixed(2)},-${MOST},${OPEN}); to=max(to,to*(1.-uTrip));
    gl_FragColor=vec4(uDt<0.?to:mix(was,to,1.-exp(-uDt*3./(to<was?1.5:6.)))); }`;

// What the frames before have gathered (tWas: YCoCg, evened out by EVEN so that one hot dot cannot flicker, and in a how much of the sky shows) is fetched from where each point was
// then, held to what its neighbourhood looks like now, and a little of this frame is added: more where a sample fell close by, more where wind or waves move things
const EVEN = 4,
  SMALL = 'ivec2(floor(vU*uIn+uJit))',
  RESOLVE = /* glsl */ `uniform sampler2D tNow,tDepth,tWas; uniform vec2 uIn,uOut,uJit; uniform mat4 uBack; uniform float uCut,uNear,uFar;
  vec3 pack(vec3 c){ c=min(max(c,0.),99.); c/=1.+${EVEN}.*dot(c,vec3(.25,.5,.25)); return vec3(dot(c,vec3(.25,.5,.25)),.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b)); }
  void main(){ vec2 p=vU*uIn+uJit, k=uOut/uIn; ivec2 c=${SMALL}, hi=ivec2(uIn)-1; vec4 m1=vec4(0.), m2=vec4(0.), sum=vec4(0.); float ws=0., wm=0., d=1., stir=0.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ ivec2 q=clamp(c+ivec2(x,y),ivec2(0),hi); vec4 s=texelFetch(tNow,q,0); float z=texelFetch(tDepth,q,0).r, a=fract(s.a); a=2.*min(a,1.-a);
      vec4 v=vec4(pack(s.rgb),z==1.&&a<.1?1.:0.); vec2 o=(vec2(q)+.5-p)*k; float w=exp(-2.29*dot(o,o)); sum+=v*w; ws+=w; wm=max(wm,w); m1+=v; m2+=v*v; d=min(d,z); stir=max(stir,a); }
    vec4 now=sum/ws, h=uBack*vec4(vU*2.-1.,d*2.-1.,1.); vec2 u=h.xy/h.w*.5+.5; if(uCut>.5||h.w<=0.||u!=clamp(u,0.,1.)){ gl_FragColor=now; return; }
    // Catmull-Rom in five looks: the picture is fetched again every frame, and anything softer would melt it
    vec2 x=u*uOut, t1=floor(x-.5)+.5, f=x-t1, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2, a=(t1-1.)/uOut, b=(t1+w2/w12)/uOut, e=(t1+2.)/uOut;
    vec4 was=(texture2D(tWas,b)*w12.x+texture2D(tWas,vec2(a.x,b.y))*w0.x+texture2D(tWas,vec2(e.x,b.y))*w3.x)*w12.y+(texture2D(tWas,vec2(b.x,a.y))*w0.y+texture2D(tWas,vec2(b.x,e.y))*w3.y)*w12.x;
    was/=(w12.x+w0.x+w3.x)*w12.y+(w0.y+w3.y)*w12.x;
    float move=min(length((u-vU)*uOut),1.), L=2.*uNear*uFar/(uFar+uNear-(d*2.-1.)*(uFar-uNear)); stir/=1.+L*.08;      // the same breeze moves a far leaf by less than a dot
    m1/=9.; vec4 r=sqrt(max(m2/9.-m1*m1,0.))*mix(2.,1.,max(move,stir))+1e-4, g=was-m1; vec3 n=abs(g.rgb/r.rgb); g.rgb/=max(max(n.r,max(n.g,n.b)),1.); g.a=clamp(g.a,-r.a,r.a);
    gl_FragColor=mix(m1+g,now,max(mix(.06,.16,move)*max(wm,.1),stir*.30)); }`,
  // back to plain light, with the depth of this frame beneath it for what is still to come
  SPREAD = /* glsl */ `uniform sampler2D tWas,tDepth; uniform vec2 uIn,uJit;
  void main(){ vec4 s=texelFetch(tWas,ivec2(gl_FragCoord.xy),0); float t=s.x-s.z; vec3 c=max(vec3(t+s.y,s.x+s.z,t-s.y),0.); gl_FragColor=vec4(c/max(1.-${EVEN}.*dot(c,vec3(.25,.5,.25)),.002),clamp(s.a,0.,1.));
    gl_FragDepth=texelFetch(tDepth,clamp(${SMALL},ivec2(0),ivec2(uIn)-1),0).r; }`;
const STARS = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.DstAlphaFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  depthTest: false,
};

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.bloom = q.get('bloom') !== '0';
    this.fixed = q.get('exposure') === 'fixed';
    this.on = false;
    this.fresh = true; // the first look at a place is exposed for at once
    this.size = new THREE.Vector2();
    this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.hdr = target(1, 1, { depthBuffer: true, samples: taa ? 0 : 4, depthTexture: new THREE.DepthTexture(1, 1) });
    this.pic = this.hdr; // the whole picture, at the size of the screen
    this.scale = 1;
    if (taa) {
      const v = +q.get('internal');
      this.pinned = v > 0 || benching;
      this.scale = v > 0 ? Math.min(Math.max(v, 0.25), 1) : benching ? 0.65 : 0.75;
      this.pic = target(1, 1, { depthBuffer: true });
      this.was = [target(1, 1), target(1, 1)];
      this.n = 0;
      this.vp = new THREE.Matrix4();
      this.vpWas = new THREE.Matrix4();
      this.eye = new THREE.Vector3();
      this.plain = new THREE.Matrix4();
      const u = {
        tNow: { value: this.hdr.texture },
        tDepth: { value: this.hdr.depthTexture },
        tWas: { value: null },
        uIn: { value: new THREE.Vector2() },
        uOut: { value: this.size },
        uJit: { value: new THREE.Vector2() },
        uBack: { value: new THREE.Matrix4() },
        uCut: { value: 1 },
        uNear: { value: 1 },
        uFar: { value: 1 },
      };
      this.resolve = pass(RESOLVE, u);
      this.spread = pass(SPREAD, u, { depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true });
      this.cut = true; // nothing gathered yet, or nothing that still holds
      document.addEventListener('visibilitychange', () => (this.cut = true));
    }
    this.glow = this.bloom ? Array.from({ length: LEVELS }, () => target(1, 1)) : [];
    const px = () => ({ t: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.first = pass(DOWN, px(), { defines: { FIRST: '' } });
    this.down = pass(DOWN, px());
    this.up = pass(UP, px(), { transparent: true });
    if (!this.fixed) {
      this.lum = target(LUM, LUM, { generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter });
      // whole floats: with half of them a slow step would be too small to count, and the exposure would stick
      const one = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
      this.exp = [target(1, 1, one), target(1, 1, one)];
      this.meter = pass(METER, { t: { value: this.pic.texture }, uEye: U.uEye, uLight: U.uLight });
      this.adapt = pass(ADAPT, {
        t: { value: this.lum.texture },
        tWas: { value: null },
        uDt: { value: 0 },
        uTrip: U.uTrip,
      });
    }
    this.last = new THREE.ShaderMaterial({
      uniforms: {
        ...U,
        tHdr: { value: this.pic.texture },
        tGlow: { value: this.glow[0]?.texture },
        tExp: { value: null },
      },
      defines: { ...(this.bloom ? { GLOW: '' } : {}), ...(this.fixed ? { FIXED: '' } : {}) },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec2 vU; varying float vE; uniform sampler2D tExp;
      void main(){ vU=uv; vE=1.;
#ifndef FIXED
        vE=exp2(texelFetch(tExp,ivec2(0),0).r);
#endif
        gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader:
        '#define FRAG\n' +
        COMMON +
        FRAG_OUT +
        /* glsl */ `varying vec2 vU; varying float vE; uniform sampler2D tHdr,tGlow;
      void main(){ vec3 c=texelFetch(tHdr,ivec2(gl_FragCoord.xy),0).rgb;
#ifdef GLOW
        c=mix(c,texture2D(tGlow,vU).rgb,${BLOOM});
#endif
        film(c*vE,1.); }`,
    });
  }
  // the same size as the picture on the screen, whoever changed it: fluid(), the window or the benchmark. setSize() lets go of the old one
  fit() {
    const { x, y } = this.r.getDrawingBufferSize(this.size);
    if (taa) {
      const w = Math.round(x * this.scale),
        h = Math.round(y * this.scale);
      if (this.hdr.width !== w || this.hdr.height !== h) this.hdr.setSize(w, h);
    }
    if (this.pic.width === x && this.pic.height === y) return;
    this.pic.setSize(x, y);
    if (taa) {
      for (const t of this.was) t.setSize(x, y);
      this.cut = true;
    }
    this.glow.forEach((t, i) => t.setSize(Math.max(1, x >> (i + 1)), Math.max(1, y >> (i + 1))));
  }
  // one small frame, looked at from a fraction of a dot aside, and with it the full picture
  gather(scene, camera) {
    const { r, hdr, was, vp, eye, plain } = this,
      u = this.resolve.uniforms,
      [x, y] = HALTON[this.n++ % 8],
      quick = this.quick.filter((o) => o.visible),
      e = camera.projectionMatrix.elements;
    u.uIn.value.set(hdr.width, hdr.height);
    u.uJit.value.set(x, y);
    U.uJog.value.setScalar((this.n % 64) * 5.588238);
    plain.copy(camera.projectionMatrix);
    e[8] -= (2 * x) / hdr.width;
    e[9] -= (2 * y) / hdr.height;
    for (const o of quick) o.visible = false;
    r.setRenderTarget(hdr);
    r.render(scene, camera);
    for (const o of quick) o.visible = true;
    camera.projectionMatrix.copy(plain); // aiming, and all else that asks the camera, never sees it move
    this.vpWas.copy(vp);
    vp.multiplyMatrices(plain, camera.matrixWorldInverse);
    u.uBack.value.copy(vp).invert().premultiply(this.vpWas);
    const [a, b, c] = camera.matrixWorld.elements.slice(12);
    if (Math.hypot(a - eye.x, b - eye.y, c - eye.z) > 2) this.cut = true; // nobody walks two metres in a frame
    eye.set(a, b, c);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uCut.value = +this.cut;
    this.cut = false;
    r.autoClear = false;
    u.tWas.value = was[0].texture;
    this.draw(this.resolve, was[1]);
    was.reverse();
    u.tWas.value = was[0].texture;
    this.draw(this.spread, this.pic);
    // Small lights are drawn into the full picture, every frame anew: gathered, they would smear or be taken for flicker. Light adds up, so it does not matter that they come last.
    // Stars ask how much of the sky has shown there and not what this one frame hides, or they would blink between the twigs
    for (const o of quick) {
      if (o.userData.sky) Object.assign(o.material, STARS);
      r.render(o, camera);
      if (o.userData.sky) Object.assign(o.material, { blending: THREE.AdditiveBlending, depthTest: true });
    }
  }
  // make the programs for this kind of picture while the page is still loading
  warm(scene, camera) {
    this.on = true;
    linear(true);
    this.r.setRenderTarget(this.hdr);
    this.r.compile(scene, camera);
    this.quick = [];
    scene.traverse((o) => (o.isPoints || o.userData.quick) && this.quick.push(o));
    this.quick.sort((a, b) => a.renderOrder - b.renderOrder);
    this.r.setRenderTarget(null);
  }
  draw(m, to, from) {
    if (from) {
      m.uniforms.t.value = from.texture;
      m.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
    }
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.quad, this.cam);
  }
  // over: what does not go through finish() and is meant for the screen as it is. It is laid on top of the finished picture
  frame(scene, camera, dt, over) {
    const r = this.r,
      { pic, glow } = this,
      ac = r.autoClear;
    this.on = true;
    linear(true);
    this.fit();
    over = over.filter((o) => o?.visible);
    for (const o of over) o.visible = false;
    if (taa) this.gather(scene, camera);
    else {
      r.setRenderTarget(pic);
      r.render(scene, camera);
    }
    for (const o of over) o.visible = true;
    r.autoClear = false;
    glow.forEach((t, i) => this.draw(i ? this.down : this.first, t, i ? glow[i - 1] : pic));
    for (let i = glow.length - 1; i > 0; i--) this.draw(this.up, glow[i - 1], glow[i]);
    if (!this.fixed) {
      const u = this.adapt.uniforms;
      this.draw(this.meter, this.lum);
      u.tWas.value = this.exp[0].texture;
      u.uDt.value = this.fresh ? -1 : dt;
      this.fresh = false;
      this.draw(this.adapt, this.exp[1]);
      this.exp.reverse();
      this.last.uniforms.tExp.value = this.exp[0].texture;
    }
    this.draw(this.last, null);
    for (const o of over) r.render(o, camera);
    r.autoClear = ac;
  }
  // into the headset: everything is given back, and the materials finish their own colours again
  free() {
    if (!this.on) return;
    this.on = false;
    linear(false);
    const own = [this.hdr, ...this.glow, ...(this.fixed ? [] : [this.lum, ...this.exp])];
    if (taa) own.push(this.pic, ...this.was);
    for (const t of own) t.dispose();
    this.fresh = this.cut = true;
  }
}
