import type { Pose, ProjectedPose, Viewport } from '../core';
import { resolveWebGLLighting } from './lighting';
import type { ResolvedWebGLLighting } from './lighting';

/** Opaque RGB channels in the range [0, 1]. */
export type WebGLColor = readonly [number, number, number];

export interface WebGLMarkerOptions {
  /** Radius in CSS pixels, multiplied by pose.depth. Defaults to 5. */
  readonly radius?: number;
  readonly color?: WebGLColor;
  readonly shape?: 'circle' | 'square';
}

const vertex = `
attribute vec2 corner;
uniform vec3 center;
uniform vec2 radius;
varying vec2 local;
varying SURFACE_DEPTH_PRECISION float surfaceDepth;
void main() {
  local = corner;
  gl_Position = vec4(center.xy + corner * radius, center.z, 1.0);
  surfaceDepth = gl_Position.z;
}`;

const fragment = `
precision mediump float;
LIGHTING_SOURCE
uniform vec3 color;
uniform bool circle;
varying vec2 local;
void main() {
  vec4 shaded = shade(color);
  if (circle && dot(local, local) > 1.0) discard;
  gl_FragColor = shaded;
}`;

export const shapedColorFragment = `
precision mediump float;
LIGHTING_SOURCE
varying mediump vec2 local;
varying mediump vec3 color;
varying mediump float circle;
void main() {
  vec4 shaded = shade(color);
  if (circle > 0.5 && dot(local, local) > 1.0) discard;
  gl_FragColor = shaded;
}`;

export const defaultMarkerColor: WebGLColor = [1, 0, 0];
export const validateMarker = (position: Pick<Pose, 'x' | 'y' | 'depth'>, visibilityDepth: number, options: WebGLMarkerOptions): number => {
  const markerRadius = options.radius ?? 5;
  const depthScale = position.depth ?? 1;
  const size = markerRadius * depthScale;
  const rgb = options.color ?? defaultMarkerColor;
  if (!Number.isFinite(size) || markerRadius < 0 || depthScale < 0 || ![position.x, position.y, visibilityDepth].every(Number.isFinite)) {
    throw new RangeError('WebGL marker position, visibility depth, and radius must be finite; radius must be non-negative');
  }
  if (rgb.length !== 3 || !rgb.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) {
    throw new RangeError('WebGL marker color must contain three RGB channels in [0, 1]');
  }
  if (options.shape !== undefined && options.shape !== 'circle' && options.shape !== 'square') {
    throw new TypeError('WebGL marker shape must be circle or square');
  }
  return size;
};

const copyVertex = `
attribute vec2 corner;
varying vec2 uv;
void main() {
  uv = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const copyFragment = `
precision mediump float;
uniform sampler2D image;
varying vec2 uv;
void main() { gl_FragColor = texture2D(image, uv); }
`;

export const required = <T>(value: T | null, name: string): T => {
  if (value === null) throw new Error(`Unable to allocate WebGL ${name}`);
  return value;
};

const shader = (gl: WebGLRenderingContext, type: number, source: string): WebGLShader => {
  const result = required(gl.createShader(type), 'shader');
  try {
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
      throw new Error(`WebGL shader compilation failed: ${gl.getShaderInfoLog(result)}`);
    }
    return result;
  } catch (error) {
    gl.deleteShader(result);
    throw error;
  }
};

const program = (gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string, attributes: readonly string[] = ['corner']): WebGLProgram => {
  const result = required(gl.createProgram(), 'program');
  let vs: WebGLShader | undefined;
  let fs: WebGLShader | undefined;
  let linked = false;
  let attached = false;
  try {
    vs = shader(gl, gl.VERTEX_SHADER, vertexSource);
    fs = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(result, vs);
    gl.attachShader(result, fs);
    attached = true;
    attributes.forEach((name, index) => gl.bindAttribLocation(result, index, name));
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) {
      throw new Error(`WebGL program linking failed: ${gl.getProgramInfoLog(result)}`);
    }
    linked = true;
    return result;
  } finally {
    if (vs) { if (attached) gl.detachShader(result, vs); gl.deleteShader(vs); }
    if (fs) { if (attached) gl.detachShader(result, fs); gl.deleteShader(fs); }
    if (!linked) gl.deleteProgram(result);
  }
};

/** One fixed-size color/depth target. No CPU path or per-frame GPU allocation. */
export const createRenderer = (gl: WebGLRenderingContext) => {
  const derivatives = Boolean(gl.getExtension('OES_standard_derivatives'));
  // WebGL 1 fragment highp is optional. Match both shader stages explicitly.
  const depthPrecision = gl.getShaderPrecisionFormat?.(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision
    ? 'highp' : 'mediump';
  // Shade before shape discards so derivatives see the complete fragment quad.
  const lightingSource = `
