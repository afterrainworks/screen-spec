export function parse(doc) {
  const legacy = doc?.swagger === "2.0";
  if (
    (!legacy && !/^3\.[01]\./.test(doc?.openapi)) ||
    !doc.paths ||
    !doc.info?.version ||
    typeof doc.info?.title !== "string" ||
    !doc.info.title.trim()
  )
    throw Error("Swagger 2.0 または OpenAPI 3.0 / 3.1 の paths と info.version が必要です");
  const list = [],
    warnings = new Set();
  let visited = 0,
    size = 0;
  function resolve(s) {
    const seen = new Set();
    while (s?.$ref) {
      if (++visited > 40000) throw Error("参照件数が上限を超えました");
      const key = s.$ref;
      if (typeof key !== "string" || !key.startsWith("#/") || seen.has(key))
        throw Error("未解決・循環・外部の参照 " + key);
      seen.add(key);
      s = key
        .slice(2)
        .split("/")
        .reduce((a, k) => {
          k = k.replace(/~1/g, "/").replace(/~0/g, "~");
          return a && Object.hasOwn(a, k) ? a[k] : null;
        }, doc);
      if (!s) throw Error("参照先なし " + key);
    }
    return s;
  }
  for (const [path, pathItem] of Object.entries(doc.paths)) {
    const item = resolve(pathItem);
    for (const [method, op] of Object.entries(item)) {
      if (!/^(get|post|put|patch|delete|head|options|trace)$/.test(method)) continue;
      const route = method.toUpperCase() + " " + path,
        opId = op.operationId || route;
      function read(raw, side, status, loc, base = "", mandatory = true) {
        function walk(schema, p, required, ancestors) {
          if (++visited > 40000 || ancestors.length > 40)
            throw Error("スキーマの件数または深さが上限を超えました");
          const s = resolve(schema);
          if (!s || ancestors.includes(s) || s.oneOf || s.anyOf || s.allOf) {
            warnings.add("複合・再帰・未定義のスキーマを除外");
            return;
          }
          if ((s.readOnly && side === "送信") || (s.writeOnly && side === "取得")) return;
          if (s.items) return walk(s.items, p + "[]", required, [...ancestors, s]);
          if (s.properties) {
            for (const [key, child] of Object.entries(s.properties)) {
              if (/[.[\]]/.test(key)) {
                warnings.add("特殊な項目名を除外");
                continue;
              }
              walk(child, p ? p + "." + key : key, !!s.required?.includes(key), [...ancestors, s]);
            }
            return;
          }
          if (s.type === "object" || s.type === "array" || !s.type) {
            warnings.add("型未定義の項目を除外");
            return;
          }
          const field = p || "$";
          if (field.length > 2048 || route.length > 2048) throw Error("APIパスが長すぎます");
          const key = JSON.stringify([route, side, status, loc, field]);
          const x = {
            key,
            route,
            opId,
            side,
            status,
            loc,
            field,
            required,
            type: String(s.type || "unknown"),
            format: s.format || "",
            values: s.enum || [],
            description: String(s.title || s.description || ""),
            summary: op.summary || "",
          };
          x.text = [
            route,
            opId,
            x.summary,
            field,
            field.replaceAll("[]", ""),
            x.description,
            x.type,
            x.format,
            JSON.stringify(x.values),
          ]
            .join(" ")
            .toLowerCase();
          size += x.text.length;
          if (size > 12000000) throw Error("展開したAPI定義が大きすぎます");
          list.push(x);
        }
        walk(raw, base, mandatory, []);
      }
      const ps = new Map();
      for (const raw of [...(item.parameters || []), ...(op.parameters || [])]) {
        const a = resolve(raw);
        ps.set(a.in + ":" + a.name, a);
      }
      for (const a of ps.values()) {
        if (legacy && a.in === "body")
          read(
            a.schema,
            "送信",
            "",
            op.consumes?.[0] || doc.consumes?.[0] || "application/json",
            "",
            !!a.required,
          );
        else if (a.schema || legacy) read(a.schema || a, "送信", "", a.in, a.name, !!a.required);
      }
      function body(raw, side, status) {
        const b = resolve(raw);
        if (legacy && b?.schema)
          read(b.schema, side, status, op.produces?.[0] || doc.produces?.[0] || "application/json");
        for (const [loc, val] of Object.entries(b?.content || {}))
          if (val.schema) read(val.schema, side, status, loc);
      }
      body(op.requestBody, "送信", "");
      for (const [status, r] of Object.entries(op.responses || {})) body(r, "取得", status);
    }
  }
  if (!list.length) throw Error("選択可能な項目がありません");
  if (
    !list.every(
      (x) =>
        Array.isArray(x.values) &&
        x.values.every((v) => !v || typeof v !== "object") &&
        typeof x.opId === "string" &&
        typeof x.summary === "string" &&
        typeof x.format === "string",
    )
  )
    throw Error("項目の型または列挙値が不正です");
  const index = new Map(list.map((a) => [a.key, a]));
  if (index.size !== list.length) throw Error("項目パスが重複しています");
  return {
    list,
    index,
    version: String(doc.info.version),
    title: String(doc.info.title),
    warnings: [...warnings],
  };
}
export function locked(row, side) {
  return side === "送信" && ["DISPLAY_ONLY", "表示専用"].includes(row[4]);
}
export function search(api, q, row, side, route = "") {
  if (!row || locked(row, side)) return [];
  const words = q.trim().toLowerCase().split(/\s+/);
  const score = (x) =>
    Number(x.description === row[1]) * 100 +
    Number(x.field === row[side === "送信" ? 4 : 2]) * 20 +
    Number(x.field.toLowerCase().startsWith(words[0])) * 8 +
    Number(
      (row[1].includes("日時") && x.format === "date-time") || (row[1] === "更新版" && x.type === "integer"),
    ) *
      5;
  return api.list
    .filter(
      (x) =>
        x.side === side &&
        (!route || x.route === route) &&
        words.every(
          (w) =>
            x.text.includes(w) ||
            x.field
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "")
              .includes(w) ||
            x.field
              .replace(/^([a-z])[a-z]*([A-Z])/, "$1$2")
              .toLowerCase()
              .includes(w),
        ),
    )
    .sort((a, b) => score(b) - score(a));
}

