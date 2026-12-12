// ---------------------------------------------------------------------------
// TermsPage — public page: honest terms of use.
// ---------------------------------------------------------------------------
import { Link } from 'react-router-dom'
import { Button, Card } from '../components/ui'

function PublicNav() {
  return (
    <nav className="landing-nav">
      <span className="brand-name brand-with-logo"><img className="brand-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />TazUp</span>
      <span className="landing-nav-links">
        <Link to="/">Home</Link>
        <Link to="/about">About</Link>
        <Link to="/how-it-works">How It Works</Link>
        <Link to="/login">Log in</Link>
      </span>
    </nav>
  )
}

export function TermsPage() {
  return (
    <div className="landing">
      <PublicNav />

      <section className="landing-hero">
        <h1>Terms of Use</h1>
        <p>Please read these terms before using TazUp.</p>
      </section>

      <section className="landing-section">
        <h2>1. Accounts</h2>
        <div className="mt">
          <Card>
            <p>
              You must register with a real email address that you own. One account per
              person. You are responsible for keeping your password safe and for everything
              done with your account. You must be old enough to use online payment services
              in your country, or use the platform with a parent or guardian&apos;s
              permission.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>2. Tasks and rewards</h2>
        <div className="mt">
          <Card>
            <p>
              Rewards are paid only after admin approval. Completing a task does not
              guarantee payment — your proof must show that you genuinely did what the task
              asked. Fake, copied or misleading proof will be rejected. You cannot complete
              a task you created yourself, and you cannot claim a boost you created
              yourself. Task creators set the reward; the platform does not guarantee that
              any task will be available.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>3. Deposits</h2>
        <div className="mt">
          <Card>
            <p>
              Deposits are verified against the real payment record received by the
              platform. A deposit is credited only when the payment is confirmed — a TrxID
              or phone number typed in by a user, on its own, does not add money. Manual
              deposits are checked by the admin against the real payment. Do not send money
              to any number other than the one shown on the Deposit page.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>4. Withdrawals</h2>
        <div className="mt">
          <Card>
            <p>
              Withdrawals are paid by the admin to the account details you provide. A
              minimum withdrawal amount applies. Withdrawal requests are reviewed before
              payment, and the admin may ask you to confirm your details. Paid withdrawals
              appear on the public withdrawals list with your name masked.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>5. No fake engagement</h2>
        <div className="mt">
          <Card>
            <p>
              Do not use bots, fake accounts, multiple accounts, or any other trick to earn
              without genuinely doing the work. Do not post links that are spam, misleading,
              illegal, or harmful. The platform may remove tasks, boosts or videos that
              break this rule.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>6. Fraud and suspension</h2>
        <div className="mt">
          <Card>
            <p>
              The platform may suspend or ban an account that breaks these terms, submits
              fake proof, tries to claim money that was not earned, or abuses the deposit
              or withdrawal system. Suspended accounts cannot earn or withdraw. Decisions
              of the admin are final.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>7. Changes</h2>
        <div className="mt">
          <Card>
            <p>
              These terms, the reward rates, fees and minimum withdrawal may change from
              time to time. The current terms on this page always apply.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-cta">
        <h2>Questions?</h2>
        <p>Log in and open a support ticket — the admin will reply there.</p>
        <Link to="/support">
          <Button tone="navy">Go to Support</Button>
        </Link>
      </section>
    </div>
  )
}
