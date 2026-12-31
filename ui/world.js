// The scene: a lone mountain, pierced by natural gaps along the flight path. z is up, metres.
// Lighting is linear and high range; a final pass adds glare, light shafts and film response.
globalThis.makeWorld = canvas => {
  const G = GNC, { sub, norm, clamp } = G.m, T = THREE, col = h => new T.Color(h).convertSRGBToLinear();
  const BONE = col(0xf0dfc0), ICE = new T.Color(0.62, 0.92, 1.25), RUST = new T.Color(1.6, 0.22, 0.04);
  const SUN = new T.Vector3(-0.60, 0.77, 0.19).normalize(), LIT = new T.Vector3(-0.80, 0.42, 0.42).normalize(), S3 = `vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)})`;
  // one sky function lights the scene and colours the haze, so distance dissolves into the light behind it
  const SKY = `vec3 skyc(vec3 v){v=normalize(v);float z=max(v.z,0.),s=max(dot(v,${S3}),0.);vec3 c=mix(vec3(.56,.48,.41),vec3(.27,.275,.29),smoothstep(0.,.24,z));c=mix(c,vec3(.055,.075,.10),smoothstep(.10,.75,z));
    return c*(.80+.30*s)+vec3(1.,.76,.54)*(pow(s,6.)*.16+pow(s,48.)*.34+pow(s,420.)*.9);}`;
  const C = T.ShaderChunk;
  C.fog_pars_vertex = 'varying vec3 fD;'; C.fog_vertex = 'fD=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;';
  C.fog_pars_fragment = 'varying vec3 fD;uniform float fogDensity;' + SKY;
  C.fog_fragment = `{float d=length(fD),lo=.55+.75*exp(-max(fD.z*.5+cameraPosition.z,0.)/16.);gl_FragColor.rgb=mix(skyc(vec3(fD.xy,max(fD.z,0.)*.5)),gl_FragColor.rgb,exp(-pow(d*fogDensity*lo,1.12)));}`;
  const r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(50, 1, 0.1, 2600), rnd = new G.m.Rng(11); scene.fog = new T.FogExp2(0xcc9966, 0.0015); cam.up.set(0, 0, 1);
  const sun = new T.DirectionalLight(new T.Color(1, 0.80, 0.61), 3.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.12; sun.shadow.radius = 2; Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 38, bottom: -38, near: 1, far: 240 });
  const glow = new T.PointLight(new T.Color(0.72, 0.89, 1), 0, 11, 2); scene.add(sun, sun.target, glow);

  // ---------- sky ----------
  const sky = new T.Mesh(new T.SphereGeometry(1900, 64, 40), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;${SKY}float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){return n(p)*.5+n(p*2.1+3.)*.25+n(p*4.3+7.)*.125+n(p*8.7)*.0625;}
    float moon(vec3 v,vec3 m,float r,out float sh){float a=acos(clamp(dot(v,m),-1.,1.));vec3 q=normalize(v-m*dot(v,m))*(a/r);float z=sqrt(max(0.,1.-dot(q,q)));sh=clamp(dot(q+m*-z,-normalize(${S3}+vec3(.5,0.,.1))*-1.),0.,1.)*(.6+.8*fb(q.xz*3.+5.));return 1.-smoothstep(r-.0016,r+.0016,a);}
    void main(){vec3 v=normalize(d);if(v.z<0.){gl_FragColor=vec4(mix(vec3(.19,.165,.145),vec3(.27,.235,.20),max(dot(v,${S3}),0.)),1.);if(v.z<-.02){\n#include <encodings_fragment>\nreturn;}}
    vec3 c=skyc(v);float z=max(v.z,0.02);vec2 p=vec2(atan(v.x,v.y)*2.4,1./(z+.10));float st=smoothstep(.42,.72,fb(vec2(p.x*1.6+p.y*.12,p.y*1.3)));c*=1.+st*.22*smoothstep(.03,.2,v.z);
    float a=acos(clamp(dot(v,${S3}),-1.,1.));c+=vec3(1.,.80,.52)*5.*(1.-smoothstep(.030,.040,a));
    float s1,s2,m1=moon(v,normalize(vec3(-.55,-.8,.36)),.062,s1),m2=moon(v,normalize(vec3(-.30,-.92,.24)),.02,s2);c+=vec3(.30,.25,.20)*(m1*s1+m2*s2)*.8;gl_FragColor=vec4(c,1.);\n#include <encodings_fragment>\n}` }));
  { const env = new T.Scene(), g = new T.PMREMGenerator(r), dome = sky.clone(); dome.geometry = new T.SphereGeometry(50, 48, 32); env.add(dome); scene.environment = g.fromScene(env, 0, 0.1, 100).texture; g.dispose(); }
  scene.add(sky);

  // ---------- noise and tiling textures ----------
  const { hash, vn, ss, H } = G.terrain;
  const pn = (x, y, P, o) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (m, n) => hash((m % P + P) % P + o, (n % P + P) % P - o); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
  // rg: slope, b: height
  const tile = (n, k, f) => { const h = new Float32Array(n * n), d = new Uint8Array(n * n * 4); let lo = 9, hi = -9; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = h[j * n + i] = f(i / n, j / n); lo = Math.min(lo, q); hi = Math.max(hi, q); } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = 4 * (j * n + i), X = h[j * n + (i + 1) % n] - h[j * n + (i + n - 1) % n], Y = h[(j + 1) % n * n + i] - h[(j + n - 1) % n * n + i]; d[q] = clamp(127.5 + X * k * n, 0, 255); d[q + 1] = clamp(127.5 + Y * k * n, 0, 255); d[q + 2] = (h[j * n + i] - lo) / (hi - lo) * 255; d[q + 3] = 255; }
    const t = new T.DataTexture(d, n, n, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const ripT = tile(512, 14, (x, y) => { const w = 1.5 * pn(x * 3, y * 3, 3, 1) + 0.55 * pn(x * 8, y * 8, 8, 5) + 0.12 * pn(x * 24, y * 24, 24, 9), f = (y * 9 + w) % 1, s = f < 0.66 ? f / 0.66 : 1 - (f - 0.66) / 0.34; return s * s * (3 - 2 * s) * (0.45 + 0.75 * pn(x * 5, y * 5, 5, 3)) * 0.55 + 0.035 * pn(x * 90, y * 90, 90, 2); });
  const rockT = tile(512, 9, (x, y) => { let s = 0, w = 0.5, f = 4; for (let i = 0; i < 6; i++) { const q = pn(x * f, y * f, f, i * 7); s += w * (i === 1 || i === 3 ? 1 - Math.abs(2 * q - 1) : q); w *= 0.62; f *= 2; } return s; });

  // ---------- sand ----------
  // a dune: long windward slope, knife crest, short slip face; crests wander and break
  // the valley floor stays below z = 0, where the simulator's ground is; ranges rise beyond it
  const TEX = 'uniform sampler2D uRip,uRock;', NOISE = 'float hh(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}';
  const ROCK = `void rockTex(vec3 p,vec3 N,out vec3 g,out float h,out float h2){vec3 w=pow(abs(N),vec3(4.));w/=w.x+w.y+w.z;vec4 a=texture2D(uRock,p.yz),b=texture2D(uRock,p.xz),c=texture2D(uRock,p.xy),A=texture2D(uRock,mat2(2.6,1.7,-1.7,2.6)*p.yz),B=texture2D(uRock,mat2(2.6,1.7,-1.7,2.6)*p.xz),D=texture2D(uRock,mat2(2.6,1.7,-1.7,2.6)*p.xy);float fd=1.-smoothstep(14.,60.,length(wp-cameraPosition));
      g=(vec3(0.,a.rg-.5)+vec3(0.,A.rg-.5)*.7)*w.x+(vec3(b.r-.5,0.,b.g-.5)+vec3(B.r-.5,0.,B.g-.5)*.7)*w.y+(vec3(c.rg-.5,0.)+vec3(D.rg-.5,0.)*.7)*w.z;h=a.b*w.x+b.b*w.y+c.b*w.z;h2=mix(.5,A.b*w.x+B.b*w.y+D.b*w.z,.25+.75*fd);}
      vec3 rockCol(vec3 p,float h,float h2,float up){float q=p.z+h*.9+nn(p.xy*.10)*2.2,st=nn(vec2(q*1.15,3.))*.55+nn(vec2(q*4.1,7.))*.30+nn(vec2(q*13.,11.))*.15;vec3 c=mix(vec3(.115,.105,.10),vec3(.30,.255,.215),smoothstep(.25,.75,st));c=mix(c,vec3(.24,.17,.125),smoothstep(.6,.85,nn(vec2(q*.45,19.)))*.5);c*=(.62+.62*h)*(.72+.5*h2);return mix(c,vec3(.36,.31,.26),smoothstep(.72,.96,up+(h2-.5)*.35)*.75);}`;
  let shadeFloor; const uT = { value: 0 }, uW = { value: new T.Vector2(1, 0) };
  {
    const N = 720, M = 290, pos = new Float32Array((N + 1) * M * 3), nor = new Float32Array(pos.length), sha = new Float32Array((N + 1) * M), idx = new Uint32Array(N * (M - 1) * 6), n = new T.Vector3(); let ix = 0;
    for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) {
      const a = i / N * 2 * Math.PI, R = 0.5 + 62 * (k / 150) + (k > 130 ? 1.6 * (Math.pow(1.0448, k - 130) - 1) : 0), x = R * Math.cos(a), y = R * Math.sin(a), h = H(x, y), e = Math.max(0.12, R * 0.004), b = i * M + k, q = 3 * b;
      n.set(H(x - e, y) - H(x + e, y), H(x, y - e) - H(x, y + e), 2 * e).normalize(); let sh = 1; const far = R > 90;
      for (let j = 1; j <= 8; j++) { const d = (far ? 6 : 0.9) * j * j ** 0.55, z = h + d * LIT.z / 0.907; sh = Math.min(sh, clamp(1 - (H(x + d * LIT.x, y + d * LIT.y) - z) / (0.05 * d + 0.08), 0, 1)); }
      pos[q] = x; pos[q + 1] = y; pos[q + 2] = h; nor[q] = n.x; nor[q + 1] = n.y; nor[q + 2] = n.z; sha[b] = sh;
      if (i < N && k < M - 1) { idx.set([b, b + 1, b + M, b + 1, b + M + 1, b + M], ix); ix += 6; }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('sh', new T.BufferAttribute(sha, 1)); const occ = new Float32Array(sha.length).fill(1); g.setAttribute('occ', new T.BufferAttribute(occ, 1)); shadeFloor = f => { for (let i = 0; i <= N; i++) for (let k = 0; k < 150; k++) { const b = i * M + k; occ[b] = f(pos[3 * b], pos[3 * b + 1], pos[3 * b + 2]); } g.attributes.occ.needsUpdate = true; }; g.setIndex(new T.BufferAttribute(idx, 1));
    const m = new T.MeshStandardMaterial({ color: new T.Color(0.40, 0.345, 0.29), roughness: 0.94, metalness: 0, envMapIntensity: 0.95 }), sand = new T.Mesh(g, m); sand.receiveShadow = true; scene.add(sand);
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uT, uW, uRip: { value: ripT }, uRock: { value: rockT } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sh,occ;varying vec3 wp,wn;varying float vS,vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position;wn=normal;vS=sh;vO=occ;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wp,wn;varying float vS,vO;uniform float uT;uniform vec2 uW;' + TEX + NOISE + ROCK)
        .replace('#include <normal_fragment_maps>', `
        float dist=length(vViewPosition),flatn=smoothstep(.80,.97,wn.z),patchy=nn(wp.xy*.09),drift;
        {vec2 a=vec2(-wp.x*.5+wp.y*.86,wp.x*.86+wp.y*.5),b=vec2(-wp.x*.62+wp.y*.78,wp.x*.78+wp.y*.62);
        vec4 tA=texture2D(uRip,a*.74),tB=texture2D(uRip,b*.115+.3),g1=texture2D(uRock,wp.xy*1.9),g2=texture2D(uRock,wp.xy*.021);
        float k1=flatn*mix(.35,1.,smoothstep(.25,.7,patchy)),k2=flatn*smoothstep(.3,.75,nn(wp.xy*.04+9.));
        vec2 sa=(tA.rg-.5)*.24*k1,sb=(tB.rg-.5)*.24*k2,sg=(g1.rg-.5)*.16;vec2 gr=vec2(-.5*sa.x+.86*sa.y,.86*sa.x+.5*sa.y)+vec2(-.62*sb.x+.78*sb.y,.78*sb.x+.62*sb.y)+sg;
        normal=normalize(normal-(viewMatrix*vec4(gr,0.,0.)).xyz);
        diffuseColor.rgb*=(.84+.30*g2.b)*(.90+.20*g1.b)*mix(1.,.80+.36*tA.b,k1*.8);diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.80,.70,.62),smoothstep(.55,.9,1.-tB.b)*k2*.55);
        float L=length(uW);vec2 W=uW/max(L,.01),q=vec2(dot(wp.xy,W),dot(wp.xy,vec2(-W.y,W.x)));q.y+=nn(q*.08)*3.;drift=nn(vec2(q.x*.10-uT*L*.09,q.y*1.1))*nn(vec2(q.x*.35-uT*L*.30,q.y*4.5))*nn(q*vec2(.03,.05)-vec2(uT*L*.02,0.))*2.;drift=smoothstep(.22,.8,drift)*min(1.,L*.1)*flatn;
        float up=wn.z,rk=smoothstep(.90,.74,up+(g2.b-.5)*.16)*smoothstep(60.,130.,length(wp.xy));if(rk>0.){vec3 gg;float a1,a2;rockTex(wp*.013,wn,gg,a1,a2);vec3 WN=normalize(wn-gg*.9);normal=normalize(mix(normal,normalize((viewMatrix*vec4(WN,0.)).xyz),rk));diffuseColor.rgb=mix(diffuseColor.rgb,rockCol(wp*vec3(1.,1.,.16),a1,a2,up),rk);}}`)
        .replace('#include <lights_fragment_begin>', C.lights_fragment_begin.replace(/getDirectional\w+\([^;]*;/, x => x + 'directLight.color*=vS;'))
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=vO;reflectedLight.indirectSpecular*=vO;')
        .replace('#include <fog_fragment>', `gl_FragColor.rgb*=mix(.86,1.,vS);{vec3 V=normalize(fD);float back=pow(max(dot(V,${S3}),0.),4.);gl_FragColor.rgb+=vec3(.40,.31,.23)*back*vS*.12;
        vec2 c=floor(wp.xy*70.);float sp=step(.9965,hh(c+floor(V.xy*24.)))*(1.-smoothstep(5.,22.,dist));gl_FragColor.rgb+=vec3(.9,.85,.8)*sp*vS;gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.50,.43,.36)*(.75+.7*back),drift*.26);}
        #include <fog_fragment>`);
    };
  }

  // ---------- weathered stone: strata, cracks and dust, mapped from world position ----------
  const weather = (m, scale, bump, dust = 0.5) => { m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uRock: { value: rockT }, uRip: { value: ripT } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;' + TEX + NOISE).replace('#include <normal_fragment_maps>', `
      {vec3 N=inverseTransformDirection(normal,viewMatrix),w=pow(abs(N),vec3(4.));w/=w.x+w.y+w.z;vec3 p=wp*${scale.toFixed(4)};vec4 a=texture2D(uRock,p.yz),b=texture2D(uRock,p.xz),c=texture2D(uRock,p.xy),A=texture2D(uRock,p.yz*5.3),B=texture2D(uRock,p.xz*5.3),D=texture2D(uRock,p.xy*5.3);
      vec3 g=(vec3(0.,a.rg-.5)+vec3(0.,A.rg-.5)*.6)*w.x+(vec3(b.r-.5,0.,b.g-.5)+vec3(B.r-.5,0.,B.g-.5)*.6)*w.y+(vec3(c.rg-.5,0.)+vec3(D.rg-.5,0.)*.6)*w.z;float h=a.b*w.x+b.b*w.y+c.b*w.z,h2=mix(.5,A.b*w.x+B.b*w.y+D.b*w.z,.25+.75*fd);
      N=normalize(N-g*${bump.toFixed(2)});normal=normalize((viewMatrix*vec4(N,0.)).xyz);
      float st=nn(vec2(p.z*9.+h*1.6,3.))*.5+nn(vec2(p.z*31.+h*2.,7.))*.5,run=nn(vec2((p.x+p.y)*14.,p.z*.9));
      diffuseColor.rgb*=(.72+.42*h)*(.78+.40*h2)*(.80+.36*st)*(1.-.28*smoothstep(.55,.9,run)*(1.-w.z));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.325,.19),${dust.toFixed(2)}*smoothstep(.35,.95,N.z*.8+h2*.35));}`); }; return m; };
  const std = (c, rough = 0.9, metal = 0, o) => new T.MeshStandardMaterial({ color: col(c), roughness: rough, metalness: metal, ...o });
  const put = (geo, m, x, y, z, up = true) => { const o = new T.Mesh(geo, m); if (up) o.rotation.x = Math.PI / 2; o.position.set(x, y, z); scene.add(o); return o; };
  // distant architecture: three blades of dark composite, each with one line of light
  { const shell = std(0x3b4046, 0.32, 0.6); for (const [x, y, h, w] of [[128, 140, 82, 7.5], [146, 143, 58, 5.5], [114, 152, 42, 4.5]]) { const o = new T.Mesh(new T.BoxGeometry(w, 2, h), shell), p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * 0.16 + w * 0.3); p.setY(i, p.getY(i) * 0.5); } o.geometry.computeVertexNormals(); o.position.set(x, y, H(x, y) - 9 + h / 2); o.rotation.z = -1.15; o.add(new T.Mesh(new T.BoxGeometry(0.13, 2.1, h * 0.5), new T.MeshBasicMaterial({ color: ICE.clone().multiplyScalar(1.6) }))); o.children[0].position.set(w * 0.17, 0, h * 0.1); scene.add(o); } }

  // ---------- drone: one continuous shell, twice real size as in the current app ----------
  // Body, arms and motor pods are a single smooth-blended surface, meshed once and coloured in the shader.
  const shellGeo = (() => {
    const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }, A0 = [[0.026, 0.006, 0.003], [0.060, 0.040, 0.0065], [0.092, 0.092, 0.004]], arm = Array.from({ length: 13 }, (_, i) => { const t = i / 12, u = 1 - t; return [0, 1, 2].map(j => u * u * A0[0][j] + 2 * u * t * A0[1][j] + t * t * A0[2][j]); });
    const f = (x, y, z) => {
      const t = clamp((x + 0.128) / 0.246, 0.0001, 0.9999), pr = Math.pow(t, 0.72) * Math.pow(1 - t, 0.52) * 2.33, w = 0.0262 * pr + 1e-4, up = 0.0172 * Math.pow(pr, 0.8) + 1e-4, dn = 0.0098 * Math.pow(pr, 0.8) + 1e-4, zz = z - 0.004 - 0.003 * (0.5 - t), hz = zz > 0 ? up : dn, end = Math.max(-0.128 - x, x - 0.118, 0);
      let d = (Math.pow(Math.pow(Math.abs(y) / w, 1.72) + Math.pow(Math.abs(zz) / hz, 1.72), 1 / 1.72) - 1) * 0.013 * Math.pow(pr + 0.02, 0.8) + end;
      d = -smin(-d, 0.1085 - x, 0.004); const X = Math.abs(x), Yy = Math.abs(y); let a = 1; for (let i = 0; i < 12; i++) { const [px, py, pz] = arm[i], [qx, qy, qz] = arm[i + 1], ex = qx - px, ey = qy - py, k = clamp(((X - px) * ex + (Yy - py) * ey) / (ex * ex + ey * ey), 0, 1), s = (i + k) / 12, r = 0.0102 - 0.0054 * s, h = 1.7, dx = X - px - k * ex, dy = Yy - py - k * ey, dz = (z - pz - k * (qz - pz)) * h; a = Math.min(a, (Math.sqrt(dx * dx + dy * dy + dz * dz) - r) / 1.2); }
      d = smin(d, a, 0.013); const nx = x - Math.sign(x || 1) * 0.092, ny = Yy - 0.092, sx = nx < 0 ? 0.037 : 0.0112; const pod = (Math.sqrt((nx / sx) ** 2 + (ny / 0.0079) ** 2 + ((z - 0.0060) / 0.0078) ** 2) - 1) * 0.0078; d = smin(d, pod, 0.006); return Math.max(d, z - 0.0132 - (Math.abs(y) < 0.05 ? 1 : 0));
    };
    const s = 0.0017, x0 = -0.134, y0 = -0.108, z0 = -0.013, nx = 152, ny = 128, nz = 26, L = nx * ny, v = new Float32Array(L * nz); for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[i + j * nx + k * L] = f(x0 + i * s, y0 + j * s, z0 + k * s);
    const id = new Int32Array(L * nz).fill(-1), P = [], X = [], ed = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], co = [0, 1, nx, nx + 1, L, L + 1, L + nx, L + nx + 1];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const q = i + j * nx + k * L; let a = 0, b = 0, c = 0, n = 0; for (const [m, o] of ed) { const A = v[q + co[m]], B = v[q + co[o]]; if (A > 0 === B > 0) continue; const t = A / (A - B); a += (m & 1) + t * ((o & 1) - (m & 1)); b += (m >> 1 & 1) + t * ((o >> 1 & 1) - (m >> 1 & 1)); c += (m >> 2) + t * ((o >> 2) - (m >> 2)); n++; } if (n) { id[q] = P.length / 3; P.push(x0 + (i + a / n) * s, y0 + (j + b / n) * s, z0 + (k + c / n) * s); } }
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = i + j * nx + k * L, a = v[q] < 0; for (const [d, b, c] of [[1, nx, L], [nx, L, 1], [L, 1, nx]]) { if (a === v[q + d] < 0) continue; const A = id[q], B = id[q - b], C = id[q - b - c], D = id[q - c]; a ? X.push(A, B, C, A, C, D) : X.push(A, C, B, A, D, C); } }
    const N = new Float32Array(P.length), e = 0.0009; for (let i = 0; i < P.length; i += 3) { for (let it = 0; it < 2; it++) { const [x, y, z] = [P[i], P[i + 1], P[i + 2]]; let a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(a, b, c) || 1, d = clamp(f(x, y, z) / (l / (2 * e)), -s / 2, s / 2); a /= l; b /= l; c /= l; P[i] -= a * d; P[i + 1] -= b * d; P[i + 2] -= c * d; N[i] = a; N[i + 1] = b; N[i + 2] = c; } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setIndex(X); return g;
  })();
  const uMark = { mA: { value: Array.from({ length: 24 }, () => new T.Vector4()) }, mB: { value: Array.from({ length: 24 }, () => new T.Vector4()) }, mN: { value: Array.from({ length: 24 }, () => new T.Vector3()) }, mC: { value: 0 } }; // scratches from damage.js
  const shellMat = new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.24 }); shellMat.extensions = { derivatives: true }; shellMat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uMark);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 op;').replace('#include <begin_vertex>', '#include <begin_vertex>\nop=position;');
    // porcelain above the shut-line, gloss black below it and across the visor; a hairline of light wraps the tail
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 op;uniform vec4 mA[24],mB[24];uniform vec3 mN[24];uniform int mC;float h1(float x){return fract(sin(x*91.7)*4375.5);}
      // bare metal and torn coating along each streak: many fine parallel lines, deepest in the middle
      vec2 scuffs(){vec2 o=vec2(0.);for(int i=0;i<24;i++){if(i>=mC)break;vec3 a=mA[i].xyz,b=mB[i].xyz,n=mN[i],q=op-a,ab=b-a;float away=abs(dot(q,n));if(away>.013)continue;q-=n*dot(q,n);float L=length(ab),t=dot(q,ab)/(L*L);if(t<-.05||t>1.05)continue;vec3 side=normalize(cross(n,ab));float u=dot(q,side),w=mA[i].w,k=mB[i].w;
        float env=(1.-smoothstep(.5*w,w,abs(u)))*smoothstep(-.05,.12,t)*(1.-smoothstep(.75,1.05,t))*(1.-smoothstep(.008,.013,away)),id=floor(u/.00042)+float(i)*37.,line=step(.45,h1(id))*smoothstep(h1(id+3.)*.5-.1,h1(id+3.)*.5,t)*(1.-smoothstep(1.-h1(id+7.)*.5,1.1-h1(id+7.)*.5,t));
        o=max(o,vec2(env*k*line,env*k));}return o;}
      float edge(float d){float w=max(fwidth(d),1e-5);return smoothstep(-w,w,d);}`)
      .replace('#include <color_fragment>', `float ay=abs(op.y),body=1.-smoothstep(.030,.034,ay),cut=op.z-(.0030+.05*max(0.,op.x-.03)-.02*max(0.,-op.x-.05)),visor=op.x-(.066+.55*ay-.9*max(0.,op.z-.012)),white=mix(edge(op.z-.0015),edge(cut),body)*(1.-edge(visor));
        float gap=max(1.-edge(abs(cut)-.00035),1.-edge(abs(visor)-.00035))*body,spine=(1.-edge(ay-.0042+.03*max(0.,op.x+.02)))*edge(.028-op.x)*edge(op.x+.098)*edge(op.z-.008);white*=1.-spine;
        // underneath: a tapered titanium keel set into the gloss black, a hatch seam and a few cooling slits
        float low=(1.-edge(op.z-.0005))*body,kw=.0088*smoothstep(-.098,-.045,op.x)*(1.-.45*smoothstep(-.01,.062,op.x)),keel=(1.-edge(ay-kw))*edge(op.x+.094)*(1.-edge(op.x-.060))*low,seam=(1.-edge(abs(op.x+.012)-.0003))*keel,
          slit=(1.-edge(abs(fract((op.x+.066)/.0062)-.5)*.0062-.0008))*edge(op.x+.066)*(1.-edge(op.x+.035))*(1.-edge(ay-.0050));white=max(white,keel*(1.-seam)*(1.-slit));
        diffuseColor.rgb=mix(vec3(.011,.013,.015),vec3(.15,.16,.17),white)*(1.-.9*gap*white);vec2 sc=scuffs();diffuseColor.rgb=mix(mix(diffuseColor.rgb,vec3(.17,.155,.14),sc.y*.55),vec3(.66,.64,.60),sc.x);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(.20,.40,white),.62,sc.y);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(.6*white,.75,sc.x);')
      .replace('#include <emissivemap_fragment>', `float ln=(1.-edge(abs(cut-.0019)-.00042))*(1.-smoothstep(-.075,-.02,op.x))*body;totalEmissiveRadiance+=vec3(1.9,2.7,3.4)*ln;
        float px=op.x-sign(op.x)*.092,pod=(1.-edge(abs(ay-.092)-.00055))*smoothstep(-.031,-.022,px)*(1.-smoothstep(-.010,-.004,px))*(1.-edge(op.z)),rail=(1.-edge(abs(ay-kw-.0011)-.00038))*low*smoothstep(-.092,-.080,op.x)*(1.-smoothstep(-.060,-.012,op.x));totalEmissiveRadiance+=vec3(1.5,2.2,2.8)*max(pod,rail);`).replace('#include <dithering_fragment>', 'gl_FragColor.rgb=min(gl_FragColor.rgb,vec3(12.));');
  };
  // a scimitar blade pair: broad swept root, fine raked tip, real twist
  const bladeGeo = (() => { const P = [], X = [], n = 22; for (const s of [1, -1]) { const o = P.length / 3; for (let i = 0; i <= n; i++) { const t = i / n, r = 0.0045 + 0.059 * t, c = 0.0118 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.16 + 0.8 * t)), 0.7) * (1 - 0.45 * t), a = 0.34 * t * t - 0.10 * Math.sin(Math.PI * t), tw = 0.62 - 0.46 * t; for (const u of [-0.5, 0, 0.5]) { const y = u * c, x = r, ca = Math.cos(a), sa = Math.sin(a), yy = y * Math.cos(tw); P.push(s * (x * ca + yy * sa), s * (-x * sa + yy * ca), y * Math.sin(tw) + 0.0009 * (1 - 4 * u * u) + 0.002 * t * t); } if (i < n) for (const k of [0, 1]) { const b = o + i * 3 + k; X.push(b, b + 3, b + 1, b + 1, b + 3, b + 4); } } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(X); g.computeVertexNormals(); return g; })();
  const blur = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), d = x.createImageData(256, 256); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const r = Math.hypot(i - 127.5, j - 127.5) / 126, a = Math.atan2(j - 127.5, i - 127.5) + 0.5 * r * r, k = 4 * (j * 256 + i), w = Math.pow(0.5 + 0.5 * Math.cos(2 * a), 3); d.data[k] = d.data[k + 1] = d.data[k + 2] = 255; d.data[k + 3] = 255 * ss(1, 0.975, r) * ss(0.12, 0.3, r) * (0.10 + 0.30 * w * (1 - 0.4 * r) + 0.34 * ss(0.93, 0.985, r)); } x.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.anisotropy = 8; return t; })();
  const props = [], mk = ghost => {
    const g = new T.Group(), gm = new T.MeshBasicMaterial({ color: BONE, transparent: true, opacity: 0.22, depthWrite: false }), m = (c, a, b) => ghost ? gm : std(c, a, b), add = (geo, mat, x, y, z, rx = 0, ry = 0) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.castShadow = !ghost; g.add(o); return o; };
    add(shellGeo, ghost ? gm : shellMat, 0, 0, 0); if (ghost) { g.scale.setScalar(2); scene.add(g); return g; }
    // one eye: a flush lens behind a machined ring
    const steel = m(0x9ea4a8, 0.24, 1), HP = Math.PI / 2; add(new T.SphereGeometry(0.0062, 40, 24), new T.MeshPhysicalMaterial({ color: 0x020406, roughness: 0.12, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.14 }), 0.1055, 0, 0.0043); add(new T.TorusGeometry(0.0054, 0.0004, 12, 56), steel, 0.1088, 0, 0.0043, 0, HP);
    // the second eye looks down
    add(new T.SphereGeometry(0.0046, 32, 20), new T.MeshPhysicalMaterial({ color: 0x020406, roughness: 0.12, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.14 }), 0.034, 0, -0.0036); add(new T.TorusGeometry(0.0043, 0.00045, 12, 48), steel, 0.034, 0, -0.0062);
    const bladeM = new T.MeshStandardMaterial({ color: col(0x15181b), roughness: 0.32, metalness: 0.2, side: T.DoubleSide, transparent: true });
    G.vehicle.mx.forEach((x, i) => { const X = x * 0.092, Z = G.vehicle.my[i] * 0.092; add(new T.CylinderGeometry(0.0072, 0.0077, 0.0036, 48), steel, X, Z, 0.0154, HP); add(new T.SphereGeometry(0.0043, 28, 14), m(0x121417, 0.25, 0.4), X, Z, 0.0178).scale.z = 0.75;
      const p = new T.Group(), b = new T.Mesh(bladeGeo, bladeM.clone()), d = new T.Mesh(new T.CircleGeometry(0.0645, 64), new T.MeshBasicMaterial({ color: col(0x9aa3a8), map: blur, transparent: true, side: T.DoubleSide, depthWrite: false })); b.castShadow = true; b.scale.y = G.vehicle.ms[i]; p.position.set(X, Z, 0.0188); p.add(b, d); p.userData = { s: G.vehicle.ms[i], b, d, i }; g.add(p); props.push(p); });
    g.scale.setScalar(2); scene.add(g); return g;
  };
  const drone = mk(false), ghost = mk(true);
  const line = (n, c, o, type = T.Line, vc = false) => { const g = new T.BufferGeometry(), a = new Float32Array(n * 3); g.setAttribute('position', new T.BufferAttribute(a, 3)); const l = new type(g, new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, fog: false, depthWrite: false })); l.frustumCulled = false; scene.add(l); return { a, g, m: l.material }; };
  const wire = (N, c, o) => { const { a, g, m } = line(N, c, o); return (pts, show = o) => { m.opacity = show; const n = Math.min(N, pts.length), k = pts.length - n; for (let i = 0; i < n; i++) a.set(pts[k + i], i * 3); g.attributes.position.needsUpdate = true; g.setDrawRange(0, n); }; };
  // the flown path: a fine thread of light that fades with age
  const ribbon = (N, c) => { const g = new T.BufferGeometry(), a = new Float32Array(N * 6), k3 = new Float32Array(N * 6), ix = []; for (let i = 0; i < N - 1; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setAttribute('color', new T.BufferAttribute(k3, 3)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: c, vertexColors: true, side: T.DoubleSide, fog: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); m.frustumCulled = false; scene.add(m);
    return (pts, w) => { const n = Math.min(N, pts.length), off = pts.length - n, e = cam.position; for (let i = 0; i < n; i++) { const p = pts[off + i], b = pts[off + Math.max(0, i - 1)], q = pts[off + Math.min(n - 1, i + 1)], d = Math.hypot(p[0] - e.x, p[1] - e.y, p[2] - e.z), x = q[0] - b[0], y = q[1] - b[1], l = Math.hypot(x, y) || 1, k = w * clamp(d / 5, 0.25, 6), nx = -y / l * k, ny = x / l * k, f = (i / n) ** 1.6 * ss(0.8, 3.5, d); a.set([p[0] - nx, p[1] - ny, p[2], p[0] + nx, p[1] + ny, p[2]], i * 6); k3.fill(f, i * 6, i * 6 + 6); } g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; g.setDrawRange(0, Math.max(0, n - 1) * 6); }; };
  const plan = wire(1600, ICE.clone().multiplyScalar(0.8), 0), trail = ribbon(420, ICE);
  // earlier failed tries, each a rust thread that ends in a small marker where it went wrong
  const scar = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: RUST.clone().multiplyScalar(1.5), transparent: true, opacity: 0.7, fog: false, depthWrite: false })), ends = new T.InstancedMesh(new T.SphereGeometry(0.035, 16, 12), new T.MeshBasicMaterial({ color: RUST.clone().multiplyScalar(1.8) }), 12); scar.frustumCulled = ends.frustumCulled = false; ends.count = 0; scene.add(scar, ends);
  const scars = runs => { const a = [], o = new T.Object3D(); for (const r of runs) for (let i = 1; i < r.length; i++) a.push(...r[i - 1], ...r[i]); scar.geometry.dispose(); scar.geometry = new T.BufferGeometry(); scar.geometry.setAttribute('position', new T.Float32BufferAttribute(a, 3)); const e = runs.filter(r => r.length).slice(-12); e.forEach((r, i) => { o.position.set(...r[r.length - 1]); o.updateMatrix(); ends.setMatrixAt(i, o.matrix); }); ends.count = e.length; ends.instanceMatrix.needsUpdate = true; };
  const fix = new T.InstancedMesh(new T.SphereGeometry(0.022, 10, 8), new T.MeshBasicMaterial({ color: BONE }), 40); fix.frustumCulled = false; scene.add(fix);
  const pad = put(new T.CylinderGeometry(1.5, 1.42, 4, 96), std(0x24272a, 0.42, 0.5), 0, 0, -2.09), padR = put(new T.RingGeometry(1.33, 1.35, 96), new T.MeshBasicMaterial({ color: ICE }), 0, 0, 0.045, false); pad.castShadow = pad.receiveShadow = true;
  const mast = std(0x4a4038, 0.6, 0.6); for (const [x, y, z] of G.beacons) { const b = H(x, y) - 0.4; put(new T.CylinderGeometry(0.02, 0.035, z - b, 12), mast, x, y, (z + b) / 2).castShadow = true; put(new T.CylinderGeometry(0.12, 0.12, 0.34, 16), mast, x, y, z); put(new T.SphereGeometry(0.05, 12, 8), new T.MeshBasicMaterial({ color: ICE.clone().multiplyScalar(3) }), x, y, z + 0.24); }
  // sand carried on the simulated wind: fine grains, and soft veils of dust
  const NS = 520, S = line(NS * 2, new T.Color(0.95, 0.85, 0.74), 0.09, T.LineSegments), grains = Array.from({ length: NS }, () => [rnd.u() * 44 - 22, rnd.u() * 44 - 22, rnd.u() * rnd.u() * 7 - 2]);
  const puff = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), d = x.createImageData(128, 128); for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const q = Math.hypot(i - 64, (j - 64) * 1.15) / 64, n = 0.55 * vn(i / 22, j / 14) + 0.3 * vn(i / 9, j / 6) + 0.15 * vn(i / 4, j / 3), k = 4 * (j * 128 + i); d.data[k] = d.data[k + 1] = d.data[k + 2] = 255; d.data[k + 3] = 255 * ss(1, 0.1, q) * ss(0.22, 0.85, n + 0.25 * (1 - q)); } x.putImageData(d, 0, 0); return new T.CanvasTexture(c); })();
  const veils = Array.from({ length: 34 }, () => { const m = new T.SpriteMaterial({ map: puff, color: new T.Color(0.52, 0.47, 0.42), transparent: true, opacity: 0, depthWrite: false }), o = new T.Sprite(m), s = 16 + 22 * rnd.u(); o.scale.set(s, s * 0.3, 1); m.rotation = 0.1 * (rnd.u() - 0.5); scene.add(o); return { o, m, p: [rnd.u() * 160 - 80, rnd.u() * 160 - 80], v: 0.5 + 0.4 * rnd.u(), z: s * 0.07, a: 0.10 + 0.16 * rnd.u() }; });

  // ---------- the mountain ----------
  // A density field: a peak inside the loop, a buttress across every gap, layered noise, then the openings and
  // the flight path carved out of it. Meshed with surface nets, so arches and tunnels are real holes.
  // opening shapes: half-width, half-height, and whether it stands on the ground. All clear the 2 m square the referee scores.
  const rockMat = std(0xffffff, 0.88); rockMat.shadowSide = T.DoubleSide; rockMat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uRock: { value: rockT }, uRip: { value: ripT } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float occ;varying vec3 wp,wn;varying float vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position;wn=normal;vO=occ;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wp,wn;varying float vO;' + TEX + NOISE + ROCK)
      .replace('#include <normal_fragment_maps>', `{vec3 N=normalize(wn),g,g2;float h,h2,k,k2;rockTex(wp*.17,N,g,h,h2);rockTex(wp*vec3(.05,.05,.09),N,g2,k,k2);N=normalize(N-g*.62-g2*.45);normal=normalize((viewMatrix*vec4(N,0.)).xyz);diffuseColor.rgb=rockCol(wp,h*.6+k*.4,h2,N.z);diffuseColor.rgb*=mix(1.,.72+.28*smoothstep(-.3,1.2,wp.z),.8);}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=vO;reflectedLight.indirectSpecular*=vO*vO;');
  };
  let F = null, rockMesh = null; const rockAt = (x, y, z) => F ? F.at(x, y, z) : -9;
  const carve = race => {
    const R = G.mountain(race.course, race.cfg.laps, race.cfg.pace, race.cfg.seed); if (R === F) return; F = R; const { cell: S0, x: x0, y: y0, z: z0, nx, ny, nz, f } = R, L = nx * ny;
    // surface nets
    const id = new Int32Array(L * nz).fill(-1), P = [], X = [], co = [0, 1, nx, nx + 1, L, L + 1, L + nx, L + nx + 1], ed = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const q = i + j * nx + k * L; let m = 0; for (let a = 0; a < 8; a++) if (f[q + co[a]] > 0) m |= 1 << a; if (!m || m === 255) continue; let sx = 0, sy = 0, sz = 0, c1 = 0; for (const [a, b] of ed) { if ((m >> a & 1) === (m >> b & 1)) continue; const A = f[q + co[a]], t = A / (A - f[q + co[b]]); sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += (a >> 1 & 1) + t * ((b >> 1 & 1) - (a >> 1 & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); c1++; } id[q] = P.length / 3; P.push(x0 + (i + sx / c1) * S0, y0 + (j + sy / c1) * S0, z0 + (k + sz / c1) * S0); }
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = i + j * nx + k * L, a = f[q] > 0; for (const [s, b, c1] of [[1, nx, L], [nx, L, 1], [L, 1, nx]]) { if (a === f[q + s] > 0) continue; const A = id[q], B1 = id[q - b], C1 = id[q - b - c1], D = id[q - c1]; if (A < 0 || B1 < 0 || C1 < 0 || D < 0) continue; a ? X.push(A, B1, C1, A, C1, D) : X.push(A, C1, B1, A, D, C1); } }
    const N = new Float32Array(P.length), O1 = new Float32Array(P.length / 3), e = 0.36; for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; let a = rockAt(x - e, y, z) - rockAt(x + e, y, z), b = rockAt(x, y - e, z) - rockAt(x, y + e, z), g = rockAt(x, y, z - e) - rockAt(x, y, z + e); const l = Math.hypot(a, b, g) || 1; a /= l; b /= l; g /= l; N[i] = a; N[i + 1] = b; N[i + 2] = g; let oc = 0; for (const d of [0.7, 1.6, 3.2, 5.5]) { oc += clamp(0.5 + (rockAt(x + a * d, y + b * d, z + g * d) + d * 0.55) / d, 0, 1) * 0.16; oc += clamp(0.5 + rockAt(x + a * d * 0.5, y + b * d * 0.5, z + g * d * 0.5 + d * 0.8) / d, 0, 1) * 0.12; } O1[i / 3] = clamp(1.12 - oc, 0.10, 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('occ', new T.BufferAttribute(O1, 1)); g.setIndex(X);
    if (rockMesh) { rockMesh.geometry.dispose(); rockMesh.geometry = g; } else { rockMesh = new T.Mesh(g, rockMat); rockMesh.castShadow = rockMesh.receiveShadow = true; rockMesh.frustumCulled = false; scene.add(rockMesh); }
    shadeFloor((x, y, z) => { let oc = 0; for (const d of [1, 2.5, 5]) for (const [a, b] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) oc += clamp(0.6 + rockAt(x + a * d, y + b * d, Math.max(z, 0) + d * 0.7) / d, 0, 1) * 0.05; return clamp(1.02 - oc, 0.25, 1); });
  };
  // the light seam follows the rock's own edge, found by probing outwards from the middle of each gap
  const rims = race => race.course.gates.map(g => { const M = 96, R = []; for (let i = 0; i < M; i++) { const a = i / M * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); let r = 1.1; while (r < 4.6) { const x = g.p[0] + g.l[0] * c * r, y = g.p[1] + g.l[1] * c * r, z = g.p[2] + s * r; if (rockAt(x, y, z) > -0.05 || z < H(x, y) + 0.06) break; r += 0.05; } R.push(r - 0.03); }
    const pt = R.map((_, i) => { let r = 0; for (let k = -2; k <= 2; k++) r += R[(i + k + M) % M] / 5; r = Math.min(r, R[i] + 0.02); const a = i / M * 2 * Math.PI; return new T.Vector3(g.p[0] + g.l[0] * Math.cos(a) * r, g.p[1] + g.l[1] * Math.cos(a) * r, g.p[2] + Math.sin(a) * r); }); return new T.TubeGeometry(new T.CatmullRomCurve3(pt, true), 240, 0.022, 6, true); });
  makeWorld.rockAt = rockAt;
  // dust and chips thrown off by a strike
  const dust = Array.from({ length: 10 }, () => { const m = new T.SpriteMaterial({ map: puff, color: new T.Color(0.62, 0.52, 0.42), transparent: true, opacity: 0, depthWrite: false }), o = new T.Sprite(m); o.visible = false; scene.add(o); return { o, m, t: 9, v: [0, 0, 0], k: 1 }; });
  const chips = new T.InstancedMesh(new T.TetrahedronGeometry(0.018), std(0x8a7462, 0.95), 48); chips.frustumCulled = false; chips.count = 0; scene.add(chips); let bits = [], seen = 0;
  const burst = h => { const k = clamp(h.speed / 8, 0.12, 1); for (let j = 0; j < 2 + 2 * k; j++) { const d = dust.reduce((a, b) => b.t > a.t ? b : a); Object.assign(d, { t: 0, k, v: [rnd.n() * 0.8 * k, rnd.n() * 0.8 * k, 0.3 + rnd.u() * 0.7 * k] }); d.o.position.set(...h.p); d.m.rotation = rnd.u() * 6; } for (let j = 0; j < 22 * k; j++) bits.push({ p: h.p.slice(), v: [rnd.n() * 2.2 * k, rnd.n() * 2.2 * k, 1 + rnd.n() * 1.6 * k], t: 0, s: 0.4 + rnd.u() }); bits = bits.slice(-48); };
  const damage = (hull, dt) => {
    const M = hull ? hull.marks : []; uMark.mC.value = M.length; M.forEach((m, i) => { uMark.mA.value[i].set(...m.a, m.w); uMark.mB.value[i].set(...m.b, m.k); uMark.mN.value[i].set(...m.n); });
    const H1 = hull ? hull.hits : []; if (H1.length < seen) { seen = 0; bits = []; for (const d of dust) d.t = 9; } while (seen < H1.length) burst(H1[seen++]);
    for (const d of dust) { d.t += dt; const u = d.t / 1.6; d.o.visible = u < 1; if (u >= 1) continue; const s = (0.25 + 1.5 * Math.sqrt(u)) * (0.4 + 0.8 * d.k); d.o.scale.set(s, s, 1); d.m.opacity = 0.55 * (0.4 + 0.6 * d.k) * (1 - u) ** 1.6; for (let j = 0; j < 3; j++) d.o.position.setComponent(j, d.o.position.getComponent(j) + d.v[j] * dt * (1 - u)); }
    bits = bits.filter(b => (b.t += dt) < 1.8); bits.forEach((b, i) => { b.v[2] -= 9.8 * dt; for (let j = 0; j < 3; j++) b.p[j] += b.v[j] * dt; const f = Math.max(H(b.p[0], b.p[1]), -9); if (b.p[2] < f) { b.p[2] = f; b.v = [0, 0, 0]; } const o = o4; o.position.set(...b.p); o.rotation.set(b.t * 9 * b.s, b.t * 7, 0); o.scale.setScalar(b.s * (1 - b.t / 1.8)); o.updateMatrix(); chips.setMatrixAt(i, o.matrix); }); chips.count = bits.length; chips.instanceMatrix.needsUpdate = true;
  }, o4 = new T.Object3D();

  let gates = [], off = null, yaw = 0, pitch = 0, orbit = 0, sx = 0, sy = 0, dist = 1, clock = 0, drag = null, res = 1, slow = 0, near = 1, spinK = 1, down = 0, turn = 0;
  // ---------- film: glare, light shafts, tone curve, grain ----------
  const post = (() => {
    const half = { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter }, gl2 = r.capabilities.isWebGL2, main = gl2 ? new T.WebGLMultisampleRenderTarget(4, 4, half) : new T.WebGLRenderTarget(4, 4, half); if (gl2) main.samples = 4;
    const small = () => new T.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false }), a = small(), b = small(), c = small(), d = small(), e = small(), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene(), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), pt = new T.Vector3(); quad.frustumCulled = false; qs.add(quad);
    const mat = (u, f) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;' + f });
    const bright = mat({ t: null, p: new T.Vector2() }, 'uniform sampler2D t;uniform vec2 p;void main(){vec3 c=vec3(0.);for(int i=0;i<4;i++)c+=min(texture2D(t,u+p*vec2(i<2?-1.:1.,mod(float(i),2.)*2.-1.)).rgb,vec3(9.));c*=.25;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.85,1.9,l),1.);}');
    const blurM = mat({ t: null, p: new T.Vector2() }, 'uniform sampler2D t;uniform vec2 p;void main(){vec3 c=texture2D(t,u).rgb*.1964;c+=(texture2D(t,u+p*1.41).rgb+texture2D(t,u-p*1.41).rgb)*.2969;c+=(texture2D(t,u+p*3.29).rgb+texture2D(t,u-p*3.29).rgb)*.0945;c+=(texture2D(t,u+p*5.18).rgb+texture2D(t,u-p*5.18).rgb)*.0104;gl_FragColor=vec4(c,1.);}');
    const rays = mat({ t: null, s: new T.Vector2(), k: 0 }, 'uniform sampler2D t;uniform vec2 s;uniform float k;void main(){vec2 q=u,d=(s-u)/40.;q+=d*fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23)))*43758.5);vec3 c=vec3(0.);float w=1.;for(int i=0;i<36;i++){c+=texture2D(t,q).rgb*w;w*=.965;q+=d;}gl_FragColor=vec4(c/20.*k,1.);}');
    const film = mat({ t: null, a: null, b: null, c: null, g: 0, as: 1 }, `uniform sampler2D t,a,b,c;uniform float g,as;vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      void main(){vec3 x=texture2D(t,u).rgb+texture2D(a,u).rgb*.16+texture2D(b,u).rgb*.20+texture2D(c,u).rgb*.13;vec2 q=(u-.5)*vec2(min(as,1.6),1.);x*=1.-.42*smoothstep(.35,1.05,length(q));float l=dot(x,vec3(.3,.59,.11));x=mix(vec3(l),x,.96);x=pow(aces(x*.74),vec3(1./2.2))*vec3(1.,.985,.955);
      float n=fract(sin(dot(gl_FragCoord.xy+g,vec2(12.9898,78.233)))*43758.5453)-.5;x+=n*.032*(1.-.6*l);gl_FragColor=vec4(x,1.);}`);
    const pass = (m, to) => { quad.material = m; r.setRenderTarget(to); r.render(qs, qc); }, smooth = (x, y) => { blurM.uniforms.t.value = x.texture; blurM.uniforms.p.value.set(1 / x.width, 0); pass(blurM, y); blurM.uniforms.t.value = y.texture; blurM.uniforms.p.value.set(0, 1 / x.height); pass(blurM, x); };
    return {
      size(w, h) { main.setSize(w, h); const q = (t, k) => t.setSize(Math.max(2, w / k | 0), Math.max(2, h / k | 0)); q(a, 4); q(b, 4); q(e, 4); q(c, 16); q(d, 16); film.uniforms.as.value = w / h; },
      run() {
        r.setRenderTarget(main); r.render(scene, cam); bright.uniforms.t.value = main.texture; bright.uniforms.p.value.set(1 / main.width, 1 / main.height); pass(bright, a);
        pt.copy(SUN).multiplyScalar(1500).add(cam.position); const front = pt.clone().sub(cam.position).dot(cam.getWorldDirection(new T.Vector3())) > 0; pt.project(cam); const o = Math.max(Math.abs(pt.x), Math.abs(pt.y)); rays.uniforms.t.value = a.texture; rays.uniforms.s.value.set(pt.x / 2 + 0.5, pt.y / 2 + 0.5); rays.uniforms.k.value = front ? 1 - ss(0.9, 1.6, o) : 0; pass(rays, e);
        smooth(a, b); bright.uniforms.t.value = a.texture; blurM.uniforms.t.value = a.texture; blurM.uniforms.p.value.set(0, 0); pass(blurM, c); smooth(c, d); smooth(c, d);
        Object.assign(film.uniforms.t, { value: main.texture }); film.uniforms.a.value = a.texture; film.uniforms.b.value = c.texture; film.uniforms.c.value = e.texture; film.uniforms.g.value = (clock * 60 | 0) % 97; pass(film, null);
      },
    };
  })();
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.005; pitch = Math.min(0.8, Math.max(-0.3, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; });
  for (const x of ['pointerup', 'pointercancel']) canvas.addEventListener(x, () => { drag = null; });

  const load = race => {
    for (const g of gates) scene.remove(g.o); off = null; yaw = pitch = down = turn = 0;
    carve(race); gates = rims(race).map((g, i) => { const m = new T.MeshBasicMaterial({ transparent: true, fog: true }), o = new T.Group(); o.add(new T.Mesh(g, m)); o.position.set(0, 0, 0); scene.add(o); return { o, m, p: race.course.gates[i].p }; });
    plan(Array.from({ length: 1600 }, (_, i) => race.traj.at(race.traj.total * i / 1599).p), race.cfg.lessons?.aim.some(a => Math.hypot(...a) > 0.1) ? 0.5 : 0); const s = race.course.start; pad.position.set(s[0], s[1], -2.09); padR.position.set(s[0], s[1], -0.075);
  };
  const o3 = new T.Object3D(), v = new T.Vector3(), set = (o, p, q) => { o.position.set(...p); o.quaternion.set(q[1], q[2], q[3], q[0]); };
  // view: brief | chase | fpv | over. free = screen edges covered by panels
  const draw = (race, dt, fixes, path, view, free, spin) => {
    const w = innerWidth, h = innerHeight, dpr = Math.max(1, Math.min(2, devicePixelRatio) * res), key = w + 'x' + h + dpr, p = race.quad.p, e = race.ekf, tick = race.calm ? dt : Math.min(0.1, spin), wide = view === 'brief' || view === 'over';
    if (spin < 0.2) slow = slow * 0.95 + spin * 0.05; if (slow > 0.024 && dpr > 1) { res *= 0.8; slow = 0; } // trade sharpness for smoothness on slower machines
    if (canvas.dataset.k !== key) { canvas.dataset.k = key; r.setPixelRatio(dpr); r.setSize(w, h, false); post.size(Math.round(w * dpr), Math.round(h * dpr)); cam.aspect = w / h; }
    set(drone, p, race.quad.q); set(ghost, e.p, e.q); drone.visible = view !== 'fpv'; ghost.visible = drone.visible && norm(sub(e.p, p)) > 0.1;
    gates.forEach((g, i) => { const bad = race.hitGate === i || race.results.some(x => !x.ok && x.gate % gates.length === i), next = race.next < race.total && race.next % gates.length === i; g.o.visible = bad || next; if (bad) g.m.color.copy(RUST).multiplyScalar(1.1); else g.m.color.copy(ICE).multiplyScalar(2.6); if (next) { glow.position.set(...g.p); glow.intensity = 1.5; } });
    fixes = fixes.filter(x => Math.hypot(x[0] - cam.position.x, x[1] - cam.position.y, x[2] - cam.position.z) > 6); fixes.forEach((x, i) => { o3.position.set(...x); o3.updateMatrix(); fix.setMatrixAt(i, o3.matrix); }); fix.count = fixes.length; fix.instanceMatrix.needsUpdate = true; trail(path, 0.011);
    const cx = wide ? 0 : p[0], cy = wide ? 0 : p[1]; sun.position.set(cx, cy, 0).addScaledVector(LIT, 110); sun.target.position.set(cx, cy, 0);
    const k = 1 - Math.exp(-Math.min(0.1, spin) * 5), narrow = Math.max(1, 1.45 / ((w - free.r) / Math.max(200, h - free.b))); sx += (free.r / 2 - sx) * k; sy += (free.b / 2 - sy) * k; dist += (narrow - dist) * k;
    if (view === 'fpv') { cam.clearViewOffset(); const R = G.m.rotm(race.quad.q), c = Math.cos(0.35), s = Math.sin(0.35), f = [0, 1, 2].map(i => R[3 * i] * c + R[3 * i + 2] * s); cam.fov = 92; cam.up.set(...[0, 1, 2].map(i => R[3 * i + 2] * c - R[3 * i] * s)); cam.position.set(...p.map((x, i) => x + 0.15 * f[i])); cam.lookAt(v.set(...p.map((x, i) => x + 5 * f[i]))); }
    else if (wide) { if (!drag) orbit += tick * 0.01 * (view === 'brief' && !race.calm); const top = view === 'over', a = (top ? -2.6 : -2.72) + orbit + yaw, el = Math.max(0.03, (top ? 0.62 : 0.13) + pitch), R = (top ? 66 : 74) * Math.min(1.7, dist); cam.fov = top ? 44 : 40; cam.up.set(0, 0, 1); cam.position.set(R * Math.cos(a) * Math.cos(el), R * Math.sin(a) * Math.cos(el), R * Math.sin(el)); cam.position.z = Math.max(cam.position.z, H(cam.position.x, cam.position.y) + 3); cam.lookAt(0, 0, top ? 2 : 10.5); }
    else { const hl = race.hull, look = hl && hl.hits.length && (race.done || hl.phase === 'rest' || hl.phase === 'right' || (hl.phase === 'fall' && race.t - hl.since > 0.8)); down += ((look ? 1 : 0) - down) * (1 - Math.exp(-tick * 2)); turn = look ? turn + tick * 0.16 : turn * Math.exp(-tick * 2); // once it lies still, move in and circle so the damage can be seen
      const a = (race.yawRef ?? race.course.yaw) + yaw + turn, el = Math.max(-0.1, 0.13 + 0.42 * down + pitch), D = (2.5 - 0.95 * down) * Math.min(1.35 + 0.4 * down, dist); v.set(-D * Math.cos(a) * Math.cos(el), -D * Math.sin(a) * Math.cos(el), D * Math.sin(el)); off = off ? off.lerp(v, 1 - Math.exp(-(look ? tick : dt) * 5)) : v.clone(); if (drag) off.copy(v); cam.fov = 58; cam.up.set(0, 0, 1); let f = 1; { const L = off.length(); for (let d = 0.7; d < L + 0.4; d += 0.12) if (rockAt(p[0] + off.x / L * d, p[1] + off.y / L * d, p[2] + off.z / L * d) > -0.3) { f = Math.max(0.3, (d - 0.35) / L); break; } } near += (Math.min(1, f) - near) * (f < near ? 1 : 1 - Math.exp(-dt * 3)); cam.position.set(...p).addScaledVector(off, near); cam.position.z = Math.max(down > 0.02 ? H(cam.position.x, cam.position.y) + 0.25 : 0.35, cam.position.z); { const f = 1.6 * (1 - down); cam.lookAt(p[0] + f * Math.cos(a), p[1] + f * Math.sin(a), p[2] + 0.45 * (1 - down)); } }
    if (view !== 'fpv') cam.setViewOffset(w, h, sx, sy, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const wd = race.t && race.windModel.now ? race.windModel.now : [race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir), 0], ws = Math.hypot(wd[0], wd[1]); clock += tick; uT.value = clock; uW.value.set(race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir));
    const c = cam.position; grains.forEach((s, i) => { for (let j = 0; j < 3; j++) { s[j] += wd[j] * tick; if (j < 2) { while (s[j] < c.getComponent(j) - 22) s[j] += 44; while (s[j] > c.getComponent(j) + 22) s[j] -= 44; } } if (s[2] > 7 || s[2] < -2.6) s[2] = -2 + 7 * rnd.u() * rnd.u(); S.a.set([s[0], s[1], s[2], s[0] + wd[0] * 0.05, s[1] + wd[1] * 0.05, s[2] + wd[2] * 0.05], i * 6); }); S.g.attributes.position.needsUpdate = true; S.g.setDrawRange(0, ws < 0.5 ? 0 : 2 * Math.round(NS * Math.min(1, 0.25 + ws / 14)));
    { const sp = ss(0, 1.5, race.t), o = ss(0.55, 0.95, sp); const hull = race.hull, off = hull && (hull.phase === 'fall' || hull.phase === 'rest' || race.outcome === 'crash'); damage(hull, dt); spinK += ((off ? 0 : 1) - spinK) * (1 - Math.exp(-dt * 5)); if (race.t < 0.1) spinK = 1;
      props.forEach((g, i) => { const u = g.userData, dead = hull && !hull.motor[i], wear = hull ? hull.wear[i] : 0, snapped = wear >= G.hull.snap, q = dead ? 0 : spinK, k = o * (q > 0.6 ? (q - 0.6) / 0.4 : 0), len = snapped ? 0.44 : 1 - 0.12 * wear; g.rotation.z += dt * (4 + 93 * sp) * q * u.s; u.b.scale.set(len, u.s * (snapped ? 0.8 : 1), 1); u.d.scale.setScalar(len); u.d.visible = k > 0; u.d.material.opacity = k * (snapped ? 0.6 : 1); u.b.material.opacity = 1 - 0.86 * k; u.b.castShadow = k < 0.5; g.rotation.x = snapped ? 0.10 : 0.05 * wear; }); }
    for (const q of veils) { for (let j = 0; j < 2; j++) { q.p[j] += wd[j] * tick * q.v; const e = c.getComponent(j); while (q.p[j] < e - 80) q.p[j] += 160; while (q.p[j] > e + 80) q.p[j] -= 160; } const d = Math.hypot(q.p[0] - c.x, q.p[1] - c.y); q.o.position.set(q.p[0], q.p[1], H(q.p[0], q.p[1]) + q.z); q.m.opacity = q.a * ss(9, 26, d) * (1 - ss(60, 80, d)) * Math.min(1, ws / 7); }
    post.run();
  };
  const where = p => { v.set(...p).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, front: v.z < 1 }; };
  return { load, draw, where, scars };
};