const normal = (value) => value.normalize("NFKC").trim();
export function suggest(fields, api, links, side, route) {
  if (!route || api.warnings.length || links.some((link) => link.title !== api.title)) return [];
  const names = new Map(),
    used = new Set(links.map((x) => x.key));
  for (const item of api.list) {
    if (item.route !== route || item.side !== side || (side === "取得" && !item.status.startsWith("2")))
      continue;
    const label = normal(item.description || item.field.split(".").at(-1));
    if (label) names.set(label, names.has(label) ? null : item);
  }
  const count = new Map();
  for (const [, name] of fields) count.set(normal(name), 1 + (count.get(normal(name)) || 0));
  return fields.flatMap((row) => {
    const label = normal(row[1]),
      item = names.get(label);
    if (
      !item ||
      count.get(label) !== 1 ||
      used.has(item.key) ||
      locked(row, side) ||
      links.some((l) => l.id === row[0] && l.side === side)
    )
      return [];
    return [{ row, item }];
  });
}
export function bind(links, pairs, api) {
  const next = links.slice();
  for (const { row, item } of pairs) {
    if (locked(row, item.side) || !api.index.has(item.key)) throw Error("この項目は選択できません");
    const { key, route, field, opId, type, format, values, required, status, side, loc } = item;
    const binding = {
      id: row[0],
      name: row[1],
      version: api.version,
      title: api.title,
      key,
      route,
      field,
      opId,
      type,
      format,
      values,
      required,
      status,
      side,
      loc,
    };
    const i = next.findIndex((x) => x.id === row[0] && x.side === side);
    if (i < 0) next.push(binding);
    else next[i] = binding;
  }
  if (JSON.stringify(next).length > 256000)
    throw Error("対応情報が大きすぎます。項目や列挙値を確認してください");
  return next;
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
