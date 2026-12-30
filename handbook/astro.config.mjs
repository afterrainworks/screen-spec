import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
export default defineConfig({
  integrations: [
    starlight({
      title: "Screen Spec",
      defaultLocale: "root",
      locales: { root: { label: "日本語", lang: "ja" } },
      favicon: "/mark.svg",
      customCss: ["./src/editorial.css"],
      components: {
        SiteTitle: "./src/components/Brand.astro",
        PageTitle: "./src/components/Title.astro",
      },
      sidebar: [
        {
          label: "利用ガイド",
          items: [
            { label: "最初の画面を作る", link: "/" },
            { label: "ソースから起動する", link: "/setup/" },
            { label: "保存した画面を探す", link: "/reopen/" },
          ],
        },
        {
          label: "設計と保守",
          items: [
            { label: "変更をレビューする", link: "/review/" },
            { label: "承認版を引き継ぐ", link: "/handover/" },
            { label: "旧DSLを保守する", link: "/legacy/" },
          ],
        },
      ],
    }),
  ],
});
