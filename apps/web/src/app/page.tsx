import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";

import NavBar from "@/components/NavBar";
import { lato } from "@/features/scouting/fonts";

import styles from "./home.module.css";

const CARD_TEXT = "lorem ipsum dolor sit amet consectetur adipiscing elit mollitia officia quod officia non";

const OVERVIEW_ICONS = {
  calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
  report: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6v6h6M8 18v-2M12 18v-5M16 18v-3",
  clipboard: "M9 2h6v4H9zM16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11h4M12 16h4M8 11h.01M8 16h.01",
};

const WORKSPACE_PREVIEWS = [
  { title: "Series Setup", text: "Set the teams. Define the series.", href: "/series-setup", image: "series-setup" },
  { title: "Series Planner", text: "Build a draft with a plan", href: "/series-planner", image: "series-planner" },
  { title: "Scout Report", text: "Know the team across the Rift.", href: "/scouting", image: "scout-report" },
];

const BUILDERS = ["Asjali", "Aventura", "Baculio", "Payot", "Santos", "Tan", "Tesoro"];

export default function Home() {
  return (
    <>
      <NavBar current="home" />
      <main className={`${styles.homePage} ${lato.className}`}>
        <section aria-labelledby="hero-title" className={styles.hero}>
          <h1 id="hero-title">
            Welcome to
            <br />
            MacroMind
          </h1>
          <p className={styles.heroCopy}>
            lorem ipsum dolor sit amet consectetur adipiscing elit mollitia officia quod officia non pariatur sunt
            repellendus aliquip fuga similique cillum velit id ut amet soluta quod amet
          </p>
          <span aria-hidden="true" className={styles.heroRule} />
          <p className={styles.heroTagline}>Tag line (?)</p>
        </section>

        <section aria-labelledby="system-title" className={styles.systemSection}>
          <p className={styles.eyebrow}>About the system</p>
          <h2 id="system-title">Lorem ipsum dolor</h2>
          <p className={styles.sectionIntro}>
            lorem ipsum dolor sit amet consectetur adipiscing elit mollitia officia quod officia non pariatur sunt
            repellendus aliquip fuga similique cillum velit id ut amet soluta quod amet et et dolore illum et in nisi
            optio cillum eum in pariatur in at sunt imperdiet
          </p>
          <ul className={styles.cards}>
            {Object.entries(OVERVIEW_ICONS).map(([name, path]) => (
              <li className={styles.card} key={name}>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d={path} />
                </svg>
                <h3>Description</h3>
                <p>{CARD_TEXT}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="prep-title" className={styles.prepSection}>
          <div className={styles.prepLayout}>
            <div>
              <p className={styles.eyebrow}>01&ensp;/&ensp;Prepare</p>
              <h2 id="prep-title">Prep Day</h2>
              <p className={styles.featureText}>
                lorem ipsum dolor sit amet consectetur adipiscing elit mollitia officia quod officia non pariatur sunt
                repellendus aliquip fuga similique cillum velit id ut
              </p>
              <Link className={`${styles.button} ${styles.goldButton}`} href="/series-setup">
                Explore Prep Day <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div className={styles.workspace}>
              <h3>Your prep workspace</h3>
              <ul>
                {WORKSPACE_PREVIEWS.map((preview) => (
                  <li key={preview.href}>
                    <Link href={preview.href}>
                      <Image
                        alt=""
                        height={107}
                        src={`/assets/home/${preview.image}.png`}
                        unoptimized
                        width={159}
                      />
                      <strong>{preview.title}</strong>
                      <span>{preview.text}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section aria-labelledby="coach-title" className={styles.coachSection}>
          <div className={styles.coachLayout}>
            <Image
              alt="AI Rival Coach screen with a draft scenario, strategy board and coach chat"
              className={styles.coachImage}
              height={397}
              src="/assets/home/ai-rival-coach.png"
              unoptimized
              width={599}
            />
            <div className={styles.coachCopy}>
              <p className={styles.eyebrow}>02&ensp;/&ensp;Practice</p>
              <h2 id="coach-title">AI Rival Coach</h2>
              <p className={styles.featureText}>
                lorem ipsum dolor sit amet consectetur adipiscing elit mollitia officia quod officia non pariatur sunt
                repellendus aliquip fuga similique cillum velit id ut amet
              </p>
              <Link className={`${styles.button} ${styles.tealButton}`} href="/practice">
                Enter AI Rival <span aria-hidden="true">→</span>
              </Link>
              <p className={styles.microcopy}>Jump straight in. No series setup needed.</p>
            </div>
          </div>
        </section>
      </main>

      <footer className={`${styles.footer} ${lato.className}`}>
        <div className={styles.footerMain}>
          <div className={styles.footerBrand}>
            <Link aria-label="MacroMind home" className={styles.footerLogo} href="/">
              <span className={styles.footerEmblem} />
              <span className={styles.footerWordmark} />
            </Link>
            <p>lorem ipsum dolor sit amet consectetur adipiscing elit proident possimus ipsum quo veniam</p>
          </div>
          <nav aria-label="Footer navigation" className={styles.footerNav}>
            <div>
              <h2>Prep Day</h2>
              {WORKSPACE_PREVIEWS.map((preview) => (
                <Link href={preview.href} key={preview.href}>
                  {preview.title}
                </Link>
              ))}
            </div>
            <div>
              <h2>Practice</h2>
              <Link href="/practice">AI Rival Coach</Link>
            </div>
          </nav>
        </div>
        <div className={styles.footerBottom}>
          <Suspense fallback={<span>© MacroMind. All rights reserved.</span>}>
            <CopyrightNotice />
          </Suspense>
          <ul aria-label="Built by" className={styles.builders}>
            <li aria-hidden="true">Built by</li>
            {BUILDERS.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </footer>
    </>
  );
}

async function CopyrightNotice() {
  await connection();

  return <span>© {new Date().getFullYear()} MacroMind. All rights reserved.</span>;
}
