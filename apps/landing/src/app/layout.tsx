import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sinon · Every Trojan horse needed a Sinon",
  description:
    "Sinon is a red-team agent that talks your AI agent into mistakes, with your signed permission, and proves it on-chain.",
  icons: { icon: { url: "/assets/sinon-mark.svg", type: "image/svg+xml" } },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

// Runs before first paint: marks JS as on, and loads Inter only when Helvetica
// Neue is missing.
const BOOT = `(function(){var d=document.documentElement;d.classList.add('js');try{var c=document.createElement('canvas').getContext('2d'),s='mmmmmlliiWWQ@';c.font='72px monospace';var a=c.measureText(s).width;c.font='72px "Helvetica Neue", monospace';var b=c.measureText(s).width;if(a===b){d.classList.add('no-helvetica');var l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family=Inter:wght@400;500&display=swap';document.head.appendChild(l);}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed inline boot script, no user input */}
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
      </head>
      <body>{children}</body>
    </html>
  );
}
