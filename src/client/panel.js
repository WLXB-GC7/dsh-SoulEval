window.__ModuleLoader__.load({
  id: "dsh-souleval",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    function SoulEvalIcon({ size = 16 }) {
      return h("svg", {
        viewBox: "0 0 16 16",
        width: size,
        height: size,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.25,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        "data-dsh-panel-entry": "souleval",
      }, [
        h("path", { key: "heart", d: "M8 13.5C6.2 12.3 2.6 9.8 2.6 6.5 2.6 4.6 4 3.3 5.7 3.3 6.7 3.3 7.5 3.8 8 4.6 8.5 3.8 9.3 3.3 10.3 3.3 12 3.3 13.4 4.6 13.4 6.5 13.4 9.8 9.8 12.3 8 13.5Z" }),
        h("path", { key: "check", d: "M5.9 7.9l1.5 1.5 3.1-3.2" }),
      ]);
    }

    function SoulEvalPanel() {
      return h("div", {
        "data-dsh-plugin": "souleval",
        style: {
          display: "flex",
          width: "100%",
          height: "100%",
          minWidth: 0,
          minHeight: 0,
        },
      }, h("iframe", {
        title: "SoulEval — 大肥鱼灵魂测评与精选市场",
        src: "/souleval/",
        allow: "clipboard-write; clipboard-read",
        style: {
          display: "block",
          flex: 1,
          width: "100%",
          height: "100%",
          minWidth: 0,
          minHeight: 0,
          border: "none",
          background: "transparent",
        },
      }));
    }

    function apply(ctx) {
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: "souleval",
        order: 470,
        label: () => "SoulEval",
      }, SoulEvalIcon));

      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: "souleval",
        inject: () => ({}),
      }, SoulEvalPanel));
    }

    return { inject: ["slots"], apply };
  },
});
