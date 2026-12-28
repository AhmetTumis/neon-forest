// ?real=1 on a screen: the wood is drawn in linear light and developed once, at the very end, as a camera would. Never in the headset, where every
// material still finishes its own colour (see finish() in glsl.js).   ?bloom=0 leaves out the glow of the lens, ?exposure=fixed the exposure that follows the light
import * as THREE from 'three';
import { COMMON, FRAG_OUT, U, linear } from './glsl.js';
const q = new URLSearchParams(location.search),
  LEVELS = 5,
  BLOOM = 0.04, // how much of the light the lens spreads
  WIDE = 0.6, // how much of each size of glow comes from the next wider one
  LUM = 64, // the small picture the exposure is read from
  KEY = -5.5, // what counts as an ordinary night: the average log2 of the light in the wood
  FOLLOW = 0.5, // how much of a difference is evened out: a dark place must stay a darker place
  MOST = 1.5, // stops, when it gets brighter
  OPEN = 0.35; // and when it gets darker: the deep wood is lit by what glows there, and stays dark in between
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
    this.hdr = target(1, 1, { depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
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
      this.meter = pass(METER, { t: { value: this.hdr.texture }, uEye: U.uEye, uLight: U.uLight });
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
        tHdr: { value: this.hdr.texture },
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
    if (this.hdr.width === x && this.hdr.height === y) return;
    this.hdr.setSize(x, y);
    this.glow.forEach((t, i) => t.setSize(Math.max(1, x >> (i + 1)), Math.max(1, y >> (i + 1))));
  }
  // make the programs for this kind of picture while the page is still loading
  warm(scene, camera) {
    this.on = true;
    linear(true);
    this.r.setRenderTarget(this.hdr);
    this.r.compile(scene, camera);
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
      { hdr, glow } = this,
      ac = r.autoClear;
    this.on = true;
    linear(true);
    this.fit();
    over = over.filter((o) => o?.visible);
    for (const o of over) o.visible = false;
    r.setRenderTarget(hdr);
    r.render(scene, camera);
    for (const o of over) o.visible = true;
    r.autoClear = false;
    glow.forEach((t, i) => this.draw(i ? this.down : this.first, t, i ? glow[i - 1] : hdr));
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
    for (const t of [this.hdr, ...this.glow, ...(this.fixed ? [] : [this.lum, ...this.exp])]) t.dispose();
    this.fresh = true;
  }
}
