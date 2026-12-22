import { Link } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";
import { VERSION } from "../components/Shell";

export function Terms() {
  return (
    <section className="page narrow doc">
      <header>
        <p className="doc-kind">Terms of use · {VERSION}</p>
        <h1 className="page-h">Terms of use</h1>
        <p className="lede">The rules for using this site. Read them with the Disclosures, which say how a reserve works and what can go wrong.</p>
      </header>

      <h2>The service</h2>
      <p>{BRAND} is a launchpad on {CHAIN} where every coin has a reserve that trades the coin with the coin's own fees. This site is a way to use contracts that anyone can also use without it: it shows what they hold, and passes what you sign in your own wallet to them. It never holds your ETH, your coins or your keys.</p>
      <p>Launching a coin, buying and selling are transactions on {CHAIN}. They are final: nobody, the operator included, can undo one or give back what it spent. The contracts have not been audited. The coins marked "sample" are not on chain; they are a simulation that runs in your browser with pretend ETH.</p>

      <h2>The operator</h2>
      <p>{BRAND} is run by its team. The operator's legal name and contact details are not yet published here.</p>

      <h2 id="who">Who may use it</h2>
      <p>You must be 18 or older. You must not be in a place where launching or trading tokens like these is prohibited, or be a person the law bars from doing so. Checking that is on you.</p>

      <h2>Your wallet</h2>
      <p>You can connect a wallet. Connecting shows the site your public address, which it displays in the header. The site asks your wallet to send a transaction only when you press a button that says so: launching a coin, buying, selling, and allowing the router to take the coins you are selling. Your wallet shows each one before you confirm it; read what it shows. The site never asks for a signature that is not one of those transactions.</p>
      <p>The site never asks for a private key, a seed phrase or a password. A page that carries this name and asks for any of them is not this site.</p>

      <h2>What the figures are</h2>
      <p>The figures of a coin on {CHAIN} are read from the chain by your browser: prices, trades, fees, burns and reserves. They can be late, incomplete or wrong; the chain is the record, not this site. Volumes and trade lists go back two days at most. Dollar figures use the price of ETH the launchpad's contract reads. The figures of a coin marked "sample" are produced by a simulation and are not a record of any trade. None of it is a forecast or a promise. The <Link to="/disclosures">Disclosures</Link> describe the rules a reserve follows.</p>

      <h2>Not advice</h2>
      <p>Nothing on this site is financial, legal or tax advice, an offer to sell anything, or an invitation to buy anything.</p>

      <h2>What can and cannot change</h2>
      <p>The rules of a reserve and their numbers are fixed in the contracts and cannot be changed for a coin that exists. This site can change, and a later launchpad contract with other rules can replace this one for new coins. The admin's powers are listed in the <Link to="/disclosures">Disclosures</Link>.</p>

      <h2>Coins and what their creators write</h2>
      <p>Anyone can launch a coin. Its name, ticker, picture, description and links are written by its creator, are stored on chain, and cannot be edited or removed by anyone. The operator does not check them and is not responsible for them. This site may leave a coin out of its pages; that does not remove it from the chain.</p>

      <h2>No warranty</h2>
      <p>The site and the contracts are provided as they are. The site can be wrong, slow, interrupted or taken down at any time; the contracts can have faults. As far as the law allows, the operator is not liable for losses that come from using either.</p>

      <h2>Changes to these terms</h2>
      <p>The version and date at the top change with every edit. The terms that apply are the ones shown when you use the site.</p>
    </section>
  );
}
