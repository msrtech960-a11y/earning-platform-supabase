// ---------------------------------------------------------------------------
// AboutPage — public page: what the platform is, mission, how earning works.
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

export function AboutPage() {
  return (
    <div className="landing">
      <PublicNav />

      <section className="landing-hero">
        <h1>About TazUp</h1>
        <p>
          A simple, honest place to earn real Taka online — by doing small tasks, watching
          videos and boosting links.
        </p>
      </section>

      <section className="landing-section">
        <h2>What the platform is</h2>
        <div className="mt">
          <Card>
            <p>
              TazUp is a website where anyone can earn real Taka. You complete small
              online jobs — watch a video, follow a page, like or comment, visit a website —
              and every approved job adds Taka to your wallet. You can also boost your own
              links so other people watch them, and post your own videos for others to watch.
            </p>
            <p>
              There is no fee to join and no deposit is needed to start earning. You deposit
              only if you want to boost a link or post a video, and you withdraw your earnings
              to your bKash or Nagad number.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Our mission</h2>
        <div className="mt">
          <Card>
            <p>
              To give everyone a straightforward way to earn online, with clear rules and real
              payments. Every paid withdrawal is shown publicly (with the user&apos;s name
              masked) so you can see real people getting paid — no promises without proof.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>How earning works, in brief</h2>
        <div className="landing-grid mt">
          <div className="landing-step">
            <span className="step-num">1</span>
            <h3>Do a task</h3>
            <p>Pick a task, do what it asks, and submit your proof link.</p>
          </div>
          <div className="landing-step">
            <span className="step-num">2</span>
            <h3>Get approved</h3>
            <p>The admin reviews your proof. Approved work adds Taka to your wallet.</p>
          </div>
          <div className="landing-step">
            <span className="step-num">3</span>
            <h3>Withdraw</h3>
            <p>Request a withdrawal to your bKash or Nagad number and get paid.</p>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <h2>Contact</h2>
        <div className="mt">
          <Card>
            <p>
              Questions, payment problems or anything else? Log in and open a support ticket
              from the Support page — the admin replies in the same thread.
            </p>
            <p>
              <Link to="/support">
                <Button tone="navy">Go to Support</Button>
              </Link>
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-cta">
        <h2>Start earning today</h2>
        <p>Free to join. Real Taka. Paid to your bKash or Nagad.</p>
        <Link to="/register">
          <Button tone="navy">Create free account</Button>
        </Link>
      </section>
    </div>
  )
}
