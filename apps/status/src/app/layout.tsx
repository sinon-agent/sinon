import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sinon Status",
  description: "Live status of Sinon and the services it depends on",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-950 antialiased">{children}</body>
    </html>
  );
}
