// ---------------------------------------------------------------------------
// HowItWorksPage — public page: the 3 steps plus tasks, boosts, videos,
// deposits and withdrawals explained.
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

export function HowItWorksPage() {
  return (
    <div className="landing">
      <PublicNav />

      <section className="landing-hero">
        <h1>How It Works</h1>
        <p>Three steps, and you are earning. No fee, no deposit needed to start.</p>
      </section>

      <section className="landing-section">
        <h2>The 3 steps</h2>
        <div className="landing-grid mt">
          <div className="landing-step">
            <span className="step-num">1</span>
            <h3>Create an account</h3>
            <p>
              Register with your email in under a minute. Your wallet is created for you and
              starts at 0 Tk.
            </p>
          </div>
          <div className="landing-step">
            <span className="step-num">2</span>
            <h3>Complete tasks &amp; videos</h3>
            <p>
              Do tasks, watch videos and boost links. Every approved task and video adds real
              Taka to your wallet.
            </p>
          </div>
          <div className="landing-step">
            <span className="step-num">3</span>
            <h3>Withdraw</h3>
            <p>
              Withdraw anytime to your bKash or Nagad number. The admin pays you, and the
              payment appears on the public withdrawals list.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <h2>Tasks</h2>
        <div className="mt">
          <Card>
            <p>
              A task is a small job posted by another user or the admin — for example watch a
              YouTube video, follow a Facebook page, like or comment, join a Telegram group,
              or visit a website. Open the task, press Start, do what it asks, then submit
              your proof link. The admin reviews it: approved work is paid, rejected work is
              not. You can never complete a task you created yourself.
            </p>
            <p>
              You can also create your own tasks. Set a title, what to do, a link and a
              reward, then save it as a draft or publish it straight away.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Boosts</h2>
        <div className="mt">
          <Card>
            <p>
              A boost is a link campaign: the creator pays a small reward per view and other
              users earn it by watching the link for the required number of seconds. Open a
              boost, press Watch &amp; earn, watch the full time, then claim your reward.
              One claim per user per campaign, and you cannot claim your own boost. Boosts
              are reviewed by the admin before they go live.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Video posting</h2>
        <div className="mt">
          <Card>
            <p>
              The admin posts watch-to-earn videos: watch one to the end, mark it watched,
              and the reward is credited after admin review. You can also post your own
              video for a small fee set by the admin — the fee is only taken when the admin
              approves your video.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Deposits</h2>
        <div className="mt">
          <Card>
            <p>
              Deposit with bKash or Nagad. Send money to the number shown on the Deposit
              page and verify with your TrxID, or scan the QR code and verify with your own
              phone number. Deposits are verified against the real payment record — a
              deposit is never credited on a typed amount alone. Everything is automatic.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>Withdrawals</h2>
        <div className="mt">
          <Card>
            <p>
              Request a withdrawal from your balance to your bKash, Nagad, Rocket, Upay or
              bank account. There is a minimum withdrawal amount set by the admin. The admin
              sends the money and marks the withdrawal paid — only then does it appear on
              the public withdrawals list, with your name masked.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-cta">
        <h2>Ready to start?</h2>
        <p>Create your free account and pick your first task.</p>
        <Link to="/register">
          <Button tone="navy">Create free account</Button>
        </Link>
      </section>
    </div>
  )
}
