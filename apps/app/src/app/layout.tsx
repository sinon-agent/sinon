import type { Metadata, Viewport } from "next";
import { Sidebar } from "@/components/sidebar";
import { Welcome } from "@/components/welcome";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sinon",
  description: "Automated red team for AI agents that hold money.",
  icons: { icon: "/sinon-mark.svg" },
};

export const viewport: Viewport = { themeColor: "#000" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
      </head>
      <body>
        <div className="shell">
          <Sidebar />
          <div className="scroller">
            <main className="wrap">
              <Welcome />
              {children}
            </main>
          </div>
        </div>
      </body>
    </html>
  );
}
