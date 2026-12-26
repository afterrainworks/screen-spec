// This experiment supports one CartItem row and the two existing checkout actions.
export function connections(ir) {
  const links = {};
  function view(nodes, path, kind) {
    const node = nodes.find((n) => n.id === path.split(".").at(-1));
    if (node?.kind !== kind) throw new Error(path + ":" + (node?.line ?? "missing"));
    return node;
  }
  const cart = view(ir.views, "CartBody", "group");
  const review = view(ir.views, "Review", "modal");
  const row = view(cart.children, "CartBody.item", "repeat");
  const item = ir.models.find((m) => m.name === "CartItem");
  if (
    row.bind.join(".") !== "items" ||
    ir.data.find((f) => f.name === "items")?.type !== "CartItem[]" ||
    row.keys.length !== 1 ||
    row.keys[0].join(".") !== "item.id" ||
    item?.fields.find((f) => f.name === "id")?.type !== "string"
  )
    throw new Error("CartBody.item:" + row.line);
  function connect(parent, id, kind, field, action) {
    // A renamed checkbox keeps its data binding. Reject ambiguous matches and swapped existing IDs.
    let actual = id;
    if (kind === "checkbox") {
      const candidates = parent.children.filter((n) => n.kind === kind && n.bind?.join(".") === field);
      if (candidates.length !== 1)
        throw new Error(parent.id + "." + id + ":" + parent.line + " missing or ambiguous " + field);
      if (!parent.children.some((n) => n.id === id)) actual = candidates[0].id;
    }
    const path = parent === row ? "CartBody.item." + actual : parent.id + "." + actual;
    const node = view(parent.children, path, kind);
    const location = path + ":" + node.line;
    if (field && node.bind?.join(".") !== field) throw new Error(location + " expected " + field);
    if (action) {
      const event = node.click ?? node.change;
      const target = ir.actions.find((a) => a.name === event?.name);
      if (!target || event.name !== action || event.args.length || target.params.length)
        throw new Error(location + " expected " + action);
      if (kind === "button" && JSON.stringify(target.guard) !== JSON.stringify(["get", ["canBuy"]]))
        throw new Error(location + " expected canBuy");
    }
    links[field?.split(".").at(-1) ?? id] = {
      id: path,
      line: node.line,
      ...(parent === row ? { key: row.keys[0][1] } : {}),
    };
  }
  connect(row, "quantity", "number", "item.quantity", "recalculate");
  connect(cart, "consent", "checkbox", "agreed");
  connect(cart, "route", "checkbox", "routeChecked");
  connect(cart, "next", "button", null, "checkout");
  connect(review, "submit", "button", null, "submitOrder");
  for (const child of cart.children) {
    if (
      child.kind === "checkbox" &&
      ![links.agreed.id, links.routeChecked.id].includes("CartBody." + child.id)
    )
      throw new Error("CartBody." + child.id + ":" + child.line + " unsupported checkbox");
  }
  return links;
}
