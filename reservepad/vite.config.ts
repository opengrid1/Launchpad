import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import brand from "./brand.json";

/** The site's name is a working title kept in brand.json: the page title takes it from there, and so does src/brand.ts. */
const brandHtml: Plugin = { name: "brand-html", transformIndexHtml: (html) => html.replaceAll("%BRAND%", brand.name) };

export default defineConfig({ plugins: [react(), brandHtml], build: { target: "es2022", sourcemap: false } });
