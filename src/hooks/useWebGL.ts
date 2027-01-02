import { useEffect, useState } from "react";

/** Software rasterisers. */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software/i;

/**
 * Hardware WebGL 2 (three.js dropped WebGL 1) and DecompressionStream. Null
 * until probed.
 */
export const useWebGL = (): boolean | null => {
  const [supported, setSupported] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      if (typeof DecompressionStream === "undefined") {
        setSupported(false);
        return;
      }
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2");
      let ok = gl !== null;
      if (gl) {
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = info
          ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
          : "";
        if (SOFTWARE_GL.test(renderer)) ok = false;
      }
      setSupported(ok);
      // Browsers cap live contexts at around 16.
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      setSupported(false);
    }
  }, []);

  return supported;
};
