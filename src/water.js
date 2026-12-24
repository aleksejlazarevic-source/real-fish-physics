// Shallow turquoise lagoon: rippled seabed, projected caustics, refraction, surface glints and the light swimmers take from
// one another. World height 0 is the sand and 512 is the surface.
import { TAU, clamp, cos, lerp, max, min, pi, sin } from './math.js';

// Orthographic projection. Project each vertex along the same sun
// vector to the sand, then attenuate through the water above it.
export const aboveSampler = (tex) => `
  uniform sampler2D uAbove;
  // uAbove holds, for every ray of sunlight, the height of the topmost swimmer it meets.
  float shaded(vec2 at,float height){
    vec2 r=vec2(.0030,.0053),q=vec2(at.x,1.-at.y);
    vec4 h=vec4(${tex}(uAbove,q+r*vec2(.9,.4)).r,${tex}(uAbove,q+r*vec2(-.4,.9)).r,${tex}(uAbove,q+r*vec2(-.9,-.4)).r,${tex}(uAbove,q+r*vec2(.4,-.9)).r);
    float own=max(0.,height)/512.;
    return dot(smoothstep(vec4(own+.045),vec4(own+.080),h),vec4(.25));
  }`;
/** The same in GLSL ES 1.00, plus the caustic map, for the shark and koi shaders. */
export const optics =
  `
    uniform sampler2D uCaustics;
    varying float height;
  ` + aboveSampler('texture2D');

/**
 * Seabed grain: nine octaves of tileable gradient noise with equal energy, close to the 1/f roughness of rippled sand, plus a
 * few dark shell flecks. Made in code, so there is no photograph to license or download. Returns size x size RGBA bytes.
 */
export function makeSand(size = 640) {
  let seed = 20261224;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const height = new Float32Array(size * size);
  const octave = new Float32Array(size * size);
  for (const cells of [2, 4, 7, 13, 26, 53, 106, 213, 320]) {
    // One random slope per lattice point; the lattice wraps, so the tile repeats without a seam.
    const slope = Array.from({ length: cells * cells }, () => random() * TAU);
    const gx = Float32Array.from(slope, cos);
    const gy = Float32Array.from(slope, sin);
    const cell = new Int32Array(size);
    const next = new Int32Array(size);
    const part = new Float32Array(size);
    const fade = new Float32Array(size);
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) * cells) / size;
      const f = u - (cell[x] = Math.floor(u));
      next[x] = (cell[x] + 1) % cells;
      part[x] = f;
      fade[x] = f * f * f * (f * (f * 6 - 15) + 10);
    }
    let power = 0;
    for (let y = 0, k = 0; y < size; y++) {
      const row = cell[y] * cells;
      const below = next[y] * cells;
      const fy = part[y];
      for (let x = 0; x < size; x++, k++) {
        const a = row + cell[x];
        const b = row + next[x];
        const c = below + cell[x];
        const d = below + next[x];
        const fx = part[x];
        const top = lerp(gx[a] * fx + gy[a] * fy, gx[b] * (fx - 1) + gy[b] * fy, fade[x]);
        const bottom = lerp(gx[c] * fx + gy[c] * (fy - 1), gx[d] * (fx - 1) + gy[d] * (fy - 1), fade[x]);
        const h = (octave[k] = lerp(top, bottom, fade[y]));
        power += h * h;
      }
    }
    const gain = 0.0465 / Math.sqrt(power / octave.length);
    for (let k = 0; k < height.length; k++) height[k] += octave[k] * gain;
  }
  for (let n = 0; n < 70; n++) {
    const x = (random() * size) | 0;
    const y = (random() * size) | 0;
    const length = 1 + random() * 2.5;
    const angle = random() * pi;
    for (let j = -4; j <= 4; j++)
      for (let i = -4; i <= 4; i++) {
        const along = (i * cos(angle) + j * sin(angle)) / length;
        const across = j * cos(angle) - i * sin(angle);
        height[((y + j + size) % size) * size + ((x + i + size) % size)] -= 0.32 * Math.exp(-(along * along + across * across));
      }
  }
  const pixels = new Uint8Array(size * size * 4);
  for (let k = 0; k < height.length; k++) {
    pixels[4 * k] = pixels[4 * k + 1] = pixels[4 * k + 2] = clamp(Math.round((0.471 + height[k]) * 255), 0, 255);
    pixels[4 * k + 3] = 255;
  }
  return pixels;
}

