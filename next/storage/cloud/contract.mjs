function locked(row, side) {
  return side === "送信" && ["DISPLAY_ONLY", "表示専用"].includes(row[4]);
}
export function inspect(links, api, fields) {
  const rows = new Map(fields.map((row) => [row[0], row]));
  return links.map((x) => {
    const row = rows.get(x.id),
      changes = [];
    if (!row) changes.push("画面項目削除");
    else {
      if (locked(row, x.side)) changes.push("送信禁止");
      if (x.name !== row[1]) changes.push("項目名変更");
    }
    if (api) {
      const item = api.index.get(x.key);
      if (x.title !== api.title) changes.push("別APIのため照合不可");
      else if (!item) changes.push(api.warnings.length ? "解析対象外の可能性" : "削除");
      else {
        if (x.type !== item.type || x.format !== item.format)
          changes.push("型変更 → " + item.type + " " + item.format);
        if (x.required !== item.required) changes.push(item.required ? "必須化" : "任意化");
        if (x.opId !== item.opId) changes.push("操作ID変更 → " + item.opId);
        if (JSON.stringify(x.values) !== JSON.stringify(item.values))
          changes.push("列挙値変更 → " + JSON.stringify(item.values).slice(0, 120));
      }
    }
    return changes.join("・");
  });
}
