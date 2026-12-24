// The little WebGL2 plumbing the renderers share.

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

/**
 * Wraps a context. Every vertex shader built with program() gains a clip-space camera, moved by look().
 * Pass { fixedView: true } for passes that must always cover the whole lagoon, such as the caustic map.
 */
export function createGL(gl) {
  const cameras = [];
  return {
    gl,
    program(vertex, fragment, { fixedView = false } = {}) {
      const program = gl.createProgram();
      const end = vertex.lastIndexOf('}');
      const top = vertex.startsWith('#version') ? vertex.indexOf('\n') + 1 : 0;
      vertex =
        vertex.slice(0, top) +
        'uniform vec3 uView;\n' +
        vertex.slice(top, end) +
        'gl_Position.xy=gl_Position.xy*(1.+uView.z)+uView.xy*gl_Position.w;}';
      gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      if (!fixedView) cameras.push([program, gl.getUniformLocation(program, 'uView')]);
      return program;
    },
    /** x, y: shift in clip space. zoom: 0 leaves the whole lagoon in view. */
    look(x, y, zoom) {
      for (const [program, at] of cameras) {
        gl.useProgram(program);
        gl.uniform3f(at, x, y, zoom);
      }
    },
    /** A mipmapped texture from an image, or from { size, pixels } for a repeating square of RGBA bytes. */
    texture(source, { premultiply = true } = {}) {
      const texture = gl.createTexture(),
        tile = !!source.pixels;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply && !tile);
      if (tile) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, source.size, source.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.pixels);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, axis, tile ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      return texture;
    },
  };
}
