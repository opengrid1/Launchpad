import { Link } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";
import { VERSION } from "../components/Shell";

export function Terms() {
  return (
    <section className="page narrow doc">
      <header>
        <p className="doc-kind">Terms of use · {VERSION}</p>
        <h1 className="page-h">Terms of use</h1>
        <p className="lede">The rules for using this site while it is a preview. They will be replaced by full terms before anything on it can be launched or traded.</p>
      </header>

      <h2>The service</h2>
      <p>{BRAND} is planned as a launchpad on {CHAIN} where every coin has a reserve that trades the coin with the coin's own fees. Its contracts are deployed on {CHAIN}, but this site is not connected to them yet: the coins it shows are samples that do not exist on any chain, and their trades come from a simulation that runs in your browser.</p>
      <p>The preview lets you look at how a reserve would behave and try it with pretend ETH. It does not let you launch, buy, sell or hold anything, with or without a wallet connected.</p>

      <h2>The operator</h2>
      <p>The operator's name and contact details will be published here before launch.</p>

      <h2 id="who">Who may use it</h2>
      <p>You must be 18 or older. You must not be in a place where launching or trading tokens like these is prohibited, or be a person the law bars from doing so. Checking that is on you.</p>

      <h2>Your wallet</h2>
      <p>You can connect a wallet. Connecting shows the site your public address, which it displays in the header, and nothing else. The preview does not ask your wallet to sign or send anything: it is not connected to the contracts. If a wallet shows you a request to sign or pay that claims to come from this site, reject it.</p>
      <p>The site never asks for a private key, a seed phrase or a password. A page that carries this name and asks for any of them is not this site.</p>

      <h2>What the figures are</h2>
      <p>Every price, volume, fee, burn and market cap on this site is produced by a simulation. None of it is a record of a real trade, a forecast, or a promise of how a real coin would behave. The <Link to="/disclosures">Disclosures</Link> describe the rules the simulation follows.</p>

      <h2>Not advice</h2>
      <p>Nothing on this site is financial, legal or tax advice, an offer to sell anything, or an invitation to buy anything.</p>

      <h2>Plans</h2>
      <p>Anything this site says about what will be built can change, be delayed or be dropped. The rules of the reserve and their numbers can change before launch.</p>

      <h2>No warranty</h2>
      <p>The preview is provided as it is. It can be wrong, slow, interrupted or taken down at any time. As far as the law allows, the operator is not liable for losses that come from relying on it.</p>

      <h2>Changes to these terms</h2>
      <p>The version and date at the top change with every edit. The terms that apply are the ones shown when you use the site.</p>
    </section>
  );
}