uniform bool lightingEnabled;
uniform ${depthPrecision} vec3 lightingViewScale;
uniform vec3 lightingAmbientColor;
uniform float lightingAmbientIntensity;
uniform vec3 lightingDirection;
uniform vec3 lightingDirectionalColor;
uniform float lightingDirectionalIntensity;
uniform float lightingSpecularIntensity;
uniform float lightingShininess;
uniform float lightingDepthCueStrength;
varying ${depthPrecision} float surfaceDepth;
vec4 shade(vec3 base) {
  if (!lightingEnabled) return vec4(base, 1.0);
  ${depthPrecision} vec3 normal = ${derivatives ? `normalize(vec3(
    dFdx(surfaceDepth) * lightingViewScale.z / (2.0 * lightingViewScale.x),
    dFdy(surfaceDepth) * lightingViewScale.z / (2.0 * lightingViewScale.y), 1.0))` : 'vec3(0.0, 0.0, 1.0)'};
  vec3 light = lightingDirection;
  float diffuse = clamp(dot(normal, light), 0.0, 1.0);
  vec3 halfway = light + vec3(0.0, 0.0, 1.0);
  float halfwayLength = length(halfway);
  float specular = 0.0;
  if (diffuse > 0.0 && halfwayLength > 0.00001) {
    specular = lightingSpecularIntensity * pow(clamp(dot(normal, halfway / halfwayLength), 0.0, 1.0), lightingShininess);
  }
  float attenuation = 1.0 - lightingDepthCueStrength * clamp(surfaceDepth * 0.5 + 0.5, 0.0, 1.0);
  return vec4((base * (lightingAmbientColor * lightingAmbientIntensity
    + lightingDirectionalColor * lightingDirectionalIntensity * diffuse)
    + lightingDirectionalColor * specular) * attenuation, 1.0);
}`;
  let lighting = resolveWebGLLighting(false);
  let lightingDirection = lighting.direction;
  let lightingViewScale: readonly [number, number, number] = [1, 1, 1];
  const lightingUniforms = new Map<WebGLProgram, {
    enabled: WebGLUniformLocation | null;
    viewScale: WebGLUniformLocation | null;
    ambientColor: WebGLUniformLocation | null;
    ambientIntensity: WebGLUniformLocation | null;
    direction: WebGLUniformLocation | null;
    directionalColor: WebGLUniformLocation | null;
    directionalIntensity: WebGLUniformLocation | null;
    specularIntensity: WebGLUniformLocation | null;
    shininess: WebGLUniformLocation | null;
    depthCueStrength: WebGLUniformLocation | null;
  }>();
  const geometryProgram = (vertexSource: string, fragmentSource: string, attributes?: readonly string[], smooth = false): WebGLProgram => {
    const source = smooth ? lightingSource.replace('vec4 shade(vec3 base)',
      'varying mediump vec3 surfaceNormal;\nvec4 shade(vec3 base)').replace('  vec3 light =', `
  float normalLength = length(surfaceNormal);
  if (normalLength > 0.00001) {
    normal = surfaceNormal / normalLength;
    if (normal.z < 0.0) normal = -normal;
  }
  vec3 light =`) : lightingSource;
    const result = program(gl,
      vertexSource.replace('SURFACE_DEPTH_PRECISION', depthPrecision),
      (derivatives ? '#extension GL_OES_standard_derivatives : enable\n' : '') +
        fragmentSource.replace('LIGHTING_SOURCE', source), attributes);
    lightingUniforms.set(result, {
      enabled: gl.getUniformLocation(result, 'lightingEnabled'),
      viewScale: gl.getUniformLocation(result, 'lightingViewScale'),
      ambientColor: gl.getUniformLocation(result, 'lightingAmbientColor'),
      ambientIntensity: gl.getUniformLocation(result, 'lightingAmbientIntensity'),
      direction: gl.getUniformLocation(result, 'lightingDirection'),
      directionalColor: gl.getUniformLocation(result, 'lightingDirectionalColor'),
      directionalIntensity: gl.getUniformLocation(result, 'lightingDirectionalIntensity'),
      specularIntensity: gl.getUniformLocation(result, 'lightingSpecularIntensity'),
      shininess: gl.getUniformLocation(result, 'lightingShininess'),
      depthCueStrength: gl.getUniformLocation(result, 'lightingDepthCueStrength'),
    });
    return result;
  };
  const applyLighting = (geometry: WebGLProgram): void => {
    const uniforms = lightingUniforms.get(geometry)!;
    gl.uniform1i(uniforms.enabled, lighting.enabled ? 1 : 0);
    gl.uniform3f(uniforms.viewScale, lightingViewScale[0], lightingViewScale[1], lightingViewScale[2]);
    gl.uniform3f(uniforms.ambientColor, ...lighting.ambientColor);
    gl.uniform1f(uniforms.ambientIntensity, lighting.ambientIntensity);
    gl.uniform3f(uniforms.direction, ...lightingDirection);
    gl.uniform3f(uniforms.directionalColor, ...lighting.directionalColor);
    gl.uniform1f(uniforms.directionalIntensity, lighting.directionalIntensity);
    // Preserve the legacy 0.12 highlight strength at the default 0.7 light intensity.
    gl.uniform1f(uniforms.specularIntensity, lighting.specularIntensity * lighting.directionalIntensity / 0.7);
    gl.uniform1f(uniforms.shininess, lighting.shininess);
    gl.uniform1f(uniforms.depthCueStrength, lighting.depthCueStrength);
  };
  let markerProgram: WebGLProgram | undefined;
  let copyProgram: WebGLProgram | undefined;
  let buffer: WebGLBuffer | undefined;
  let texture: WebGLTexture | undefined;
  let depth: WebGLRenderbuffer | undefined;
  let target: WebGLFramebuffer | undefined;
  let width = 0;
  let height = 0;
  let center!: WebGLUniformLocation;
  let radius!: WebGLUniformLocation;
  let color!: WebGLUniformLocation;
  let circle!: WebGLUniformLocation;
  let image!: WebGLUniformLocation;

  const dispose = (): void => {
    // In particular, an active program is retained by GL until it is unbound.
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    if (markerProgram) gl.deleteProgram(markerProgram);
    if (copyProgram) gl.deleteProgram(copyProgram);
    if (buffer) gl.deleteBuffer(buffer);
    if (texture) gl.deleteTexture(texture);
    if (depth) gl.deleteRenderbuffer(depth);
    if (target) gl.deleteFramebuffer(target);
    markerProgram = copyProgram = buffer = texture = depth = target = undefined;
    lightingUniforms.clear();
  };

  try {
    markerProgram = geometryProgram(vertex, fragment);
    copyProgram = program(gl, copyVertex, copyFragment);
    buffer = required(gl.createBuffer(), 'buffer');
    texture = required(gl.createTexture(), 'texture');
    depth = required(gl.createRenderbuffer(), 'depth buffer');
    target = required(gl.createFramebuffer(), 'framebuffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    center = required(gl.getUniformLocation(markerProgram, 'center'), 'center uniform');
    radius = required(gl.getUniformLocation(markerProgram, 'radius'), 'radius uniform');
    color = required(gl.getUniformLocation(markerProgram, 'color'), 'color uniform');
    circle = required(gl.getUniformLocation(markerProgram, 'circle'), 'shape uniform');
    image = required(gl.getUniformLocation(copyProgram, 'image'), 'image uniform');
  } catch (error) {
    dispose();
    throw error;
  }

  const bindQuad = (): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer!);
    gl.enableVertexAttribArray(0);
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    gl.disableVertexAttribArray(3);
    gl.disableVertexAttribArray(4);
    gl.disableVertexAttribArray(5);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, width, height);
  };

  const clear = (): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target!);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  };

  const bindGeometry = (): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target!);
    bindQuad();
  };

  const deleteGeometryProgram = (geometry: WebGLProgram): void => {
    gl.deleteProgram(geometry);
    lightingUniforms.delete(geometry);
  };

  return {
    dispose,
    geometry: { gl, bindGeometry, geometryProgram, applyLighting, deleteGeometryProgram },
    /** World units per backing pixel (X/Y), and the camera depth span. */
    setLighting(value: boolean | ResolvedWebGLLighting, viewScale: readonly [number, number, number], direction?: readonly [number, number, number]): void {
      if (viewScale.length !== 3 || !viewScale.every((value) => Number.isFinite(value) && value > 0)) {
        throw new RangeError('WebGL lighting view scale must contain three finite positive values');
      }
      lighting = typeof value === 'boolean' ? resolveWebGLLighting(value) : value;
      lightingDirection = direction ?? lighting.direction;
      lightingViewScale = [viewScale[0], viewScale[1], viewScale[2]];
    },
    resize(nextWidth: number, nextHeight: number): boolean {
      if (nextWidth === width && nextHeight === height) return false;
      const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
      if (nextWidth > limit || nextHeight > limit) throw new RangeError('WebGL canvas exceeds the maximum render target size');
      gl.bindTexture(gl.TEXTURE_2D, texture!);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nextWidth, nextHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth!);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, nextWidth, nextHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target!);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('WebGL color/depth framebuffer is incomplete');
      }
      width = nextWidth;
      height = nextHeight;
      clear();
      return true;
    },
    clear,
    draw(position: ProjectedPose, visibilityDepth: number, viewport: Viewport, options: WebGLMarkerOptions): void {
      const size = validateMarker(position, visibilityDepth, options);
      const rgb = options.color ?? defaultMarkerColor;
      if (size === 0 || visibilityDepth < 0 || visibilityDepth > 1) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target!);
      bindQuad();
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      // Equal-depth planar samples replace previous samples. Nearer samples win
      // in either drawing order; discarded circle corners never write depth.
      gl.depthFunc(gl.LEQUAL);
      gl.useProgram(markerProgram!);
      applyLighting(markerProgram!);
      gl.uniform3f(center, position.x * 2 / viewport.width - 1, 1 - position.y * 2 / viewport.height, visibilityDepth * 2 - 1);
      gl.uniform2f(radius, size * 2 / viewport.width, size * 2 / viewport.height);
      gl.uniform3f(color, rgb[0], rgb[1], rgb[2]);
      gl.uniform1i(circle, options.shape === 'square' ? 0 : 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    present(): void {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      bindQuad();
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.useProgram(copyProgram!);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture!);
      gl.uniform1i(image, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
};

export type Renderer = ReturnType<typeof createRenderer>;
export type GeometryContext = Renderer['geometry'];
