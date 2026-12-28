"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

interface SphereVertex {
  x: number;
  y: number;
  z: number;
}

function buildSphereLattice(): Float32Array {
  const rings = 74;
  const maxSegs = 136;
  const pts: SphereVertex[] = [];

  for (let r = 1; r < rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const segs = Math.max(12, Math.round(maxSegs * sinPhi));

    for (let s = 0; s < segs; s++) {
      const theta = (s / segs) * Math.PI * 2;
      pts.push({
        x: sinPhi * Math.cos(theta),
        y: cosPhi,
        z: sinPhi * Math.sin(theta),
      });
    }
  }

  const out = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i++) {
    out[i * 3] = pts[i].x;
    out[i * 3 + 1] = pts[i].y;
    out[i * 3 + 2] = pts[i].z;
  }
  return out;
}

const VERTEX_SHADER = `
  attribute vec3 aPos;
  uniform float uTime;
  uniform float uAspect;
  uniform float uScale;
  uniform vec2 uTilt;
  uniform float uPixelRatio;

  varying float vDepth;
  varying float vDisp;
  varying float vRim;
  varying float vBand;

  mat3 rotY(float a) {
    float c = cos(a), s = sin(a);
    return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
  }

  mat3 rotX(float a) {
    float c = cos(a), s = sin(a);
    return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
  }

  mat3 rotZ(float a) {
    float c = cos(a), s = sin(a);
    return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
  }

  void main() {
    float t = uTime;

    mat3 rot = rotZ(sin(t * 0.17) * 0.14)
             * rotX(0.28 + sin(t * 0.21) * 0.14 + uTilt.y * 0.35)
             * rotY(t * 0.22 + uTilt.x * 0.45);

    vec3 n = normalize(aPos);

    float w1 = sin(n.x * 3.5 + t * 0.75) * cos(n.y * 3.2 - t * 0.58) * sin(n.z * 3.8 + t * 0.48);
    float w2 = sin((n.x + n.y) * 5.4 - t * 0.95) * cos((n.y - n.z) * 4.9 + t * 0.72) * 0.48;
    float w3 = cos(n.z * 6.4 + n.x * 4.2 - t * 1.15) * 0.24;
    float disp = (w1 + w2 + w3) * 0.21;

    float breathe = 1.0 + sin(t * 0.45) * 0.025;
    vec3 displaced = n * (1.0 + disp) * breathe;
    vec3 p = rot * displaced;

    float camDist = 3.15;
    float persp = camDist / (camDist - p.z);
    vec2 proj = p.xy * persp * uScale;
    proj.x /= max(uAspect, 0.35);

    gl_Position = vec4(proj, -p.z * 0.25, 1.0);

    vDepth = clamp((p.z + 1.15) / 2.3, 0.0, 1.0);
    vDisp = clamp(disp * 2.6 + 0.5, 0.0, 1.0);

    vec3 rn = normalize(p);
    vRim = 1.0 - max(rn.z, 0.0);
    vBand = clamp(0.5 - rn.y * 0.55 + length(rn.xy) * 0.28, 0.0, 1.0);

    float baseSize = mix(1.5, 4.1, pow(vDepth, 1.25));
    gl_PointSize = baseSize * uPixelRatio * (0.85 + 0.3 * vDisp);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;

  uniform float uLightMode;

  varying float vDepth;
  varying float vDisp;
  varying float vRim;
  varying float vBand;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv) * 2.0;
    if (dist > 1.0) discard;

    float core = smoothstep(1.0, 0.22, dist);
    float glow = pow(1.0 - dist, 2.2) * 0.45;
    float shape = clamp(core + glow, 0.0, 1.0);

    // Dark theme: luminous electric cyan -> azure -> violet -> magenta
    vec3 dCyan = vec3(0.28, 0.87, 1.00);
    vec3 dAzure = vec3(0.32, 0.56, 1.00);
    vec3 dViolet = vec3(0.58, 0.36, 0.98);
    vec3 dMagenta = vec3(0.91, 0.49, 0.98);

    // Light theme: vibrant sapphire -> royal indigo -> purple -> rose-magenta
    vec3 lCyan = vec3(0.02, 0.52, 0.82);
    vec3 lAzure = vec3(0.26, 0.32, 0.92);
    vec3 lViolet = vec3(0.49, 0.23, 0.93);
    vec3 lMagenta = vec3(0.84, 0.18, 0.62);

    vec3 c0 = mix(dCyan, lCyan, uLightMode);
    vec3 c1 = mix(dAzure, lAzure, uLightMode);
    vec3 c2 = mix(dViolet, lViolet, uLightMode);
    vec3 c3 = mix(dMagenta, lMagenta, uLightMode);

    float colorMix = clamp(vRim * 0.62 + vBand * 0.38 + (1.0 - vDisp) * 0.14, 0.0, 1.0);
    vec3 col;
    if (colorMix < 0.42) {
      col = mix(c0, c1, colorMix / 0.42);
    } else if (colorMix < 0.74) {
      col = mix(c1, c2, (colorMix - 0.42) / 0.32);
    } else {
      col = mix(c2, c3, (colorMix - 0.74) / 0.26);
    }

    float maxAlpha = mix(0.94, 0.76, uLightMode);
    float minAlpha = mix(0.07, 0.06, uLightMode);
    float alpha = shape * mix(minAlpha, maxAlpha, pow(vDepth, 1.55));
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function AmbientParticleSphere() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lightModeRef = useRef(false);
  const [isLight, setIsLight] = useState(false);
  const pathname = usePathname();
  const isWorkspace = pathname === "/";

  useEffect(() => {
    const syncTheme = () => {
      const light = document.documentElement.getAttribute("data-theme") === "light";
      lightModeRef.current = light;
      setIsLight(light);
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const lattice = buildSphereLattice();
    const vertexCount = lattice.length / 3;

    const pointerTarget = { x: 0, y: 0 };
    const pointerCurrent = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerTarget.x = nx;
      pointerTarget.y = ny;
    };
    window.addEventListener("pointermove", handlePointerMove, { passive: true });

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });

    let rafId = 0;
    const startTime = performance.now();

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      const program = gl.createProgram();

      if (vs && fs && program) {
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);

        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.useProgram(program);

          const buffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, lattice, gl.STATIC_DRAW);

          const aPos = gl.getAttribLocation(program, "aPos");
          gl.enableVertexAttribArray(aPos);
          gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

          const uTime = gl.getUniformLocation(program, "uTime");
          const uAspect = gl.getUniformLocation(program, "uAspect");
          const uScale = gl.getUniformLocation(program, "uScale");
          const uTilt = gl.getUniformLocation(program, "uTilt");
          const uPixelRatio = gl.getUniformLocation(program, "uPixelRatio");
          const uLightMode = gl.getUniformLocation(program, "uLightMode");

          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

          const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.floor(window.innerWidth * dpr);
            canvas.height = Math.floor(window.innerHeight * dpr);
            gl.viewport(0, 0, canvas.width, canvas.height);
          };
          resize();
          window.addEventListener("resize", resize);

          const renderWebGL = (now: number) => {
            const elapsed = prefersReducedMotion ? 0 : (now - startTime) * 0.001;
            pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * 0.04;
            pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * 0.04;

            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const aspect = canvas.width / Math.max(canvas.height, 1);
            const responsiveScale = aspect < 1 ? 0.52 * aspect : 0.58;

            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);

            gl.uniform1f(uTime, elapsed);
            gl.uniform1f(uAspect, aspect);
            gl.uniform1f(uScale, responsiveScale);
            gl.uniform2f(uTilt, pointerCurrent.x, pointerCurrent.y);
            gl.uniform1f(uPixelRatio, dpr);
            gl.uniform1f(uLightMode, lightModeRef.current ? 1.0 : 0.0);

            gl.drawArrays(gl.POINTS, 0, vertexCount);

            if (!prefersReducedMotion) {
              rafId = requestAnimationFrame(renderWebGL);
            }
          };

          rafId = requestAnimationFrame(renderWebGL);

          return () => {
            cancelAnimationFrame(rafId);
            window.removeEventListener("resize", resize);
            window.removeEventListener("pointermove", handlePointerMove);
            gl.deleteBuffer(buffer);
            gl.deleteProgram(program);
            gl.deleteShader(vs);
            gl.deleteShader(fs);
          };
        }
      }
    }

    // Canvas2D fallback
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return () => window.removeEventListener("pointermove", handlePointerMove);
    }

    const resize2d = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
    };
    resize2d();
    window.addEventListener("resize", resize2d);

    const render2d = (now: number) => {
      const t = prefersReducedMotion ? 0 : (now - startTime) * 0.001;
      pointerCurrent.x += (pointerTarget.x - pointerCurrent.x) * 0.04;
      pointerCurrent.y += (pointerTarget.y - pointerCurrent.y) * 0.04;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const light = lightModeRef.current;
      const radius = Math.min(w, h) * 0.31;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const ry = t * 0.22 + pointerCurrent.x * 0.45;
      const rx = 0.28 + Math.sin(t * 0.21) * 0.14 + pointerCurrent.y * 0.35;
      const cosY = Math.cos(ry), sinY = Math.sin(ry);
      const cosX = Math.cos(rx), sinX = Math.sin(rx);

      for (let i = 0; i < vertexCount; i += 2) {
        const nx = lattice[i * 3];
        const ny = lattice[i * 3 + 1];
        const nz = lattice[i * 3 + 2];

        const w1 = Math.sin(nx * 3.5 + t * 0.75) * Math.cos(ny * 3.2 - t * 0.58) * Math.sin(nz * 3.8 + t * 0.48);
        const w2 = Math.sin((nx + ny) * 5.4 - t * 0.95) * Math.cos((ny - nz) * 4.9 + t * 0.72) * 0.48;
        const disp = 1 + (w1 + w2) * 0.2;

        const dx = nx * disp;
        const dy = ny * disp;
        const dz = nz * disp;

        const x1 = dx * cosY + dz * sinY;
        const z1 = -dx * sinY + dz * cosY;
        const y2 = dy * cosX - z1 * sinX;
        const z2 = dy * sinX + z1 * cosX;

        const persp = 3.15 / (3.15 - z2);
        const sx = cx + x1 * radius * persp;
        const sy = cy + y2 * radius * persp;

        const depth = Math.max(0, Math.min(1, (z2 + 1.15) / 2.3));
        const alpha = (0.08 + Math.pow(depth, 1.55) * 0.8) * (light ? 0.75 : 1.0);
        const rim = Math.max(0, Math.min(1, Math.hypot(x1, y2) / 1.15));
        const r = light ? Math.round(14 + rim * 190) : Math.round(70 + rim * 162);
        const g = light ? Math.round(135 - rim * 82) : Math.round(220 - rim * 95);
        const b = light ? Math.round(215 - rim * 45) : 255;

        ctx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.2 + depth * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(render2d);
      }
    };

    rafId = requestAnimationFrame(render2d);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize2d);
      window.removeEventListener("pointermove", handlePointerMove);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`vl-ambient-stage fixed inset-0 z-0 pointer-events-none overflow-hidden transition-opacity duration-700 ${
        isWorkspace ? "opacity-95" : "opacity-65"
      }`}
    >
      {/* Theme-aware ambient aurora */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isLight
            ? "radial-gradient(circle at 18% 18%, rgba(56, 189, 248, 0.22) 0%, transparent 45%), radial-gradient(circle at 82% 24%, rgba(168, 85, 247, 0.18) 0%, transparent 45%), radial-gradient(circle at 50% 60%, rgba(236, 72, 153, 0.12) 0%, transparent 55%)"
            : "radial-gradient(circle at 50% 48%, rgba(56, 189, 248, 0.15) 0%, rgba(139, 92, 246, 0.11) 30%, rgba(3, 4, 10, 0.0) 66%)",
        }}
      />
      <canvas ref={canvasRef} className="block h-full w-full" />
      {/* Edge softening */}
      <div
        className="absolute inset-0"
        style={{
          background: isLight
            ? "radial-gradient(circle at 50% 48%, transparent 35%, rgba(244, 247, 253, 0.42) 80%, rgba(244, 247, 253, 0.72) 100%)"
            : "radial-gradient(circle at 50% 48%, transparent 32%, rgba(3, 4, 10, 0.55) 75%, rgba(2, 3, 8, 0.88) 100%)",
        }}
      />
    </div>
  );
}
