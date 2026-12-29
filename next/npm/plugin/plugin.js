// Read-only research exporter. No layer names, tags or business IDs are read.
async function capture(frame) {
  const b = frame.absoluteBoundingBox,
    items = [];
  if (!b || frame.rotation || frame.visible === false)
    throw Error("回転・非表示のフレームは対象外です");
  function visit(n, parents) {
    if (n.visible === false || n.opacity === 0) return;
    if (n.type === "TEXT" && n.absoluteBoundingBox && n.characters.trim()) {
      const label = n.absoluteBoundingBox;
      // Keep a compact enclosing control when available. Otherwise mark text-only.
      const group = parents.find((g) => {
        const r = g.absoluteBoundingBox;
        return (
          r &&
          r.width >= label.width &&
          r.width <= b.width * 0.96 &&
          r.height >= label.height * 1.65 &&
          r.height <= label.height * 7 &&
          r.height <= b.height * 0.45 &&
          r.x <= label.x + 1 &&
          r.y <= label.y + 1 &&
          label.y - r.y <= r.height * 0.42 &&
          r.x + r.width >= label.x + label.width - 1
        );
      });
      const r = group ? group.absoluteBoundingBox : label;
      if (
        !n.rotation &&
        r.x >= b.x &&
        r.y >= b.y &&
        r.x + r.width <= b.x + b.width + 0.001 &&
        r.y + r.height <= b.y + b.height + 0.001
      )
        items.push({
          parent: (parents[parents.indexOf(group) + 1] || frame).id,
          node: n.id,
          name: n.characters.trim(),
          id: "",
          rect: [r.x - b.x, r.y - b.y, r.width, r.height],
          kind: group ? "group" : "text",
        });
    }
    if (n.children) n.children.forEach((c) => visit(c, [n].concat(parents)));
  }
  frame.children.forEach((c) => visit(c, []));
  return {
    frame: frame.id,
    w: b.width,
    h: b.height,
    items,
    png: await frame.exportAsync({
      format: "PNG",
      constraint: { type: "SCALE", value: 1 },
      useAbsoluteBounds: true,
    }),
  };
}
if (typeof figma !== "undefined") {
  const frames = figma.currentPage.selection.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  if (!frames.length || frames.length > 64 || frames.some((f) => f.type !== "FRAME"))
    figma.closePlugin("画面フレームを選択してください");
  else {
    figma.showUI(__html__, { width: 390, height: 470 });
    figma.ui.onmessage = async ({ screen, names, source }) => {
      try {
        const pages = [];
        for (const frame of frames) {
          const page = await capture(frame);
          page.source = source;
          page.items = page.items
            .filter((a) => names.includes(a.name.normalize("NFKC").trim()))
            .sort((x, y) => x.rect[1] - y.rect[1] || x.rect[0] - y.rect[0]);
          if (!page.items.length) throw Error("対象の表示文字がないフレームがあります");
          pages.push(page);
        }
        if (!pages.length) throw Error("一致する表示テキストがありません");
        figma.ui.postMessage({ screen, pages });
      } catch (e) {
        figma.ui.postMessage({ error: String(e) });
      }
    };
  }
}
if (typeof module !== "undefined") module.exports = capture;
