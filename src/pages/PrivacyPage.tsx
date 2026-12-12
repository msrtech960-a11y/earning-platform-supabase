// ---------------------------------------------------------------------------
// PrivacyPage — public page: what data is collected and how it is used.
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

export function PrivacyPage() {
  return (
    <div className="landing">
      <PublicNav />

      <section className="landing-hero">
        <h1>Privacy Policy</h1>
        <p>What we collect, how we use it, and what we never show publicly.</p>
      </section>

      <section className="landing-section">
        <h2>What data is collected</h2>
        <div className="mt">
          <Card>
            <p>When you use TazUp, we collect:</p>
            <p>
              <strong>Account details</strong> — your email address, name, and password
              (stored securely by the authentication service; the platform never sees your
              plain-text password).
            </p>
            <p>
              <strong>Wallet and earnings</strong> — your balance, total earned and total
              withdrawn, and a ledger of your transactions.
            </p>
            <p>
              <strong>Payment records</strong> — deposit and withdrawal details, including
              the payment method, the number or account you paid from or to, and the
              transaction ID. The sender number on a payment is stored masked (first 3
              and last 4 digits only).
            </p>
            <p>
              <strong>Activity</strong> — the tasks you start and submit, boosts you claim,
              videos you watch or post, and support tickets you open.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>How it is used</h2>
        <div className="mt">
          <Card>
            <p>
              Your data is used only to run the platform: to create and secure your account,
              to credit earnings and pay withdrawals, to verify deposits against real
              payment records, to review task proof, and to answer your support tickets.
              Your data is not sold and is not used for advertising.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>What is shown publicly</h2>
        <div className="mt">
          <Card>
            <p>
              Your account details are never shown publicly. The only public list is the
              recent withdrawals proof on the home page, which shows only a masked name
              (for example first name plus last initial), the amount, the payment method,
              and the time it was paid. Your email address, phone number, account details
              and full name are never published.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Who can see your data</h2>
        <div className="mt">
          <Card>
            <p>
              Only you can see your own wallet, transactions, deposits, withdrawals and
              tickets. Admins can see them to review, verify and pay you. Other users can
              see only the tasks, boosts and videos you choose to publish — never your
              balance or payment details.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Your choices</h2>
        <div className="mt">
          <Card>
            <p>
              You can change your password from the Account page at any time, and log out
              from there too. If you want your account closed, open a support ticket and
              the admin will help. Some records (such as paid withdrawals and the
              transaction ledger) must be kept for accounting and fraud prevention even
              after an account is closed.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-cta">
        <h2>Questions about your data?</h2>
        <p>Log in and open a support ticket — the admin will reply there.</p>
        <Link to="/support">
          <Button tone="navy">Go to Support</Button>
        </Link>
      </section>
    </div>
  )
}
