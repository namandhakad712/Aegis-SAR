/* AEGIS EVIDENCE ARCHIVE — HERO
   Hand-written GLSL: interferometric-fringe deformation field.
   Raw WebGL. No libraries. Green/cyan InSAR bands on black, amber hotspots.

   import { initHero } from './hero.js'
*/

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main(){
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2  u_res;
uniform float u_time;
uniform vec2  u_mouse;   /* smoothed, -1..1 */
varying vec2  v_uv;

#define TAU 6.28318530718

float hash(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float vnoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main(){
  vec2 uv = v_uv;
  /* aspect-corrected arena, roughly -1.8..1.8 x */
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.0;
  float t = u_time * 0.05;

  /* --- drifting deformation sources (lissajous walks) --- */
  vec2 s1 = vec2(sin(t * 1.30) * 0.62, cos(t * 0.70) * 0.38) + u_mouse * 0.30;
  vec2 s2 = vec2(cos(t * 0.90 + 2.1) * 0.85, sin(t * 1.10 + 1.2) * 0.46);
  vec2 s3 = vec2(sin(t * 0.60 + 4.0) * 0.40, cos(t * 1.40 + 3.3) * 0.62);

  float d1 = length(p - s1);
  float d2 = length(p - s2);
  float d3 = length(p - s3);

  /* --- InSAR-style displacement field (decaying from each source) --- */
  float disp = 0.0;
  disp += 3.2 * exp(-d1 * 1.65);
  disp += 2.1 * exp(-d2 * 1.15);
  disp += 1.6 * exp(-d3 * 1.35);
  disp += 0.45 * vnoise(p * 1.6 + t * 2.0);

  /* phase -> wrapped fringes */
  float phase = disp * 6.6 - t * 2.6;
  float fringe = cos(phase * TAU * 0.5);
  float rings  = pow(abs(fringe), 2.6);

  /* secondary phase-shifted band system reads as terrain texture */
  float fringe2 = cos(phase * 0.47 * TAU * 0.5 + 1.7);
  float band2 = smoothstep(0.05, 0.85, fringe2);

  vec3 black = vec3(0.014, 0.024, 0.018);
  vec3 green = vec3(0.345, 0.890, 0.545);   /* #57e389 */
  vec3 cyan  = vec3(0.282, 0.898, 0.761);   /* #48e5c2 */
  vec3 amber = vec3(1.000, 0.706, 0.329);   /* #ffb454 */

  vec3 col = black;
  col = mix(col, green * 0.62, rings * 0.62);
  col += green * pow(abs(fringe), 9.0) * 0.10;   /* thin bright isolines */
  col = mix(col, cyan, band2 * 0.15);

  /* amber hotspots pulsing at source cores */
  float hot = exp(-d1 * 3.4) * (0.58 + 0.42 * sin(u_time * 1.1));
  hot += exp(-d2 * 4.0) * 0.60 * (0.55 + 0.45 * sin(u_time * 0.85 + 2.0));
  hot += exp(-d3 * 4.6) * 0.42 * (0.55 + 0.45 * sin(u_time * 1.5 + 4.0));
  col += amber * hot * 1.15;

  /* faint survey grid */
  float gx = smoothstep(0.986, 1.0, cos(p.x * 7.0));
  float gy = smoothstep(0.986, 1.0, cos(p.y * 7.0));
  col += green * gx * gy * 0.05;

  /* lower half settles darker (text lives there) */
  float settle = smoothstep(0.05, 0.75, uv.y);
  col *= mix(0.38, 1.0, settle);

  /* vignette */
  float vig = 1.0 - smoothstep(0.55, 1.75, length(p) * 1.05);
  col *= mix(0.42, 1.0, vig);

  /* grain + scanline */
  float grain = hash(uv * u_res + fract(u_time) * 61.0);
  col += (grain - 0.5) * 0.035;
  col *= 1.0 - 0.045 * sin(uv.y * u_res.y * 3.14159);

  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl, type, src){
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)){
    console.error('AEGIS hero shader compile failed:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function initHero(canvas, REDUCED){
  if (!canvas){ return null; }
  const hero = canvas.closest('.hero');

  let gl = null;
  try{
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
      || canvas.getContext('experimental-webgl');
  }catch(_){ /* context unavailable */ }

  if (!gl){
    if (hero) hero.classList.add('no-gl');
    return null;
  }

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs){
    if (hero) hero.classList.add('no-gl');
    return null;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)){
    console.error('AEGIS hero shader link failed:', gl.getProgramInfoLog(prog));
    if (hero) hero.classList.add('no-gl');
    return null;
  }
  gl.useProgram(prog);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uRes    = gl.getUniformLocation(prog, 'u_res');
  const uTime   = gl.getUniformLocation(prog, 'u_time');
  const uMouse  = gl.getUniformLocation(prog, 'u_mouse');

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

  function resize(){
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h){
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
  }

  function draw(timeSec){
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, timeSec);
    gl.uniform2f(uMouse, mouse.x, mouse.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let raf = 0;
  let visible = true;
  const t0 = performance.now();

  function loop(){
    if (!visible) { raf = 0; return; }
    mouse.x += (mouse.tx - mouse.x) * 0.045;
    mouse.y += (mouse.ty - mouse.y) * 0.045;
    draw((performance.now() - t0) / 1000);
    raf = requestAnimationFrame(loop);
  }

  resize();
  window.addEventListener('resize', () => { resize(); if (REDUCED) draw(20.0); }, { passive: true });

  if (REDUCED){
    draw(20.0); /* one carefully-chosen static frame; no animation loop */
  } else {
    raf = requestAnimationFrame(loop);

    /* pause when the hero leaves the viewport */
    if ('IntersectionObserver' in window){
      new IntersectionObserver((entries) => {
        visible = entries[0].isIntersecting;
        if (visible && !raf && !REDUCED) raf = requestAnimationFrame(loop);
      }, { threshold: 0.02 }).observe(canvas);
    }

    window.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      mouse.tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      mouse.ty = -(((e.clientY - r.top) / r.height) * 2 - 1);
    }, { passive: true });
  }

  return { canvas };
}
