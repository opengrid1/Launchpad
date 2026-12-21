import { BRAND } from "../brand";
import { VERSION } from "../components/Shell";

export function Privacy() {
  return (
    <section className="page narrow doc">
      <header>
        <p className="doc-kind">Privacy policy · {VERSION}</p>
        <h1 className="page-h">Privacy policy</h1>
        <p className="lede">What this site handles, who else sees it, and how long it stays. While {BRAND} is a preview, the short answer is: almost nothing.</p>
      </header>

      <h2>What the site handles</h2>
      <h3>What you do on the pages</h3>
      <p>The sample coins, their trades and the trades you make with pretend ETH are worked out in your browser. They are not sent anywhere, and they are gone when you close or reload the page.</p>
      <h3>What you give the launch form</h3>
      <p>The form is not connected to anything. What you type, and the picture you choose, drop or paste, stay on the page: the picture is shown from your browser's own memory and is not uploaded, sent or saved.</p>
      <h3>Your wallet, if you connect one</h3>
      <p>Connecting is optional. If you connect, the site reads your public address and the chain your wallet is on, shows the address in the header, and does nothing else with it. It is not sent to a server of this site, because there is none.</p>
      <h3>Your network address</h3>
      <p>Every request to a website carries the sender's IP address. The site itself does nothing with it. The hosting provider that serves the pages may log requests, IP addresses included, under its own policy.</p>

      <h2>What the site does not use</h2>
      <p>No accounts, no cookies, no analytics and no advertising trackers. Nothing is kept in your browser's storage unless you connect a wallet: then the wallet-connection library keeps what it needs to stay connected after a reload, until you disconnect.</p>

      <h2>What the site never asks for</h2>
      <p>Private keys, seed phrases, passwords, a signature, a payment, your name or your email.</p>

      <h2>Who else sees a visit</h2>
      <ul className="plain">
        <li>The hosting provider, Vercel, which serves the pages.</li>
        <li>Google Fonts, which serves the typefaces: your browser asks Google's servers for them, and that request carries your IP address.</li>
        <li>Only if you open the wallet picker: Reown (WalletConnect), whose service lists the wallets and carries the connection between this page and your wallet app. It sees your IP address and, once you connect, your wallet address.</li>
        <li>Only if you connect: an Ink RPC endpoint, which the connection library asks about the chain.</li>
      </ul>

      <h2>What will change at launch</h2>
      <p>A live launchpad handles more: wallet addresses and transactions, which are public on chain for good, and whatever a creator gives when launching a coin. This policy will be rewritten to say exactly what, before any of it starts.</p>

      <h2>Changes to this policy</h2>
      <p>The version and date at the top change with every edit.</p>
    </section>
  );
}
