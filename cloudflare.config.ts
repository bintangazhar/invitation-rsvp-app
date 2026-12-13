import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.js" with { type: "cf-worker" };
import { existsSync, readFileSync } from "node:fs";

// The Cloudflare account id is not kept in the repo: set CLOUDFLARE_ACCOUNT_ID, or put the id in a file named .account-id (gitignored).
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? (existsSync(".account-id") ? readFileSync(".account-id", "utf8").trim() : undefined);

export default defineConfig({
  // deploys always go to this account, even when the login has several
  accountId,
  worker: {
    name: "ikobasik-2026",
    compatibilityDate: "2026-12-07",
    entrypoint,
    observability: { enabled: true },
    // static files in public/ are served directly; only /api/*, the page itself (link preview tags) the short link /remote and the controller device /admin/photobooth run the Worker
    assets: { runWorkerFirst: ["/api/*", "/", "/remote", "/admin/photobooth", "/admin/photobooth/", "/camera", "/camera/"], notFoundHandling: "404-page" },
    env: {
      ASSETS: bindings.assets(),
      // RSVP storage. Without an id, cf creates the namespace on first deploy.
      RSVP: bindings.kv(),
      // photobooth pictures and live videos (src/booth.js), created on the first deploy
      PHOTOS: bindings.r2({ name: "ikobasik-2026-photos" }),
      // reads uploaded proofs of payment (src/verify.js); has no local version, so cf dev uses the real one
      AI: bindings.ai({ dev: { remote: true } }),
      // checks of a chosen picture, per IP address (phones on one mobile network can share an address, so not too tight)
      CHECK_LIMIT: bindings.rateLimit({ namespace: "2026", simple: { limit: 20, period: 60 } }),
    },
    exports: {
      // who has checked in at the door (src/checkin.js), created on deploy
      CheckinLog: exports.durableObject({ storage: "sqlite" }),
      // photobooth sessions and their clock (src/booth.js)
      PhotoBooth: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