/** @returns {{draw(view:object,time:number):void}} */
export function createWater({ gl, program: makeProg, sand }, world) {
  const count = world.swimmers.length;
  // Seabed. Drawn once per resize, never per frame.
  const bedProg = makeProg(
    `attribute vec2 aPos; varying vec2 vUv;
       void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`,
    `precision highp float;
       varying vec2 vUv;
       uniform sampler2D uSand;
       void main(){
         vec2 uv=vUv;
         vec2 p=(uv-vec2(.56,.39))*vec2(2400.,1350.);
         float shoal=texture2D(uSand,p*.000338+.36,4.).r;
         float bed=texture2D(uSand,p*.000653).r;
         float detail=texture2D(uSand,vec2(p.y,-p.x)*.00167).r;
         float shallow=clamp(.32+.95*(shoal-.42)+.175*(bed-.43)-(800.*sin(p.x/800.))*.00046-p.y*.00019,0.,1.);
         vec3 col=mix(vec3(.035,.55,.526),vec3(.695,.907,.764),shallow);
         float fleck=texture2D(uSand,p*.00228+.19,-.84).r;
         col+=(bed-.47)*vec3(.147,.141,.13)+(detail-.47)*.16+(fleck-.47)*.21;
         col-=vec3(.045,.067,.053)*smoothstep(.59,.82,detail)*smoothstep(.53,.71,bed);
         vec2 w=uv-.5;
         gl_FragColor=vec4(col*(1.-.19*dot(w,w)),1.);
       }`,
    { fixedView: true },
  );

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  // Sunlight map: swimmers projected along the sun, keeping the greatest height, so each can shade the ones below it.
  let sunMap;
  function drawAbove() {
    const w = 600,
      h = 338;
    if (!sunMap) {
      const x = gl.createTexture(),
        f = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, x);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      sunMap = { x, f };
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sunMap.f);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquation(gl.MAX);
    // The ray is the deepest swimmer, so it shades nobody.
    for (const f of world.layers) if (f.species !== 'ray') f.draw(f.view, 2);
    gl.blendEquation(gl.FUNC_ADD);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, sunMap.x);
  }
  // Quadrature slope maps. Each band has its own dispersion rate.
  // Mode directions are periodic on a square, so the sampling origin can move freely.
  const N = 128,
    wave = new Float32Array(4 * N * N),
    pixels = new Uint8Array(wave.length);
  let seed = 34122;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 94; i++) {
    const theta = (random() - 0.5) * Math.PI * 1.52 + 0.38,
      k = 6 + random() * 5;
    const a = Math.round(k * Math.cos(theta)),
      b = Math.round(k * Math.sin(theta));
    const phase = random() * TAU,
      sx = a / k,
      sy = b / k;
    const s = new Float32Array(N),
      c = new Float32Array(N);
    for (let x = 0; x < N; x++) {
      s[x] = Math.sin((TAU * a * x) / N);
      c[x] = Math.cos((TAU * a * x) / N);
    }
    for (let y = 0; y < N; y++) {
      const p = (TAU * b * y) / N + phase,
        u = Math.cos(p),
        v = Math.sin(p);
      for (let x = 0, j = y * N * 4; x < N; x++, j += 4) {
        const h = c[x] * u - s[x] * v,
          l = c[x] * v + s[x] * u;
        wave[j] += sx * h;
        wave[j + 1] += sy * h;
        wave[j + 2] += sx * l;
        wave[j + 3] += sy * l;
      }
    }
  }
  for (let i = 0; i < pixels.length; i++) pixels[i] = clamp(Math.round(127.5 + wave[i] * 6.4), 0, 255);
  function tex(w, h, data, repeat) {
    const o = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, o);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return o;
  }
  const slope = tex(N, N, pixels, true);
  function target(w, h) {
    const f = gl.createFramebuffer(),
      t = tex(w, h, null, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f, w, h };
  }
  const full = target(576, 324),
    scene = target(1, 1);
  let focus = full,
    low,
    fine;
  const pts = [],
    indices = [],
    nx = 144,
    ny = 88;
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      pts.push((i / nx) * 1.14 - 0.07, (j / ny) * 1.14 - 0.07);
      const n = j * (nx + 1) + i;
      if (j < ny && i < nx) indices.push(n, n + 1, n + nx + 1, n + 1, n + nx + 2, n + nx + 1);
    }
  const verts = gl.createBuffer(),
    tris = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, verts);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tris);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  const coarse = [];
  for (let j = 0; j < ny; j += 2)
    for (let i = 0; i < nx; i += 2) {
      const n = j * (nx + 1) + i,
        k = n + 2 * (nx + 1);
      coarse.push(n, n + 2, k, n + 2, k + 2, k);
    }
  const coarseTris = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, coarseTris);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(coarse), gl.STATIC_DRAW);
  const vs = `#version 300 es
      in vec2 pos;
      uniform sampler2D slope;
      uniform vec2 span,origin;
      uniform vec4 phase,trail[${count * 10}],bow[${count}],ripple;
      uniform float t,pass;
      out vec2 uv,tilt;
      vec2 ocean(vec2 p,vec2 z){
        vec4 v=texture(slope,p)-.5;
        return v.xy*z.x+v.zw*z.y;
      }
      void main(){
        vec2 p=pos*span+origin;
        vec2 a=ocean(p/928.+vec2(.02,-.013)*t,phase.xy);
        vec2 b=ocean(vec2(-p.y,p.x)/518.+vec2(.013,.031)*t+.34,phase.zw);
        vec2 c=ocean(p.yx/2240.-.023*t,vec2(cos(3.2*t),sin(3.2*t)));
        float shelf=smoothstep(0.,1.,.51-(800.*sin(p.x/800.))*.00088-p.y*.0003);
        vec2 cap=ocean(vec2(p.x*.89+p.y*.44,p.y*1.14-p.x*.58)/396.+.019*t,vec2(cos(9.7*t),sin(9.7*t)));
        vec2 d=a*(57.-shelf*13.)+vec2(b.y,-b.x)*(21.+shelf*9.)+c.yx*74.;
        d+=vec2(.89*cap.x-.58*cap.y,.44*cap.x+1.14*cap.y)*(4.+shelf*9.);

        for(int j=0;j<${count};j++){
          int start=j*10;
          vec4 prow=bow[j];
          vec2 head=p-prow.xy;
          if(dot(head,head)<720000.){
            if(distance(p,trail[start].xy)<505.){
              for(int i=start;i<start+10;i++){
                vec4 wake=trail[i];
                vec2 off=p-wake.xy;
                float r=length(off),delta=r-wake.z;
                float env=max(0.,1.-delta*delta*.00019);
                d+=off/max(16.,r)*(env*env*wake.w*sin(.122*delta));
              }
            }
            float reach=length(head);
            float side=dot(head,prow.zw);
            float crest=length(vec2(dot(head,vec2(prow.w,-prow.z)),side*.56))-.32*side;
            d+=head/max(20.,reach)*sin(crest*.084)*(1.-smoothstep(40.,247.,reach))*length(prow.zw)*5.5;
          }
        }
        if(ripple.w>0.){
          vec2 off=p-ripple.xy;
          float r=length(off),delta=r-ripple.z;
          d+=off/max(r,5.)*ripple.w*sin(.137*delta)*(1.-smoothstep(12.,74.,abs(delta)));
        }
        tilt=d*.039;
        uv=pos+pass*d*.17/span*smoothstep(0.,.04,min(min(pos.x,pos.y),1.-max(pos.x,pos.y)));
        gl_Position=vec4((pos+(1.-pass)*d/span)*2.-1.,0.,1.);
        if(pass>.5)gl_Position.y=-gl_Position.y;
      }`;
  // Project rays to the bed. The area ratio gives irradiance, including folds.
  const project = makeProg(
    vs,
    `#version 300 es
      precision highp float;
      out vec4 color;
      in vec2 uv;
      uniform float area;
      void main(){
        vec2 x=dFdx(uv),y=dFdy(uv);
        float flux=abs(x.x*y.y-y.x*x.y)*area;
        color=vec4(vec3(flux*.142),1.);
      }`,
    { fixedView: true },
  );
  const refract = makeProg(
    vs,
    `#version 300 es
      precision highp float;
      out vec4 color;
      in vec2 uv,tilt;
      uniform sampler2D scene,caustics;
      void main(){
        vec3 col=texture(scene,uv).rgb;
        float light=textureLod(caustics,uv,1.).r;
        
        col+=vec3(.91,.91,.72)*((light-.126)*.62);
        col+=vec3(.14,.095,.065)*max(0.,light-.44);
        vec2 h=tilt-vec2(-1.06,.87);
        float glint=max(0.,1.-dot(h,h)*2.1);
        col+=vec3(.93,1.,1.)*(.095*glint*glint*glint+.019*tilt.y+.016*dot(tilt,tilt));
        color=vec4(col,1.);
      }`,
  );
  const trail = new Float32Array(count * 40),
    bows = new Float32Array(count * 4);
  const locations = new Map();
  for (const prog of [project, refract]) {
    const slots = { pos: gl.getAttribLocation(prog, 'pos') };
    for (const key of ['span', 'origin', 'phase', 't', 'pass', 'trail[0]', 'bow[0]', 'ripple', 'slope', 'area', 'caustics'])
      slots[key] = gl.getUniformLocation(prog, key);
    locations.set(prog, slots);
  }
  function mesh(program, s, t, last) {
    gl.useProgram(program);
    const slots = locations.get(program),
      u = (k) => slots[k],
      scale = s.scale;
    const ox = s.originX,
      oy = s.originY;
    gl.uniform2f(u('span'), s.width / scale, s.height / scale);
    gl.uniform2f(u('origin'), ox / scale, oy / scale);
    gl.uniform4f(u('phase'), Math.cos(4.4 * t), Math.sin(4.4 * t), Math.cos(6.7 * t), Math.sin(6.7 * t));
    gl.uniform1f(u('t'), t);
    gl.uniform1f(u('pass'), last ? 1 : 0);

    if (!last)
      for (const f of world.swimmers) {
        const p = f.view.points[2],
          j = f.id * 4,
          gain = min(1, (f.speed / f.L) * 1.52);
        bows[j] = p.x + ox / scale;
        bows[j + 1] = p.y + oy / scale;
        bows[j + 2] = -gain * cos(f.h);
        bows[j + 3] = -gain * sin(f.h);
        for (let i = 0; i < 10; i++) {
          const w = f.trail[i],
            a = w ? t - w.t : 0,
            k = 10 * j + 4 * i;
          trail[k] = (w ? w.x : f.x) + ox / scale;
          trail[k + 1] = (w ? w.y : f.y) + oy / scale;
          trail[k + 2] = a * 154;
          trail[k + 3] = w ? min(1.2, w.v) * (f.species === 'ray' ? 13 : 9.4) * sin(pi * a * 1.5) : 0;
        }
      }
    gl.uniform4fv(u('trail[0]'), trail);
    gl.uniform4fv(u('bow[0]'), bows);
    const mark = world.ripple,
      age = mark ? t - mark.t : 2;
    if (age < 1.6) gl.uniform4f(u('ripple'), mark.x + ox / scale, mark.y + oy / scale, age * 183, 19 * (1 - age / 1.6));
    else gl.uniform4f(u('ripple'), 0, 0, 0, 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, slope);
    gl.uniform1i(u('slope'), 2);
    if (last) gl.uniform1i(u('caustics'), 1);
    else gl.uniform1f(u('area'), focus.w * focus.h);
    gl.bindBuffer(gl.ARRAY_BUFFER, verts);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, focus !== low && !last ? tris : coarseTris);
    const p = slots.pos;
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.drawElements(gl.TRIANGLES, focus !== low && !last ? indices.length : coarse.length, gl.UNSIGNED_SHORT, 0);
  }
  return {
    /** Caustics, sunlight map and seabed, then the refracted lagoon on screen. The swimmers are drawn over it. */
    draw(s, t) {
      // Keep full-size art and adapt the caustic map independently.
      focus = s.near ? (fine ?? (fine = target(1152, 648))) : s.coarse ? (low ?? (low = target(448, 252))) : full;
      if (!s.near && fine) {
        gl.deleteTexture(fine.t);
        gl.deleteFramebuffer(fine.f);
        fine = null;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, focus.f);
      gl.viewport(0, 0, focus.w, focus.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      mesh(project, s, t, false);
      gl.disable(gl.BLEND);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, focus.t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 1);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
      gl.disable(gl.BLEND);
      drawAbove();
      gl.disable(gl.BLEND);
      const g = s.near ? min(2.6, 3840 / gl.canvas.width) : 1,
        w = Math.round(gl.canvas.width * g),
        h = Math.round(gl.canvas.height * g);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      // Sand, depth shading and vignette only change at resize.
      if (w !== scene.w || h !== scene.h) {
        scene.w = w;
        scene.h = h;
        gl.bindTexture(gl.TEXTURE_2D, scene.t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f);
        gl.useProgram(bedProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        const p = gl.getAttribLocation(bedProg, 'aPos');
        gl.enableVertexAttribArray(p);
        gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, sand);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, scene.t);
      s.view();
      mesh(refract, s, t, true);
    },
  };
}
