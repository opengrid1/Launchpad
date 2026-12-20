# Inkypump (inkypump.fun) — live stylesheet

inkypump.fun is a static site deployed straight to the Vercel project `ethpad-mock`
(no git link). This folder keeps the site's `extra.css` as deployed on 2026-12-20, with
the phone fixes at the end: the header fits with a wallet connected (address truncates,
the language button shows only its icon) and the hero wordmark no longer runs off the
left edge.

It was deployed by re-using every file of the previous deployment by hash and uploading
only this stylesheet (Vercel API: POST /v2/files, then POST /v13/deployments).

2026-12-20, second fix: the profile page crashed ("undefined is not an object (evaluating
'm.units')") when a held coin had no ledger position in the loaded list (e.g. after coins
were hidden); chain.js now treats a missing position as zero (see chain.js.patch). On phones
the profile's numbers sit in a two-column grid instead of a row running off the screen.

2026-12-20, third: the menu drawer has a Community section linking X (@inkypump_fun), and every
page's head carries twitter:site @inkypump_fun (see app.js.patch).

2026-12-20, fourth: USD values used the factory's hand-set WETH price ($2,700.19, no feed), far
above the market. chain.js now takes ETH/USD from Coinbase (spot, then exchange ticker) and falls
back to the factory price only if both fail (see chain.js.patch). Stock prices still come from the
factory's hand-set prices.

2026-12-20, fifth: every page loads its scripts and stylesheets with ?v=20261220b, so browsers
(wallet in-app browsers included) fetch the new files instead of a cached copy.

2026-12-20, sixth: Coinbase is not reachable from every phone or wallet browser, which left those
on the factory's stale price. ETH/USD now comes first from Ink itself: the spot price of the
USDC/WETH Uniswap V4 pool (xStock hook, pool id 0xa440c7fd…350a) read from the PoolManager, then
Coinbase, then the factory. The ETH price cached in the browser is no longer reused. Assets are
loaded with ?v=20261220c.

2026-12-20, seventh: verified trades against the PoolManager Swap events (18 of 18, coin amounts
exact; ETH shown gross of the 2% fee on buys, net on sells). The chart's first candle and the 1h/24h
change started from "$3,000 / live ETH price", which is not the price the coin launched at once ETH
is priced live. The launch price now comes from the factory's pair price (the one it seeded the
pool with), so the first candle opens at the real launch price. Assets load with ?v=20261220d.
