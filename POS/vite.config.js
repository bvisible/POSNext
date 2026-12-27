import path from "node:path";
import { promises as fs } from "node:fs";
import vue from "@vitejs/plugin-vue";
import frappeui from "frappe-ui/vite";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { viteStaticCopy } from "vite-plugin-static-copy";
//// Neoffice — the script of the offline worker, given back by the service worker (24.12.2026)
import { workerDoorRoute } from "./src/utils/offline/workerDoor.js";
//// Neoffice — a till opened again while its site is closed for an update (25.12.2026)
import { closedSitePage } from "./src/utils/offline/closedSitePage.js";
import { satellitePosAssetCaching } from "./src/utils/offline/satelliteAssets.js";

// Get build version from environment or use timestamp
const buildVersion = process.env.POS_NEXT_BUILD_VERSION || Date.now().toString();
const enableSourceMap = process.env.POS_NEXT_ENABLE_SOURCEMAP === "true";

/**
 * Vite plugin to write build version to version.json file
 * This enables cache busting and version tracking
 */
function posNextBuildVersionPlugin(version) {
	return {
		name: "pos-next-build-version",
		apply: "build",
		async writeBundle() {
			//// Neoffice — Biome reformat only: the path.resolve() call wrapped onto four lines
			//// (458d81a9, 2026-03-20 "remove BrainWise branding, add restaurant mode, and code
			//// formatting"). Same path.
			//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
			const versionFile = path.resolve(__dirname, "../pos_next/public/pos/version.json");
			await fs.mkdir(path.dirname(versionFile), { recursive: true });
			await fs.writeFile(
				versionFile,
				JSON.stringify(
					{
						version,
						timestamp: new Date().toISOString(),
						buildDate: new Date().toLocaleDateString("en-US", {
							year: "numeric",
							month: "long",
							day: "numeric",
						}),
					},
					null,
					//// Neoffice — FORMATTING ONLY. Biome pass of 458d81a9 (2026-03-20 "remove BrainWise
					//// branding, add restaurant mode, and code formatting") added the trailing commas here
					//// and on the "utf8" argument below. No behaviour change: at the next merge take
					//// upstream's file and re-run `biome check --write` instead of resolving the noise.
					2
				),
				//// Neoffice — the trailing comma announced in the block above: Biome only (458d81a9).
				"utf8"
			);
			console.log(`\n✓ Build version written: ${version}`);
		},
	};
}

// vite-plugin-pwa instance, captured for the pos-sw-absolute-entries plugin below
let pwaPlugin;

