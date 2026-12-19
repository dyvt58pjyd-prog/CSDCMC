import { useEffect, useRef } from 'react';

export type SpatialAccent = 'all' | 'skin' | 'dental' | 'ops';

interface SpatialMeshBackdropProps {
  accent?: SpatialAccent;
}

const ACCENT_PALETTES: Record<
  SpatialAccent,
  { c1: [number, number, number]; c2: [number, number, number]; c3: [number, number, number] }
> = {
  all: {
    c1: [0.07, 0.72, 0.65], // luminous teal
    c2: [0.39, 0.4, 0.95],  // indigo
    c3: [0.06, 0.56, 0.78], // cyan-blue
  },
  skin: {
    c1: [0.05, 0.78, 0.68], // skin teal
    c2: [0.08, 0.62, 0.52], // emerald
    c3: [0.22, 0.74, 0.85], // mist aqua
  },
  dental: {
    c1: [0.36, 0.38, 0.98], // dental indigo
    c2: [0.55, 0.36, 0.96], // soft violet
    c3: [0.14, 0.58, 0.94], // enamel blue
  },
  ops: {
    c1: [0.28, 0.45, 0.68], // steel blue
    c2: [0.09, 0.62, 0.68], // cool teal
    c3: [0.42, 0.52, 0.72], // slate
  },
};

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// GPU raymarched/metaball liquid glass orbs + caustic mesh + volumetric aura
const FRAGMENT_SHADER_SRC = `
precision mediump float;
varying vec2 v_uv;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec2 u_pointer;
uniform vec3 u_color1;
uniform vec3 u_color2;
uniform vec3 u_color3;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Smooth liquid metaball field in 3D space
float mapField(vec3 p, float t, vec2 ptr) {
  vec3 c1 = vec3(
    sin(t * 0.42) * 1.15 - ptr.x * 0.45,
    cos(t * 0.34) * 0.65 - ptr.y * 0.30,
    sin(t * 0.28) * 0.35
  );
  vec3 c2 = vec3(
    cos(t * 0.31 + 1.4) * 1.35 + ptr.x * 0.35,
    sin(t * 0.47 + 0.8) * 0.72 + ptr.y * 0.28,
    cos(t * 0.24) * 0.42 - 0.15
  );
  vec3 c3 = vec3(
    sin(t * 0.27 + 2.8) * 0.82 - ptr.x * 0.20,
    cos(t * 0.39 + 2.2) * 0.90 + ptr.y * 0.18,
    sin(t * 0.33 + 1.1) * 0.38 + 0.2
  );
  vec3 c4 = vec3(
    cos(t * 0.22 + 4.0) * 1.65,
    sin(t * 0.29 + 3.5) * 0.48 - 0.35,
    -0.5 + sin(t * 0.20) * 0.3
  );

  // Subtle surface ripple for liquid-glass look
  float ripple = 0.035 * sin(p.x * 4.5 + t * 1.2) * cos(p.y * 4.0 - t * 0.9) * sin(p.z * 3.5 + t * 0.7);

  float d1 = length(p - c1) - (0.78 + 0.06 * sin(t * 0.9));
  float d2 = length(p - c2) - (0.70 + 0.05 * cos(t * 0.8));
  float d3 = length(p - c3) - (0.58 + 0.05 * sin(t * 1.1 + 1.0));
  float d4 = length(p - c4) - 0.52;

  float d = smin(d1, d2, 0.75);
  d = smin(d, d3, 0.68);
  d = smin(d, d4, 0.62);
  return d + ripple;
}

vec3 calcNormal(vec3 p, float t, vec2 ptr) {
  vec2 e = vec2(0.008, 0.0);
  return normalize(vec3(
    mapField(p + e.xyy, t, ptr) - mapField(p - e.xyy, t, ptr),
    mapField(p + e.yxy, t, ptr) - mapField(p - e.yxy, t, ptr),
    mapField(p + e.yyx, t, ptr) - mapField(p - e.yyx, t, ptr)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution.xy) / min(u_resolution.x, u_resolution.y);
  float t = u_time;

  // Deep obsidian-slate spatial base gradient
  vec3 bg = mix(vec3(0.025, 0.045, 0.085), vec3(0.04, 0.075, 0.145), v_uv.y);
  float rad = length(uv - u_pointer * 0.18);
  bg += u_color1 * exp(-rad * 2.0) * 0.16;
  bg += u_color2 * exp(-length(uv - vec2(0.55, 0.32)) * 1.8) * 0.14;
  bg += u_color3 * exp(-length(uv + vec2(0.55, 0.36)) * 1.9) * 0.12;

  // Camera with subtle mouse-reactive parallax
  vec3 ro = vec3(u_pointer.x * 0.28, u_pointer.y * 0.22, 3.65);
  vec3 rd = normalize(vec3(uv, -1.55));

  float dist = 0.0;
  float minD = 999.0;
  bool hit = false;
  vec3 p = ro;

  for (int i = 0; i < 42; i++) {
    p = ro + rd * dist;
    float d = mapField(p, t, u_pointer);
    minD = min(minD, d);
    if (d < 0.012) {
      hit = true;
      break;
    }
    dist += d * 0.88;
    if (dist > 7.5) break;
  }

  vec3 col = bg;

  // Volumetric aura around the liquid glass forms
  float aura = exp(-minD * 3.8);
  vec3 auraColor = mix(u_color1, u_color2, clamp(0.5 + 0.5 * sin(uv.x * 2.2 - t * 0.4), 0.0, 1.0));
  col += auraColor * aura * 0.28;

  if (hit) {
    vec3 n = calcNormal(p, t, u_pointer);
    vec3 v = -rd;
    vec3 l1 = normalize(vec3(2.2, 2.5, 3.0));
    vec3 l2 = normalize(vec3(-2.4, -1.2, 1.8));

    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.8);
    float diff1 = max(dot(n, l1), 0.0);
    float diff2 = max(dot(n, l2), 0.0);
    vec3 h1 = normalize(l1 + v);
    vec3 h2 = normalize(l2 + v);
    float spec1 = pow(max(dot(n, h1), 0.0), 42.0);
    float spec2 = pow(max(dot(n, h2), 0.0), 24.0);

    // Iridescent glass gradient across normal & position
    float band = 0.5 + 0.5 * sin(p.x * 1.4 + p.y * 1.1 + t * 0.35);
    vec3 baseGlass = mix(u_color1, u_color2, band);
    baseGlass = mix(baseGlass, u_color3, 0.35 + 0.35 * n.y);

    vec3 glassCol = bg * 0.35;
    glassCol += baseGlass * (0.28 + 0.55 * diff1 + 0.25 * diff2);
    glassCol += mix(u_color1, vec3(0.92, 0.98, 1.0), 0.65) * fresnel * 0.95;
    glassCol += vec3(0.96, 0.99, 1.0) * spec1 * 0.90;
    glassCol += u_color2 * spec2 * 0.55;

    col = mix(col, glassCol, 0.88);
  }

  // Subtle curved 3D depth grid on lower horizon
  float gridY = v_uv.y;
  if (gridY < 0.42) {
    float persp = 1.0 / (0.46 - gridY);
    float gx = abs(fract((v_uv.x - 0.5) * persp * 1.15 - u_pointer.x * 0.35) - 0.5);
    float gy = abs(fract(persp * 0.38 - t * 0.16) - 0.5);
    float line = (1.0 - smoothstep(0.0, 0.032, gx)) + (1.0 - smoothstep(0.0, 0.038, gy));
    float fade = smoothstep(0.0, 0.34, 0.42 - gridY) * smoothstep(0.42, 0.12, gridY);
    col += mix(u_color1, u_color3, 0.5) * line * fade * 0.085;
  }

  // Soft vignette for crisp glass card readability
  float vig = 1.0 - dot(v_uv - 0.5, v_uv - 0.5) * 0.65;
  col *= clamp(vig, 0.55, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

interface Particle {
  x: number;
  y: number;
  z: number;
  r: number;
  vx: number;
  vy: number;
  vz: number;
  tint: number;
}

export function SpatialMeshBackdrop({ accent = 'all' }: SpatialMeshBackdropProps) {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const accentRef = useRef<SpatialAccent>(accent);
  accentRef.current = accent;

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const pCanvas = particleCanvasRef.current;
    if (!glCanvas || !pCanvas) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let isDisposed = false;
    const targetPtr = { x: 0, y: 0 };
    const currentPtr = { x: 0, y: 0 };

    // Smoothed RGB colors so department switching morphs smoothly
    const curC1: [number, number, number] = [...ACCENT_PALETTES[accentRef.current].c1];
    const curC2: [number, number, number] = [...ACCENT_PALETTES[accentRef.current].c2];
    const curC3: [number, number, number] = [...ACCENT_PALETTES[accentRef.current].c3];

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetPtr.x = (e.clientX / w) * 2 - 1;
      targetPtr.y = -((e.clientY / h) * 2 - 1);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    // Initialize WebGL liquid mesh
    const gl = glCanvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });

    let program: WebGLProgram | null = null;
    let uTime: WebGLUniformLocation | null = null;
    let uRes: WebGLUniformLocation | null = null;
    let uPtr: WebGLUniformLocation | null = null;
    let uC1: WebGLUniformLocation | null = null;
    let uC2: WebGLUniformLocation | null = null;
    let uC3: WebGLUniformLocation | null = null;

    if (gl) {
      const compile = (type: number, src: string) => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };

      const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (vs && fs) {
        const prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            program = prog;
            gl.useProgram(program);

            const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

            const aPos = gl.getAttribLocation(program, 'a_pos');
            gl.enableVertexAttribArray(aPos);
            gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

            uTime = gl.getUniformLocation(program, 'u_time');
            uRes = gl.getUniformLocation(program, 'u_resolution');
            uPtr = gl.getUniformLocation(program, 'u_pointer');
            uC1 = gl.getUniformLocation(program, 'u_color1');
            uC2 = gl.getUniformLocation(program, 'u_color2');
            uC3 = gl.getUniformLocation(program, 'u_color3');
          }
        }
      }
    }

    // Depth-of-field 3D particles overlay
    const pCtx = pCanvas.getContext('2d');
    const particleCount = window.innerWidth < 640 ? 34 : 58;
    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: (Math.random() - 0.5) * 2.4,
      y: (Math.random() - 0.5) * 1.8,
      z: 0.25 + Math.random() * 1.75,
      r: 0.7 + Math.random() * 2.4,
      vx: (Math.random() - 0.5) * 0.015,
      vy: (Math.random() - 0.5) * 0.012 - 0.006,
      vz: (Math.random() - 0.5) * 0.014,
      tint: Math.random(),
    }));

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // Render shader slightly downsampled for silky 60fps on laptops & tablets
      const glScale = Math.min(window.devicePixelRatio || 1, 1.0) * 0.72;
      glCanvas.width = Math.max(320, Math.floor(w * glScale));
      glCanvas.height = Math.max(240, Math.floor(h * glScale));
      if (gl && program) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      pCanvas.width = Math.floor(w * dpr);
      pCanvas.height = Math.floor(h * dpr);
      if (pCtx) {
        pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const startTime = performance.now();
    let lastFrame = startTime;

    const lerpColor = (cur: [number, number, number], target: [number, number, number], f: number) => {
      cur[0] += (target[0] - cur[0]) * f;
      cur[1] += (target[1] - cur[1]) * f;
      cur[2] += (target[2] - cur[2]) * f;
    };

    const renderFrame = (now: number) => {
      if (isDisposed) return;
      const dt = Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;

      if (!document.hidden) {
        const elapsed = prefersReducedMotion ? 1.5 : (now - startTime) * 0.001;

        currentPtr.x += (targetPtr.x - currentPtr.x) * 0.055;
        currentPtr.y += (targetPtr.y - currentPtr.y) * 0.055;

        const targetPalette = ACCENT_PALETTES[accentRef.current];
        lerpColor(curC1, targetPalette.c1, 0.045);
        lerpColor(curC2, targetPalette.c2, 0.045);
        lerpColor(curC3, targetPalette.c3, 0.045);

        if (gl && program) {
          gl.useProgram(program);
          gl.uniform1f(uTime, elapsed);
          gl.uniform2f(uRes, glCanvas.width, glCanvas.height);
          gl.uniform2f(uPtr, currentPtr.x, currentPtr.y);
          gl.uniform3f(uC1, curC1[0], curC1[1], curC1[2]);
          gl.uniform3f(uC2, curC2[0], curC2[1], curC2[2]);
          gl.uniform3f(uC3, curC3[0], curC3[1], curC3[2]);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        if (pCtx) {
          const w = window.innerWidth;
          const h = window.innerHeight;
          pCtx.clearRect(0, 0, w, h);

          // Draw subtle 3D depth-of-field particles + delicate constellation links
          const projected: { sx: number; sy: number; z: number; alpha: number; rgb: string }[] = [];

          for (const pt of particles) {
            if (!prefersReducedMotion) {
              pt.x += pt.vx * dt;
              pt.y += pt.vy * dt;
              pt.z += pt.vz * dt;
              if (pt.x > 1.35) pt.x = -1.35;
              if (pt.x < -1.35) pt.x = 1.35;
              if (pt.y > 1.05) pt.y = -1.05;
              if (pt.y < -1.05) pt.y = 1.05;
              if (pt.z < 0.25 || pt.z > 2.0) pt.vz *= -1;
            }

            const depth = 1.35 / pt.z;
            const px = w * 0.5 + (pt.x - currentPtr.x * 0.16 * (1 / pt.z)) * w * 0.48 * depth;
            const py = h * 0.5 + (pt.y + currentPtr.y * 0.14 * (1 / pt.z)) * h * 0.48 * depth;

            if (px < -40 || px > w + 40 || py < -40 || py > h + 40) continue;

            // Depth-of-field radius & softness
            const radius = pt.r * depth * 0.9;
            const focus = Math.abs(pt.z - 1.05);
            const alpha = Math.max(0.12, Math.min(0.68, 0.58 - focus * 0.34));
            const base = pt.tint < 0.5 ? curC1 : curC2;
            const r = Math.round(base[0] * 255);
            const g = Math.round(base[1] * 255);
            const b = Math.round(base[2] * 255);
            const rgb = `${r}, ${g}, ${b}`;

            projected.push({ sx: px, sy: py, z: pt.z, alpha, rgb });

            const grad = pCtx.createRadialGradient(px, py, 0, px, py, radius * 2.4);
            grad.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.9})`);
            grad.addColorStop(0.35, `rgba(${rgb}, ${alpha * 0.65})`);
            grad.addColorStop(1, `rgba(${rgb}, 0)`);
            pCtx.fillStyle = grad;
            pCtx.beginPath();
            pCtx.arc(px, py, radius * 2.4, 0, Math.PI * 2);
            pCtx.fill();
          }

          // Connect nearby mid-depth particles into a delicate spatial mesh
          pCtx.lineWidth = 0.7;
          for (let i = 0; i < projected.length; i++) {
            const a = projected[i];
            for (let j = i + 1; j < projected.length; j++) {
              const b = projected[j];
              const dx = a.sx - b.sx;
              const dy = a.sy - b.sy;
              const d2 = dx * dx + dy * dy;
              if (d2 < 14000 && Math.abs(a.z - b.z) < 0.45) {
                const linkAlpha = (1 - d2 / 14000) * 0.16;
                pCtx.strokeStyle = `rgba(${a.rgb}, ${linkAlpha})`;
                pCtx.beginPath();
                pCtx.moveTo(a.sx, a.sy);
                pCtx.lineTo(b.sx, b.sy);
                pCtx.stroke();
              }
            }
          }
        }
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden bg-[#060b16] pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* CSS ambient fallback visible instantly before WebGL paints */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_22%_28%,rgba(20,184,166,0.28),transparent_48%),radial-gradient(circle_at_78%_70%,rgba(99,102,241,0.28),transparent_52%),linear-gradient(160deg,#060b16_0%,#0a1326_55%,#081120_100%)]" />
      <canvas ref={glCanvasRef} className="absolute inset-0 w-full h-full object-cover" />
      <canvas ref={particleCanvasRef} className="absolute inset-0 w-full h-full" />
      {/* Subtle grain overlay for optical glass depth */}
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/20 via-transparent to-slate-950/45" />
    </div>
  );
}
