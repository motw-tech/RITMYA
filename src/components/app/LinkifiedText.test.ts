import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LinkifiedText } from "@/components/app/LinkifiedText";

const html = (t: string) => renderToStaticMarkup(createElement(LinkifiedText, { text: t }));

describe("LinkifiedText (enlaces del brief pulsables, 20/11/2026)", () => {
  it("convierte los enlaces http(s) y www en enlaces, sin el punto final de la frase", () => {
    const out = html("Mira esta referencia: https://www.tiktok.com/@ana/video/123. Y esta www.instagram.com/reel/abc");
    expect(out).toContain('href="https://www.tiktok.com/@ana/video/123"');
    expect(out).toContain(">https://www.tiktok.com/@ana/video/123</a>. Y esta");
    expect(out).toContain('href="https://www.instagram.com/reel/abc"');
  });
  it("el resto del texto queda igual (y escapado)", () => {
    expect(html("Sin enlaces <b>aquí</b>")).toBe("Sin enlaces &lt;b&gt;aquí&lt;/b&gt;");
  });
});