// https://vitejs.dev/config/
export default defineConfig({
	plugins: [
		posNextBuildVersionPlugin(buildVersion),
		frappeui({
			frappeProxy: true,
			jinjaBootData: true,
			lucideIcons: true,
			buildConfig: {
				indexHtmlPath: "../pos_next/www/pos.html",
				outDir: "../pos_next/public/pos",
				emptyOutDir: true,
				sourcemap: enableSourceMap,
			},
		}),
		vue(),
		viteStaticCopy({
			targets: [
				{
					src: "src/workers",
					dest: ".",
				},
			],
		}),
		VitePWA({
			registerType: "autoUpdate",
			// Registered from main.js at /pos-sw.js so its scope covers the /pos page
			injectRegister: false,
			manifest: {
				//// Neoffice — PWA manifest name: upstream installs as "POSNext", the till is sold as
				//// Neopos, and this is the label under the icon once a cashier adds it to the home
				//// screen (771950bd, 2026-04-02 "rebrand: rename POS Next to Neopos").
				//// rebrand: rename POS Next to Neopos — 771950b
				name: "Neopos",
				short_name: "Neopos",
				description:
					"Point of Sale system with real-time billing, stock management, and offline support",
				//// Neoffice — the till can be INSTALLED on a phone (Daniel, 01.11: « j'ai créé le raccourci et quand je le relance, il me relance en mode web normal, pas en web app »). Chrome mints a real
				//// app only for a manifest it finds installable: PNG icons of 192 and 512 px (the manifest listed SVG icons alone, which Chrome on Android does not take, so it offered a mere shortcut that
				//// opens a browser tab), and a stable `id`. The icons are the design system's Neoffice icon (assets/logo, never redrawn), the colours the page's own (clay bar, paper ground) instead of
				//// upstream's indigo.
				theme_color: "#D68A59",
				background_color: "#FAF3EA",
				display: "standalone",
				//// Neoffice — a stable identity for the installed app, and the scope and start URL as they were
				id: "/pos",
				scope: "/pos",
				start_url: "/pos",
				//// Neoffice — PNG icons from the design system (public/icon-*.png), see the note above
				icons: [
					//// Neoffice — icon-192.png
					{
						src: "/assets/pos_next/pos/icon-192.png",
						sizes: "192x192",
						type: "image/png", //// Neoffice — was image/svg+xml: Chrome on Android installs from PNG icons only
						purpose: "any",
					},
					//// Neoffice — icon-512.png
					{
						src: "/assets/pos_next/pos/icon-512.png",
						sizes: "512x512",
						type: "image/png", //// Neoffice — was image/svg+xml: Chrome on Android installs from PNG icons only
						purpose: "any",
					},
					//// Neoffice — icon-maskable-192.png
					{
						src: "/assets/pos_next/pos/icon-maskable-192.png",
						sizes: "192x192",
						type: "image/png", //// Neoffice — was image/svg+xml: Chrome on Android installs from PNG icons only
						purpose: "maskable",
					},
					//// Neoffice — icon-maskable-512.png
					{
						src: "/assets/pos_next/pos/icon-maskable-512.png",
						sizes: "512x512",
						type: "image/png", //// Neoffice — was image/svg+xml: Chrome on Android installs from PNG icons only
						purpose: "maskable",
					},
				],
			},
			workbox: {
				globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2}"],
				maximumFileSizeToCacheInBytes: 4 * 1024 * 1024, // 3 MB
				navigateFallback: null,
				// sw.js is also served from the site root, so precache URLs must be absolute
				modifyURLPrefix: { "": "/assets/pos_next/pos/" },
				// Single file: the copy served from the site root has no sibling workbox chunk
				inlineWorkboxRuntime: true,
				navigateFallbackDenylist: [/^\/api/, /^\/app/],
				runtimeCaching: [
					//// Neoffice — the offline worker's script, from the device (see the file it comes from)
					workerDoorRoute,
					{
						urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
						handler: "CacheFirst",
						options: {
							cacheName: "google-fonts-cache",
							expiration: {
								maxEntries: 10,
								maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
							},
							cacheableResponse: {
								statuses: [0, 200],
							},
						},
					},
					{
						urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
						handler: "CacheFirst",
						options: {
							cacheName: "gstatic-fonts-cache",
							expiration: {
								maxEntries: 10,
								maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
							},
							cacheableResponse: {
								statuses: [0, 200],
							},
						},
					},
					{
						urlPattern: /\/assets\/pos_next\/pos\/.*/i,
						handler: "CacheFirst",
						options: {
							cacheName: "pos-assets-cache",
							expiration: {
								maxEntries: 500,
								maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
							},
						},
					},
					// Scripts optional apps serve for the POS (e.g. promotions' offline offer
					// strategies), so a reload while offline still has them (G7)
					satellitePosAssetCaching,
					// Cache product images with StaleWhileRevalidate for better UX
					{
						urlPattern: /\/files\/.*\.(jpg|jpeg|png|gif|webp|svg)$/i,
						handler: "StaleWhileRevalidate",
						options: {
							cacheName: "product-images-cache",
							expiration: {
								maxEntries: 200, // Cache up to 200 product images
								maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
							},
							cacheableResponse: {
								statuses: [0, 200],
							},
						},
					},
					// No /api rule: API calls must reach the server (a cached ping hides being offline);
					// offline data lives in IndexedDB
					//// Neoffice — around a training the till asks the server for its page, however long it takes: the browser's copy is the shop's,
					//// without the frame, and a slow answer would have let a cashier sell in a training without knowing it (utils/trainingBorder.js).
					{
						urlPattern: ({ request, url }) =>
							request.mode === "navigate" && url.pathname.startsWith("/pos") && url.searchParams.has("training"),
						handler: "NetworkOnly",
					},
					{
						urlPattern: ({ request, url }) =>
							request.mode === "navigate" && url.pathname.startsWith("/pos"),
						handler: "NetworkFirst",
						options: {
							cacheName: "pos-page-cache",
							networkTimeoutSeconds: 3,
							//// Neoffice — a page only: workbox also keeps an answer of status 0, here the redirect /pos/ → /pos that every reload of
							//// the till goes through, and it took the place of the page until the next answer came (24.12.2026).
							cacheableResponse: { statuses: [200] },
							// One entry for every /pos route (offline there is no server to redirect),
							// kept until the next online load replaces it
							plugins: [
								{
									cacheKeyWillBeUsed: async () => "/pos/",
									//// Neoffice — the page of a training is never kept: offline, it would show the frame of a training that is over
									//// (utils/trainingBorder.js). With a check of its own Workbox drops its default one, so the status is asked too.
									cacheWillUpdate: async ({ response }) =>
										response.status === 200 &&
										!response.headers.get("X-Neoffice-Training")
											? response
											: null,
								},
								//// Neoffice — a site closed for an update, or that starts again, answers with a notice: the till opens from the device (utils/offline/closedSitePage.js)
								closedSitePage,
							],
						},
					},
				],
				cleanupOutdatedCaches: true,
				//// Neoffice — note: the two options below are upstream's since v2.0.0 (we had added the
				//// same pair in fd65573b, 2026-03-30). Since develop the worker's scope is /pos, so a new
				//// worker takes over the open till, but nothing reloads the page when it does: keeping
				//// the build fresh stays setupTillAutoUpdate()'s job (7648dbff, 2026-08-18).
				skipWaiting: true,
				clientsClaim: true,
			},
			devOptions: {
				enabled: true,
				type: "module",
			},
		}),
		{
			// vite-plugin-pwa adds the web manifest and manifest icons to the precache
			// with relative URLs; sw.js is also served from the site root, so make them absolute
			name: "pos-sw-absolute-entries",
			configResolved(config) {
				pwaPlugin = config.plugins.find((p) => p.name === "vite-plugin-pwa");
			},
			buildStart() {
				pwaPlugin?.api?.extendManifestEntries((entries) =>
					entries.map((entry) =>
						typeof entry === "string" || entry.url.startsWith("/")
							? entry
							: { ...entry, url: `/assets/pos_next/pos/${entry.url}` }
					)
				);
			},
		},
	],
	build: {
		chunkSizeWarningLimit: 1500,
		outDir: "../pos_next/public/pos",
		emptyOutDir: true,
		target: "es2015",
		sourcemap: enableSourceMap,
	},
	worker: {
		format: "es",
		rollupOptions: {
			output: {
				format: "es",
			},
		},
	},
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "src"),
			"tailwind.config.js": path.resolve(__dirname, "tailwind.config.js"),
		},
	},
	define: {
		__BUILD_VERSION__: JSON.stringify(buildVersion),
	},
	optimizeDeps: {
		include: ["feather-icons", "showdown", "highlight.js/lib/core", "interactjs", "qz-tray"],
	},
	server: {
		allowedHosts: true,
		port: 8080,
		proxy: {
			"^/(app|api|assets|files|printview)": {
				target: "http://127.0.0.1:8000",
				ws: true,
				changeOrigin: true,
				secure: false,
				cookieDomainRewrite: "localhost",
				router: (req) => {
					const site_name = req.headers.host.split(":")[0];
					// Support both localhost and 127.0.0.1
					const isLocalhost = site_name === "localhost" || site_name === "127.0.0.1";
					const targetHost = isLocalhost ? "127.0.0.1" : site_name;
					return `http://${targetHost}:8000`;
				},
			},
		},
	},
	//// Neoffice — vitest: Node 25 turns on its own Web Storage global, an empty shell without a
	//// --localstorage-file, and it shadows jsdom's localStorage in the test workers ("getItem is not
	//// a function"). It is switched off in the workers wherever Node knows the flag (22.4 and later);
	//// an older Node has neither the global nor the flag and would refuse it. frontend-tests.yml runs
	//// vitest with Node 20, as build-frontend.yml builds: this keeps `npx vitest run` deterministic
	//// there and on a developer's machine (Node 26 on the Mac).
	test: {
		execArgv: process.allowedNodeEnvironmentFlags.has("--experimental-webstorage")
			? ["--no-experimental-webstorage"]
			: [],
		//// Neoffice — a run puts POS/components.d.ts back as it found it (see vitest.globalSetup.js)
		globalSetup: ["./vitest.globalSetup.js"],
		//// Neoffice — a line written after the last test of a file (an answer nobody waits for) failed the whole run, every test green:
		//// « Closing rpc while "onUserConsoleLog" was pending » (24.12.2026). The workers write their lines themselves instead.
		disableConsoleIntercept: true,
	},
});
