export function pending(d) {
  const seen = new Set(),
    out = [];
  for (const p of d.pages || []) {
    if (p.check) out.push("画像の差替を確認");
    if (!Object.keys(p.boxes).length) out.push("枠のない画像があります");
    for (const [id, [x, y, w, h]] of Object.entries(p.boxes)) {
      if (
        seen.has(id) ||
        !d.fields.some((f) => f[0] === id) ||
        x < 0 ||
        y < 0 ||
        w <= 0 ||
        h <= 0 ||
        x + w > p.w ||
        y + h > p.h
      )
        out.push(id + " の枠を修正");
      seen.add(id);
    }
  }
  const missing = d.fields.filter(([id, name]) => !seen.has(id) || d.names?.[id] !== name);
  if (missing.length) out.push("未対応・名称変更 " + missing.length + "件（" + missing[0][0] + " ほか）");
  if (!d.pages?.length) out.push("画面デザイン画像を登録");
  return [...new Set(out)];
}
