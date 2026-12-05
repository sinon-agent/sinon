import type { Metadata, Viewport } from "next";
import { Header } from "@/components/header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sinon",
  description: "Automated red team for AI agents that hold money.",
  icons: { icon: "/app/sinon-mark.svg" },
};

export const viewport: Viewport = { themeColor: "#000" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
      </head>
      <body>
        <Header />
        <div className="scroller">
          <main className="wrap">{children}</main>
        </div>
      </body>
    </html>
  );
}
