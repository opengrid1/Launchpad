import { CHAIN } from "../brand";
import { VERSION } from "../components/Shell";

export function Privacy() {
  return (
    <section className="page narrow doc">
      <header>
        <p className="doc-kind">Privacy policy · {VERSION}</p>
        <h1 className="page-h">Privacy policy</h1>
        <p className="lede">What this site handles, who else sees it, and how long it stays. The site has no accounts and no database; what you do on chain is public on chain.</p>
      </header>

      <h2>What the site handles</h2>
      <h3>What you do on the pages</h3>
      <p>The pages read the coins, their trades and their reserves from {CHAIN} through public RPC endpoints, straight from your browser. The sample coins, their trades and the trades you make on them with pretend ETH are worked out in your browser, are not sent anywhere, and are gone when you close or reload the page.</p>
      <h3>What you give the launch form</h3>
      <p>What you type and the picture you choose stay on the page until you launch. When you launch, the coin's name, ticker, description, links and a small copy of the picture are written into the coin's contract in the transaction your wallet sends. From then on they are public on {CHAIN}, with the address of the wallet that launched, and nobody can edit or delete them. Do not put anything there you would not publish for good.</p>
      <h3>Your wallet, if you connect one</h3>
      <p>Connecting is optional for looking and needed for trading. If you connect, the site reads your public address, the chain your wallet is on, your ETH balance and your balance of the coin you are looking at. It is not sent to a server of this site. The transactions you send are public on {CHAIN} for good: what you launched, bought and sold, when, and from which address.</p>
      <h3>The site's own server</h3>
      <p>One small program runs on the hosting provider on a timer: it sends the reserves' ticks. It handles no visitor's data.</p>
      <h3>Your network address</h3>
      <p>Every request to a website carries the sender's IP address. The site itself does nothing with it. The hosting provider that serves the pages may log requests, IP addresses included, under its own policy.</p>

      <h2>What the site does not use</h2>
      <p>No accounts, no cookies, no analytics and no advertising trackers. Nothing is kept in your browser's storage unless you connect a wallet: then the wallet-connection library keeps what it needs to stay connected after a reload, until you disconnect.</p>

      <h2>What the site never asks for</h2>
      <p>Private keys, seed phrases, passwords, your name or your email. It asks your wallet for a transaction only when you press a button to launch, buy or sell.</p>

      <h2>Who else sees a visit</h2>
      <ul className="plain">
        <li>The hosting provider, Vercel, which serves the pages.</li>
        <li>Google Fonts, which serves the typefaces: your browser asks Google's servers for them, and that request carries your IP address.</li>
        <li>Only if you open the wallet picker: Reown (WalletConnect), whose service lists the wallets and carries the connection between this page and your wallet app. It sees your IP address and, once you connect, your wallet address.</li>
        <li>Ink RPC endpoints, which your browser asks for the coins' figures on every visit, and for your balances once you connect. They see your IP address and what was asked.</li>
        <li>Your wallet and the RPC endpoint it uses, when you send a transaction.</li>
      </ul>

      <h2>What is public for good</h2>
      <p>A blockchain does not forget. Every launch and every trade, with the address that made it, stays on {CHAIN} and can be read and linked by anyone. This site cannot delete or hide any of it.</p>

      <h2>Changes to this policy</h2>
      <p>The version and date at the top change with every edit.</p>
    </section>
  );
}
