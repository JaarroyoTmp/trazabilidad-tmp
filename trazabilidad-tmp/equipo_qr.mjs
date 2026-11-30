import qrcode from "./vendor/qrcode-generator.mjs";

const baseUrl = "https://trazabilidad-tmp.vercel.app/qr/qr.info_instrumentos.html?codigo=";

export function enlaceEquipo(codigo) {
  const code = String(codigo ?? "").trim();
  return code && baseUrl + encodeURIComponent(code);
}

export function svgQrEquipo(codigo) {
  const url = enlaceEquipo(codigo);
  if (!url) return "";
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({cellSize:1,margin:4,scalable:true}).replace('stroke="transparent"', 'stroke="none"');
}

export function equipoQrHtml(codigo, compacto = true) {
  const code = String(codigo ?? "").trim();
  if (!code) return "";
  const attr = code.replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  return `<equipo-qr codigo="${attr}"${compacto ? " compacto" : ""}></equipo-qr>`;
}

export function ponerQrEquipo(elemento, codigo) {
  if (elemento) elemento.setAttribute("codigo", String(codigo ?? "").trim());
}

const css = `<style>
  :host{display:inline-block;vertical-align:middle;line-height:1;margin:4px 0;color:#102849}
  :host(:not([codigo])),:host([codigo=""]){display:none}
  a{display:grid;justify-items:center;gap:3px;text-decoration:none;color:inherit;background:#fff;border:1px solid #d2dce8;border-radius:8px;padding:4px;font:600 11px/1.2 system-ui,sans-serif}
  a:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
  svg{display:block;width:108px;height:108px;shape-rendering:crispEdges}
  :host([compacto]){margin:3px 0}
  :host([compacto]) svg{width:76px;height:76px}
</style>`;

const lazy = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    lazy.unobserve(entry.target);
    entry.target.pintar();
  }
}, {rootMargin:"150px"});

if (typeof customElements !== "undefined" && !customElements.get("equipo-qr")) {
  customElements.define("equipo-qr", class extends HTMLElement {
    static observedAttributes = ["codigo"];

    connectedCallback() {
      if (!this.shadowRoot) this.attachShadow({mode:"open"});
      this.actualizar();
    }

    disconnectedCallback() {
      lazy?.unobserve(this);
    }

    attributeChangedCallback() {
      if (this.isConnected && this.shadowRoot) this.actualizar();
    }

    actualizar() {
      lazy?.unobserve(this);
      if (lazy && this.hasAttribute("compacto") && this.getAttribute("codigo")) {
        this.shadowRoot.innerHTML = css + '<span style="display:block;width:86px;height:86px" aria-hidden="true"></span>';
        lazy.observe(this);
      } else this.pintar();
    }

    pintar() {
      const code = this.getAttribute("codigo");
      const url = enlaceEquipo(code);
      this.shadowRoot.innerHTML = css;
      if (!url) return;

      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.setAttribute("aria-label", "Abrir ficha del equipo " + code);
      anchor.title = "QR del equipo " + code;
      try {
        anchor.innerHTML = svgQrEquipo(code);
        anchor.firstElementChild.setAttribute("aria-hidden","true");
        if (!this.hasAttribute("compacto")) anchor.append("QR del equipo");
      } catch {
        anchor.textContent = "Abrir ficha";
      }
      this.shadowRoot.append(anchor);
    }
  });
}
