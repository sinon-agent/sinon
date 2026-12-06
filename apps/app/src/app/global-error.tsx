"use client";

import "./globals.css";

// The frame itself broke: this replaces the whole document, so it carries its own html and body.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Sinon · error</title>
        <main className="wrap oops-full">
          <section className="box oops" aria-labelledby="oops-t">
            <div className="box__head">
              <span>Sinon console</span>
              <span className="box__meta">Error</span>
            </div>
            <p className="oops__cmd">
              <span>$</span> load console
            </p>
            <div className="oops__body">
              <p className="oops__code" aria-hidden="true">
                Error
              </p>
              <h1 className="oops__t" id="oops-t">
                The console did not load
              </h1>
              <p className="oops__say">
                Something failed before any page could open. Try again, or reload the page.
              </p>
              <div className="oops__act">
                <button type="button" className="btn" onClick={() => retry()}>
                  [ Try again ]
                </button>
                <a className="lnk" href="/scan">
                  Reload the console
                </a>
              </div>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
