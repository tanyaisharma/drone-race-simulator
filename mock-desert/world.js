// The scene: a dune sea under a low, hazy sun. z is up, metres.
// Lighting is linear and high range; a final pass adds glare, light shafts and film response.
globalThis.makeWorld = canvas => {
  const G = GNC, { sub, norm, clamp } = G.m, T = THREE, col = h => new T.Color(h).convertSRGBToLinear();
  const BONE = col(0xf0dfc0), BLUE = new T.Color(0.10, 0.42, 1.9), RUST = new T.Color(1.6, 0.22, 0.04);
  const SUN = new T.Vector3(0.05, 0.98, 0.178).normalize(), LIT = new T.Vector3(0.42, 0.85, 0.32).normalize(), S3 = `vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)})`;
  // one sky function lights the scene and colours the haze, so distance dissolves into the light behind it
  const SKY = `vec3 skyc(vec3 v){v=normalize(v);float z=max(v.z,0.),s=max(dot(v,${S3}),0.);vec3 c=mix(vec3(.60,.40,.262),vec3(.27,.182,.127),smoothstep(0.,.26,z));c=mix(c,vec3(.075,.056,.047),smoothstep(.12,.75,z));
    return c*(.80+.30*s)+vec3(1.,.66,.38)*(pow(s,6.)*.12+pow(s,48.)*.34+pow(s,420.)*.9);}`;
  const C = T.ShaderChunk;
  C.fog_pars_vertex = 'varying vec3 fD;'; C.fog_vertex = 'fD=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;';
  C.fog_pars_fragment = 'varying vec3 fD;uniform float fogDensity;' + SKY;
  C.fog_fragment = `{float d=length(fD),lo=.55+.75*exp(-max(fD.z*.5+cameraPosition.z,0.)/16.);gl_FragColor.rgb=mix(skyc(vec3(fD.xy,max(fD.z,0.)*.5)),gl_FragColor.rgb,exp(-pow(d*fogDensity*lo,1.12)));}`;
  const r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(50, 1, 0.1, 2600), rnd = new G.m.Rng(11); scene.fog = new T.FogExp2(0xcc9966, 0.0017); cam.up.set(0, 0, 1);
  const sun = new T.DirectionalLight(new T.Color(1, 0.73, 0.49), 3.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.radius = 2; Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 26, bottom: -26, near: 1, far: 220 });
  const glow = new T.PointLight(new T.Color(0.15, 0.45, 1), 0, 9, 2); scene.add(sun, sun.target, glow);

  // ---------- sky ----------
  const sky = new T.Mesh(new T.SphereGeometry(1900, 64, 40), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;${SKY}float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){return n(p)*.5+n(p*2.1+3.)*.25+n(p*4.3+7.)*.125+n(p*8.7)*.0625;}
    float moon(vec3 v,vec3 m,float r,out float sh){float a=acos(clamp(dot(v,m),-1.,1.));vec3 q=normalize(v-m*dot(v,m))*(a/r);float z=sqrt(max(0.,1.-dot(q,q)));sh=clamp(dot(q+m*-z,-normalize(${S3}+vec3(.5,0.,.1))*-1.),0.,1.)*(.6+.8*fb(q.xz*3.+5.));return 1.-smoothstep(r-.0016,r+.0016,a);}
    void main(){vec3 v=normalize(d);if(v.z<0.){gl_FragColor=vec4(mix(vec3(.30,.185,.105),vec3(.42,.27,.15),max(dot(v,${S3}),0.)),1.);if(v.z<-.02){\n#include <encodings_fragment>\nreturn;}}
    vec3 c=skyc(v);float z=max(v.z,0.02);vec2 p=vec2(atan(v.x,v.y)*2.4,1./(z+.10));float st=smoothstep(.42,.72,fb(vec2(p.x*1.6+p.y*.12,p.y*1.3)));c*=1.+st*.22*smoothstep(.03,.2,v.z);
    float a=acos(clamp(dot(v,${S3}),-1.,1.));c+=vec3(1.,.80,.52)*5.*(1.-smoothstep(.030,.040,a));
    float s1,s2,m1=moon(v,normalize(vec3(-.55,-.8,.36)),.062,s1),m2=moon(v,normalize(vec3(-.30,-.92,.24)),.02,s2);c+=vec3(.30,.25,.20)*(m1*s1+m2*s2)*.8;gl_FragColor=vec4(c,1.);\n#include <encodings_fragment>\n}` }));
  { const env = new T.Scene(), g = new T.PMREMGenerator(r), dome = sky.clone(); dome.geometry = new T.SphereGeometry(50, 48, 32); env.add(dome); scene.environment = g.fromScene(env, 0, 0.1, 100).texture; g.dispose(); }
  scene.add(sky);

  // ---------- noise and tiling textures ----------
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; };
  const ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const pn = (x, y, P, o) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (m, n) => hash((m % P + P) % P + o, (n % P + P) % P - o); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
  // rg: slope, b: height
  const tile = (n, k, f) => { const h = new Float32Array(n * n), d = new Uint8Array(n * n * 4); let lo = 9, hi = -9; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = h[j * n + i] = f(i / n, j / n); lo = Math.min(lo, q); hi = Math.max(hi, q); } for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = 4 * (j * n + i), X = h[j * n + (i + 1) % n] - h[j * n + (i + n - 1) % n], Y = h[(j + 1) % n * n + i] - h[(j + n - 1) % n * n + i]; d[q] = clamp(127.5 + X * k * n, 0, 255); d[q + 1] = clamp(127.5 + Y * k * n, 0, 255); d[q + 2] = (h[j * n + i] - lo) / (hi - lo) * 255; d[q + 3] = 255; }
    const t = new T.DataTexture(d, n, n, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const ripT = tile(512, 14, (x, y) => { const w = 1.5 * pn(x * 3, y * 3, 3, 1) + 0.55 * pn(x * 8, y * 8, 8, 5) + 0.12 * pn(x * 24, y * 24, 24, 9), f = (y * 9 + w) % 1, s = f < 0.66 ? f / 0.66 : 1 - (f - 0.66) / 0.34; return s * s * (3 - 2 * s) * (0.45 + 0.75 * pn(x * 5, y * 5, 5, 3)) * 0.55 + 0.035 * pn(x * 90, y * 90, 90, 2); });
  const rockT = tile(512, 9, (x, y) => { let s = 0, w = 0.5, f = 4; for (let i = 0; i < 6; i++) { const q = pn(x * f, y * f, f, i * 7); s += w * (i === 1 || i === 3 ? 1 - Math.abs(2 * q - 1) : q); w *= 0.62; f *= 2; } return s; });

  // ---------- sand ----------
  // a dune: long windward slope, knife crest, short slip face; crests wander and break
  const dune = (x, y, L, o) => { const u = (x * 0.86 + y * 0.5) / L + 1.5 * vn(x / L / 2.1 + o, y / L / 2.1) + 0.3 * vn(x / L * 1.3, y / L * 1.3 + o), f = u - Math.floor(u), p = f < 0.74 ? Math.pow(f / 0.74, 1.45) : 1 - (f - 0.74) / 0.26, h = 1.06 - Math.sqrt((1 - p) ** 2 + 0.0036); return h * (0.35 + 0.65 * vn(x / L / 1.4 + 9 + o, y / L / 1.4)); };
  // inside the course the sand stays below z = 0, where the simulator's ground is
  const H = (x, y) => { const R = Math.hypot(x, y), t = ss(62, 330, R) * (1 - 0.72 * ss(0.8, 0.98, y / (R + 1))); return 2.8 * (dune(x, y, 24, 3) - 1) + (t > 0 ? t * (dune(x, y, 165, 0) * 62 + dune(x, y, 58, 5) * 9 - 6) : 0); };
  const TEX = 'uniform sampler2D uRip,uRock;', NOISE = 'float hh(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}';
  const uT = { value: 0 }, uW = { value: new T.Vector2(1, 0) };
  {
    const N = 720, M = 290, pos = new Float32Array((N + 1) * M * 3), nor = new Float32Array(pos.length), sha = new Float32Array((N + 1) * M), idx = new Uint32Array(N * (M - 1) * 6), n = new T.Vector3(); let ix = 0;
    for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) {
      const a = i / N * 2 * Math.PI, R = 0.5 + 62 * (k / 150) + (k > 130 ? 1.6 * (Math.pow(1.0448, k - 130) - 1) : 0), x = R * Math.cos(a), y = R * Math.sin(a), h = H(x, y), e = Math.max(0.12, R * 0.004), b = i * M + k, q = 3 * b;
      n.set(H(x - e, y) - H(x + e, y), H(x, y - e) - H(x, y + e), 2 * e).normalize(); let sh = 1; const far = R > 90;
      for (let j = 1; j <= 8; j++) { const d = (far ? 6 : 0.9) * j * j ** 0.55, z = h + d * LIT.z / 0.948; sh = Math.min(sh, clamp(1 - (H(x + d * LIT.x, y + d * LIT.y) - z) / (0.05 * d + 0.08), 0, 1)); }
      pos[q] = x; pos[q + 1] = y; pos[q + 2] = h; nor[q] = n.x; nor[q + 1] = n.y; nor[q + 2] = n.z; sha[b] = sh;
      if (i < N && k < M - 1) { idx.set([b, b + 1, b + M, b + 1, b + M + 1, b + M], ix); ix += 6; }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('sh', new T.BufferAttribute(sha, 1)); g.setIndex(new T.BufferAttribute(idx, 1));
    const m = new T.MeshStandardMaterial({ color: new T.Color(0.55, 0.37, 0.235), roughness: 0.94, metalness: 0, envMapIntensity: 0.95 }), sand = new T.Mesh(g, m); sand.receiveShadow = true; scene.add(sand);
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uT, uW, uRip: { value: ripT }, uRock: { value: rockT } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sh;varying vec3 wp,wn;varying float vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=position;wn=normal;vS=sh;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wp,wn;varying float vS;uniform float uT;uniform vec2 uW;' + TEX + NOISE)
        .replace('#include <normal_fragment_maps>', `
        float dist=length(vViewPosition),flatn=smoothstep(.80,.97,wn.z),patchy=nn(wp.xy*.09),drift;
        {vec2 a=vec2(-wp.x*.5+wp.y*.86,wp.x*.86+wp.y*.5),b=vec2(-wp.x*.62+wp.y*.78,wp.x*.78+wp.y*.62);
        vec4 tA=texture2D(uRip,a*.74),tB=texture2D(uRip,b*.115+.3),g1=texture2D(uRock,wp.xy*1.9),g2=texture2D(uRock,wp.xy*.021);
        float k1=flatn*mix(.35,1.,smoothstep(.25,.7,patchy)),k2=flatn*smoothstep(.3,.75,nn(wp.xy*.04+9.));
        vec2 sa=(tA.rg-.5)*.36*k1,sb=(tB.rg-.5)*.24*k2,sg=(g1.rg-.5)*.16;vec2 gr=vec2(-.5*sa.x+.86*sa.y,.86*sa.x+.5*sa.y)+vec2(-.62*sb.x+.78*sb.y,.78*sb.x+.62*sb.y)+sg;
        normal=normalize(normal-(viewMatrix*vec4(gr,0.,0.)).xyz);
        diffuseColor.rgb*=(.84+.30*g2.b)*(.90+.20*g1.b)*mix(1.,.80+.36*tA.b,k1*.8);diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.80,.70,.62),smoothstep(.55,.9,1.-tB.b)*k2*.55);
        float L=length(uW);vec2 W=uW/max(L,.01),q=vec2(dot(wp.xy,W),dot(wp.xy,vec2(-W.y,W.x)));q.y+=nn(q*.08)*3.;drift=nn(vec2(q.x*.10-uT*L*.09,q.y*1.1))*nn(vec2(q.x*.35-uT*L*.30,q.y*4.5))*nn(q*vec2(.03,.05)-vec2(uT*L*.02,0.))*2.;drift=smoothstep(.22,.8,drift)*min(1.,L*.1)*flatn;}`)
        .replace('#include <lights_fragment_begin>', C.lights_fragment_begin.replace(/getDirectional\w+\([^;]*;/, x => x + 'directLight.color*=vS;'))
        .replace('#include <fog_fragment>', `gl_FragColor.rgb*=mix(.80,1.,vS);{vec3 V=normalize(fD);float back=pow(max(dot(V,${S3}),0.),4.);gl_FragColor.rgb+=vec3(.50,.30,.15)*back*vS*.16;
        vec2 c=floor(wp.xy*70.);float sp=step(.9965,hh(c+floor(V.xy*24.)))*(1.-smoothstep(5.,22.,dist));gl_FragColor.rgb+=vec3(1.5,1.1,.7)*sp*vS;gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.62,.41,.24)*(.75+.7*back),drift*.34);}
        #include <fog_fragment>`);
    };
  }

  // ---------- weathered stone: strata, cracks and dust, mapped from world position ----------
  const weather = (m, scale, bump, dust = 0.5) => { m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uRock: { value: rockT }, uRip: { value: ripT } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwp=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wp;' + TEX + NOISE).replace('#include <normal_fragment_maps>', `
      {vec3 N=inverseTransformDirection(normal,viewMatrix),w=pow(abs(N),vec3(4.));w/=w.x+w.y+w.z;vec3 p=wp*${scale.toFixed(4)};vec4 a=texture2D(uRock,p.yz),b=texture2D(uRock,p.xz),c=texture2D(uRock,p.xy),A=texture2D(uRock,p.yz*5.3),B=texture2D(uRock,p.xz*5.3),D=texture2D(uRock,p.xy*5.3);
      vec3 g=(vec3(0.,a.rg-.5)+vec3(0.,A.rg-.5)*.6)*w.x+(vec3(b.r-.5,0.,b.g-.5)+vec3(B.r-.5,0.,B.g-.5)*.6)*w.y+(vec3(c.rg-.5,0.)+vec3(D.rg-.5,0.)*.6)*w.z;float h=a.b*w.x+b.b*w.y+c.b*w.z,h2=A.b*w.x+B.b*w.y+D.b*w.z;
      N=normalize(N-g*${bump.toFixed(2)});normal=normalize((viewMatrix*vec4(N,0.)).xyz);
      float st=nn(vec2(p.z*9.+h*1.6,3.))*.5+nn(vec2(p.z*31.+h*2.,7.))*.5,run=nn(vec2((p.x+p.y)*14.,p.z*.9));
      diffuseColor.rgb*=(.72+.42*h)*(.78+.40*h2)*(.80+.36*st)*(1.-.28*smoothstep(.55,.9,run)*(1.-w.z));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.325,.19),${dust.toFixed(2)}*smoothstep(.35,.95,N.z*.8+h2*.35));}`); }; return m; };
  const std = (c, rough = 0.9, metal = 0, o) => new T.MeshStandardMaterial({ color: col(c), roughness: rough, metalness: metal, ...o });
  const cliff = weather(std(0x9a7355, 0.95, 0, { vertexColors: true }), 0.03, 0.4), basalt = weather(std(0x5a483a, 0.86), 0.7, 0.5, 0.3);
  const put = (geo, m, x, y, z, up = true) => { const o = new T.Mesh(geo, m); if (up) o.rotation.x = Math.PI / 2; o.position.set(x, y, z); scene.add(o); return o; };
  {
    const P = [], N = [], K = [], u = new T.Vector3(), v = new T.Vector3();
    // a tapered block with a slightly irregular top and corners, all merged into one mesh
    const block = (x, y, z, w, d, h, tp = 0.85, yaw = 0, sh = 1) => { const c = Math.cos(yaw), s = Math.sin(yaw), j = () => 1 + 0.03 * (rnd.u() - 0.5), pt = (a, b, t) => { const X = a * w / 2 * (t ? tp : 1) * j(), Y = b * d / 2 * (t ? tp : 1) * j(); return [x + X * c - Y * s, y + X * s + Y * c, z + (t ? h * (1 + 0.012 * (rnd.u() - 0.5)) : 0)]; };
      const b = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => pt(...q, 0)), t = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => pt(...q, 1)), face = (...q) => { u.set(...sub(q[1], q[0])); v.set(...sub(q[2], q[0])); u.cross(v).normalize(); for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...q[i]); N.push(u.x, u.y, u.z); K.push(sh, sh, sh); } };
      for (let i = 0; i < 4; i++) face(b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]); face(...t); face(b[3], b[2], b[1], b[0]); };
    // a tier: core, buttresses, parapet, slit openings
    const tier = (x, y, w, d, h, z = 0, step = 11, tp = 0.9) => { block(x, y, z, w, d, h, tp); block(x, y, z + h - 1.6, w * tp + 2.6, d * tp + 2.6, 3.4, 0.99); block(x, y, z + h * 0.62, w * (1 - (1 - tp) * 0.62) + 1.6, d * (1 - (1 - tp) * 0.62) + 1.6, 1.5, 1, 0, 0.8);
      const n = Math.max(2, Math.round(w / step)); for (let i = 0; i <= n; i++) { const X = x + (i / n - 0.5) * w * 0.97, q = h * (0.55 + 0.42 * rnd.u()); block(X, y - d / 2 + 1, z, 3.4 + 2 * rnd.u(), 7, q, 0.72); if (i < n) { const Z = z + h * (0.3 + 0.35 * rnd.u()); block(X + w / n / 2, y - d / 2 * (1 - (1 - tp) * (Z - z) / h) - 0.2, Z, 1.3, 1.6, h * 0.2, 1, 0, 0.12); if (rnd.u() < 0.6) block(X + w / n * 0.3, y - d / 2 * (1 - (1 - tp) * 0.8) - 0.2, z + h * 0.76, 0.9, 1.6, h * 0.09, 1, 0, 0.12); } } };
    const cx = 27, cy = 540;
    tier(cx, cy, 340, 150, 26, 0, 13); tier(cx, cy + 8, 232, 118, 26, 26, 12); tier(cx, cy + 14, 150, 92, 28, 52, 10); tier(cx, cy + 18, 84, 66, 26, 80, 8, 0.86); tier(cx, cy + 20, 40, 42, 26, 106, 6, 0.8);
    for (const s of [1, -1]) { tier(cx + s * 122, cy - 34, 34, 44, 66, 0, 8, 0.8); tier(cx + s * 74, cy - 12, 24, 40, 74, 20, 7, 0.78); tier(cx + s * 205, cy - 10, 60, 70, 40, 0, 10); tier(cx + s * 190, cy + 20, 26, 36, 72, 0, 7, 0.76); tier(cx + s * 285, cy - 30, 44, 44, 30, 0, 9); tier(cx + s * 298, cy - 20, 16, 20, 58, 0, 6, 0.74); }
    block(cx, cy - 80, 0, 30, 16, 40, 0.8); block(cx, cy - 88.4, 0, 11, 2, 27, 0.8, 0, 0.06); block(cx, cy - 105, -4, 26, 50, 12, 0.7);
    for (let i = 0; i < 130; i++) { const X = cx + (rnd.u() - 0.5) * 760, Y = cy - 70 - 70 * rnd.u() + Math.abs(X - cx) * 0.15, w = 7 + 17 * rnd.u(), h = 5 + 15 * rnd.u() ** 2; block(X, Y, H(X, Y) - 4, w, w * (0.6 + 0.6 * rnd.u()), h + 4, 0.88, 0.5 * (rnd.u() - 0.5)); if (rnd.u() < 0.4) block(X + 2, Y, H(X, Y) + h, w * 0.4, w * 0.4, 4 + 6 * rnd.u(), 0.86); }
    for (let i = 1; i < 6; i++) { const a = Math.PI / 2 + i * Math.PI / 3 + 0.1, R = 280 + 120 * rnd.u(), x = R * Math.cos(a), y = R * Math.sin(a), n = 3 + (i % 3); for (let k = 0; k < n; k++) { const t = (k - (n - 1) / 2) * 36, h = 62 + 70 * rnd.u(), X = x - t * Math.sin(a), Y = y + t * Math.cos(a), w = a + Math.PI / 2 + 0.1 * (rnd.u() - 0.5), z = H(X, Y) - 5; block(X, Y, z, 26, 11, h, 0.74, w); block(X, Y, z, 31, 16, h * 0.16, 0.86, w); block(X, Y, z + h * 0.7, 21.5, 11.4, 1.6, 1, w, 0.7); block(X, Y, z + h * 0.3, 3.4, 12.4, h * 0.34, 0.9, w, 0.12); for (const s of [1, -1]) block(X + s * 8 * Math.cos(w), Y + s * 8 * Math.sin(w), z, 3, 13.4, h * (0.6 + 0.25 * rnd.u()), 0.76, w); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('color', new T.Float32BufferAttribute(K, 3)); scene.add(new T.Mesh(g, cliff));
  }
  { // eroded mesas around the horizon: talus below, gullied cliff above
    const N = 1500, M = 22, pos = [], idx = [], K = []; for (let i = 0; i <= N; i++) for (let k = 0; k < M; k++) { const a = i / N * 2 * Math.PI, R = 1050, x = R * Math.cos(a), y = R * Math.sin(a), b = vn(x / 260 + 5, y / 260), cut = 1 - ss(0.72, 0.92, Math.sin(a)), top = (200 * ss(0.42, 0.56, b) + 85 * ss(0.3, 0.36, vn(x / 90, y / 90)) * ss(0.36, 0.5, b) + 9 * vn(x / 9, y / 9)) * cut, u = k / (M - 1), z = u < 0.35 ? top * 0.42 * (u / 0.35) : top * (0.42 + 0.58 * (u - 0.35) / 0.65);
      const gul = Math.abs(2 * vn(x / 26, y / 26) - 1) * 26 + Math.abs(2 * vn(x / 9 + u, y / 9) - 1) * 9, led = 5 * vn(u * 13, 2) + 3 * vn(x / 7, u * 20), q = R + (u < 0.35 ? 130 * (u / 0.35 - 1) + gul * u / 0.35 : gul + 16 * (u - 0.35)) + led; pos.push(q * Math.cos(a), q * Math.sin(a), z - 10); K.push(1, 1, 1); }
    for (let i = 0; i < N; i++) for (let k = 0; k < M - 1; k++) { const a = i * M + k; idx.push(a, a + 1, a + M, a + 1, a + M + 1, a + M); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(K, 3)); g.setIndex(idx); g.computeVertexNormals(); scene.add(new T.Mesh(g, weather(std(0x9a7355, 0.95, 0, { side: T.DoubleSide }), 0.012, 0.6)));
  }

  // ---------- drone: a carbon racing quad, twice real size as in the current app ----------
  const blur = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.translate(64, 64); for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI, f = Math.max(0.06, Math.cos(a * 2 - 0.6) ** 6); x.strokeStyle = `rgba(255,255,255,${0.5 * f})`; x.lineWidth = 3.4; x.beginPath(); x.moveTo(-61 * Math.cos(a), -61 * Math.sin(a)); x.lineTo(61 * Math.cos(a), 61 * Math.sin(a)); x.stroke(); } x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 1.5; x.beginPath(); x.arc(0, 0, 61, 0, 7); x.stroke(); return new T.CanvasTexture(c); })();
  const props = [], mk = ghost => {
    const g = new T.Group(), gm = new T.MeshBasicMaterial({ color: BONE, transparent: true, opacity: 0.35, depthWrite: false }), m = (c, a, b) => ghost ? gm : std(c, a, b), carbon = m(0x24211f, 0.42, 0.25), metal = m(0x8d8378, 0.34, 0.95), brass = m(0xa87a44, 0.36, 0.95), rubber = m(0x17130f, 0.8), cloth = m(0x8a6b4a, 0.95), glass = m(0x05070a, 0.05, 0.6);
    const add = (geo, mat, x, y, z, rz = 0, rx = 0, ry = 0) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = !ghost; g.add(o); return o; }, B = (w, d, h) => new T.BoxGeometry(w, d, h), Y = (a, b, h, n = 20) => new T.CylinderGeometry(a, b, h, n), HP = Math.PI / 2;
    add(B(0.15, 0.036, 0.0035), carbon, 0, 0, 0); add(B(0.165, 0.03, 0.003), carbon, 0.004, 0, 0.03); for (const x of [-0.066, -0.022, 0.03, 0.072]) for (const y of [-0.013, 0.013]) add(Y(0.0024, 0.0024, 0.028, 8), brass, x, y, 0.015, 0, HP);
    add(B(0.034, 0.03, 0.008), m(0x243128, 0.6), -0.01, 0, 0.009); add(B(0.03, 0.028, 0.004), m(0x1a1f2a, 0.5), -0.01, 0, 0.017); add(B(0.085, 0.032, 0.024), cloth, -0.012, 0, 0.045); for (const x of [-0.034, 0.012]) add(B(0.011, 0.034, 0.0255), rubber, x, 0, 0.0455); add(B(0.012, 0.012, 0.01), m(0xb98a2c, 0.5), -0.062, 0, 0.044);
    for (const s of [1, -1]) add(B(0.034, 0.002, 0.034), carbon, 0.086, s * 0.0155, 0.017, 0, 0, -0.25); add(B(0.02, 0.026, 0.024), rubber, 0.09, 0, 0.018, 0, 0, -0.35); add(Y(0.0095, 0.0085, 0.014, 24), metal, 0.103, 0, 0.023, 0, 0, -0.35).rotation.set(0, 0, -HP + 0.35); add(new T.SphereGeometry(0.0085, 20, 14), glass, 0.1085, 0, 0.025);
    for (const s of [1, -1]) { add(Y(0.0016, 0.0016, 0.07, 6), rubber, -0.092, s * 0.014, 0.05, 0, HP * 0.62 * 1, s * 0.5); } add(B(0.012, 0.03, 0.006), ghost ? gm : new T.MeshBasicMaterial({ color: BLUE }), -0.084, 0, 0.012);
    for (const s of [1, -1]) { add(B(0.262, 0.017, 0.0055), carbon, 0, 0, -0.003, s * Math.PI / 4); add(B(0.2, 0.0045, 0.003), rubber, 0, 0, 0.0014, s * Math.PI / 4); }
    G.vehicle.mx.forEach((x, i) => { const y = G.vehicle.my[i], X = x * 0.092, Z = y * 0.092; add(Y(0.0125, 0.0125, 0.0055), rubber, X, Z, 0.0025, 0, HP); add(Y(0.0138, 0.0138, 0.011, 28), brass, X, Z, 0.0115, 0, HP); add(Y(0.0115, 0.0138, 0.0035, 28), metal, X, Z, 0.0186, 0, HP); add(Y(0.0042, 0.0042, 0.01, 6), metal, X, Z, 0.025, 0, HP); add(Y(0.007, 0.007, 0.005, 14), rubber, X, Z, 0.0225, 0, HP);
      const p = add(new T.CircleGeometry(0.0635, 40), ghost ? gm : new T.MeshStandardMaterial({ color: col(0xcdb592), roughness: 0.5, map: blur, transparent: true, side: T.DoubleSide, depthWrite: false }), X, Z, 0.0235); p.castShadow = false; p.userData.s = G.vehicle.ms[i]; props.push(p); });
    g.scale.setScalar(2); scene.add(g); return g;
  };
  const drone = mk(false), ghost = mk(true);
  const line = (n, c, o, type = T.Line, vc = false) => { const g = new T.BufferGeometry(), a = new Float32Array(n * 3); g.setAttribute('position', new T.BufferAttribute(a, 3)); const l = new type(g, new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, fog: false, depthWrite: false })); l.frustumCulled = false; scene.add(l); return { a, g }; };
  const wire = (N, c, o) => { const { a, g } = line(N, c, o); return pts => { const n = Math.min(N, pts.length), k = pts.length - n; for (let i = 0; i < n; i++) a.set(pts[k + i], i * 3); g.attributes.position.needsUpdate = true; g.setDrawRange(0, n); }; };
  // the flown path: a fine thread of light that fades with age
  const ribbon = (N, c) => { const g = new T.BufferGeometry(), a = new Float32Array(N * 6), k3 = new Float32Array(N * 6), ix = []; for (let i = 0; i < N - 1; i++) ix.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setAttribute('color', new T.BufferAttribute(k3, 3)); g.setIndex(ix); const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: c, vertexColors: true, side: T.DoubleSide, fog: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); m.frustumCulled = false; scene.add(m);
    return (pts, w) => { const n = Math.min(N, pts.length), off = pts.length - n, e = cam.position; for (let i = 0; i < n; i++) { const p = pts[off + i], b = pts[off + Math.max(0, i - 1)], q = pts[off + Math.min(n - 1, i + 1)], d = Math.hypot(p[0] - e.x, p[1] - e.y, p[2] - e.z), x = q[0] - b[0], y = q[1] - b[1], l = Math.hypot(x, y) || 1, k = w * clamp(d / 5, 0.25, 6), nx = -y / l * k, ny = x / l * k, f = (i / n) ** 1.6 * ss(0.8, 3.5, d); a.set([p[0] - nx, p[1] - ny, p[2], p[0] + nx, p[1] + ny, p[2]], i * 6); k3.fill(f, i * 6, i * 6 + 6); } g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true; g.setDrawRange(0, Math.max(0, n - 1) * 6); }; };
  const plan = wire(1600, new T.Color(0.05, 0.03, 0.02), 0.4), trail = ribbon(420, BLUE);
  const fix = new T.InstancedMesh(new T.SphereGeometry(0.022, 10, 8), new T.MeshBasicMaterial({ color: BONE }), 40); fix.frustumCulled = false; scene.add(fix);
  const pad = put(new T.CylinderGeometry(1.55, 2.2, 4, 8), basalt, 0, 0, -1.97), padR = put(new T.RingGeometry(1.06, 1.1, 64), new T.MeshBasicMaterial({ color: BLUE }), 0, 0, 0.045, false); pad.castShadow = pad.receiveShadow = true;
  const mast = std(0x4a4038, 0.6, 0.6); for (const [x, y, z] of G.beacons) { const b = H(x, y) - 0.4; put(new T.CylinderGeometry(0.035, 0.05, z - b, 10), mast, x, y, (z + b) / 2).castShadow = true; for (let k = 0; k < 3; k++) { const a = k * 2.094, o = put(new T.CylinderGeometry(0.018, 0.018, 1.9, 6), mast, x + 0.42 * Math.cos(a), y + 0.42 * Math.sin(a), b + 1.1, false); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(-0.84 * Math.cos(a), -0.84 * Math.sin(a), 1.6).normalize()); } put(new T.CylinderGeometry(0.12, 0.12, 0.34, 16), mast, x, y, z); put(new T.SphereGeometry(0.05, 12, 8), new T.MeshBasicMaterial({ color: new T.Color(4, 2.2, 1) }), x, y, z + 0.24); }
  // sand carried on the simulated wind: fine grains, and soft veils of dust
  const NS = 520, S = line(NS * 2, new T.Color(1.0, 0.70, 0.42), 0.16, T.LineSegments), grains = Array.from({ length: NS }, () => [rnd.u() * 44 - 22, rnd.u() * 44 - 22, rnd.u() * rnd.u() * 7 - 2]);
  const puff = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), d = x.createImageData(128, 128); for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const q = Math.hypot(i - 64, (j - 64) * 1.15) / 64, n = 0.55 * vn(i / 22, j / 14) + 0.3 * vn(i / 9, j / 6) + 0.15 * vn(i / 4, j / 3), k = 4 * (j * 128 + i); d.data[k] = d.data[k + 1] = d.data[k + 2] = 255; d.data[k + 3] = 255 * ss(1, 0.1, q) * ss(0.22, 0.85, n + 0.25 * (1 - q)); } x.putImageData(d, 0, 0); return new T.CanvasTexture(c); })();
  const veils = Array.from({ length: 34 }, () => { const m = new T.SpriteMaterial({ map: puff, color: new T.Color(0.74, 0.49, 0.29), transparent: true, opacity: 0, depthWrite: false }), o = new T.Sprite(m), s = 16 + 22 * rnd.u(); o.scale.set(s, s * 0.3, 1); m.rotation = 0.1 * (rnd.u() - 0.5); scene.add(o); return { o, m, p: [rnd.u() * 160 - 80, rnd.u() * 160 - 80], v: 0.5 + 0.4 * rnd.u(), z: s * 0.07, a: 0.10 + 0.16 * rnd.u() }; });

  // ---------- gates: weathered basalt frames with a light seam that wakes on the next gate ----------
  const O = G.gateSize.outer, I = G.gateSize.inner, sq = (s, h) => { s.moveTo(-h, -h); s.lineTo(h, -h); s.lineTo(h, h); s.lineTo(-h, h); s.lineTo(-h, -h); return s; }, sh = sq(new T.Shape(), O); sh.holes.push(sq(new T.Path(), I));
  const turn = g => { g.rotateY(Math.PI / 2); g.rotateX(Math.PI / 2); return g; }, frame = new T.ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.03, bevelSegments: 2 }); frame.translate(0, 0, -0.17); turn(frame);
  const sm = sq(new T.Shape(), I + 0.115); sm.holes.push(sq(new T.Path(), I + 0.07)); const seam = turn(new T.ShapeGeometry(sm));
  let gates = [], off = null, yaw = 0, pitch = 0, orbit = 0, sx = 0, sy = 0, dist = 1, clock = 0, drag = null, res = 1, slow = 0;
  // ---------- film: glare, light shafts, tone curve, grain ----------
  const post = (() => {
    const half = { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter }, gl2 = r.capabilities.isWebGL2, main = gl2 ? new T.WebGLMultisampleRenderTarget(4, 4, half) : new T.WebGLRenderTarget(4, 4, half); if (gl2) main.samples = 4;
    const small = () => new T.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false }), a = small(), b = small(), c = small(), d = small(), e = small(), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene(), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), pt = new T.Vector3(); quad.frustumCulled = false; qs.add(quad);
    const mat = (u, f) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;' + f });
    const bright = mat({ t: null, p: new T.Vector2() }, 'uniform sampler2D t;uniform vec2 p;void main(){vec3 c=vec3(0.);for(int i=0;i<4;i++)c+=min(texture2D(t,u+p*vec2(i<2?-1.:1.,mod(float(i),2.)*2.-1.)).rgb,vec3(9.));c*=.25;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.85,1.9,l),1.);}');
    const blurM = mat({ t: null, p: new T.Vector2() }, 'uniform sampler2D t;uniform vec2 p;void main(){vec3 c=texture2D(t,u).rgb*.1964;c+=(texture2D(t,u+p*1.41).rgb+texture2D(t,u-p*1.41).rgb)*.2969;c+=(texture2D(t,u+p*3.29).rgb+texture2D(t,u-p*3.29).rgb)*.0945;c+=(texture2D(t,u+p*5.18).rgb+texture2D(t,u-p*5.18).rgb)*.0104;gl_FragColor=vec4(c,1.);}');
    const rays = mat({ t: null, s: new T.Vector2(), k: 0 }, 'uniform sampler2D t;uniform vec2 s;uniform float k;void main(){vec2 q=u,d=(s-u)/40.;q+=d*fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23)))*43758.5);vec3 c=vec3(0.);float w=1.;for(int i=0;i<36;i++){c+=texture2D(t,q).rgb*w;w*=.965;q+=d;}gl_FragColor=vec4(c/20.*k,1.);}');
    const film = mat({ t: null, a: null, b: null, c: null, g: 0, as: 1 }, `uniform sampler2D t,a,b,c;uniform float g,as;vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
      void main(){vec3 x=texture2D(t,u).rgb+texture2D(a,u).rgb*.16+texture2D(b,u).rgb*.20+texture2D(c,u).rgb*.13;vec2 q=(u-.5)*vec2(min(as,1.6),1.);x*=1.-.42*smoothstep(.35,1.05,length(q));float l=dot(x,vec3(.3,.59,.11));x=mix(vec3(l),x,1.0);x=pow(aces(x*.74),vec3(1./2.2))*vec3(1.,.972,.90);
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
    for (const g of gates) scene.remove(g.o); off = null; yaw = pitch = 0;
    gates = race.course.gates.map(g => { const o = new T.Group(), m = new T.MeshBasicMaterial({ side: T.DoubleSide }), f = new T.Mesh(frame, basalt); f.castShadow = f.receiveShadow = true; o.add(f); for (const x of [0.206, -0.206]) { const l = new T.Mesh(seam, m); l.position.x = x; o.add(l); } const b = H(g.p[0], g.p[1]) - 0.3, len = g.p[2] - O - b; for (const s of [1, -1]) { const leg = new T.Mesh(new T.BoxGeometry(0.24, 0.17, len), basalt); leg.position.set(0, s * (O - 0.15), -O - len / 2); leg.castShadow = leg.receiveShadow = true; o.add(leg); } o.position.set(...g.p); o.rotation.z = g.yaw; scene.add(o); return { o, m }; });
    plan(Array.from({ length: 1600 }, (_, i) => race.traj.at(race.traj.total * i / 1599).p)); const s = race.course.start; pad.position.set(s[0], s[1], -1.97); padR.position.set(s[0], s[1], 0.045);
  };
  const o3 = new T.Object3D(), v = new T.Vector3(), set = (o, p, q) => { o.position.set(...p); o.quaternion.set(q[1], q[2], q[3], q[0]); };
  // view: brief | chase | fpv | over. free = screen edges covered by panels
  const draw = (race, dt, fixes, path, view, free, spin) => {
    const w = innerWidth, h = innerHeight, dpr = Math.max(1, Math.min(2, devicePixelRatio) * res), key = w + 'x' + h + dpr, p = race.quad.p, e = race.ekf, tick = race.calm ? dt : Math.min(0.1, spin), wide = view === 'brief' || view === 'over';
    if (spin < 0.2) slow = slow * 0.95 + spin * 0.05; if (slow > 0.024 && dpr > 1) { res *= 0.8; slow = 0; } // trade sharpness for smoothness on slower machines
    if (canvas.dataset.k !== key) { canvas.dataset.k = key; r.setPixelRatio(dpr); r.setSize(w, h, false); post.size(Math.round(w * dpr), Math.round(h * dpr)); cam.aspect = w / h; }
    set(drone, p, race.quad.q); set(ghost, e.p, e.q); drone.visible = view !== 'fpv'; ghost.visible = drone.visible && norm(sub(e.p, p)) > 0.1;
    gates.forEach((g, i) => { const bad = race.hitGate === i || race.results.some(x => !x.ok && x.gate % gates.length === i), next = race.next < race.total && race.next % gates.length === i; g.m.color.setRGB(0.012, 0.01, 0.009); if (bad) g.m.color.copy(RUST).multiplyScalar(2.2); else if (next) g.m.color.copy(BLUE).multiplyScalar(3.4); if (next) { glow.position.copy(g.o.position); glow.intensity = 5; } });
    fixes = fixes.filter(x => Math.hypot(x[0] - cam.position.x, x[1] - cam.position.y, x[2] - cam.position.z) > 6); fixes.forEach((x, i) => { o3.position.set(...x); o3.updateMatrix(); fix.setMatrixAt(i, o3.matrix); }); fix.count = fixes.length; fix.instanceMatrix.needsUpdate = true; trail(path, 0.011);
    const cx = wide ? 0 : p[0], cy = wide ? 0 : p[1]; sun.position.set(cx, cy, 0).addScaledVector(LIT, 110); sun.target.position.set(cx, cy, 0);
    const k = 1 - Math.exp(-Math.min(0.1, spin) * 5), narrow = Math.max(1, 1.45 / ((w - free.r) / Math.max(200, h - free.b))); sx += (free.r / 2 - sx) * k; sy += (free.b / 2 - sy) * k; dist += (narrow - dist) * k;
    if (view === 'fpv') { cam.clearViewOffset(); const R = G.m.rotm(race.quad.q), c = Math.cos(0.35), s = Math.sin(0.35), f = [0, 1, 2].map(i => R[3 * i] * c + R[3 * i + 2] * s); cam.fov = 92; cam.up.set(...[0, 1, 2].map(i => R[3 * i + 2] * c - R[3 * i] * s)); cam.position.set(...p.map((x, i) => x + 0.15 * f[i])); cam.lookAt(v.set(...p.map((x, i) => x + 5 * f[i]))); }
    else if (wide) { if (!drag) orbit += tick * 0.01 * (view === 'brief' && !race.calm); const top = view === 'over', a = -Math.PI / 2 + orbit + yaw, el = Math.max(0.03, (top ? 0.6 : 0.095) + pitch), R = (top ? 62 : 58) * Math.min(1.9, dist); cam.fov = top ? 44 : 40; cam.up.set(0, 0, 1); cam.position.set(R * Math.cos(a) * Math.cos(el), R * Math.sin(a) * Math.cos(el), R * Math.sin(el)); cam.position.z = Math.max(cam.position.z, H(cam.position.x, cam.position.y) + 3); cam.lookAt(0, 0, top ? 2 : cam.position.z + R * 0.085); }
    else { const a = (race.yawRef ?? race.course.yaw) + yaw, el = Math.max(-0.1, 0.13 + pitch), D = 3.7 * Math.min(1.35, dist); v.set(-D * Math.cos(a) * Math.cos(el), -D * Math.sin(a) * Math.cos(el), D * Math.sin(el)); off = off ? off.lerp(v, 1 - Math.exp(-dt * 5)) : v.clone(); if (drag) off.copy(v); cam.fov = 58; cam.up.set(0, 0, 1); cam.position.set(...p).add(off); cam.position.z = Math.max(0.35, cam.position.z); cam.lookAt(p[0] + 1.6 * Math.cos(a), p[1] + 1.6 * Math.sin(a), p[2] + 0.45); }
    if (view !== 'fpv') cam.setViewOffset(w, h, sx, sy, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const wd = race.t && race.windModel.now ? race.windModel.now : [race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir), 0], ws = Math.hypot(wd[0], wd[1]); clock += tick; uT.value = clock; uW.value.set(race.cfg.wind * Math.cos(race.cfg.windDir), race.cfg.wind * Math.sin(race.cfg.windDir));
    const c = cam.position; grains.forEach((s, i) => { for (let j = 0; j < 3; j++) { s[j] += wd[j] * tick; if (j < 2) { while (s[j] < c.getComponent(j) - 22) s[j] += 44; while (s[j] > c.getComponent(j) + 22) s[j] -= 44; } } if (s[2] > 7 || s[2] < -2.6) s[2] = -2 + 7 * rnd.u() * rnd.u(); S.a.set([s[0], s[1], s[2], s[0] + wd[0] * 0.05, s[1] + wd[1] * 0.05, s[2] + wd[2] * 0.05], i * 6); }); S.g.attributes.position.needsUpdate = true; S.g.setDrawRange(0, ws < 0.5 ? 0 : 2 * Math.round(NS * Math.min(1, 0.25 + ws / 14)));
    for (const q of props) q.rotation.z += dt * 97 * q.userData.s;
    for (const q of veils) { for (let j = 0; j < 2; j++) { q.p[j] += wd[j] * tick * q.v; const e = c.getComponent(j); while (q.p[j] < e - 80) q.p[j] += 160; while (q.p[j] > e + 80) q.p[j] -= 160; } const d = Math.hypot(q.p[0] - c.x, q.p[1] - c.y); q.o.position.set(q.p[0], q.p[1], H(q.p[0], q.p[1]) + q.z); q.m.opacity = q.a * ss(9, 26, d) * (1 - ss(60, 80, d)) * Math.min(1, ws / 7); }
    post.run();
  };
  const where = p => { v.set(...p).project(cam); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, front: v.z < 1 }; };
  return { load, draw, where };
};
