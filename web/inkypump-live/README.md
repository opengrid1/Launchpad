# Inkypump (inkypump.fun) — live stylesheet

inkypump.fun is a static site deployed straight to the Vercel project `ethpad-mock`
(no git link). This folder keeps the site's `extra.css` as deployed on 2026-12-20, with
the phone fixes at the end: the header fits with a wallet connected (address truncates,
the language button shows only its icon) and the hero wordmark no longer runs off the
left edge.

It was deployed by re-using every file of the previous deployment by hash and uploading
only this stylesheet (Vercel API: POST /v2/files, then POST /v13/deployments).
