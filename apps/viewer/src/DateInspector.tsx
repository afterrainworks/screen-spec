import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { notificationRequest } from "../../../examples/pages/notifications/request.mjs";
import { ViewerDesign } from "./viewer-design";
import { useContext } from "react";
import { relatedApis } from "./connections";
import type { FieldView, ScreenView } from "./screen-view";
import InputEvidence from "./InputEvidence";

type Observation = { ir: ScreenIr; values: Record<string, unknown> };

// Use a fresh runtime. Never change the form or send the simulated request.
function current({ ir, values }: Observation) {
  const { creating, timing, date } = values;
  if (
    typeof creating !== "boolean" ||
    (timing !== "scheduled" && timing !== "now") ||
    typeof date !== "string"
  )
    return;
  const operation = creating ? "作成" : "更新";
  const scheduled = timing === "scheduled";
  const input = scheduled ? "日時指定 · " + (date || "空欄") : "即時公開";
  const now = Date.now();
  if (scheduled && !date) return { input, reason: "公開日時が必要なため" + operation + "不可" };
  if (scheduled && !(Date.parse(date) > now))
    return { input, reason: "公開日時は現在より後の日時が必要なため" + operation + "不可" };
  const prefix = scheduled ? "日時条件を満たしています。" : "公開日時は不要です。";
  const runtime = createCompiledRuntime(ir, { ...values });
  const requests = runtime.send(creating ? "createSaveButton" : "saveButton");
  if (!requests || !requests[0])
    return { input, reason: prefix + operation + "不可。タイトル・本文・配信先を確認してください。" };
  try {
    const wire = notificationRequest(requests[0], now);
    if (wire.method !== (creating ? "POST" : "PUT")) return;
    return { input, reason: prefix + operation + "要求を作成できます（送信前の模擬判定）。" };
  } catch (error) {
    return {
      input,
      reason:
        prefix + operation + "不可。" + (error instanceof Error ? error.message : "入力を確認してください"),
    };
  }
}
export default function DateInspector({
  screen,
  field,
  ir,
  values,
}: { screen: ScreenView; field: FieldView } & Observation) {
  const result = current({ ir, values });
  const optional = !field.required && !field.validations.some((v) => v.rule === "required");
  const apis = relatedApis(screen, "fields", field.key);
  const { Inspector } = useContext(ViewerDesign);
  return (
    <>
      <section aria-label="現在の入力" aria-live="polite" className="current-input">
        <h3>現在の入力</h3>
        <p>{result?.input ?? "未確認"}</p>
        <strong>{result?.reason ?? "操作可否は未確認です。"}</strong>
        <p>
          静的定義は{optional ? "任意" : "必須"}
          {values.timing === "scheduled" && optional ? "。日時指定時は必須です。" : null}
        </p>
      </section>
      <Inspector
        definition={optional ? "任意" : "必須"}
        evidence={<InputEvidence id={screen.id} field={field.key} optional={optional} />}
        condition={field.visibleWhen}
        constraints={field.validations.map((v) =>
          [v.rule, v.value, v.message].filter((x) => x !== undefined).join(" "),
        )}
        apis={apis.map((a) => a.direction + " " + a.name)}
      />
    </>
  );
}
