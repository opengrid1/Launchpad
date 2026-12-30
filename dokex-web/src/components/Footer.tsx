import { Link } from "react-router-dom";
import { BRAND } from "../brand";
import { ADDR, EXPLORER } from "../chain/config";

export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-in">
        <div className="foot-mark" aria-hidden>
          <span>{BRAND.wordmark[0]}</span>
          <span className="lit">{BRAND.wordmark[1]}</span>
        </div>
        <div className="foot-side">
          <nav className="foot-nav" aria-label="Footer">
            <Link to="/">Launches</Link>
            <Link to="/how">How it works</Link>
            <Link to="/create">Create a token</Link>
            <Link to="/how#fees">Fees</Link>
            <Link to="/how#risks">Risks</Link>
            <a href={`${EXPLORER}/address/${ADDR.pad}`} target="_blank" rel="noreferrer">Contract</a>
          </nav>
          <p className="foot-legal">
            © {new Date().getFullYear()} {BRAND.name}. {BRAND.name} is a noncustodial software interface for launching and trading tokens on {BRAND.chain}. It does not hold your tokens or your keys, and it cannot run or reverse a transaction for you. Tokens are made by their creators, not by {BRAND.name}. They are highly volatile and can lose value fast. A floor is not a profit guarantee: above it, the price can fall hard, and the platform can withdraw the liquidity behind it. The contract has not been audited. Listing or ranking a token is not an endorsement. Nothing on this site is financial, legal or tax advice.
          </p>
        </div>
      </div>
    </footer>
  );
}
