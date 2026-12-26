import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { cases } from "./recovery-cases.mjs";
import { begin, buttons, move } from "./recovery.mjs";

const html = `<!doctype html><main><output></output></main>
<script type="module">
import {begin,buttons,move,restore,journal} from "/model.js";
let state=location.pathname==="/new"?begin():restore(sessionStorage.getItem("cart"));
history.replaceState(null,"","/resume");
const main=document.querySelector("main");
function paint(){
 sessionStorage.setItem("cart",journal(state));
 main.querySelector("output").textContent=JSON.stringify(state);
 for(const button of main.querySelectorAll("button"))button.disabled=!buttons(state).includes(button.id);
}
window.dispatchOrder=event=>{state=move(state,event);paint()};
for(const action of ["change","agree","review","back","submit","lookup"]){
 const button=document.createElement("button");
 button.textContent=button.id=action;
 button.onclick=()=>window.dispatchOrder(action);
 main.append(button);
}
paint();
</script>`;

export async function checkBrowser() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/google-chrome" });
  try {
    const page = await browser.newPage();
    const body = readFileSync(new URL("./recovery.mjs", import.meta.url), "utf8");
    await page.route("**/*", (route) =>
      route.fulfill(
        route.request().url().endsWith("/model.js")
          ? { contentType: "text/javascript", body }
          : { contentType: "text/html", body: html },
      ),
    );
    let checked = 0;
    for (const { steps, screen, count } of cases) {
      await page.goto("https://order.test/new");
      let s = begin();
      for (const event of steps) {
        if (event === "reload") await page.reload();
        else
          await page.evaluate((e) => {
            const button = document.getElementById(e);
            if (button) button.click();
            else window.dispatchOrder(e);
          }, event);
        s = move(s, event);
        const observed = await page.evaluate(() => [
          JSON.parse(document.querySelector("output").textContent),
          Array.from(document.querySelectorAll("button:enabled"), (b) => b.id).sort(),
        ]);
        assert.deepEqual(observed, [s, buttons(s).sort()], steps.join(" "));
        checked++;
      }
      assert.equal(s.screen, screen);
      assert.equal(s.orders.length, count);
    }
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    assert.equal(await page.locator("button:enabled").count(), 0);
    assert.equal(JSON.parse(await page.locator("output").textContent()).screen, "blocked");
    console.log("M38.1 DOM", cases.length, checked);
  } finally {
    await browser.close();
  }
}
