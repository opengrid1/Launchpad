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
      <h3>Your network address</h3>
      <p>Every request to a website carries the sender's IP address. The site itself does nothing with it. The hosting provider that serves the pages may log requests, IP addresses included, under its own policy.</p>

      <h2>What the site does not use</h2>
      <p>No accounts, no cookies, no analytics, no advertising trackers, and nothing kept in your browser's storage.</p>

      <h2>What the site never asks for</h2>
      <p>A wallet connection, private keys, seed phrases, passwords, your name or your email.</p>

      <h2>Who else sees a visit</h2>
      <ul className="plain">
        <li>The hosting provider, Vercel, which serves the pages.</li>
        <li>Google Fonts, which serves the typefaces: your browser asks Google's servers for them, and that request carries your IP address.</li>
      </ul>

      <h2>What will change at launch</h2>
      <p>A live launchpad handles more: wallet addresses and transactions, which are public on chain for good, and whatever a creator gives when launching a coin. This policy will be rewritten to say exactly what, before any of it starts.</p>

      <h2>Changes to this policy</h2>
      <p>The version and date at the top change with every edit.</p>
    </section>
  );
}
